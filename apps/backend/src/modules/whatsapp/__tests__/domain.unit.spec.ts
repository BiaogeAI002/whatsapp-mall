import { createHmac } from "node:crypto"
import officialPayload from "./fixtures/meta-order-webhook.json"
import {
  createCheckoutToken,
  extractOfficialOrderMessages,
  hashRecipient,
  makeIntentKey,
  verifyCheckoutToken,
  verifyMetaSignature,
} from "../domain"

describe("Meta WhatsApp webhook contract", () => {
  const rawBody = JSON.stringify(officialPayload)
  const secret = "test-app-secret"

  it("accepts a valid X-Hub-Signature-256 header", () => {
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex")
    expect(
      verifyMetaSignature(Buffer.from(rawBody), `sha256=${signature}`, secret)
    ).toBe(true)
  })

  it("rejects a changed payload and a missing signature", () => {
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex")
    expect(
      verifyMetaSignature(
        Buffer.from(`${rawBody} `),
        `sha256=${signature}`,
        secret
      )
    ).toBe(false)
    expect(verifyMetaSignature(Buffer.from(rawBody), undefined, secret)).toBe(false)
  })

  it("extracts the official order message into a stable internal event", () => {
    const [message] = extractOfficialOrderMessages(officialPayload, "local-t01")

    expect(message).toEqual(
      expect.objectContaining({
        instanceId: "local-t01",
        wabaId: "test-waba",
        phoneNumberId: "test-phone",
        messageId: "wamid.t01.order.0001",
        customerKey: "business-scoped-user-t01",
        catalogId: "test-catalog",
      })
    )
    expect(message.items).toEqual([
      {
        product_retailer_id: "t01-alpha",
        quantity: 2,
        item_price: 25,
        currency: "eur",
      },
    ])
  })

  it("accepts a BSUID-only sender when Meta omits the phone number", () => {
    const payload = structuredClone(officialPayload)
    Reflect.deleteProperty(
      payload.entry[0].changes[0].value.messages[0],
      "from"
    )

    const [message] = extractOfficialOrderMessages(payload, "local-t01")

    expect(message.customerKey).toBe("business-scoped-user-t01")
  })

  it("uses instance, WABA and message ID as the idempotency key", () => {
    expect(makeIntentKey("instance-a", "waba-a", "message-a")).toBe(
      "instance-a:waba-a:message-a"
    )
  })

  it("hashes recipient PII with a keyed HMAC", () => {
    const first = hashRecipient("customer-key", "recipient-secret-a")
    const second = hashRecipient("customer-key", "recipient-secret-b")

    expect(first).toMatch(/^[a-f0-9]{24}$/)
    expect(first).not.toBe(second)
    expect(first).not.toContain(Buffer.from("customer-key").toString("hex"))
  })
})

describe("checkout token", () => {
  const secret = "checkout-secret"
  const expiresAt = new Date("2026-12-03T12:30:00.000Z")

  it("round-trips an unexpired token", () => {
    const token = createCheckoutToken(
      { intentId: "intent-1", cartId: "cart-1", expiresAt },
      secret
    )

    expect(
      verifyCheckoutToken(token, secret, new Date("2026-12-03T12:00:00.000Z"))
    ).toEqual({
      ok: true,
      intentId: "intent-1",
      cartId: "cart-1",
      expiresAt,
      nonce: token.split(".")[3],
    })
  })

  it("rejects an expired or modified token", () => {
    const token = createCheckoutToken(
      { intentId: "intent-1", cartId: "cart-1", expiresAt },
      secret
    )

    expect(
      verifyCheckoutToken(token, secret, new Date("2026-12-03T12:31:00.000Z"))
    ).toEqual({ ok: false, reason: "expired" })
    expect(
      verifyCheckoutToken(
        token.replace("cart-1", "cart-2"),
        secret,
        new Date("2026-12-03T12:00:00.000Z")
      )
    ).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("can verify a completed checkout after its payment window expires", () => {
    const token = createCheckoutToken(
      { intentId: "intent-1", cartId: "cart-1", expiresAt },
      secret,
      "fixed-nonce"
    )

    expect(
      verifyCheckoutToken(
        token,
        secret,
        new Date("2026-12-03T12:31:00.000Z"),
        true
      )
    ).toEqual({
      ok: true,
      intentId: "intent-1",
      cartId: "cart-1",
      expiresAt,
      nonce: "fixed-nonce",
    })
  })
})
