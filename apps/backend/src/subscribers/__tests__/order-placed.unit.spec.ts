import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deleteReservationsWorkflow } from "@medusajs/medusa/core-flows"
import orderPlacedWhatsAppOutbox from "../order-placed"

jest.mock("@medusajs/medusa/core-flows", () => ({
  deleteReservationsWorkflow: jest.fn(),
}))

const mockedDeleteReservations = jest.mocked(deleteReservationsWorkflow)

describe("order.placed WhatsApp completion", () => {
  const whatsapp = {
    listOrderIntents: jest.fn(),
    updateOrderIntents: jest.fn(),
    enqueueOutbox: jest.fn(),
  }
  const query = {
    graph: jest.fn(),
  }
  const container = {
    resolve: jest.fn((key: string) => {
      if (key === "whatsapp") return whatsapp
      if (key === ContainerRegistrationKeys.QUERY) return query
      throw new Error(`Unexpected key ${key}`)
    }),
  }

  beforeEach(() => {
    jest.clearAllMocks()
    query.graph.mockResolvedValue({
      data: [
        {
          id: "order-1",
          cart: {
            id: "cart-1",
            metadata: { whatsapp_order_intent_id: "intent-1" },
          },
        },
      ],
    })
    whatsapp.listOrderIntents.mockResolvedValue([
      { id: "intent-1", reservation_ids: ["reservation-1"] },
    ])
    mockedDeleteReservations.mockReturnValue({
      run: jest.fn().mockResolvedValue(undefined),
    } as never)
  })

  it("stores the completed order ID used by checkout status polling", async () => {
    await orderPlacedWhatsAppOutbox({
      event: { data: { id: "order-1" } },
      container,
    } as never)

    expect(whatsapp.updateOrderIntents).toHaveBeenCalledWith({
      selector: { id: "intent-1" },
      data: {
        status: "completed",
        completed_order_id: "order-1",
      },
    })
    expect(whatsapp.enqueueOutbox).toHaveBeenCalledWith(
      expect.objectContaining({
        eventKey: "order-confirmation:order-1",
      })
    )
  })
})
