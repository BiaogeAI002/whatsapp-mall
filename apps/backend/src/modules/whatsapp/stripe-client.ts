import { MedusaError } from "@medusajs/framework/utils"

export type StripePaymentIntent = {
  id: string
  status: string
  amount: number
  amount_received?: number
  currency: string
  metadata?: Record<string, string>
}

export type StripeRefund = {
  id: string
  status: string
  amount: number
  currency: string
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
])

const THREE_DECIMAL_CURRENCIES = new Set([
  "BHD",
  "IQD",
  "JOD",
  "KWD",
  "OMR",
  "TND",
])

export function getStripeSmallestUnit(amount: number, currency: string): number {
  const code = currency.toUpperCase()
  const multiplier = ZERO_DECIMAL_CURRENCIES.has(code)
    ? 1
    : THREE_DECIMAL_CURRENCIES.has(code)
      ? 1000
      : 100
  const scaled = Math.round(amount * multiplier)
  return multiplier === 1000 ? Math.ceil(scaled / 10) * 10 : scaled
}

export async function retrieveStripePaymentIntent(
  paymentIntentId: string
): Promise<StripePaymentIntent> {
  return stripeRequest<StripePaymentIntent>(
    `/payment_intents/${encodeURIComponent(paymentIntentId)}`
  )
}

export async function cancelStripePaymentIntent(
  paymentIntentId: string
): Promise<StripePaymentIntent> {
  return stripeRequest<StripePaymentIntent>(
    `/payment_intents/${encodeURIComponent(paymentIntentId)}/cancel`,
    {
      method: "POST",
      idempotencyKey: `whatsapp-expiry-cancel-${paymentIntentId}`,
    }
  )
}

export async function refundStripePaymentIntent(input: {
  paymentIntentId: string
  amount: number
  intentId: string
}): Promise<StripeRefund> {
  const body = new URLSearchParams({
    payment_intent: input.paymentIntentId,
    amount: String(input.amount),
    reason: "requested_by_customer",
    "metadata[order_intent_id]": input.intentId,
  })
  return stripeRequest<StripeRefund>("/refunds", {
    method: "POST",
    body,
    idempotencyKey: `whatsapp-expired-refund-${input.intentId}-${input.paymentIntentId}`,
  })
}

async function stripeRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST"
    body?: URLSearchParams
    idempotencyKey?: string
  } = {}
): Promise<T> {
  const secret = process.env.STRIPE_API_KEY
  if (!secret) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "STRIPE_API_KEY is required to reconcile an existing Stripe PaymentIntent."
    )
  }

  const baseUrl = (
    process.env.STRIPE_API_BASE_URL ?? "https://api.stripe.com/v1"
  ).replace(/\/$/, "")
  const timeoutMs = Number(process.env.STRIPE_REQUEST_TIMEOUT_MS ?? 10_000)
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(options.idempotencyKey
        ? { "Idempotency-Key": options.idempotencyKey }
        : {}),
      ...(options.body
        ? { "Content-Type": "application/x-www-form-urlencoded" }
        : {}),
    },
    body: options.body?.toString(),
    signal: AbortSignal.timeout(
      Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 10_000
    ),
  })

  const payload = (await response.json()) as T & {
    error?: { message?: string }
  }
  if (!response.ok) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      payload.error?.message ?? `Stripe API returned HTTP ${response.status}.`
    )
  }
  return payload
}
