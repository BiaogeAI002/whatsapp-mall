import { model } from "@medusajs/framework/utils"

export const WhatsAppOrderIntent = model
  .define("whatsapp_order_intent", {
    id: model.id().primaryKey(),
    intent_key: model.text().unique(),
    inbox_event_id: model.text(),
    instance_id: model.text(),
    waba_id: model.text(),
    message_id: model.text(),
    customer_key: model.text(),
    catalog_id: model.text().nullable(),
    items: model.json<Record<string, unknown>[]>(),
    meta_total: model.number(),
    currency_code: model.text(),
    recalculated_total: model.number().nullable(),
    cart_id: model.text().nullable(),
    reservation_ids: model.json<string[]>(),
    checkout_url: model.text().nullable(),
    checkout_nonce_hash: model.text().nullable(),
    checkout_nonce_consumed_at: model.dateTime().nullable(),
    payment_session_id: model.text().nullable(),
    stripe_payment_intent_id: model.text().nullable(),
    payment_intent_status: model.text().nullable(),
    payment_intent_amount: model.number().nullable(),
    payment_intent_currency: model.text().nullable(),
    late_payment_action: model.text().nullable(),
    refund_id: model.text().nullable(),
    refunded_at: model.dateTime().nullable(),
    expiry_blocked_reason: model.text().nullable(),
    payment_last_error: model.text().nullable(),
    completed_order_id: model.text().nullable(),
    expires_at: model.dateTime(),
    status: model
      .enum([
        "pending",
        "ready",
        "failed",
        "expired",
        "completed",
        "manual_review",
      ])
      .default("pending"),
    failure_code: model.text().nullable(),
    failure_message: model.text().nullable(),
  })
  .indexes([
    {
      on: ["status", "expires_at"],
    },
    {
      on: ["cart_id"],
    },
    {
      on: ["stripe_payment_intent_id"],
      unique: true,
      where: { stripe_payment_intent_id: { $ne: null } },
    },
  ])

export default WhatsAppOrderIntent
