import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"

export type MetaOrderItem = {
  product_retailer_id: string
  quantity: number
  item_price: number
  currency: string
}

export type MetaOrderMessage = {
  instanceId: string
  wabaId: string
  phoneNumberId: string
  messageId: string
  from: string
  customerKey: string
  timestamp: string
  catalogId?: string
  text?: string
  items: MetaOrderItem[]
}

export type MetaPayload = {
  entry?: Array<{
    id?: string
    changes?: Array<{
      value?: {
        metadata?: {
          phone_number_id?: string
        }
        messages?: Array<{
          id?: string
          from?: string
          timestamp?: string
          type?: string
          from_user_id?: string
          order?: {
            catalog_id?: string
            text?: string
            product_items?: Array<{
              product_retailer_id?: string
              quantity?: number
              item_price?: number
              currency?: string
            }>
          }
        }>
      }
    }>
  }>
}

export function makeIntentKey(
  instanceId: string,
  wabaId: string,
  messageId: string
): string {
  return `${instanceId}:${wabaId}:${messageId}`
}

export function verifyMetaSignature(
  rawBody: Buffer | string | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  if (!rawBody || !signatureHeader || !appSecret) {
    return false
  }

  if (!signatureHeader.startsWith("sha256=")) {
    return false
  }

  const received = Buffer.from(signatureHeader.slice("sha256=".length), "hex")
  const expected = createHmac("sha256", appSecret)
    .update(rawBody)
    .digest()

  return (
    received.length === expected.length &&
    timingSafeEqual(received, expected)
  )
}

export function extractOfficialOrderMessages(
  payload: MetaPayload,
  instanceId: string
): MetaOrderMessage[] {
  const messages: MetaOrderMessage[] = []

  for (const entry of payload.entry ?? []) {
    const wabaId = entry.id
    if (!wabaId) {
      continue
    }

    for (const change of entry.changes ?? []) {
      const value = change.value
      const phoneNumberId = value?.metadata?.phone_number_id
      if (!phoneNumberId) {
        continue
      }

      for (const message of value?.messages ?? []) {
        const customerKey = message.from_user_id ?? message.from
        if (
          message.type !== "order" ||
          !message.id ||
          !customerKey ||
          !message.order?.product_items?.length
        ) {
          continue
        }

        const items = message.order.product_items.flatMap((item) => {
          if (
            !item.product_retailer_id ||
            !item.quantity ||
            item.quantity < 1 ||
            typeof item.item_price !== "number" ||
            !item.currency
          ) {
            return []
          }

          return [
            {
              product_retailer_id: item.product_retailer_id,
              quantity: item.quantity,
              item_price: item.item_price,
              currency: item.currency.toLowerCase(),
            },
          ]
        })

        if (!items.length) {
          continue
        }

        messages.push({
          instanceId,
          wabaId,
          phoneNumberId,
          messageId: message.id,
          from: message.from ?? customerKey,
          customerKey,
          timestamp: message.timestamp ?? new Date().toISOString(),
          catalogId: message.order.catalog_id,
          text: message.order.text,
          items,
        })
      }
    }
  }

  return messages
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url")
}

export function createCheckoutToken(
  input: {
    intentId: string
    cartId: string
    expiresAt: Date
  },
  secret: string,
  nonce = randomBytes(18).toString("base64url")
): string {
  const payload = [
    input.intentId,
    input.cartId,
    Math.floor(input.expiresAt.getTime() / 1000).toString(),
    nonce,
  ].join(".")
  return `${payload}.${sign(payload, secret)}`
}

export function hashCheckoutNonce(nonce: string): string {
  return createHash("sha256").update(nonce).digest("hex")
}

export function hashRecipient(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex").slice(0, 24)
}

export function verifyCheckoutToken(
  token: string,
  secret: string,
  now = new Date(),
  allowExpired = false
):
  | {
      ok: true
      intentId: string
      cartId: string
      expiresAt: Date
      nonce: string
    }
  | {
      ok: false
      reason: "malformed" | "invalid_signature" | "expired"
    } {
  const parts = token.split(".")
  if (parts.length !== 5) {
    return { ok: false, reason: "malformed" }
  }

  const payload = parts.slice(0, 4).join(".")
  const received = Buffer.from(parts[4], "base64url")
  const expected = Buffer.from(sign(payload, secret), "base64url")
  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    return { ok: false, reason: "invalid_signature" }
  }

  const expiresAt = new Date(Number(parts[2]) * 1000)
  if (
    !Number.isFinite(expiresAt.getTime()) ||
    (!allowExpired && expiresAt <= now)
  ) {
    return { ok: false, reason: "expired" }
  }

  return {
    ok: true,
    intentId: parts[0],
    cartId: parts[1],
    expiresAt,
    nonce: parts[3],
  }
}
