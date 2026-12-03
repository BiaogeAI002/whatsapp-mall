import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deleteReservationsWorkflow } from "@medusajs/medusa/core-flows"
import { WHATSAPP_MODULE } from "../modules/whatsapp"
import type WhatsAppModuleService from "../modules/whatsapp/service"

/**
 * Releases checkout reservations whose 30-minute quote window elapsed. The
 * timestamp is a parameter so tests can advance business time without waiting.
 */
export async function expirePendingWhatsAppQuotes(
  container: MedusaContainer,
  now = new Date()
) {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const intents = await whatsapp.listOrderIntents(
    {
      status: "ready",
      expires_at: { $lte: now },
    },
    {
      take: 20,
      order: { expires_at: "ASC" },
    }
  )

  for (const intent of intents) {
    if (intent.reservation_ids.length) {
      await deleteReservationsWorkflow(container).run({
        input: { ids: intent.reservation_ids },
      })
    }

    await whatsapp.updateOrderIntents({
      selector: { id: intent.id },
      data: { status: "expired" },
    })
    await whatsapp.enqueueOutbox({
      eventKey: `quote-expired:${intent.id}`,
      topic: "whatsapp.quote_expired",
      payload: {
        order_intent_id: intent.id,
        cart_id: intent.cart_id,
      },
    })
    logger.info(`Expired WhatsApp quote ${intent.id}.`)
  }

  return intents.map((intent) => intent.id)
}
