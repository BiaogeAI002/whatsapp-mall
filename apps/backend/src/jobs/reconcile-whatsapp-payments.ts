import type {
  MedusaContainer,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { deletePaymentSessionsWorkflow } from "@medusajs/medusa/core-flows"
import { WHATSAPP_MODULE } from "../modules/whatsapp"
import type WhatsAppModuleService from "../modules/whatsapp/service"
import {
  reconcileSuccessfulPayment,
  withWhatsAppPaymentLock,
  type ReconcileIntent,
} from "../workflows/reconcile-whatsapp-payment"

type ClaimedStripeEvent = {
  id: string
  stripe_event_id: string
  event_type: string
  intent_id: string | null
  attempts: number
  claim_owner: string
  payload: Record<string, unknown>
}

export default async function reconcileWhatsAppPaymentsJob(
  container: MedusaContainer
) {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const events = (await whatsapp.claimStripeEvents(
    20
  )) as unknown as ClaimedStripeEvent[]

  for (const event of events) {
    if (
      event.event_type === "payment_intent.canceled" ||
      event.event_type === "payment_intent.payment_failed"
    ) {
      try {
        const paymentIntentId = getPaymentIntentId(event.payload)
        const intent = await resolveIntent(
          whatsapp,
          event,
          paymentIntentId
        )
        if (intent && paymentIntentId) {
          await withWhatsAppPaymentLock(container, intent.id, async () => {
            const [current] = await whatsapp.listOrderIntents(
              { id: intent.id },
              { take: 1 }
            )
            if (
              current?.status === "ready" &&
              current.stripe_payment_intent_id === paymentIntentId &&
              current.payment_session_id
            ) {
              await deletePaymentSessionsWorkflow(container).run({
                input: { ids: [current.payment_session_id] },
              })
              await whatsapp.resetPaymentSessionForRetry({
                intentId: intent.id,
                paymentIntentId,
              })
            } else {
              logger.info(
                `Ignored stale ${event.event_type} for ${paymentIntentId}; it does not own the current intent session.`
              )
            }
          })
        }
        await whatsapp.markStripeEventProcessed({
          eventId: event.id,
          ownerToken: event.claim_owner,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await whatsapp.markStripeEventRetry({
          eventId: event.id,
          ownerToken: event.claim_owner,
          error: message,
        })
        logger.error(
          `Stripe non-success event ${event.id} could not be reconciled: ${message}`
        )
      }
      continue
    }
    if (event.event_type !== "payment_intent.succeeded") {
      await whatsapp.markStripeEventRetry({
        eventId: event.id,
        ownerToken: event.claim_owner,
        error: "Non-success Stripe event recorded without cart completion.",
        ignored: true,
      })
      continue
    }

    try {
      const paymentIntentId = getPaymentIntentId(event.payload)
      const intent = await resolveIntent(whatsapp, event, paymentIntentId)

      if (!intent) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Stripe success event is not linked to an order intent."
        )
      }
      if (intent.status === "completed") {
        await whatsapp.markStripeEventProcessed({
          eventId: event.id,
          ownerToken: event.claim_owner,
        })
        continue
      }
      if (event.intent_id !== intent.id) {
        await whatsapp.linkStripeEventIntent({
          eventId: event.id,
          intentId: intent.id,
        })
      }
      const result = await withWhatsAppPaymentLock(
        container,
        intent.id,
        async () => {
          const [current] = await whatsapp.listOrderIntents(
            { id: intent.id },
            { take: 1 }
          )
          if (!current) {
            throw new MedusaError(
              MedusaError.Types.NOT_FOUND,
              `Order intent ${intent.id} was not found.`
            )
          }
          if (current.status === "completed") {
            return {
              action: "completed" as const,
              orderId: current.completed_order_id ?? undefined,
            }
          }
          return reconcileSuccessfulPayment(
            container,
            current as ReconcileIntent
          )
        }
      )
      if (result.action === "bookkeeping_pending") {
        await whatsapp.markStripeEventRetry({
          eventId: event.id,
          ownerToken: event.claim_owner,
          error:
            result.error ??
            `Order ${result.orderId} exists but intent bookkeeping is pending.`,
        })
        logger.error(
          `Order ${result.orderId} exists for intent ${intent.id}; retrying bookkeeping without refund.`
        )
        continue
      }
      await whatsapp.markStripeEventProcessed({
        eventId: event.id,
        ownerToken: event.claim_owner,
      })
      logger.info(
        `Reconciled Stripe event ${event.stripe_event_id} for intent ${intent.id}: ${result.action}.`
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes("does not match the WhatsApp order intent")) {
        const paymentIntentId = getPaymentIntentId(event.payload)
        const intent = paymentIntentId
          ? await whatsapp.findIntentByPaymentIntent(paymentIntentId)
          : undefined
        if (intent) {
          await whatsapp.markPaymentMismatch({
            intentId: intent.id,
            message,
          })
        }
        await whatsapp.enqueueOutbox({
          eventKey: `payment-alert:mismatch:${
            intent?.id ?? event.stripe_event_id
          }`,
          topic: "ops.payment_alert",
          payload: {
            severity: "critical",
            action: "payment_intent_mismatch",
            stripe_event_id: event.stripe_event_id,
            order_intent_id: intent?.id ?? null,
            payment_intent_id: paymentIntentId ?? null,
            error: message,
          },
        })
        await whatsapp.markStripeEventRetry({
          eventId: event.id,
          ownerToken: event.claim_owner,
          error: message,
          maxAttempts: 1,
        })
        logger.error(`Stripe payment mismatch rejected: ${message}`)
        continue
      }
      await whatsapp.markStripeEventRetry({
        eventId: event.id,
        ownerToken: event.claim_owner,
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

function getMetadataIntentId(payload: Record<string, unknown>): string | undefined {
  const data = payload.data as
    | { object?: { metadata?: { whatsapp_order_intent_id?: unknown } } }
    | undefined
  const intentId = data?.object?.metadata?.whatsapp_order_intent_id
  return typeof intentId === "string" ? intentId : undefined
}

async function resolveIntent(
  whatsapp: WhatsAppModuleService,
  event: ClaimedStripeEvent,
  paymentIntentId?: string
) {
  if (event.intent_id) {
    const [intent] = await whatsapp.listOrderIntents(
      { id: event.intent_id },
      { take: 1 }
    )
    if (intent) {
      return intent
    }
  }
  if (paymentIntentId) {
    const intent = await whatsapp.findIntentByPaymentIntent(paymentIntentId)
    if (intent) {
      return intent
    }
  }
  const metadataIntentId = getMetadataIntentId(event.payload)
  if (metadataIntentId) {
    const [intent] = await whatsapp.listOrderIntents(
      { id: metadataIntentId },
      { take: 1 }
    )
    return intent
  }
  return undefined
}

export const config = {
  name: "reconcile-whatsapp-payments",
  schedule: "*/5 * * * * *",
}
