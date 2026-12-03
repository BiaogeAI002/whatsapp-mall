import {
  ContainerRegistrationKeys,
  Modules,
} from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import {
  refundStripePaymentIntent,
  retrieveStripePaymentIntent,
} from "../../modules/whatsapp/stripe-client"
import {
  assertPaymentIntentMatchesIntent,
  reconcileSuccessfulPayment,
  type ReconcileIntent,
} from "../reconcile-whatsapp-payment"

jest.mock("@medusajs/medusa/core-flows", () => ({
  completeCartWorkflow: jest.fn(),
}))

jest.mock("../../modules/whatsapp/stripe-client", () => ({
  getStripeSmallestUnit: (amount: number) => Math.round(amount * 100),
  retrieveStripePaymentIntent: jest.fn(),
  refundStripePaymentIntent: jest.fn(),
}))

const mockedCompleteCart = jest.mocked(completeCartWorkflow)
const mockedRetrieveIntent = jest.mocked(retrieveStripePaymentIntent)
const mockedRefund = jest.mocked(refundStripePaymentIntent)

describe("WhatsApp payment reconciliation", () => {
  const intent: ReconcileIntent = {
    id: "intent-1",
    cart_id: "cart-1",
    reservation_ids: ["reservation-1"],
    payment_session_id: "payses-1",
    stripe_payment_intent_id: "pi_1",
    recalculated_total: 60,
    currency_code: "eur",
    instance_id: "local-t01",
    status: "expired",
  }
  const paymentIntent = {
    id: "pi_1",
    status: "succeeded",
    amount: 6000,
    amount_received: 6000,
    currency: "eur",
    metadata: {
      session_id: "payses-1",
      whatsapp_order_intent_id: "intent-1",
      whatsapp_cart_id: "cart-1",
      whatsapp_instance_id: "local-t01",
    },
  }
  const whatsapp = {
    recordPaymentIntentState: jest.fn(),
    markOrderIntentCompleted: jest.fn(),
    markOrderIntentExpired: jest.fn(),
    enqueueOutbox: jest.fn(),
  }
  const carts = {
    listCarts: jest.fn(),
  }
  const query = {
    graph: jest.fn(),
  }
  const logger = {
    error: jest.fn(),
    info: jest.fn(),
  }
  const container = {
    resolve: jest.fn((key: string) => {
      if (key === "whatsapp") return whatsapp
      if (key === Modules.CART) return carts
      if (key === ContainerRegistrationKeys.QUERY) return query
      if (key === ContainerRegistrationKeys.LOGGER) return logger
      throw new Error(`Unexpected container key ${key}`)
    }),
  }

  beforeEach(() => {
    jest.clearAllMocks()
    mockedRetrieveIntent.mockResolvedValue(paymentIntent)
    mockedRefund.mockResolvedValue({
      id: "re_1",
      status: "succeeded",
      amount: 6000,
      currency: "eur",
    })
    whatsapp.recordPaymentIntentState.mockResolvedValue([])
    whatsapp.markOrderIntentCompleted.mockResolvedValue([])
    whatsapp.markOrderIntentExpired.mockResolvedValue([])
    whatsapp.enqueueOutbox.mockResolvedValue({ duplicate: false })
    query.graph.mockResolvedValue({ data: [] })
  })

  it("rejects PaymentIntent amount, currency, session, cart or instance mismatches", () => {
    expect(() =>
      assertPaymentIntentMatchesIntent(intent, paymentIntent)
    ).not.toThrow()
    expect(() =>
      assertPaymentIntentMatchesIntent(intent, {
        ...paymentIntent,
        amount: 6001,
        currency: "usd",
        metadata: {
          session_id: "payses-other",
          whatsapp_order_intent_id: "intent-other",
          whatsapp_cart_id: "cart-other",
          whatsapp_instance_id: "instance-other",
        },
      })
    ).toThrow(/amount=6001.*currency=usd.*payment_session_id/)
  })

  it("refunds a paid expired intent when its Cart can no longer be fulfilled", async () => {
    carts.listCarts.mockResolvedValue([])

    await expect(
      reconcileSuccessfulPayment(container as never, intent)
    ).resolves.toEqual({
      action: "refunded",
      refundId: "re_1",
    })

    expect(mockedRefund).toHaveBeenCalledWith({
      paymentIntentId: "pi_1",
      amount: 6000,
      intentId: "intent-1",
    })
    expect(whatsapp.recordPaymentIntentState).toHaveBeenCalledWith(
      expect.objectContaining({
        intentId: "intent-1",
        status: "refunded",
        refundId: "re_1",
      })
    )
    expect(whatsapp.enqueueOutbox).toHaveBeenCalledWith(
      expect.objectContaining({
        eventKey: "payment-alert:refunded:re_1",
        topic: "ops.payment_alert",
      })
    )
  })

  it("places the late order when the Cart and inventory can still complete", async () => {
    carts.listCarts.mockResolvedValue([{ id: "cart-1" }])
    query.graph
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({
        data: [{ id: "order-1", cart: { id: "cart-1" } }],
      })
    mockedCompleteCart.mockReturnValue({
      run: jest.fn().mockResolvedValue({ result: { id: "order-1" } }),
    } as never)

    await expect(
      reconcileSuccessfulPayment(container as never, intent)
    ).resolves.toEqual({
      action: "completed_late",
      orderId: "order-1",
    })
    expect(whatsapp.markOrderIntentCompleted).toHaveBeenCalledWith({
      intentId: "intent-1",
      orderId: "order-1",
      latePaymentAction: "completed_after_expiry",
    })
    expect(mockedRefund).not.toHaveBeenCalled()
  })

  it("keeps the completed order and retries bookkeeping instead of refunding", async () => {
    carts.listCarts.mockResolvedValue([{ id: "cart-1" }])
    query.graph
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({
        data: [{ id: "order-1", cart: { id: "cart-1" } }],
      })
    whatsapp.markOrderIntentCompleted.mockRejectedValueOnce(
      new Error("intent write timeout")
    )
    mockedCompleteCart.mockReturnValue({
      run: jest.fn().mockResolvedValue({ result: { id: "order-1" } }),
    } as never)

    await expect(
      reconcileSuccessfulPayment(container as never, intent)
    ).resolves.toEqual({
      action: "bookkeeping_pending",
      orderId: "order-1",
      error: "intent write timeout",
    })
    expect(mockedRefund).not.toHaveBeenCalled()
  })

  it("rejects a completed workflow result that returns the Cart ID", async () => {
    carts.listCarts.mockResolvedValue([{ id: "cart-1" }])
    query.graph.mockResolvedValue({ data: [] })
    mockedCompleteCart.mockReturnValue({
      run: jest.fn().mockResolvedValue({ result: { id: "cart-1" } }),
    } as never)

    await expect(
      reconcileSuccessfulPayment(container as never, intent)
    ).rejects.toThrow(/did not return a distinct order ID/)
    expect(mockedRefund).not.toHaveBeenCalled()
  })
})
