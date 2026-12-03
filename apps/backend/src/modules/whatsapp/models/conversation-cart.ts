import { model } from "@medusajs/framework/utils"

export const WhatsAppConversationCart = model
  .define("whatsapp_conversation_cart", {
    id: model.id().primaryKey(),
    cart_key: model.text().unique(),
    instance_id: model.text(),
    waba_id: model.text(),
    customer_key: model.text(),
    items: model.json(),
    state: model
      .enum(["browsing", "cart", "checkout_pending", "ordered", "expired", "waiting_human"])
      .default("browsing"),
    expires_at: model.dateTime(),
    last_order_intent_id: model.text().nullable(),
  })
  .indexes([
    {
      on: ["state", "expires_at"],
    },
  ])

export default WhatsAppConversationCart
