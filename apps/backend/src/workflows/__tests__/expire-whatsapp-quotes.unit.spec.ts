import {
  ContainerRegistrationKeys,
  Modules,
} from "@medusajs/framework/utils"
import { deleteReservationsWorkflow } from "@medusajs/medusa/core-flows"
import {
  cancelStripePaymentIntent,
  retrieveStripePaymentIntent,
} from "../../modules/whatsapp/stripe-client"
import { expirePendingWhatsAppQuotes } from "../expire-whatsapp-quotes"

jest.mock("@medusajs/medusa/core-flows", () => ({
  deleteReservationsWorkflow: jest.fn(),
}))

jest.mock("../../modules/whatsapp/stripe-client", () => ({
  retrieveStripePaymentIntent: jest.fn(),
  cancelStripePaymentIntent: jest.fn(),
}))

jest.mock("../reconcile-whatsapp-payment", () => ({
  withWhatsAppPaymentLock: jest.fn(
    async (_container, _intentId, job: () => Promise<unknown>) => job()
  ),
  reconcileSuccessfulPayment: jest.fn(),
}))

const mockedDeleteReservations = jest.mocked(deleteReservationsWorkflow)
const mockedRetrieveIntent = jest.mocked(retrieveStripePaymentIntent)
const mockedCancelIntent = jest.mocked(cancelStripePaymentIntent)

describe("WhatsApp quote expiry", () => {
  const intent = {
    id: "intent-1",
    status: "ready",
    cart_id: "cart-1",
    reservation_ids: ["reservation-1"],
    stripe_payment_intent_id: "pi_1",
    expires_at: new Date(Date.now() - 60_000),
  }
  const whatsapp = {
    listOrderIntents: jest.fn(),
    recordPaymentIntentState: jest.fn(),
    clearOrderIntentResources: jest.fn(),
    markOrderIntentExpired: jest.fn(),
    markOrderIntentManualReview: jest.fn(),
    markOrderIntentCompleted: jest.fn(),
    enqueueOutbox: jest.fn(),
  }
  const carts = {
    deleteCarts: jest.fn(),
  }
  const query = {
    graph: jest.fn(),
  }
  const logger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
  const container = {
    resolve: jest.fn((key: string) => {
      if (key === "whatsapp") return whatsapp
      if (key === Modules.CART) return carts
      if (key === ContainerRegistrationKeys.QUERY) return query
      if (key === ContainerRegistrationKeys.LOGGER) return logger
      throw new Error(`Unexpected key ${key}`)
    }),
  }

  beforeEach(() => {
    jest.clearAllMocks()
    whatsapp.listOrderIntents
      .mockResolvedValueOnce([intent])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([intent])
    whatsapp.recordPaymentIntentState.mockResolvedValue([])
    whatsapp.clearOrderIntentResources.mockResolvedValue([])
    whatsapp.markOrderIntentExpired.mockResolvedValue([])
    whatsapp.markOrderIntentManualReview.mockResolvedValue([])
    whatsapp.markOrderIntentCompleted.mockResolvedValue([])
    whatsapp.enqueueOutbox.mockResolvedValue({ duplicate: false })
    mockedDeleteReservations.mockReturnValue({
      run: jest.fn().mockResolvedValue(undefined),
    } as never)
    carts.deleteCarts.mockResolvedValue(undefined)
    query.graph.mockResolvedValue({ data: [] })
  })

  it("cancels the PaymentIntent before deleting an expired Cart", async () => {
    mockedRetrieveIntent.mockResolvedValue({
      id: "pi_1",
      status: "requires_confirmation",
      amount: 6000,
      currency: "eur",
    })
    mockedCancelIntent.mockResolvedValue({
      id: "pi_1",
      status: "canceled",
      amount: 6000,
      currency: "eur",
    })

    await expirePendingWhatsAppQuotes(container as never)

    expect(mockedCancelIntent).toHaveBeenCalledWith("pi_1")
    expect(carts.deleteCarts).toHaveBeenCalledWith(["cart-1"])
    expect(whatsapp.markOrderIntentExpired).toHaveBeenCalledWith({
      intentId: "intent-1",
    })
  })

  it("defers expiry while Stripe is still processing", async () => {
    mockedRetrieveIntent.mockResolvedValue({
      id: "pi_1",
      status: "processing",
      amount: 6000,
      currency: "eur",
    })

    await expirePendingWhatsAppQuotes(container as never)

    expect(carts.deleteCarts).not.toHaveBeenCalled()
    expect(mockedDeleteReservations).not.toHaveBeenCalled()
    expect(whatsapp.recordPaymentIntentState).toHaveBeenCalledWith(
      expect.objectContaining({
        intentId: "intent-1",
        status: "processing",
        expiryBlockedReason: "stripe_processing",
      })
    )
  })

  it("moves a processing PaymentIntent to manual review after the grace period", async () => {
    mockedRetrieveIntent.mockResolvedValue({
      id: "pi_1",
      status: "processing",
      amount: 6000,
      currency: "eur",
    })

    await expirePendingWhatsAppQuotes(
      container as never,
      new Date(intent.expires_at.getTime() + 31 * 60 * 1000)
    )

    expect(carts.deleteCarts).not.toHaveBeenCalled()
    expect(whatsapp.markOrderIntentManualReview).toHaveBeenCalledWith({
      intentId: "intent-1",
      code: "payment_processing_timeout",
      message:
        "Stripe PaymentIntent remained processing beyond the 30-minute grace period.",
    })
    expect(whatsapp.enqueueOutbox).toHaveBeenCalledWith(
      expect.objectContaining({
        eventKey: "payment-alert:processing-timeout:intent-1",
        topic: "ops.payment_alert",
      })
    )
  })

  it("checks the order link before deleting an expiring Cart", async () => {
    mockedRetrieveIntent.mockResolvedValue({
      id: "pi_1",
      status: "canceled",
      amount: 6000,
      currency: "eur",
    })
    query.graph.mockResolvedValue({
      data: [{ cart_id: "cart-1", order_id: "order-1" }],
    })

    await expirePendingWhatsAppQuotes(container as never)

    expect(whatsapp.markOrderIntentCompleted).toHaveBeenCalledWith({
      intentId: "intent-1",
      orderId: "order-1",
      latePaymentAction: "completed_before_expiry_cleanup",
    })
    expect(carts.deleteCarts).not.toHaveBeenCalled()
    expect(mockedDeleteReservations).not.toHaveBeenCalled()
  })
})
