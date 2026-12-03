import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import { randomUUID } from "node:crypto"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils"
import { WhatsAppConversationCart } from "./models/conversation-cart"
import { WhatsAppInboxEvent } from "./models/inbox-event"
import { WhatsAppOrderIntent } from "./models/order-intent"
import { WhatsAppOutboxEvent } from "./models/outbox-event"
import { WhatsAppPaymentIntentMapping } from "./models/payment-intent-mapping"
import { WhatsAppProductRetailerMapping } from "./models/product-retailer-mapping"
import { WhatsAppStripeEvent } from "./models/stripe-event"
import { makeIntentKey, type MetaOrderMessage } from "./domain"

type DbContext = Context<EntityManager>

type InboundInput = {
  instanceId: string
  wabaId: string
  messageId: string
  eventType: "order" | "message" | "status" | "unknown"
  payload: Record<string, unknown>
}

type IntentInput = {
  inboxEventId: string
  message: MetaOrderMessage
  currencyCode: string
  metaTotal: number
  expiresAt: Date
}

type OutboxInput = {
  eventKey: string
  topic: string
  payload: Record<string, unknown>
  availableAt?: Date
}

const INBOX_LEASE_MS = 2 * 60 * 1000
const INBOX_MAX_ATTEMPTS = 5
const OUTBOX_LEASE_MS = 90 * 1000
const CHECKOUT_NONCE_RETRY_MS = 60 * 1000

