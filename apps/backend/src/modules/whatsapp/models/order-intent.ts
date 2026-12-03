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
    expires_at: model.dateTime(),
    status: model
      .enum(["pending", "ready", "failed", "expired", "completed"])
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
  ])

export default WhatsAppOrderIntent
