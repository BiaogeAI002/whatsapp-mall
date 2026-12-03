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
import {
  cancelStripePaymentIntent,
  retrieveStripePaymentIntent,
} from "../modules/whatsapp/stripe-client"
import {
  reconcileSuccessfulPayment,
  withWhatsAppPaymentLock,
  type ReconcileIntent,
} from "./reconcile-whatsapp-payment"

const PROCESSING_GRACE_MS = 30 * 60 * 1000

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
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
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
    try {
      await withWhatsAppPaymentLock(container, intent.id, async () => {
        const [current] = await whatsapp.listOrderIntents(
          { id: intent.id },
          { take: 1 }
        )
        if (
          !current ||
          current.status === "completed" ||
          current.status === "expired"
        ) {
          return
        }
        if (
          current.status !== "failed" &&
          current.status !== "pending" &&
          current.status !== "ready"
        ) {
          return
        }
        if (
          current.status !== "failed" &&
          current.expires_at > now
        ) {
          return
        }

        if (current.stripe_payment_intent_id) {
          const paymentIntent = await retrieveStripePaymentIntent(
            current.stripe_payment_intent_id
          )
          await whatsapp.recordPaymentIntentState({
            intentId: current.id,
            status: paymentIntent.status,
            amount: paymentIntent.amount,
            currency: paymentIntent.currency,
          })

          if (paymentIntent.status === "succeeded") {
            const result = await reconcileSuccessfulPayment(
              container,
              current as ReconcileIntent
            )
            if (result.action === "completed" || result.action === "completed_late") {
              return
            }
          } else if (paymentIntent.status === "processing") {
            await whatsapp.recordPaymentIntentState({
              intentId: current.id,
              status: paymentIntent.status,
              amount: paymentIntent.amount,
              currency: paymentIntent.currency,
              expiryBlockedReason: "stripe_processing",
            })
            if (
              now.getTime() >
              current.expires_at.getTime() + PROCESSING_GRACE_MS
            ) {
              const message =
                "Stripe PaymentIntent remained processing beyond the 30-minute grace period."
              await whatsapp.markOrderIntentManualReview({
                intentId: current.id,
                code: "payment_processing_timeout",
                message,
              })
              await whatsapp.enqueueOutbox({
                eventKey: `payment-alert:processing-timeout:${current.id}`,
                topic: "ops.payment_alert",
                payload: {
                  severity: "critical",
                  action: "payment_processing_timeout",
                  order_intent_id: current.id,
                  payment_intent_id: paymentIntent.id,
                },
              })
              logger.error(`Moved intent ${current.id} to manual review after Stripe processing timeout.`)
            } else {
              logger.warn(
                `Deferred expiry for intent ${current.id}: Stripe PaymentIntent is still processing.`
              )
            }
            return
          } else if (paymentIntent.status !== "canceled") {
            const canceled = await cancelStripePaymentIntent(paymentIntent.id)
            await whatsapp.recordPaymentIntentState({
              intentId: current.id,
              status: canceled.status,
              amount: canceled.amount,
              currency: canceled.currency,
            })
          }
        }

        await cleanupIntentResources(current)
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await whatsapp.updateOrderIntents({
        selector: { id: intent.id },
        data: {
          expiry_blocked_reason: message,
          payment_last_error: message,
        },
      })
      await whatsapp.enqueueOutbox({
        eventKey: `payment-alert:expiry-blocked:${intent.id}`,
        topic: "ops.payment_alert",
        payload: {
          severity: "critical",
          action: "expiry_blocked",
          order_intent_id: intent.id,
          payment_intent_id: intent.stripe_payment_intent_id,
          error: message,
        },
      })
      logger.error(`Blocked expiry for intent ${intent.id}: ${message}`)
    }
  }

  return intents.map((intent) => intent.id)

  async function cleanupIntentResources(
    current: Awaited<ReturnType<WhatsAppModuleService["listOrderIntents"]>>[number]
  ) {
    if (current.cart_id) {
      const { data: links } = (await query.graph({
        entity: "order_cart",
        fields: ["cart_id", "order_id"],
        filters: { cart_id: current.cart_id },
      } as never)) as unknown as {
        data: Array<{ cart_id: string; order_id: string }>
      }
      const orderLink = links[0]
      if (orderLink) {
        await whatsapp.markOrderIntentCompleted({
          intentId: current.id,
          orderId: orderLink.order_id,
          latePaymentAction: "completed_before_expiry_cleanup",
        })
        logger.info(
          `Skipped expiry cleanup for intent ${current.id}: order ${orderLink.order_id} exists.`
        )
        return
      }
    }
    if (current.reservation_ids.length) {
      await deleteReservationsWorkflow(container).run({
        input: { ids: current.reservation_ids },
      })
    }
    if (current.cart_id) {
      // The cart is deleted only after any existing PaymentIntent has been
      // canceled or the captured payment has been refunded.
      await carts.deleteCarts([current.cart_id])
    }

    await whatsapp.clearOrderIntentResources(current.id)

    if (current.status !== "failed") {
      await whatsapp.markOrderIntentExpired({
        intentId: current.id,
      })
      await whatsapp.enqueueOutbox({
        eventKey: `quote-expired:${current.id}`,
        topic: "whatsapp.quote_expired",
        payload: {
          order_intent_id: current.id,
          cart_id: current.cart_id,
        },
      })
      logger.info(`Expired WhatsApp quote ${current.id}.`)
    }
  }
}
