import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { WHATSAPP_MODULE } from "../modules/whatsapp"
import {
  LoggingWhatsAppProvider,
  type WhatsAppProvider,
} from "../modules/whatsapp/provider"
import type WhatsAppModuleService from "../modules/whatsapp/service"

export default async function dispatchWhatsAppOutboxJob(
  container: MedusaContainer
) {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const provider = resolveProvider(container)
  const events = (await whatsapp.claimOutboxEvents(
    20
  )) as unknown as Array<{
    id: string
    topic: string
    payload: Record<string, unknown>
    attempts: number
    claim_owner: string
  }>

  for (const event of events) {
    const payload = event.payload
    if (event.topic === "ops.payment_alert") {
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.error(
        `PAYMENT ALERT ${JSON.stringify({
          event_id: event.id,
          ...payload,
        })}`
      )
      await whatsapp.markOutboxSent({
        eventId: event.id,
        ownerToken: event.claim_owner,
      })
      continue
    }
    if (
      event.topic !== "whatsapp.checkout_link.ready" &&
      event.topic !== "whatsapp.order_confirmation"
    ) {
      await whatsapp.markOutboxSent({
        eventId: event.id,
        ownerToken: event.claim_owner,
      })
      continue
    }

    try {
      await provider.sendTemplate({
        to: String(payload.customer_key ?? "unknown"),
        template:
          event.topic === "whatsapp.checkout_link.ready"
            ? "checkout_link_ready"
            : "order_confirmation",
        language: "en",
        variables:
          event.topic === "whatsapp.checkout_link.ready"
            ? {
                checkout_url: String(payload.checkout_url ?? ""),
                expires_at: String(payload.expires_at ?? ""),
                amount: String(payload.amount ?? ""),
                currency_code: String(payload.currency_code ?? ""),
              }
            : {
                order_id: String(payload.order_id ?? ""),
              },
      })
      await whatsapp.markOutboxSent({
        eventId: event.id,
        ownerToken: event.claim_owner,
      })
    } catch (error) {
      await whatsapp.markOutboxRetry({
        eventId: event.id,
        ownerToken: event.claim_owner,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
}

function resolveProvider(container: MedusaContainer): WhatsAppProvider {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info("WhatsApp outbox is running in simulation mode.")
  return new LoggingWhatsAppProvider()
}

export const config = {
  name: "dispatch-whatsapp-outbox",
  schedule: "*/5 * * * * *",
}
