import { model } from "@medusajs/framework/utils"

export const WhatsAppOutboxEvent = model
  .define("whatsapp_outbox_event", {
    id: model.id().primaryKey(),
    event_key: model.text().unique(),
    topic: model.text(),
    payload: model.json(),
    status: model
      .enum(["pending", "processing", "sent", "failed", "dead"])
      .default("pending"),
    attempts: model.number().default(0),
    claim_owner: model.text().nullable(),
    available_at: model.dateTime(),
    lease_until: model.dateTime().nullable(),
    last_error: model.text().nullable(),
    sent_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      on: ["status", "available_at"],
    },
  ])

export default WhatsAppOutboxEvent
