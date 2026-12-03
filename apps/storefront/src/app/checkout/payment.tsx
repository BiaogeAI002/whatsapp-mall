"use client"

import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js"
import { loadStripe } from "@stripe/stripe-js"
import { FormEvent, useMemo, useState } from "react"

type Checkout = {
  intent_id: string
  cart_id: string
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
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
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
          <PaymentForm checkout={checkout} headers={headers} />
        </Elements>
      )}
    </div>
  )
}

function PaymentForm({
  checkout,
  headers,
}: {
  checkout: Checkout
  headers: Record<string, string>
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

    const completion = await fetch(
      `${backendUrl}/store/carts/${checkout.cart_id}/complete`,
      { method: "POST", headers }
    )
    const body = await completion.json()
    if (!completion.ok || body.type !== "order") {
      setMessage(body.error ?? "Payment authorized, but the cart could not be completed.")
    } else {
      setMessage(`Order created: ${body.order.id}`)
    }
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

function formatAmount(amount: number, currency: string) {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amount / 100)
}
