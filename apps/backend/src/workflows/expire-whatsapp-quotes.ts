import type {
  ICartModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  Modules,
} from "@medusajs/framework/utils"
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
  const carts = container.resolve<ICartModuleService>(Modules.CART)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const expiredIntents = await whatsapp.listOrderIntents(
    {
      status: ["pending", "ready"],
      expires_at: { $lte: now },
    },
    {
      take: 20,
      order: { expires_at: "ASC" },
    }
  )
  const failedIntents = await whatsapp.listOrderIntents(
    { status: "failed" },
    {
      take: 20,
      order: { updated_at: "ASC" },
    }
  )
  const intents = [...failedIntents, ...expiredIntents]

  for (const intent of intents) {
    if (intent.reservation_ids.length) {
      await deleteReservationsWorkflow(container).run({
        input: { ids: intent.reservation_ids },
      })
    }
    if (intent.cart_id) {
      // An expired quote must not leave a reusable Cart that can still be
      // completed after its reservation window has elapsed.
      await carts.deleteCarts([intent.cart_id])
    }

    await whatsapp.clearOrderIntentResources(intent.id)

    if (intent.status !== "failed") {
      await whatsapp.updateOrderIntents({
        selector: { id: intent.id, status: intent.status },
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
  }

  return intents.map((intent) => intent.id)
}
