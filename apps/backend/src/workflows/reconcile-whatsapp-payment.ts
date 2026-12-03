import type {
  ICartModuleService,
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
import {
  getStripeSmallestUnit,
  refundStripePaymentIntent,
  retrieveStripePaymentIntent,
  type StripePaymentIntent,
} from "../modules/whatsapp/stripe-client"

export type ReconcileIntent = {
  id: string
  cart_id: string | null
  reservation_ids: string[]
  payment_session_id: string | null
  stripe_payment_intent_id: string | null
  recalculated_total: number | null
  currency_code: string
  instance_id: string
  status: "pending" | "ready" | "failed" | "expired" | "completed"
}

export function whatsAppPaymentLockKey(intentId: string): string {
  return `whatsapp-order-intent:${intentId}`
}

export async function withWhatsAppPaymentLock<T>(
  container: MedusaContainer,
  intentId: string,
  job: () => Promise<T>
): Promise<T> {
  const locking = container.resolve<ILockingModule>(Modules.LOCKING)
  return locking.execute(whatsAppPaymentLockKey(intentId), job, {
    timeout: 15,
    expire: 5 * 60,
  })
}

export function assertPaymentIntentMatchesIntent(
  intent: ReconcileIntent,
  paymentIntent: StripePaymentIntent
): void {
  const metadata = paymentIntent.metadata ?? {}
  const expectedAmount = getStripeSmallestUnit(
    Number(intent.recalculated_total),
    intent.currency_code
  )
  const failures: string[] = []

  if (paymentIntent.status !== "succeeded") {
    failures.push(`status=${paymentIntent.status}`)
  }
  if (!intent.recalculated_total || !Number.isFinite(expectedAmount)) {
    failures.push("intent_total_missing")
  }
  if (paymentIntent.amount !== expectedAmount) {
    failures.push(
      `amount=${paymentIntent.amount}, expected=${expectedAmount}`
    )
  }
  if (
    paymentIntent.amount_received !== undefined &&
    paymentIntent.amount_received !== paymentIntent.amount
  ) {
    failures.push(
      `amount_received=${paymentIntent.amount_received}, amount=${paymentIntent.amount}`
    )
  }
  if (paymentIntent.currency.toLowerCase() !== intent.currency_code.toLowerCase()) {
    failures.push(
      `currency=${paymentIntent.currency}, expected=${intent.currency_code}`
    )
  }
  if (
    !intent.stripe_payment_intent_id ||
    paymentIntent.id !== intent.stripe_payment_intent_id
  ) {
    failures.push("payment_intent_id")
  }
  if (
    !intent.payment_session_id ||
    metadata.session_id !== intent.payment_session_id
  ) {
    failures.push("payment_session_id")
  }
  if (metadata.whatsapp_order_intent_id !== intent.id) {
    failures.push("order_intent_id")
  }
  if (metadata.whatsapp_cart_id !== intent.cart_id) {
    failures.push("cart_id")
  }
  if (metadata.whatsapp_instance_id !== intent.instance_id) {
    failures.push("instance_id")
  }

  if (failures.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Stripe PaymentIntent does not match the WhatsApp order intent: ${failures.join(", ")}.`
    )
  }
}

export async function reconcileSuccessfulPayment(
  container: MedusaContainer,
  intent: ReconcileIntent
): Promise<{
  action: "completed_late" | "completed" | "refunded"
  orderId?: string
  refundId?: string
}> {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const carts = container.resolve<ICartModuleService>(Modules.CART)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!intent.stripe_payment_intent_id) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Order intent ${intent.id} has no Stripe PaymentIntent.`
    )
  }

  const paymentIntent = await retrieveStripePaymentIntent(
    intent.stripe_payment_intent_id
  )
  assertPaymentIntentMatchesIntent(intent, paymentIntent)
  await whatsapp.recordPaymentIntentState({
    intentId: intent.id,
    status: "succeeded",
    amount: paymentIntent.amount,
    currency: paymentIntent.currency,
  })

  const existingCarts = intent.cart_id
    ? await carts.listCarts({ id: intent.cart_id }, { take: 1 })
    : []
  if (existingCarts.length) {
    try {
      const { result } = await completeCartWorkflow(container).run({
        input: { id: intent.cart_id! },
      })
      const late = intent.status !== "ready"
      await whatsapp.markOrderIntentCompleted({
        intentId: intent.id,
        orderId: result.id,
        latePaymentAction: late ? "completed_after_expiry" : undefined,
      })
      return {
        action: late ? "completed_late" : "completed",
        orderId: result.id,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await whatsapp.recordPaymentIntentState({
        intentId: intent.id,
        status: "succeeded",
        amount: paymentIntent.amount,
        currency: paymentIntent.currency,
        error: `Cart completion failed before refund: ${message}`,
      })
      logger.error(
        `Paid WhatsApp intent ${intent.id} could not be fulfilled; automatic refund follows: ${message}`
      )
    }
  }

  const refund = await refundStripePaymentIntent({
    paymentIntentId: paymentIntent.id,
    amount: paymentIntent.amount_received ?? paymentIntent.amount,
    intentId: intent.id,
  })
  await whatsapp.recordPaymentIntentState({
    intentId: intent.id,
    status: "refunded",
    amount: paymentIntent.amount,
    currency: paymentIntent.currency,
    latePaymentAction: "refunded_unfulfillable",
    refundId: refund.id,
    refundedAt: new Date(),
    error: null,
  })
  if (intent.status === "ready" || intent.status === "pending") {
    await whatsapp.markOrderIntentExpired({
      intentId: intent.id,
      reason: "paid_but_unfulfillable_refunded",
    })
  }
  await whatsapp.enqueueOutbox({
    eventKey: `payment-alert:refunded:${refund.id}`,
    topic: "ops.payment_alert",
    payload: {
      severity: "critical",
      action: "stripe_refund_created",
      order_intent_id: intent.id,
      payment_intent_id: paymentIntent.id,
      refund_id: refund.id,
      amount: refund.amount,
      currency: refund.currency,
    },
  })
  logger.error(
    `Refunded Stripe PaymentIntent ${paymentIntent.id} for unfulfillable WhatsApp intent ${intent.id}: ${refund.id}.`
  )
  return { action: "refunded", refundId: refund.id }
}
