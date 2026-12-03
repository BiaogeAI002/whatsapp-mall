import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
} from "@medusajs/framework/utils"
import { WhatsAppConversationCart } from "./models/conversation-cart"
import { WhatsAppInboxEvent } from "./models/inbox-event"
import { WhatsAppOrderIntent } from "./models/order-intent"
import { WhatsAppOutboxEvent } from "./models/outbox-event"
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

class WhatsAppModuleService extends MedusaService({
  InboxEvent: WhatsAppInboxEvent,
  OrderIntent: WhatsAppOrderIntent,
  ConversationCart: WhatsAppConversationCart,
  ProductRetailerMapping: WhatsAppProductRetailerMapping,
  OutboxEvent: WhatsAppOutboxEvent,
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
    },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: { id: input.intentId },
        data: {
          cart_id: input.cartId,
          recalculated_total: input.cartTotal,
          reservation_ids: input.reservationIds,
          checkout_url: input.checkoutUrl,
          status: "ready",
        },
      },
      sharedContext
    )
  }

  @InjectManager()
  async markOrderIntentFailed(
    input: { intentId: string; code: string; message: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateOrderIntents(
      {
        selector: { id: input.intentId },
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
  async markInboxProcessed(
    input: { eventId: string; status: "processed" | "failed" | "ignored"; error?: string },
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.updateInboxEvents(
      {
        selector: { id: input.eventId },
        data: {
          processing_status: input.status,
          processed_at: new Date(),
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
      return false
    }

    // Claiming is one conditional UPDATE, so the HTTP fast-path processor and
    // the scheduled retry worker cannot both create a Cart for the same inbox row.
    const claimed = await sharedContext.manager.execute(
      `update "whatsapp_inbox_event"
       set "processing_status" = 'processing',
           "attempts" = "attempts" + 1,
           "updated_at" = now()
       where "id" = ?
         and "processing_status" = 'pending'
         and "deleted_at" is null
       returning "id"`,
      [eventId]
    )

    return claimed.length > 0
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
      return { event: existing, duplicate: true }
    }

    const [event] = await this.createStripeEvents(
      [
        {
          stripe_event_id: input.eventId,
          event_type: input.eventType,
          intent_id: input.intentId,
          payload: input.payload,
          status: "received",
        },
      ],
      sharedContext
    )
    return { event, duplicate: false }
  }

  @InjectManager()
  async pendingInboxEvents(
    limit = 20,
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.listInboxEvents(
      { processing_status: "pending" },
      { take: limit, order: { created_at: "ASC" } },
      sharedContext
    )
  }

  @InjectManager()
  async pendingOutboxEvents(
    limit = 20,
    @MedusaContext() sharedContext?: DbContext
  ) {
    return this.listOutboxEvents(
      {
        status: "pending",
        available_at: { $lte: new Date() },
      },
      { take: limit, order: { created_at: "ASC" } },
      sharedContext
    )
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false
  }
  const candidate = error as { code?: string; cause?: { code?: string } }
  return candidate.code === "23505" || candidate.cause?.code === "23505"
}

export default WhatsAppModuleService
