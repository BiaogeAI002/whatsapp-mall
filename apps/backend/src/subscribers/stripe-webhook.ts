import type { ProviderWebhookPayload } from "@medusajs/framework/types"
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { WHATSAPP_MODULE } from "../modules/whatsapp"
import type WhatsAppModuleService from "../modules/whatsapp/service"

export default async function stripeWebhookAudit({
  event,
  container,
}: SubscriberArgs<ProviderWebhookPayload>) {
  if (event.data.provider !== "stripe_stripe") {
    return
  }

  const providerEvent = event.data.payload.data as {
    id?: string
    type?: string
    data?: { object?: { id?: string } }
  }
  if (!providerEvent.id || !providerEvent.type) {
    return
  }

  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const providerObjectId = providerEvent.data?.object?.id
  const matchingIntent = providerObjectId
    ? await whatsapp.findIntentByPaymentIntent(providerObjectId)
    : undefined
  const result = await whatsapp.recordStripeEvent({
    eventId: providerEvent.id,
    eventType: providerEvent.type,
    intentId: matchingIntent?.id,
    payload: providerEvent as Record<string, unknown>,
  })

  if (result.duplicate) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .info(`Ignored duplicate Stripe event ${providerEvent.id}.`)
  }
}

export const config: SubscriberConfig = {
  event: "payment.webhook_received",
  context: {
    subscriberId: "whatsapp-stripe-webhook-audit",
  },
}
