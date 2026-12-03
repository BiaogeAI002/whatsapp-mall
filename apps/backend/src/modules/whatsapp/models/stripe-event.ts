import { model } from "@medusajs/framework/utils"

export const WhatsAppStripeEvent = model
  .define("whatsapp_stripe_event", {
    id: model.id().primaryKey(),
    stripe_event_id: model.text().unique(),
    event_type: model.text(),
    intent_id: model.text().nullable(),
    payload: model.json(),
    status: model.enum(["received", "processed", "ignored", "failed"]).default("received"),
    last_error: model.text().nullable(),
  })

export default WhatsAppStripeEvent
