"use client"

import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js"
import { loadStripe } from "@stripe/stripe-js"
import { FormEvent, useEffect, useMemo, useState } from "react"
import { formatAmount } from "../../lib/format-amount"

type Checkout = {
  intent_id: string
  cart_id: string
  status: "ready" | "completed"
  order_id?: string | null
  currency_code: string
  total: number
  expires_at: string
  items: Array<{
    id: string
    title: string
    quantity: number
    unit_price: number
  }>
}

type PaymentSession = {
  session_id: string
  provider_id: string
  client_secret?: string
}

const backendUrl =
  process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ?? "http://localhost:9000"
const publishableKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
const stripePromise = stripePublishableKey
  ? loadStripe(stripePublishableKey)
  : null

export function CheckoutClient({ token }: { token: string }) {
  const [checkout, setCheckout] = useState<Checkout>()
  const [payment, setPayment] = useState<PaymentSession>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)

  const headers = useMemo(
    () => ({
      "Content-Type": "application/json",
      ...(publishableKey
        ? { "x-publishable-api-key": publishableKey }
        : {}),
    }),
    []
  )

  useEffect(() => {
    // Stripe returns 3DS customers to this URL. Loading on mount makes the
    // server-confirmed order visible without relying on the original tab's JS
    // state; a return URL keeps polling while the provider webhook completes.
    let active = true
    async function resumeAfterRedirect() {
      const loaded = await loadCheckout()
      const returnedFromStripe = new URLSearchParams(
        window.location.search
      ).has("payment_intent")
      if (!returnedFromStripe || loaded?.status === "completed") {
        return
      }

      for (let attempt = 0; active && attempt < 20; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        try {
          const response = await fetch(
            `${backendUrl}/store/whatsapp/checkout/${encodeURIComponent(token)}`,
            { headers }
          )
          if (!response.ok) {
            continue
          }
          const data = await response.json()
          if (active) {
            setCheckout(data.checkout)
          }
          if (data.checkout?.status === "completed") {
            return
          }
        } catch {
          // A transient status read should not hide a paid order; keep polling
          // until the server-side reconciler records the order.
        }
      }
    }
    void resumeAfterRedirect()
    return () => {
      active = false
    }
  }, [])

  async function loadCheckout() {
    setLoading(true)
    setError(undefined)
    try {
      const response = await fetch(
        `${backendUrl}/store/whatsapp/checkout/${encodeURIComponent(token)}`,
        { headers }
      )
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.message ?? data.code ?? "Unable to load checkout.")
      }
      setCheckout(data.checkout)
      return data.checkout as Checkout
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return undefined
    } finally {
      setLoading(false)
    }
  }

  async function startPayment() {
    setLoading(true)
    setError(undefined)
    try {
      const response = await fetch(
        `${backendUrl}/store/whatsapp/checkout/${encodeURIComponent(token)}/payment-session`,
        { method: "POST", headers }
      )
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.code ?? data.message ?? "Unable to start payment.")
      }
      setPayment(data.payment)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoading(false)
    }
  }

  if (!checkout) {
    return (
      <div>
        <p>
          The checkout token is exchanged server-side. No cart or intent ID is
          trusted from the URL.
        </p>
        {error ? <ErrorMessage message={error} /> : null}
        <button disabled={loading} onClick={loadCheckout} style={buttonStyle}>
          {loading ? "Loading…" : "Load secure checkout"}
        </button>
      </div>
    )
  }

  if (checkout.status === "completed") {
    return (
      <div>
        <h2>Order confirmed</h2>
        <p>
          Order ID: <strong>{checkout.order_id}</strong>
        </p>
        <p>
          Paid total:{" "}
          <strong>{formatAmount(checkout.total, checkout.currency_code)}</strong>
        </p>
      </div>
    )
  }

  return (
    <div>
      <ul style={{ listStyle: "none", padding: 0, margin: "0 0 24px" }}>
        {checkout.items.map((item) => (
          <li
            key={item.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 16,
              padding: "12px 0",
              borderBottom: "1px solid #f4f4f5",
            }}
          >
            <span>
              {item.title} × {item.quantity}
            </span>
            <strong>{formatAmount(item.unit_price * item.quantity, checkout.currency_code)}</strong>
          </li>
        ))}
      </ul>
      <p style={{ display: "flex", justifyContent: "space-between" }}>
        <span>Total</span>
        <strong>{formatAmount(checkout.total, checkout.currency_code)}</strong>
      </p>
      <p style={{ color: "#71717a", fontSize: 13 }}>
        Quote expires at {new Date(checkout.expires_at).toLocaleString()}.
      </p>

      {error ? <ErrorMessage message={error} /> : null}
      {!payment ? (
        <button disabled={loading} onClick={startPayment} style={buttonStyle}>
          {loading ? "Starting…" : "Continue to secure payment"}
        </button>
      ) : !payment.client_secret || !stripePromise ? (
        <ErrorMessage message="Stripe Payment Element is not configured. Set test-mode publishable and secret keys." />
      ) : (
        <Elements stripe={stripePromise} options={{ clientSecret: payment.client_secret }}>
          <PaymentForm checkout={checkout} headers={headers} token={token} />
        </Elements>
      )}
    </div>
  )
}

function PaymentForm({
  checkout,
  headers,
  token,
}: {
  checkout: Checkout
  headers: Record<string, string>
  token: string
}) {
  const stripe = useStripe()
  const elements = useElements()
  const [message, setMessage] = useState<string>()
  const [loading, setLoading] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!stripe || !elements) {
      return
    }
    setLoading(true)
    setMessage(undefined)

    const result = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: window.location.href,
      },
      redirect: "if_required",
    })
    if (result.error) {
      setMessage(result.error.message ?? "Payment failed.")
      setLoading(false)
      return
    }

    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      const statusResponse = await fetch(
        `${backendUrl}/store/whatsapp/checkout/${encodeURIComponent(token)}`,
        { headers }
      )
      if (!statusResponse.ok) {
        continue
      }
      const statusBody = await statusResponse.json()
      if (statusBody.checkout?.status === "completed") {
        setMessage(`Order created: ${statusBody.checkout.order_id}`)
        setLoading(false)
        return
      }
    }
    setMessage(
      "Payment received. The server is still confirming the order; this page can be closed safely."
    )
    setLoading(false)
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 24 }}>
      <PaymentElement />
      {message ? <p style={{ marginTop: 16 }}>{message}</p> : null}
      <button disabled={!stripe || loading} style={buttonStyle}>
        {loading ? "Processing…" : "Pay in Stripe test mode"}
      </button>
    </form>
  )
}

function ErrorMessage({ message }: { message: string }) {
  return (
    <p
      role="alert"
      style={{
        padding: 12,
        background: "#fef2f2",
        border: "1px solid #fecaca",
        borderRadius: 8,
        color: "#991b1b",
      }}
    >
      {message}
    </p>
  )
}

const buttonStyle = {
  width: "100%",
  marginTop: 20,
  padding: "12px 16px",
  border: 0,
  borderRadius: 8,
  background: "#18181b",
  color: "#fff",
  fontWeight: 700,
  cursor: "pointer",
}
