import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deleteReservationsWorkflow } from "@medusajs/medusa/core-flows"
import { WHATSAPP_MODULE } from "../modules/whatsapp"
import type WhatsAppModuleService from "../modules/whatsapp/service"

export default async function orderPlacedWhatsAppOutbox({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "cart.id", "cart.metadata"],
    filters: { id: event.data.id },
  })
  const intentId = orders[0]?.cart?.metadata?.whatsapp_order_intent_id

  if (typeof intentId === "string") {
    const [intent] = await whatsapp.listOrderIntents(
      { id: intentId },
      { take: 1 }
    )
    if (intent?.reservation_ids.length) {
      await deleteReservationsWorkflow(container).run({
        input: { ids: intent.reservation_ids },
      })
    }
    await whatsapp.updateOrderIntents({
      selector: { id: intentId },
      data: {
        status: "completed",
        completed_order_id: event.data.id,
      },
    })
  }

  // Order placement is the durable point where Medusa has accepted payment and
  // created the order. Enqueue the customer confirmation in the same outbox
  // that owns WhatsApp delivery retries, rather than contacting Meta inline.
  await whatsapp.enqueueOutbox({
    eventKey: `order-confirmation:${event.data.id}`,
    topic: "whatsapp.order_confirmation",
    payload: {
      order_id: event.data.id,
    },
  })
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
