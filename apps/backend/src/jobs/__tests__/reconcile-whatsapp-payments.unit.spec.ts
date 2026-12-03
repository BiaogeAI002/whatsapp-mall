import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import reconcileWhatsAppPaymentsJob from "../reconcile-whatsapp-payments"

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

describe("Stripe payment reconciliation", () => {
  const whatsapp = {
    claimStripeEvents: jest.fn(),
    listOrderIntents: jest.fn(),
    findIntentByPaymentIntent: jest.fn(),
    linkStripeEventIntent: jest.fn(),
    markOrderIntentCompleted: jest.fn(),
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
})
