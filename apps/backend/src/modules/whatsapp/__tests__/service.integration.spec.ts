import path from "node:path"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { WHATSAPP_MODULE } from ".."
import { WhatsAppConversationCart } from "../models/conversation-cart"
import { WhatsAppInboxEvent } from "../models/inbox-event"
import { WhatsAppOrderIntent } from "../models/order-intent"
import { WhatsAppOutboxEvent } from "../models/outbox-event"
import { WhatsAppProductRetailerMapping } from "../models/product-retailer-mapping"
import { WhatsAppStripeEvent } from "../models/stripe-event"
import type WhatsAppModuleService from "../service"

jest.setTimeout(120_000)

moduleIntegrationTestRunner<WhatsAppModuleService>({
  moduleName: WHATSAPP_MODULE,
  moduleModels: [
    WhatsAppConversationCart,
    WhatsAppInboxEvent,
    WhatsAppOrderIntent,
    WhatsAppOutboxEvent,
    WhatsAppProductRetailerMapping,
    WhatsAppStripeEvent,
  ],
  resolve: path.resolve(__dirname, ".."),
  pathToMigrations: path.resolve(__dirname, "../migrations"),
  testSuite: ({ service }) => {
    const message = {
      instanceId: "instance-test",
      wabaId: "waba-test",
      phoneNumberId: "phone-test",
      messageId: "wamid.test",
      from: "customer",
      customerKey: "customer-key",
      timestamp: "1764763200",
      items: [
        {
          product_retailer_id: "retailer-test",
          quantity: 1,
          item_price: 60,
          currency: "eur",
        },
      ],
    }

    async function createIntent(messageId = message.messageId) {
      return service.createOrderIntent({
        inboxEventId: "inbox-test",
        message: { ...message, messageId },
        currencyCode: "eur",
        metaTotal: 60,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      })
    }

    it("atomically claims an inbox event and reclaims it after a dead lease", async () => {
      const [event] = await service.createInboxEvents([
        {
          instance_id: "instance-test",
          waba_id: "waba-test",
          message_id: "wamid.claim",
          event_type: "order",
          payload: {},
          processing_status: "pending",
        },
      ])

      const claims = await Promise.all([
        service.claimInboxEvent(event.id),
        service.claimInboxEvent(event.id),
      ])
      expect(claims.filter(Boolean)).toHaveLength(1)

      await service.updateInboxEvents({
        selector: { id: event.id },
        data: {
          processing_status: "processing",
          lease_until: new Date(Date.now() - 1_000),
        },
      })
      expect(
        (await service.pendingInboxEvents()).map((candidate) => candidate.id)
      ).toContain(event.id)
      expect(await service.claimInboxEvent(event.id)).toBe(true)
    })

    it("deduplicates order intents under concurrent delivery", async () => {
      const results = await Promise.all([
        createIntent(),
        createIntent(),
        createIntent(),
      ])

      expect(results.filter((result) => !result.duplicate)).toHaveLength(1)
      expect(await service.listOrderIntents({ message_id: message.messageId })).toHaveLength(1)
    })

    it("consumes a checkout nonce once and releases failed provider claims", async () => {
      const { intent } = await createIntent("wamid.nonce")
      const nonceHash = "hash-test"
      await service.updateOrderIntents({
        selector: { id: intent.id },
        data: {
          status: "ready",
          cart_id: "cart-test",
          checkout_nonce_hash: nonceHash,
        },
      })

      expect(
        await service.claimCheckoutNonce({
          intentId: intent.id,
          nonceHash,
        })
      ).toBe(true)
      expect(
        await service.claimCheckoutNonce({
          intentId: intent.id,
          nonceHash,
        })
      ).toBe(false)

      await service.releaseCheckoutNonce({
        intentId: intent.id,
        nonceHash,
      })
      expect(
        await service.claimCheckoutNonce({
          intentId: intent.id,
          nonceHash,
        })
      ).toBe(true)
    })

    it("claims outbox work once and moves exhausted retries to dead", async () => {
      await service.enqueueOutbox({
        eventKey: "outbox.claim",
        topic: "whatsapp.order_confirmation",
        payload: { order_id: "order-test" },
        availableAt: new Date(Date.now() - 1_000),
      })

      const claims = await Promise.all([
        service.claimOutboxEvents(1),
        service.claimOutboxEvents(1),
      ])
      const claimed = claims.flat()
      expect(claimed).toHaveLength(1)

      await service.updateOutboxEvents({
        selector: { id: claimed[0].id },
        data: { attempts: 5, status: "processing" },
      })
      await service.markOutboxRetry({
        eventId: claimed[0].id,
        error: "provider failed",
      })
      const [event] = await service.listOutboxEvents(
        { id: claimed[0].id },
        { take: 1 }
      )
      expect(event.status).toBe("dead")
      expect(event.last_error).toBe("provider failed")

      const { event: abandoned } = await service.enqueueOutbox({
        eventKey: "outbox.abandoned",
        topic: "whatsapp.order_confirmation",
        payload: { order_id: "order-abandoned" },
        availableAt: new Date(Date.now() - 1_000),
      })
      await service.updateOutboxEvents({
        selector: { id: abandoned.id },
        data: {
          status: "processing",
          attempts: 5,
          lease_until: new Date(Date.now() - 1_000),
        },
      })
      await service.claimOutboxEvents()
      const [reaped] = await service.listOutboxEvents(
        { id: abandoned.id },
        { take: 1 }
      )
      expect(reaped.status).toBe("dead")
    })

    it("deduplicates Stripe events and claims each event once", async () => {
      const input = {
        eventId: "evt_test",
        eventType: "payment_intent.succeeded",
        intentId: "intent-stripe",
        payload: { data: { object: { id: "pi_test" } } },
      }
      const [first, duplicate] = await Promise.all([
        service.recordStripeEvent(input),
        service.recordStripeEvent(input),
      ])

      expect([first.duplicate, duplicate.duplicate].filter(Boolean)).toHaveLength(
        1
      )
      const claims = await Promise.all([
        service.claimStripeEvents(1),
        service.claimStripeEvents(1),
      ])
      expect(claims.flat()).toHaveLength(1)
    })
  },
})
