import {
  ContainerRegistrationKeys,
  Modules,
} from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import reconcileWhatsAppPaymentsJob from "../reconcile-whatsapp-payments"

jest.mock("@medusajs/medusa/core-flows", () => ({
  completeCartWorkflow: jest.fn(),
}))

const mockedCompleteCart = jest.mocked(completeCartWorkflow)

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
  const locking = {
    execute: jest.fn(async (_key: string, job: () => Promise<unknown>) =>
      job()
    ),
  }
  const logger = {
    info: jest.fn(),
    error: jest.fn(),
  }
  const container = {
    resolve: jest.fn((key: string) => {
      if (key === "whatsapp") return whatsapp
      if (key === Modules.LOCKING) return locking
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
        payload: { data: { object: { id: "pi_1" } } },
      },
    ])
    whatsapp.listOrderIntents.mockResolvedValue([])
    whatsapp.findIntentByPaymentIntent.mockResolvedValue({
      id: "intent-1",
      status: "ready",
      cart_id: "cart-1",
    })
    mockedCompleteCart.mockReturnValue({
      run: jest.fn().mockResolvedValue({ result: { id: "order-1" } }),
    } as never)
  })

  it("completes the Cart from the provider event when the browser closes", async () => {
    await reconcileWhatsAppPaymentsJob(container as never)

    expect(locking.execute).toHaveBeenCalledWith(
      "whatsapp-cart-complete:cart-1",
      expect.any(Function),
      expect.objectContaining({ timeout: 15, expire: 300 })
    )
    expect(mockedCompleteCart).toHaveBeenCalledWith(container)
    expect(whatsapp.linkStripeEventIntent).toHaveBeenCalledWith({
      eventId: "stripe-event-row",
      intentId: "intent-1",
    })
    expect(whatsapp.markOrderIntentCompleted).toHaveBeenCalledWith({
      intentId: "intent-1",
      orderId: "order-1",
    })
    expect(whatsapp.markStripeEventProcessed).toHaveBeenCalledWith(
      "stripe-event-row"
    )
  })
})
