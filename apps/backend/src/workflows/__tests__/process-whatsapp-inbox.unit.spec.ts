import {
  ContainerRegistrationKeys,
  Modules,
} from "@medusajs/framework/utils"
import {
  addShippingMethodToCartWorkflow,
  createCartWorkflow,
  createReservationsWorkflow,
  deleteReservationsWorkflow,
} from "@medusajs/medusa/core-flows"
import officialPayload from "../../modules/whatsapp/__tests__/fixtures/meta-order-webhook.json"
import { processInboxEvent } from "../process-whatsapp-inbox"

jest.mock("@medusajs/medusa/core-flows", () => ({
  addShippingMethodToCartWorkflow: jest.fn(),
  createCartWorkflow: jest.fn(),
  createReservationsWorkflow: jest.fn(),
  deleteReservationsWorkflow: jest.fn(),
}))

const mockedCreateCartWorkflow = jest.mocked(createCartWorkflow)
const mockedAddShippingMethodToCartWorkflow = jest.mocked(
  addShippingMethodToCartWorkflow
)
const mockedCreateReservationsWorkflow = jest.mocked(
  createReservationsWorkflow
)
const mockedDeleteReservationsWorkflow = jest.mocked(
  deleteReservationsWorkflow
)

describe("processInboxEvent cleanup", () => {
  const cartService = {
    deleteCarts: jest.fn(),
  }
  const whatsapp = {
    listInboxEvents: jest.fn(),
    listOrderIntents: jest.fn(),
    claimInboxEvent: jest.fn(),
    ownsInboxLease: jest.fn(),
    createOrderIntent: jest.fn(),
    getRetailerMapping: jest.fn(),
    recordOrderIntentProgress: jest.fn(),
    markOrderIntentReady: jest.fn(),
    markOrderIntentFailed: jest.fn(),
    markInboxProcessed: jest.fn(),
    cancelPendingOutbox: jest.fn(),
    enqueueOutbox: jest.fn(),
  }
  const query = {
    graph: jest.fn(),
  }
  const logger = {
    error: jest.fn(),
  }
  const container = {
    resolve: jest.fn((key: string) => {
      if (key === "whatsapp") return whatsapp
      if (key === Modules.CART) return cartService
      if (key === ContainerRegistrationKeys.QUERY) return query
      if (key === ContainerRegistrationKeys.LOGGER) return logger
      throw new Error(`Unexpected container key ${key}`)
    }),
  }

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.CHECKOUT_TOKEN_SECRET = "test-checkout-secret"
    process.env.CHECKOUT_BASE_URL = "http://localhost:18000"

    whatsapp.listInboxEvents.mockResolvedValue([
      {
        id: "inbox-1",
        instance_id: "local-t01",
        message_id: "wamid.t01.order.0001",
        payload: officialPayload,
        processing_status: "pending",
      },
    ])
    whatsapp.claimInboxEvent.mockResolvedValue("inbox-owner")
    whatsapp.ownsInboxLease.mockResolvedValue(true)
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "pending",
        cart_id: "cart-1",
        reservation_ids: ["reservation-1"],
      },
    ])
    whatsapp.createOrderIntent.mockResolvedValue({
      intent: {
        id: "intent-1",
        status: "pending",
        cart_id: null,
        reservation_ids: [],
      },
      duplicate: false,
    })
    whatsapp.getRetailerMapping.mockResolvedValue({
      variant_id: "variant-1",
      sku: "T01-ALPHA",
    })
    whatsapp.recordOrderIntentProgress.mockResolvedValue(undefined)
    whatsapp.markOrderIntentReady.mockRejectedValue(
      new Error("simulated ready transition failure")
    )

    mockedCreateCartWorkflow.mockReturnValue({
      run: jest.fn().mockResolvedValue({
        result: { id: "cart-1", currency_code: "eur" },
      }),
    } as never)
    mockedAddShippingMethodToCartWorkflow.mockReturnValue({
      run: jest.fn().mockResolvedValue(undefined),
    } as never)
    mockedCreateReservationsWorkflow.mockReturnValue({
      run: jest.fn().mockResolvedValue({
        result: [{ id: "reservation-1" }],
      }),
    } as never)
    mockedDeleteReservationsWorkflow.mockReturnValue({
      run: jest.fn().mockResolvedValue(undefined),
    } as never)
    cartService.deleteCarts.mockResolvedValue(undefined)

    query.graph.mockImplementation(async ({ entity }: { entity: string }) => {
      if (entity === "region") {
        return { data: [{ id: "region-1", currency_code: "eur" }] }
      }
      if (entity === "shipping_option") {
        return { data: [{ id: "shipping-1", name: "Standard Shipping" }] }
      }
      if (entity === "stock_location") {
        return { data: [{ id: "location-1" }] }
      }
      if (entity === "inventory_item") {
        return { data: [{ id: "inventory-1", sku: "T01-ALPHA" }] }
      }
      if (entity === "cart") {
        return {
          data: [
            {
              id: "cart-1",
              total: 60,
              currency_code: "eur",
              items: [{ id: "line-1", variant_id: "variant-1" }],
            },
          ],
        }
      }
      throw new Error(`Unexpected graph entity ${entity}`)
    })
  })

  it("releases reservations and its Cart when ready transition fails", async () => {
    const result = await processInboxEvent(container as never, "inbox-1")

    expect(result).toEqual({
      status: "failed",
      error: "simulated ready transition failure",
    })
    expect(mockedDeleteReservationsWorkflow).toHaveBeenCalledTimes(1)
    expect(mockedDeleteReservationsWorkflow.mock.calls[0][0]).toBe(container)
    const reservationRun =
      mockedDeleteReservationsWorkflow.mock.results[0].value.run
    expect(reservationRun).toHaveBeenCalledWith({
      input: { ids: ["reservation-1"] },
    })
    expect(cartService.deleteCarts).toHaveBeenCalledWith(["cart-1"])
    expect(whatsapp.markOrderIntentFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        intentId: "intent-1",
        code: "order_intent_processing_failed",
      })
    )
  })

  it("does not rebuild a Cart for a terminal intent", async () => {
    whatsapp.createOrderIntent.mockResolvedValue({
      intent: {
        id: "intent-1",
        status: "expired",
        cart_id: null,
        reservation_ids: [],
      },
      duplicate: true,
    })

    await expect(
      processInboxEvent(container as never, "inbox-1")
    ).resolves.toEqual({
      status: "terminal",
      intentId: "intent-1",
    })
    expect(mockedCreateCartWorkflow).not.toHaveBeenCalled()
    expect(whatsapp.markInboxProcessed).toHaveBeenCalledWith({
      eventId: "inbox-1",
      ownerToken: "inbox-owner",
      status: "ignored",
    })
  })

  it("keeps ready checkout resources and invalidates only the dead checkout link", async () => {
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "ready",
        cart_id: "cart-1",
        reservation_ids: ["reservation-1"],
      },
    ])

    await expect(
      processInboxEvent(container as never, "inbox-1")
    ).resolves.toEqual({
      status: "ready_with_error",
      intentId: "intent-1",
      error: "simulated ready transition failure",
    })
    expect(whatsapp.cancelPendingOutbox).toHaveBeenCalledWith({
      eventKey: "checkout-link:intent-1",
      reason:
        "Inbox post-processing failed: simulated ready transition failure",
    })
    expect(cartService.deleteCarts).not.toHaveBeenCalled()
    expect(mockedDeleteReservationsWorkflow).not.toHaveBeenCalled()
    expect(whatsapp.markOrderIntentFailed).not.toHaveBeenCalled()
    expect(whatsapp.markInboxProcessed).toHaveBeenCalledWith({
      eventId: "inbox-1",
      ownerToken: "inbox-owner",
      status: "processed",
      error: "simulated ready transition failure",
    })
  })

  it("releases resources created after expiry won the intent CAS", async () => {
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "expired",
        cart_id: null,
        reservation_ids: [],
      },
    ])

    await expect(
      processInboxEvent(container as never, "inbox-1")
    ).resolves.toEqual({
      status: "terminal",
      intentId: "intent-1",
    })
    expect(mockedDeleteReservationsWorkflow).toHaveBeenCalledTimes(1)
    expect(cartService.deleteCarts).toHaveBeenCalledWith(["cart-1"])
    expect(whatsapp.cancelPendingOutbox).toHaveBeenCalledWith({
      eventKey: "checkout-link:intent-1",
      reason:
        "Intent expired while Inbox processing: simulated ready transition failure",
    })
    expect(whatsapp.markInboxProcessed).toHaveBeenCalledWith({
      eventId: "inbox-1",
      ownerToken: "inbox-owner",
      status: "ignored",
      error: "simulated ready transition failure",
    })
  })
})
