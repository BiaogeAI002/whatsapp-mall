import { model } from "@medusajs/framework/utils"

export const WhatsAppPaymentIntentMapping = model
  .define("whatsapp_payment_intent_mapping", {
    id: model.id().primaryKey(),
    payment_intent_id: model.text().unique(),
    intent_id: model.text(),
    session_id: model.text().nullable(),
    cart_id: model.text().nullable(),
    instance_id: model.text().nullable(),
  })
  .indexes([
    {
      on: ["intent_id"],
    },
  ])

export default WhatsAppPaymentIntentMapping
