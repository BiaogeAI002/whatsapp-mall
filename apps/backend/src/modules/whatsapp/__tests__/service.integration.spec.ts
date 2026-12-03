import path from "node:path"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ContainerRegistrationKeys,
  Modules,
} from "@medusajs/framework/utils"
import reconcileWhatsAppPaymentsJob from "../../../jobs/reconcile-whatsapp-payments"
import { WHATSAPP_MODULE } from ".."
import { WhatsAppConversationCart } from "../models/conversation-cart"
import { WhatsAppInboxEvent } from "../models/inbox-event"
import { WhatsAppOrderIntent } from "../models/order-intent"
import { WhatsAppOutboxEvent } from "../models/outbox-event"
import { WhatsAppPaymentIntentMapping } from "../models/payment-intent-mapping"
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
    WhatsAppPaymentIntentMapping,
    WhatsAppProductRetailerMapping,
    WhatsAppStripeEvent,
  ],
  resolve: path.resolve(__dirname, ".."),
  pathToMigrations: path.resolve(__dirname, "../migrations"),
  testSuite: ({ service }) => {
    const originalFetch = global.fetch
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

    function createJobContainer(orderRows: Array<Record<string, unknown>> = []) {
      const locking = {
        execute: jest.fn(
          async (_key: string, job: () => Promise<unknown>) => job()
        ),
      }
      const query = {
        graph: jest.fn().mockResolvedValue({ data: orderRows }),
      }
      const logger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }
      return {
        container: {
          resolve: jest.fn((key: string) => {
            if (key === WHATSAPP_MODULE) return service
            if (key === Modules.CART) {
              return { listCarts: jest.fn().mockResolvedValue([]) }
            }
            if (key === Modules.LOCKING) return locking
            if (key === ContainerRegistrationKeys.QUERY) return query
            if (key === ContainerRegistrationKeys.LOGGER) return logger
            throw new Error(`Unexpected container key ${key}`)
          }),
        },
        query,
        logger,
      }
    }

    afterEach(() => {
      global.fetch = originalFetch
      delete process.env.STRIPE_API_KEY
      delete process.env.STRIPE_API_BASE_URL
    })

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
      const ownerToken = claims.find(
        (claim): claim is NonNullable<typeof claim> => Boolean(claim)
      )!
      expect(
        await service.markInboxProcessed({
          eventId: event.id,
          ownerToken: "stale-owner",
          status: "processed",
        })
      ).toHaveLength(0)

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
      expect(await service.claimInboxEvent(event.id)).toEqual(expect.any(String))
    })

    it("moves an inbox event to dead after its final abandoned lease", async () => {
      const [event] = await service.createInboxEvents([
        {
          instance_id: "instance-test",
          waba_id: "waba-test",
          message_id: "wamid.dead",
          event_type: "order",
          payload: {},
          processing_status: "processing",
          attempts: 5,
          lease_until: new Date(Date.now() - 1_000),
        },
      ])

      expect(await service.claimInboxEvent(event.id)).toBeNull()
      const [dead] = await service.listInboxEvents(
        { id: event.id },
        { take: 1 }
      )
      expect(dead.processing_status).toBe("dead")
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

    it("guards ready and failed intent transitions with compare-and-set", async () => {
      const { intent } = await createIntent("wamid.cas")
      await service.markOrderIntentReady({
        intentId: intent.id,
        cartId: "cart-cas",
        cartTotal: 60,
        reservationIds: ["reservation-cas"],
        checkoutUrl: "http://localhost/checkout?token=cas",
        checkoutNonceHash: "nonce-cas",
      })

      await service.markOrderIntentFailed({
        intentId: intent.id,
        code: "late_failure",
        message: "must not overwrite ready",
      })
      let [current] = await service.listOrderIntents({ id: intent.id })
      expect(current.status).toBe("ready")

      await service.markOrderIntentExpired({ intentId: intent.id })
      await expect(
        service.markOrderIntentReady({
          intentId: intent.id,
          cartId: "cart-cas",
          cartTotal: 60,
          reservationIds: ["reservation-cas"],
          checkoutUrl: "http://localhost/checkout?token=stale",
          checkoutNonceHash: "nonce-stale",
        })
      ).rejects.toThrow(/no longer pending/)
      ;[current] = await service.listOrderIntents({ id: intent.id })
      expect(current.status).toBe("expired")
    })

    it("keeps old PaymentIntent mappings after a canceled session is reset", async () => {
      const { intent } = await createIntent("wamid.pi-mapping")
      await service.updateOrderIntents({
        selector: { id: intent.id },
        data: { status: "ready", cart_id: "cart-pi" },
      })
      await service.recordPaymentSession({
        intentId: intent.id,
        paymentSessionId: "payses-old",
        stripePaymentIntentId: "pi-old",
      })
      await service.resetPaymentSessionForRetry({
        intentId: intent.id,
        paymentIntentId: "pi-old",
      })

      expect((await service.findIntentByPaymentIntent("pi-old"))?.id).toBe(
        intent.id
      )
    })

    it("does not overwrite a completed intent with manual review", async () => {
      const { intent } = await createIntent("wamid.completed-mismatch")
      await service.updateOrderIntents({
        selector: { id: intent.id },
        data: {
          status: "completed",
          completed_order_id: "order-completed",
        },
      })

      await service.markPaymentMismatch({
        intentId: intent.id,
        message: "late mismatch",
      })

      const [current] = await service.listOrderIntents({ id: intent.id })
      expect(current.status).toBe("completed")
      expect(current.completed_order_id).toBe("order-completed")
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
      expect(
        await service.markOutboxSent({
          eventId: claimed[0].id,
          ownerToken: "stale-owner",
        })
      ).toHaveLength(0)

      await service.updateOutboxEvents({
        selector: { id: claimed[0].id },
        data: { attempts: 5, status: "processing" },
      })
      await service.markOutboxRetry({
        eventId: claimed[0].id,
        ownerToken: claimed[0].claim_owner,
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
      const claimed = claims.flat()
      expect(claimed).toHaveLength(1)
      expect(
        await service.markStripeEventProcessed({
          eventId: claimed[0].id,
          ownerToken: "stale-owner",
        })
      ).toHaveLength(0)
      expect(claimed[0].payload).toEqual(input.payload)
    })

    it("runs the job from the real claimed payload for a late completed order", async () => {
      const { intent } = await createIntent("wamid.job-late-ok")
      await service.updateOrderIntents({
        selector: { id: intent.id },
        data: {
          status: "ready",
          cart_id: "cart-late-ok",
          recalculated_total: 60,
        },
      })
      await service.recordPaymentSession({
        intentId: intent.id,
        paymentSessionId: "payses-late-ok",
        stripePaymentIntentId: "pi-late-ok",
      })
      const payload = stripeSuccessPayload(intent.id, "cart-late-ok", "pi-late-ok")
      await service.recordStripeEvent({
        eventId: "evt-job-late-ok",
        eventType: "payment_intent.succeeded",
        intentId: intent.id,
        payload,
      })
      process.env.STRIPE_API_KEY = "sk_test_mock"
      global.fetch = jest.fn().mockResolvedValue(
        stripeResponse({
          id: "pi-late-ok",
          status: "succeeded",
          amount: 6000,
          amount_received: 6000,
          currency: "eur",
          metadata: paymentMetadata(intent.id, "cart-late-ok", "payses-late-ok"),
        })
      )
      const { container } = createJobContainer([
        { cart_id: "cart-late-ok", order_id: "order-late-ok" },
      ])

      await reconcileWhatsAppPaymentsJob(container as never)

      const [current] = await service.listOrderIntents({ id: intent.id })
      expect(current.status).toBe("completed")
      expect(current.completed_order_id).toBe("order-late-ok")
    })

    it("refunds only after the job confirms no order exists", async () => {
      const { intent } = await createIntent("wamid.job-refund")
      await service.updateOrderIntents({
        selector: { id: intent.id },
        data: {
          status: "ready",
          cart_id: "cart-refund",
          recalculated_total: 60,
        },
      })
      await service.recordPaymentSession({
        intentId: intent.id,
        paymentSessionId: "payses-refund",
        stripePaymentIntentId: "pi-refund",
      })
      const payload = stripeSuccessPayload(intent.id, "cart-refund", "pi-refund")
      await service.recordStripeEvent({
        eventId: "evt-job-refund",
        eventType: "payment_intent.succeeded",
        intentId: intent.id,
        payload,
      })
      process.env.STRIPE_API_KEY = "sk_test_mock"
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce(
          stripeResponse({
            id: "pi-refund",
            status: "succeeded",
            amount: 6000,
            amount_received: 6000,
            currency: "eur",
            metadata: paymentMetadata(
              intent.id,
              "cart-refund",
              "payses-refund"
            ),
          })
        )
        .mockResolvedValueOnce(
          stripeResponse({
            id: "re-refund",
            status: "succeeded",
            amount: 6000,
            currency: "eur",
          })
        )
      const { container } = createJobContainer([])

      await reconcileWhatsAppPaymentsJob(container as never)

      const [current] = await service.listOrderIntents({ id: intent.id })
      expect(current.status).toBe("expired")
      expect(current.payment_intent_status).toBe("refunded")
      expect(current.refund_id).toBe("re-refund")
      const [alert] = await service.listOutboxEvents({
        topic: "ops.payment_alert",
      })
      expect(alert.event_key).toBe("payment-alert:refunded:re-refund")
    })

    it("moves a mismatched real PaymentIntent to manual review without refund", async () => {
      const { intent } = await createIntent("wamid.job-mismatch")
      await service.updateOrderIntents({
        selector: { id: intent.id },
        data: {
          status: "ready",
          cart_id: "cart-mismatch",
          recalculated_total: 60,
        },
      })
      await service.recordPaymentSession({
        intentId: intent.id,
        paymentSessionId: "payses-mismatch",
        stripePaymentIntentId: "pi-mismatch",
      })
      const payload = stripeSuccessPayload(
        intent.id,
        "cart-mismatch",
        "pi-mismatch"
      )
      await service.recordStripeEvent({
        eventId: "evt-job-mismatch",
        eventType: "payment_intent.succeeded",
        intentId: intent.id,
        payload,
      })
      process.env.STRIPE_API_KEY = "sk_test_mock"
      global.fetch = jest.fn().mockResolvedValue(
        stripeResponse({
          id: "pi-mismatch",
          status: "succeeded",
          amount: 9999,
          amount_received: 9999,
          currency: "eur",
          metadata: paymentMetadata(
            intent.id,
            "cart-mismatch",
            "payses-mismatch"
          ),
        })
      )
      const { container } = createJobContainer([])

      await reconcileWhatsAppPaymentsJob(container as never)

      const [current] = await service.listOrderIntents({ id: intent.id })
      expect(current.status).toBe("manual_review")
      expect(current.payment_intent_status).toBe("mismatch")
      const [event] = await service.listStripeEvents({
        stripe_event_id: "evt-job-mismatch",
      })
      expect(event.status).toBe("dead")
      expect(global.fetch).toHaveBeenCalledTimes(1)
    })

    it("accepts an old mapped PI after a newer PI is current", async () => {
      const { intent } = await createIntent("wamid.job-old-pi")
      await service.updateOrderIntents({
        selector: { id: intent.id },
        data: {
          status: "ready",
          cart_id: "cart-old-pi",
          recalculated_total: 60,
        },
      })
      await service.recordPaymentSession({
        intentId: intent.id,
        paymentSessionId: "payses-old-pi",
        stripePaymentIntentId: "pi-old-mapped",
      })
      await service.resetPaymentSessionForRetry({
        intentId: intent.id,
        paymentIntentId: "pi-old-mapped",
      })
      await service.recordPaymentSession({
        intentId: intent.id,
        paymentSessionId: "payses-new-pi",
        stripePaymentIntentId: "pi-new-current",
      })
      const oldPayload = {
        id: "evt-old-mapped",
        type: "payment_intent.succeeded",
        data: {
          object: {
            id: "pi-old-mapped",
            metadata: paymentMetadata(
              intent.id,
              "cart-old-pi",
              "payses-old-pi"
            ),
          },
        },
      }
      await service.recordStripeEvent({
        eventId: "evt-old-mapped",
        eventType: "payment_intent.succeeded",
        intentId: intent.id,
        payload: oldPayload,
      })
      process.env.STRIPE_API_KEY = "sk_test_mock"
      global.fetch = jest.fn().mockResolvedValue(
        stripeResponse({
          id: "pi-old-mapped",
          status: "succeeded",
          amount: 6000,
          amount_received: 6000,
          currency: "eur",
          metadata: paymentMetadata(
            intent.id,
            "cart-old-pi",
            "payses-old-pi"
          ),
        })
      )
      const { container } = createJobContainer([
        { cart_id: "cart-old-pi", order_id: "order-old-pi" },
      ])

      await reconcileWhatsAppPaymentsJob(container as never)

      const [current] = await service.listOrderIntents({ id: intent.id })
      expect(current.status).toBe("completed")
      expect(current.completed_order_id).toBe("order-old-pi")
    })
  },
})

function paymentMetadata(
  intentId: string,
  cartId: string,
  paymentSessionId: string
) {
  return {
    session_id: paymentSessionId,
    whatsapp_order_intent_id: intentId,
    whatsapp_cart_id: cartId,
    whatsapp_instance_id: "instance-test",
  }
}

function stripeSuccessPayload(
  intentId: string,
  cartId: string,
  paymentIntentId: string
) {
  return {
    id: `evt-${paymentIntentId}`,
    type: "payment_intent.succeeded",
    data: {
      object: {
        id: paymentIntentId,
        metadata: paymentMetadata(
          intentId,
          cartId,
          `payses-${cartId.replace("cart-", "")}`
        ),
      },
    },
  }
}

function stripeResponse(body: Record<string, unknown>) {
  return {
    ok: true,
    status: 200,
    json: jest.fn().mockResolvedValue(body),
  }
}
