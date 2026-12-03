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
  status:
    | "pending"
    | "ready"
    | "failed"
    | "expired"
    | "completed"
    | "manual_review"
}

type PaymentIntentMapping = {
  intent_id: string
  session_id: string | null
  cart_id: string | null
  instance_id: string | null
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
  paymentIntent: StripePaymentIntent,
  mapping?: PaymentIntentMapping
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
  const paymentIntentBelongsToIntent =
    intent.stripe_payment_intent_id === paymentIntent.id ||
    mapping?.intent_id === intent.id
  if (!paymentIntentBelongsToIntent) {
    failures.push("payment_intent_id")
  }
  const sessionMatches =
    metadata.session_id === intent.payment_session_id ||
    metadata.session_id === mapping?.session_id
  if (
    !metadata.session_id ||
    !sessionMatches
  ) {
    failures.push("payment_session_id")
  }
  if (metadata.whatsapp_order_intent_id !== intent.id) {
    failures.push("order_intent_id")
  }
  const cartMatches =
    metadata.whatsapp_cart_id === intent.cart_id ||
    metadata.whatsapp_cart_id === mapping?.cart_id
  if (!metadata.whatsapp_cart_id || !cartMatches) {
    failures.push("cart_id")
  }
  const instanceMatches =
    metadata.whatsapp_instance_id === intent.instance_id ||
    metadata.whatsapp_instance_id === mapping?.instance_id
  if (
    !metadata.whatsapp_instance_id ||
    !instanceMatches
  ) {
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
  action:
    | "completed_late"
    | "completed"
    | "refunded"
    | "bookkeeping_pending"
  orderId?: string
  refundId?: string
  error?: string
}> {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const carts = container.resolve<ICartModuleService>(Modules.CART)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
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
  const mapping = await whatsapp.findPaymentIntentMapping(paymentIntent.id)
  assertPaymentIntentMatchesIntent(intent, paymentIntent, mapping)
  const effectiveCartId = intent.cart_id ?? mapping?.cart_id ?? null
  await whatsapp.recordPaymentIntentState({
    intentId: intent.id,
    status: "succeeded",
    amount: paymentIntent.amount,
    currency: paymentIntent.currency,
  })

  const existingOrder = await findOrderForCart(query, effectiveCartId)
  if (existingOrder) {
    return recordCompletedOrder(
      whatsapp,
      intent,
      existingOrder.id
    )
  }

  const existingCarts = effectiveCartId
    ? await carts.listCarts({ id: effectiveCartId }, { take: 1 })
    : []
  if (existingCarts.length) {
    const cartId = effectiveCartId!
    try {
      const { result } = await completeCartWorkflow(container).run({
        input: { id: cartId },
      })
      const resultOrderId = getCompletedOrderId(result, cartId)
      const order = await findOrderForCart(
        query,
        cartId,
        resultOrderId
      )
      if (!order) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `completeCartWorkflow returned ${resultOrderId} but no matching order was found; retrying without refund.`
        )
      }
      return recordCompletedOrder(whatsapp, intent, order.id)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const orderAfterFailure = await findOrderForCart(query, effectiveCartId)
      if (orderAfterFailure) {
        return recordCompletedOrder(
          whatsapp,
          intent,
          orderAfterFailure.id
        )
      }
      if (!isTerminalUnfulfillableError(error)) {
        await whatsapp.recordPaymentIntentState({
          intentId: intent.id,
          status: "succeeded",
          amount: paymentIntent.amount,
          currency: paymentIntent.currency,
          error: `Retryable Cart completion failure: ${message}`,
        })
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `Cart completion is retryable; no refund was issued: ${message}`
        )
      }
    }
  }

  const finalOrder = await findOrderForCart(query, effectiveCartId)
  if (finalOrder) {
    return recordCompletedOrder(whatsapp, intent, finalOrder.id)
  }
  logger.error(
    `Confirmed no order for paid WhatsApp intent ${intent.id}; automatic refund follows.`
  )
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

async function recordCompletedOrder(
  whatsapp: WhatsAppModuleService,
  intent: ReconcileIntent,
  orderId: string
) {
  const late = intent.status !== "ready"
  try {
    await whatsapp.markOrderIntentCompleted({
      intentId: intent.id,
      orderId,
      latePaymentAction: late ? "completed_after_expiry" : undefined,
    })
    return {
      action: late ? ("completed_late" as const) : ("completed" as const),
      orderId,
    }
  } catch (error) {
    return {
      action: "bookkeeping_pending" as const,
      orderId,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

async function findOrderForCart(
  query: {
    graph: (input: {
      entity: string
      fields: string[]
      filters: Record<string, unknown>
    }) => Promise<{ data: Array<{ id: string; cart?: { id?: string } }> }>
  },
  cartId: string | null,
  orderId?: string
) {
  if (!cartId) {
    return undefined
  }
  if (!orderId) {
    const { data: links } = await query.graph({
      entity: "order_cart",
      fields: ["cart_id", "order_id"],
      filters: { cart_id: cartId },
    } as never) as unknown as {
      data: Array<{ cart_id: string; order_id: string }>
    }
    const link = links[0]
    return link
      ? { id: link.order_id, cart: { id: link.cart_id } }
      : undefined
  }
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "cart.id"],
    filters: { id: orderId },
  })
  return orders.find(
    (order) => order.id === orderId && order.cart?.id === cartId
  )
}

function getCompletedOrderId(
  result: { id?: string; order?: { id?: string } },
  cartId: string
): string {
  const orderId = result.order?.id ?? result.id
  if (!orderId || orderId === cartId) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "completeCartWorkflow did not return a distinct order ID."
    )
  }
  return orderId
}

function isTerminalUnfulfillableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false
  }
  const candidate = error as {
    code?: unknown
    cause?: { code?: unknown }
  }
  return (
    candidate.code === MedusaError.Codes.INSUFFICIENT_INVENTORY ||
    candidate.cause?.code === MedusaError.Codes.INSUFFICIENT_INVENTORY
  )
}