class WhatsAppModuleService extends MedusaService({
  InboxEvent: WhatsAppInboxEvent,
  OrderIntent: WhatsAppOrderIntent,
  ConversationCart: WhatsAppConversationCart,
  ProductRetailerMapping: WhatsAppProductRetailerMapping,
  OutboxEvent: WhatsAppOutboxEvent,
  PaymentIntentMapping: WhatsAppPaymentIntentMapping,
  StripeEvent: WhatsAppStripeEvent,
}) {
  @InjectManager()
  async recordInbound(
    input: InboundInput,
    @MedusaContext() sharedContext?: DbContext
  ) {
    const existing = await this.listInboxEvents(
      {
        instance_id: input.instanceId,
        waba_id: input.wabaId,
        message_id: input.messageId,
      },
      { take: 1 },
      sharedContext
    )

    if (existing[0]) {
      return { event: existing[0], duplicate: true }
    }

    try {
      const event = await this.insertInboundAndOutbox_(input, sharedContext)
      return { event, duplicate: false }
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error
      }

      const [event] = await this.listInboxEvents(
        {
          instance_id: input.instanceId,
          waba_id: input.wabaId,
          message_id: input.messageId,
        },
        { take: 1 }
      )

      if (!event) {
        throw error
      }
      return { event, duplicate: true }
    }
  }

  @InjectTransactionManager()
  protected async insertInboundAndOutbox_(
    input: InboundInput,
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [event] = await this.createInboxEvents(
      [
        {
          instance_id: input.instanceId,
          waba_id: input.wabaId,
          message_id: input.messageId,
          event_type: input.eventType,
          payload: input.payload,
          processing_status: "pending",
        },
      ],
      sharedContext
    )

    await this.createOutboxEvents(
      [
        {
          event_key: `inbound:${event.id}`,
          topic: "whatsapp.message.received",
          payload: {
            inbox_event_id: event.id,
            event_type: input.eventType,
          },
          status: "pending",
          available_at: new Date(),
        },
      ],
      sharedContext
    )

    return event
  }

  @InjectManager()
  async createOrderIntent(
    input: IntentInput,
    @MedusaContext() sharedContext?: DbContext
  ) {
    const intentKey = makeIntentKey(
      input.message.instanceId,
      input.message.wabaId,
      input.message.messageId
    )
    const existing = await this.listOrderIntents(
      { intent_key: intentKey },
      { take: 1 },
      sharedContext
    )
    if (existing[0]) {
      return { intent: existing[0], duplicate: true }
    }

    try {
      const intent = await this.insertOrderIntent_(intentKey, input, sharedContext)
      return { intent, duplicate: false }
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error
      }
      const [intent] = await this.listOrderIntents(
        { intent_key: intentKey },
        { take: 1 }
      )
      if (!intent) {
        throw error
      }
      return { intent, duplicate: true }
    }
  }

  @InjectTransactionManager()
  protected async insertOrderIntent_(
    intentKey: string,
    input: IntentInput,
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [intent] = await this.createOrderIntents(
      [
        {
          intent_key: intentKey,
          inbox_event_id: input.inboxEventId,
          instance_id: input.message.instanceId,
          waba_id: input.message.wabaId,
          message_id: input.message.messageId,
          customer_key: input.message.customerKey,
          catalog_id: input.message.catalogId,
          items: input.message.items as unknown as Record<string, unknown>[],
          meta_total: input.metaTotal,
          currency_code: input.currencyCode,
          reservation_ids: [],
          expires_at: input.expiresAt,
          status: "pending",
        },
      ],
      sharedContext
    )

    await this.createOutboxEvents(
      [
        {
          event_key: `order-intent:${intent.id}`,
          topic: "whatsapp.order_intent.created",
          payload: { order_intent_id: intent.id },
          status: "pending",
          available_at: new Date(),
        },
      ],
      sharedContext
    )

    return intent
  }

  @InjectManager()
  async markOrderIntentReady(
    input: {
      intentId: string
      cartId: string
      cartTotal: number
      reservationIds: string[]
      checkoutUrl: string
      checkoutNonceHash: string
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const updated = await this.updateOrderIntents(
      {
        selector: { id: input.intentId, status: "pending" },
        data: {
          cart_id: input.cartId,
          recalculated_total: input.cartTotal,
          reservation_ids: input.reservationIds,
          checkout_url: input.checkoutUrl,
          checkout_nonce_hash: input.checkoutNonceHash,
          status: "ready",
        },
      },
      sharedContext
    )
    if (!updated.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Order intent ${input.intentId} is no longer pending and cannot become ready.`
      )
    }
    return updated
  }

  @InjectManager()
  async markOrderIntentFailed(
    input: { intentId: string; code: string; message: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: { id: input.intentId, status: "pending" },
        data: {
          status: "failed",
          failure_code: input.code,
          failure_message: input.message,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async recordOrderIntentProgress(
    input: {
      intentId: string
      cartId: string | null
      reservationIds: string[]
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: { id: input.intentId, status: "pending" },
        data: {
          cart_id: input.cartId,
          reservation_ids: input.reservationIds,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async clearOrderIntentResources(
    intentId: string,
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: { id: intentId, status: ["pending", "ready", "failed"] },
        data: {
          cart_id: null,
          reservation_ids: [],
        },
      },
      sharedContext
    )
  }

  @InjectTransactionManager()
  async recordPaymentSession(
    input: {
      intentId: string
      paymentSessionId: string
      stripePaymentIntentId?: string
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [current] = await this.listOrderIntents(
      { id: input.intentId },
      { take: 1 },
      sharedContext
    )
    const updated = await this.updateOrderIntents(
      {
        selector: { id: input.intentId, status: "ready" },
        data: {
          payment_session_id: input.paymentSessionId,
          stripe_payment_intent_id: input.stripePaymentIntentId,
          payment_intent_status: "requires_confirmation",
          payment_last_error: null,
        },
      },
      sharedContext
    )
    if (updated.length && input.stripePaymentIntentId) {
      await this.createPaymentIntentMappingIfMissing(
        {
          paymentIntentId: input.stripePaymentIntentId,
          intentId: input.intentId,
          sessionId: input.paymentSessionId,
          cartId: current?.cart_id,
          instanceId: current?.instance_id,
        },
        sharedContext
      )
    }
    return updated
  }

  @InjectManager()
  async markOrderIntentCompleted(
    input: {
      intentId: string
      orderId: string
      latePaymentAction?: string
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: {
          id: input.intentId,
          status: ["ready", "expired", "failed", "manual_review"],
        },
        data: {
          status: "completed",
          completed_order_id: input.orderId,
          payment_intent_status: "succeeded",
          late_payment_action:
            input.latePaymentAction ?? undefined,
          payment_last_error: null,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async findIntentByPaymentIntent(
    paymentIntentId: string,
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [current] = await this.listOrderIntents(
      { stripe_payment_intent_id: paymentIntentId },
      { take: 1 },
      sharedContext
    )
    if (current) {
      return current
    }
    const [mapping] = await this.listPaymentIntentMappings(
      { payment_intent_id: paymentIntentId },
      { take: 1 },
      sharedContext
    )
    if (!mapping) {
      return undefined
    }
    const [mapped] = await this.listOrderIntents(
      { id: mapping.intent_id },
      { take: 1 },
      sharedContext
    )
    return mapped
  }

  @InjectManager()
  async createPaymentIntentMappingIfMissing(
    input: {
      paymentIntentId: string
      intentId: string
      sessionId?: string | null
      cartId?: string | null
      instanceId?: string | null
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [existing] = await this.listPaymentIntentMappings(
      { payment_intent_id: input.paymentIntentId },
      { take: 1 },
      sharedContext
    )
    if (existing) {
      return existing
    }
    try {
      const [mapping] = await this.createPaymentIntentMappings(
        [
          {
            payment_intent_id: input.paymentIntentId,
            intent_id: input.intentId,
            session_id: input.sessionId,
            cart_id: input.cartId,
            instance_id: input.instanceId,
          },
        ],
        sharedContext
      )
      return mapping
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error
      }
      const [mapping] = await this.listPaymentIntentMappings(
        { payment_intent_id: input.paymentIntentId },
        { take: 1 }
      )
      if (!mapping) {
        throw error
      }
      return mapping
    }
  }

  @InjectManager()
  async findPaymentIntentMapping(
    paymentIntentId: string,
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [mapping] = await this.listPaymentIntentMappings(
      { payment_intent_id: paymentIntentId },
      { take: 1 },
      sharedContext
    )
    return mapping
  }

  @InjectManager()
  async markOrderIntentExpired(
    input: { intentId: string; reason?: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: { id: input.intentId, status: ["pending", "ready"] },
        data: {
          status: "expired",
          expiry_blocked_reason: input.reason ?? null,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async recordPaymentIntentState(
    input: {
      intentId: string
      status: string
      amount?: number
      currency?: string
      latePaymentAction?: string
      refundId?: string
      refundedAt?: Date
      expiryBlockedReason?: string | null
      error?: string | null
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: {
          id: input.intentId,
          status: [
            "pending",
            "ready",
            "failed",
            "expired",
            "manual_review",
          ],
        },
        data: {
          payment_intent_status: input.status,
          payment_intent_amount: input.amount,
          payment_intent_currency: input.currency,
          late_payment_action: input.latePaymentAction,
          refund_id: input.refundId,
          refunded_at: input.refundedAt,
          expiry_blocked_reason: input.expiryBlockedReason,
          payment_last_error: input.error,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async resetPaymentSessionForRetry(
    input: { intentId: string; paymentIntentId: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: {
          id: input.intentId,
          status: "ready",
          stripe_payment_intent_id: input.paymentIntentId,
        },
        data: {
          checkout_nonce_consumed_at: null,
          payment_session_id: null,
          stripe_payment_intent_id: null,
          payment_intent_status: "canceled",
          payment_last_error: null,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async markPaymentMismatch(
    input: { intentId: string; message: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: {
          id: input.intentId,
          status: [
            "pending",
            "ready",
            "failed",
            "expired",
            "manual_review",
          ],
        },
        data: {
          status: "manual_review",
          payment_intent_status: "mismatch",
          failure_code: "payment_mismatch",
          failure_message: input.message,
          payment_last_error: input.message,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async markOrderIntentManualReview(
    input: { intentId: string; code: string; message: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: {
          id: input.intentId,
          status: [
            "pending",
            "ready",
            "failed",
            "expired",
            "manual_review",
          ],
        },
        data: {
          status: "manual_review",
          failure_code: input.code,
          failure_message: input.message,
          payment_last_error: input.message,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async claimCheckoutNonce(
    input: {
      intentId: string
      nonceHash: string
      now?: Date
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    if (!sharedContext?.manager) {
      return false
    }

    const now = input.now ?? new Date()
    const staleClaim = new Date(now.getTime() - CHECKOUT_NONCE_RETRY_MS)
    const rows = await sharedContext.manager.execute(
      `update "whatsapp_order_intent"
       set "checkout_nonce_consumed_at" = ?,
           "updated_at" = now()
       where "id" = ?
         and "status" = 'ready'
         and "checkout_nonce_hash" = ?
         and (
           "checkout_nonce_consumed_at" is null
           or (
             "checkout_nonce_consumed_at" <= ?
             and "payment_session_id" is null
           )
         )
         and "expires_at" > ?
         and "deleted_at" is null
       returning "id"`,
      [now, input.intentId, input.nonceHash, staleClaim, now]
    )
    return rows.length > 0
  }

  @InjectManager()
  async releaseCheckoutNonce(
    input: { intentId: string; nonceHash: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    if (!sharedContext?.manager) {
      return
    }

    // A failed provider call must not burn the one-time checkout token. The
    // release is conditional on no session being stored so a concurrent success
    // can never be reopened for a second PaymentIntent.
    await sharedContext.manager.execute(
      `update "whatsapp_order_intent"
       set "checkout_nonce_consumed_at" = null,
           "updated_at" = now()
       where "id" = ?
         and "checkout_nonce_hash" = ?
         and "payment_session_id" is null
         and "deleted_at" is null`,
      [input.intentId, input.nonceHash]
    )
  }

  @InjectManager()
  async markInboxProcessed(
    input: {
      eventId: string
      ownerToken: string
      status: "processed" | "failed" | "ignored"
      error?: string
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateInboxEvents(
      {
        selector: {
          id: input.eventId,
          processing_status: "processing",
          claim_owner: input.ownerToken,
        },
        data: {
          processing_status: input.status,
          processed_at: new Date(),
          lease_until: null,
          claim_owner: null,
          last_error: input.error,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async claimInboxEvent(
    eventId: string,
    @MedusaContext() sharedContext?: DbContext
  ) {
    if (!sharedContext?.manager) {
      return null
    }

    await sharedContext.manager.execute(
      `update "whatsapp_inbox_event"
       set "processing_status" = 'dead',
           "lease_until" = null,
           "claim_owner" = null,
           "last_error" = coalesce("last_error", 'Lease expired after final attempt.'),
           "updated_at" = now()
       where "deleted_at" is null
         and "processing_status" = 'processing'
         and "lease_until" <= now()
         and "attempts" >= ?`,
      [INBOX_MAX_ATTEMPTS]
    )

    const ownerToken = randomUUID()
    // Claiming is one conditional UPDATE, so both the HTTP fast-path processor
    // and the retry worker are serialized. An expired lease is reclaimable when
    // a process crashes after claim but before it records the terminal state.
    const claimed = await sharedContext.manager.execute(
      `update "whatsapp_inbox_event"
       set "processing_status" = 'processing',
           "attempts" = "attempts" + 1,
           "lease_until" = now() + (? * interval '1 millisecond'),
           "claim_owner" = ?,
           "updated_at" = now()
       where "id" = ?
         and "attempts" < ?
         and (
           "processing_status" = 'pending'
           or (
             "processing_status" = 'processing'
             and ("lease_until" is null or "lease_until" <= now())
           )
         )
         and "deleted_at" is null
       returning "id"`,
      [INBOX_LEASE_MS, ownerToken, eventId, INBOX_MAX_ATTEMPTS]
    )

    return claimed.length > 0 ? ownerToken : null
  }

  @InjectManager()
  async ownsInboxLease(
    input: { eventId: string; ownerToken: string; now?: Date },
    @MedusaContext() sharedContext?: DbContext
  ) {
    if (!sharedContext?.manager) {
      return false
    }
    const rows = await sharedContext.manager.execute(
      `select "id"
       from "whatsapp_inbox_event"
       where "id" = ?
         and "processing_status" = 'processing'
         and "claim_owner" = ?
         and "lease_until" > ?
         and "deleted_at" is null`,
      [input.eventId, input.ownerToken, input.now ?? new Date()]
    )
    return rows.length > 0
  }

  @InjectManager()
  async getRetailerMapping(
    input: {
      instanceId: string
      catalogId?: string
      productRetailerId: string
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const exactMatches = await this.listProductRetailerMappings(
      {
        instance_id: input.instanceId,
        product_retailer_id: input.productRetailerId,
        catalog_id: input.catalogId ?? null,
        active: true,
      },
      { take: 1 },
      sharedContext
    )
    if (exactMatches[0]) {
      return exactMatches[0]
    }

    // A retailer ID can be shared by every catalog when the platform keeps one
    // catalog per WABA hierarchy, so fall back to the instance-level mapping.
    const [fallback] = await this.listProductRetailerMappings(
      {
        instance_id: input.instanceId,
        product_retailer_id: input.productRetailerId,
        catalog_id: null,
        active: true,
      },
      { take: 1 },
      sharedContext
    )
    return fallback
  }

  @InjectManager()
  async createRetailerMappingIfMissing(
    input: {
      instanceId: string
      catalogId?: string
      productRetailerId: string
      variantId: string
      sku: string
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const mappingKey = [
      input.instanceId,
      input.catalogId ?? "*",
      input.productRetailerId,
    ].join(":")
    const [existing] = await this.listProductRetailerMappings(
      { mapping_key: mappingKey },
      { take: 1 },
      sharedContext
    )
    if (existing) {
      return existing
    }

    const [mapping] = await this.createProductRetailerMappings(
      [
        {
          mapping_key: mappingKey,
          instance_id: input.instanceId,
          catalog_id: input.catalogId,
          product_retailer_id: input.productRetailerId,
          variant_id: input.variantId,
          sku: input.sku,
          active: true,
        },
      ],
      sharedContext
    )
    return mapping
  }

  @InjectManager()
  async enqueueOutbox(
    input: OutboxInput,
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [existing] = await this.listOutboxEvents(
      { event_key: input.eventKey },
      { take: 1 },
      sharedContext
    )
    if (existing) {
      return { event: existing, duplicate: true }
    }

    try {
      const [event] = await this.createOutboxEvents(
        [
          {
            event_key: input.eventKey,
            topic: input.topic,
            payload: input.payload,
            status: "pending",
            available_at: input.availableAt ?? new Date(),
          },
        ],
        sharedContext
      )
      return { event, duplicate: false }
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error
      }
      const [event] = await this.listOutboxEvents(
        { event_key: input.eventKey },
        { take: 1 }
      )
      if (!event) {
        throw error
      }
      return { event, duplicate: true }
    }
  }

  @InjectManager()
  async recordStripeEvent(
    input: {
      eventId: string
      eventType: string
      intentId?: string
      payload: Record<string, unknown>
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const [existing] = await this.listStripeEvents(
      { stripe_event_id: input.eventId },
      { take: 1 },
      sharedContext
    )
    if (existing) {
      if (!existing.intent_id && input.intentId) {
        const [linked] = await this.updateStripeEvents(
          {
            selector: { id: existing.id },
            data: { intent_id: input.intentId },
          },
          sharedContext
        )
        return { event: linked, duplicate: true }
      }
      return { event: existing, duplicate: true }
    }

    try {
      const [event] = await this.createStripeEvents(
        [
          {
            stripe_event_id: input.eventId,
            event_type: input.eventType,
            intent_id: input.intentId,
            payload: input.payload,
            status: "received",
            available_at: new Date(),
          },
        ],
        sharedContext
      )
      return { event, duplicate: false }
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error
      }
      const [event] = await this.listStripeEvents(
        { stripe_event_id: input.eventId },
        { take: 1 }
      )
      if (!event) {
        throw error
      }
      return { event, duplicate: true }
    }
  }

  @InjectManager()
  async pendingInboxEvents(
    limit = 20,
    @MedusaContext() sharedContext?: DbContext
  ) {
    if (!sharedContext?.manager) {
      return []
    }

    // Live processing rows are excluded; only pending work and leases whose
    // owner died are returned, so a concurrency burst cannot starve the queue.
    const rows = await sharedContext.manager.execute(
      `select "id"
       from "whatsapp_inbox_event"
       where "deleted_at" is null
         and (
           "processing_status" = 'pending'
           or (
             "processing_status" = 'processing'
             and ("lease_until" is null or "lease_until" <= now())
           )
         )
       order by "created_at" asc
       limit ?`,
      [limit]
    )
    if (!rows.length) {
      return []
    }

    const events = await this.listInboxEvents(
      { id: rows.map((row: { id: string }) => row.id) },
      undefined,
      sharedContext
    )
    const byId = new Map(events.map((event) => [event.id, event]))
    return rows
      .map((row: { id: string }) => byId.get(row.id))
      .filter((event): event is NonNullable<typeof event> => Boolean(event))
  }

  @InjectManager()
  async claimOutboxEvents(
    limit = 20,
    now = new Date(),
    @MedusaContext() sharedContext?: DbContext
  ) {
    if (!sharedContext?.manager) {
      return []
    }

    // A worker can die after exhausting its final attempt but before writing
    // the terminal state. Reaping that abandoned lease prevents a permanent
    // processing row that no future claim is allowed to select.
    await sharedContext.manager.execute(
      `update "whatsapp_outbox_event"
       set "status" = 'dead',
           "lease_until" = null,
           "claim_owner" = null,
           "last_error" = coalesce("last_error", 'Lease expired after final attempt.'),
           "updated_at" = now()
       where "deleted_at" is null
         and "status" = 'processing'
         and "lease_until" <= ?
         and "attempts" >= 5`,
      [now]
    )

    const ownerToken = randomUUID()
    const rows = await sharedContext.manager.execute(
      `with candidates as (
         select "id"
         from "whatsapp_outbox_event"
         where "deleted_at" is null
           and "attempts" < 5
           and "available_at" <= ?
           and (
             "status" in ('pending', 'failed')
             or ("status" = 'processing' and "lease_until" <= ?)
           )
         order by "available_at" asc
         limit ?
         for update skip locked
       )
       update "whatsapp_outbox_event" event
       set "status" = 'processing',
           "attempts" = event."attempts" + 1,
           "lease_until" = ?,
           "claim_owner" = ?,
           "updated_at" = now()
       from candidates
       where event."id" = candidates."id"
       returning event."id", event."topic", event."payload", event."attempts",
                 event."claim_owner"`,
      [
        now,
        now,
        limit,
        new Date(now.getTime() + OUTBOX_LEASE_MS),
        ownerToken,
      ]
    )
    return rows
  }

  @InjectManager()
  async markOutboxSent(
    input: { eventId: string; ownerToken: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOutboxEvents(
      {
        selector: {
          id: input.eventId,
          status: "processing",
          claim_owner: input.ownerToken,
        },
        data: {
          status: "sent",
          sent_at: new Date(),
          lease_until: null,
          claim_owner: null,
          last_error: null,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async cancelPendingOutbox(
    input: { eventKey: string; reason: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOutboxEvents(
      {
        selector: {
          event_key: input.eventKey,
          status: ["pending", "failed"],
        },
        data: {
          status: "dead",
          last_error: input.reason,
          lease_until: null,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async markOutboxRetry(
    input: {
      eventId: string
      ownerToken: string
      error: string
      maxAttempts?: number
      now?: Date
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const maxAttempts = input.maxAttempts ?? 5
    const now = input.now ?? new Date()
    const [event] = await this.listOutboxEvents(
      { id: input.eventId },
      { take: 1 },
      sharedContext
    )
    if (!event) {
      return
    }

    const exhausted = event.attempts >= maxAttempts
    const backoffMs = Math.min(15 * 60 * 1000, 5000 * 2 ** (event.attempts - 1))
    return this.updateOutboxEvents(
      {
        selector: {
          id: event.id,
          status: "processing",
          claim_owner: input.ownerToken,
        },
        data: {
          status: exhausted ? "dead" : "failed",
          available_at: new Date(now.getTime() + backoffMs),
          lease_until: null,
          claim_owner: null,
          last_error: input.error,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async claimStripeEvents(
    limit = 20,
    now = new Date(),
    @MedusaContext() sharedContext?: DbContext
  ) {
    if (!sharedContext?.manager) {
      return []
    }
    await sharedContext.manager.execute(
      `update "whatsapp_stripe_event"
       set "status" = 'dead',
           "lease_until" = null,
           "claim_owner" = null,
           "last_error" = coalesce("last_error", 'Lease expired after final attempt.'),
           "updated_at" = now()
       where "deleted_at" is null
         and "status" = 'processing'
         and "lease_until" <= ?
         and "attempts" >= 8`,
      [now]
    )
    const ownerToken = randomUUID()
    return sharedContext.manager.execute(
      `with candidates as (
         select "id"
         from "whatsapp_stripe_event"
         where "deleted_at" is null
           and "attempts" < 8
           and "available_at" <= ?
           and (
             "status" in ('received', 'failed')
             or ("status" = 'processing' and "lease_until" <= ?)
           )
         order by "available_at" asc
         limit ?
         for update skip locked
       )
       update "whatsapp_stripe_event" event
       set "status" = 'processing',
           "attempts" = event."attempts" + 1,
           "lease_until" = ?,
           "claim_owner" = ?,
           "updated_at" = now()
       from candidates
       where event."id" = candidates."id"
       returning event."id", event."stripe_event_id", event."event_type",
                 event."intent_id", event."attempts", event."claim_owner",
                 event."payload"`,
      [
        now,
        now,
        limit,
        new Date(now.getTime() + OUTBOX_LEASE_MS),
        ownerToken,
      ]
    )
  }

  @InjectManager()
  async linkStripeEventIntent(
    input: { eventId: string; intentId: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateStripeEvents(
      {
        selector: { id: input.eventId },
        data: { intent_id: input.intentId },
      },
      sharedContext
    )
  }

  @InjectManager()
  async markStripeEventProcessed(
    input: { eventId: string; ownerToken: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateStripeEvents(
      {
        selector: {
          id: input.eventId,
          status: "processing",
          claim_owner: input.ownerToken,
        },
        data: {
          status: "processed",
          processed_at: new Date(),
          lease_until: null,
          claim_owner: null,
          last_error: null,
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async markStripeEventRetry(
    input: {
      eventId: string
      ownerToken: string
      error: string
      ignored?: boolean
      maxAttempts?: number
      now?: Date
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    const maxAttempts = input.maxAttempts ?? 8
    const now = input.now ?? new Date()
    const [event] = await this.listStripeEvents(
      { id: input.eventId },
      { take: 1 },
      sharedContext
    )
    if (!event) {
      return
    }
    const exhausted = !input.ignored && event.attempts >= maxAttempts
    const backoffMs = Math.min(15 * 60 * 1000, 5000 * 2 ** (event.attempts - 1))
    return this.updateStripeEvents(
      {
        selector: {
          id: event.id,
          status: "processing",
          claim_owner: input.ownerToken,
        },
        data: {
          status: input.ignored ? "ignored" : exhausted ? "dead" : "failed",
          available_at: new Date(now.getTime() + backoffMs),
          lease_until: null,
          claim_owner: null,
          last_error: input.error,
          processed_at: input.ignored ? now : null,
        },
      },
      sharedContext
    )
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false
  }
  const candidate = error as {
    code?: string
    message?: string
    cause?: { code?: string; message?: string }
  }
  return (
    candidate.code === "23505" ||
    candidate.cause?.code === "23505" ||
    /already exists\.$/i.test(candidate.message ?? "") ||
    /already exists\.$/i.test(candidate.cause?.message ?? "")
  )
}

export default WhatsAppModuleService
