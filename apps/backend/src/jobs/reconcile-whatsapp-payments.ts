import type {
  ILockingModule,
  MedusaContainer,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { WHATSAPP_MODULE } from "../modules/whatsapp"
import type WhatsAppModuleService from "../modules/whatsapp/service"

type ClaimedStripeEvent = {
  id: string
  stripe_event_id: string
  event_type: string
  intent_id: string | null
  attempts: number
  payload: Record<string, unknown>
}

export default async function reconcileWhatsAppPaymentsJob(
  container: MedusaContainer
) {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const locking = container.resolve<ILockingModule>(Modules.LOCKING)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const events = (await whatsapp.claimStripeEvents(
    20
  )) as unknown as ClaimedStripeEvent[]

  for (const event of events) {
    if (event.event_type !== "payment_intent.succeeded") {
      await whatsapp.markStripeEventRetry({
        eventId: event.id,
        error: "Non-success Stripe event recorded without cart completion.",
        ignored: true,
      })
      continue
    }

    try {
      const paymentIntentId = getPaymentIntentId(event.payload)
      let intent = event.intent_id
        ? (
            await whatsapp.listOrderIntents(
              { id: event.intent_id },
              { take: 1 }
            )
          )[0]
        : undefined
      if (!intent && paymentIntentId) {
        // The provider webhook can arrive milliseconds before we persist its
        // PaymentIntent ID. Resolve the link on every retry instead of losing it.
        intent = await whatsapp.findIntentByPaymentIntent(paymentIntentId)
      }

      if (!intent) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Stripe success event is not linked to an order intent."
        )
      }
      if (intent.status === "completed") {
        await whatsapp.markStripeEventProcessed(event.id)
        continue
      }
      if (event.intent_id !== intent.id) {
        await whatsapp.linkStripeEventIntent({
          eventId: event.id,
          intentId: intent.id,
        })
      }
      if (intent.status !== "ready" || !intent.cart_id) {
        await whatsapp.markStripeEventRetry({
          eventId: event.id,
          error: `Paid Stripe event requires manual reconciliation: order intent ${intent.id} is ${intent.status}.`,
        })
        continue
      }

      // Stripe can win the race against the browser. Completing from the
      // provider event makes payment recovery independent of an open page.
      const order = await locking.execute(
        `whatsapp-cart-complete:${intent.cart_id}`,
        async () => {
          const { result } = await completeCartWorkflow(container).run({
            input: { id: intent.cart_id! },
          })
          return result
        },
        { timeout: 15, expire: 5 * 60 }
      )
      await whatsapp.markOrderIntentCompleted({
        intentId: intent.id,
        orderId: order.id,
      })
      await whatsapp.markStripeEventProcessed(event.id)
      logger.info(
        `Completed cart ${intent.cart_id} from Stripe event ${event.stripe_event_id}.`
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await whatsapp.markStripeEventRetry({
        eventId: event.id,
        error: message,
      })
      logger.error(`Stripe reconciliation failed for ${event.id}: ${message}`)
    }
  }
}

function getPaymentIntentId(payload: Record<string, unknown>): string | undefined {
  const data = payload.data as
    | { object?: { id?: unknown } }
    | undefined
  return typeof data?.object?.id === "string" ? data.object.id : undefined
}

export const config = {
  name: "reconcile-whatsapp-payments",
  schedule: "*/5 * * * * *",
}
