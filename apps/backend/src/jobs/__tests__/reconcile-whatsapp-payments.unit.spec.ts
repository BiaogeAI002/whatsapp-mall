import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deletePaymentSessionsWorkflow } from "@medusajs/medusa/core-flows"
import reconcileWhatsAppPaymentsJob from "../reconcile-whatsapp-payments"

jest.mock("@medusajs/medusa/core-flows", () => ({
  deletePaymentSessionsWorkflow: jest.fn(),
}))
jest.mock("../../workflows/reconcile-whatsapp-payment", () => ({
  withWhatsAppPaymentLock: jest.fn(
    async (_container, _intentId, job: () => Promise<unknown>) => job()
  ),
  reconcileSuccessfulPayment: jest.fn(),
}))
import {
  reconcileSuccessfulPayment,
  withWhatsAppPaymentLock,
} from "../../workflows/reconcile-whatsapp-payment"

const mockedReconcilePayment = jest.mocked(reconcileSuccessfulPayment)
const mockedDeletePaymentSessions = jest.mocked(deletePaymentSessionsWorkflow)

describe("Stripe payment reconciliation", () => {
  const whatsapp = {
    claimStripeEvents: jest.fn(),
    listOrderIntents: jest.fn(),
    findIntentByPaymentIntent: jest.fn(),
    linkStripeEventIntent: jest.fn(),
    markOrderIntentCompleted: jest.fn(),
    resetPaymentSessionForRetry: jest.fn(),
    markStripeEventProcessed: jest.fn(),
    markStripeEventRetry: jest.fn(),
  }
  const logger = {
    info: jest.fn(),
    error: jest.fn(),
  }
  const container = {
    resolve: jest.fn((key: string) => {
      if (key === "whatsapp") return whatsapp
      if (key === ContainerRegistrationKeys.LOGGER) return logger
      throw new Error(`Unexpected container key ${key}`)
    }),
  }

  beforeEach(() => {
    jest.clearAllMocks()
    whatsapp.claimStripeEvents.mockResolvedValue([
      {
        id: "stripe-event-row",
        stripe_event_id: "evt_succeeded",
        event_type: "payment_intent.succeeded",
        intent_id: null,
        attempts: 1,
        claim_owner: "stripe-owner",
        payload: { data: { object: { id: "pi_1" } } },
      },
    ])
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "ready",
        cart_id: "cart-1",
      },
    ])
    whatsapp.findIntentByPaymentIntent.mockResolvedValue({
      id: "intent-1",
      status: "ready",
      cart_id: "cart-1",
    })
    mockedReconcilePayment.mockResolvedValue({
      action: "completed",
      orderId: "order-1",
    })
    mockedDeletePaymentSessions.mockReturnValue({
      run: jest.fn().mockResolvedValue({ result: [] }),
    } as never)
  })

  it("completes the Cart from the provider event when the browser closes", async () => {
    await reconcileWhatsAppPaymentsJob(container as never)

    expect(withWhatsAppPaymentLock).toHaveBeenCalledWith(
      container,
      "intent-1",
      expect.any(Function)
    )
    expect(whatsapp.linkStripeEventIntent).toHaveBeenCalledWith({
      eventId: "stripe-event-row",
      intentId: "intent-1",
    })
    expect(whatsapp.markStripeEventProcessed).toHaveBeenCalledWith(
      {
        eventId: "stripe-event-row",
        ownerToken: "stripe-owner",
      }
    )
  })

  it("deletes the stale Medusa session and resolves old PIs by metadata", async () => {
    whatsapp.claimStripeEvents.mockResolvedValue([
      {
        id: "stripe-canceled-row",
        stripe_event_id: "evt_canceled",
        event_type: "payment_intent.canceled",
        intent_id: null,
        attempts: 1,
        claim_owner: "stripe-owner",
        payload: {
          data: {
            object: {
              id: "pi_old",
              metadata: { whatsapp_order_intent_id: "intent-1" },
            },
          },
        },
      },
    ])
    whatsapp.findIntentByPaymentIntent.mockResolvedValue(undefined)
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "ready",
        cart_id: "cart-1",
        stripe_payment_intent_id: "pi_old",
        payment_session_id: "payses-old",
      },
    ])

    await reconcileWhatsAppPaymentsJob(container as never)

    expect(mockedDeletePaymentSessions).toHaveBeenCalledWith(container)
    expect(whatsapp.resetPaymentSessionForRetry).toHaveBeenCalledWith({
      intentId: "intent-1",
      paymentIntentId: "pi_old",
    })
    expect(whatsapp.markStripeEventProcessed).toHaveBeenCalledWith({
      eventId: "stripe-canceled-row",
      ownerToken: "stripe-owner",
    })
  })

  it("does not delete the current session for a stale canceled PI", async () => {
    whatsapp.claimStripeEvents.mockResolvedValue([
      {
        id: "stripe-stale-canceled",
        stripe_event_id: "evt_stale_canceled",
        event_type: "payment_intent.canceled",
        intent_id: "intent-1",
        attempts: 1,
        claim_owner: "stripe-owner",
        payload: { data: { object: { id: "pi_old" } } },
      },
    ])
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "ready",
        cart_id: "cart-1",
        stripe_payment_intent_id: "pi_new",
        payment_session_id: "payses-new",
      },
    ])

    await reconcileWhatsAppPaymentsJob(container as never)

    expect(mockedDeletePaymentSessions).not.toHaveBeenCalled()
    expect(whatsapp.resetPaymentSessionForRetry).not.toHaveBeenCalled()
    expect(whatsapp.markStripeEventProcessed).toHaveBeenCalledWith({
      eventId: "stripe-stale-canceled",
      ownerToken: "stripe-owner",
    })
  })

  it("retries bookkeeping when an order exists instead of treating it as failure", async () => {
    mockedReconcilePayment.mockResolvedValue({
      action: "bookkeeping_pending",
      orderId: "order-1",
      error: "intent write timeout",
    })

    await reconcileWhatsAppPaymentsJob(container as never)

    expect(whatsapp.markStripeEventRetry).toHaveBeenCalledWith({
      eventId: "stripe-event-row",
      ownerToken: "stripe-owner",
      error: "intent write timeout",
    })
    expect(whatsapp.markStripeEventProcessed).not.toHaveBeenCalled()
  })

  it("continues processing later events when a non-success event throws", async () => {
    whatsapp.claimStripeEvents.mockResolvedValue([
      {
        id: "stripe-canceled-error",
        stripe_event_id: "evt_canceled_error",
        event_type: "payment_intent.canceled",
        intent_id: "intent-1",
        attempts: 1,
        claim_owner: "stripe-owner",
        payload: { data: { object: { id: "pi_old" } } },
      },
      {
        id: "stripe-success-after",
        stripe_event_id: "evt_success_after",
        event_type: "payment_intent.succeeded",
        intent_id: "intent-1",
        attempts: 1,
        claim_owner: "stripe-owner",
        payload: { data: { object: { id: "pi_1" } } },
      },
    ])
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "ready",
        cart_id: "cart-1",
        stripe_payment_intent_id: "pi_old",
        payment_session_id: "payses-old",
      },
    ])
    mockedDeletePaymentSessions.mockReturnValueOnce({
      run: jest.fn().mockRejectedValue(new Error("delete timeout")),
    } as never)

    await reconcileWhatsAppPaymentsJob(container as never)

    expect(whatsapp.markStripeEventRetry).toHaveBeenCalledWith({
      eventId: "stripe-canceled-error",
      ownerToken: "stripe-owner",
      error: "delete timeout",
    })
    expect(whatsapp.markStripeEventProcessed).toHaveBeenCalledWith({
      eventId: "stripe-success-after",
      ownerToken: "stripe-owner",
    })
  })
})
