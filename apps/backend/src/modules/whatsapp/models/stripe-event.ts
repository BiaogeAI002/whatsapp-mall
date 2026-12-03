import { model } from "@medusajs/framework/utils"

export const WhatsAppStripeEvent = model
  .define("whatsapp_stripe_event", {
    id: model.id().primaryKey(),
    stripe_event_id: model.text().unique(),
    event_type: model.text(),
    intent_id: model.text().nullable(),
    payload: model.json(),
    status: model
      .enum(["received", "processing", "processed", "ignored", "failed", "dead"])
      .default("received"),
    attempts: model.number().default(0),
    claim_owner: model.text().nullable(),
    available_at: model.dateTime(),
    lease_until: model.dateTime().nullable(),
    last_error: model.text().nullable(),
    processed_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      on: ["status", "available_at"],
    },
  ])

export default WhatsAppStripeEvent
