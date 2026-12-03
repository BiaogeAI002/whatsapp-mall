import { model } from "@medusajs/framework/utils"

export const WhatsAppInboxEvent = model
  .define("whatsapp_inbox_event", {
    id: model.id().primaryKey(),
    instance_id: model.text(),
    waba_id: model.text(),
    message_id: model.text(),
    event_type: model.enum(["order", "message", "status", "unknown"]),
    payload: model.json(),
    processing_status: model
      .enum(["pending", "processing", "processed", "failed", "ignored", "dead"])
      .default("pending"),
    attempts: model.number().default(0),
    claim_owner: model.text().nullable(),
    last_error: model.text().nullable(),
    lease_until: model.dateTime().nullable(),
    processed_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      on: ["instance_id", "waba_id", "message_id"],
      unique: true,
    },
    {
      on: ["processing_status", "lease_until"],
    },
  ])

export default WhatsAppInboxEvent
