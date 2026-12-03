import {
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows"
import {
  ContainerRegistrationKeys,
} from "@medusajs/framework/utils"
import {
  createCheckoutToken,
  hashCheckoutNonce,
} from "../../../../../modules/whatsapp/domain"
import { retrieveStripePaymentIntent } from "../../../../../modules/whatsapp/stripe-client"
import { GET } from "../[token]/route"
import { POST } from "../[token]/payment-session/route"

jest.mock("../../../../../modules/whatsapp/stripe-client", () => ({
  retrieveStripePaymentIntent: jest.fn(),
}))

jest.mock("@medusajs/medusa/core-flows", () => ({
  createPaymentCollectionForCartWorkflow: jest.fn(),
  createPaymentSessionsWorkflow: jest.fn(),
}))

const mockedCreatePaymentCollection = jest.mocked(
  createPaymentCollectionForCartWorkflow
)
const mockedCreatePaymentSessions = jest.mocked(createPaymentSessionsWorkflow)
const mockedRetrievePaymentIntent = jest.mocked(retrieveStripePaymentIntent)

describe("WhatsApp checkout routes", () => {
  const secret = "checkout-route-test-secret"
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000)
  const token = createCheckoutToken(
    { intentId: "intent-1", cartId: "cart-1", expiresAt },
    secret,
    "nonce-1"
  )
  const whatsapp = {
    listOrderIntents: jest.fn(),
    claimCheckoutNonce: jest.fn(),
    releaseCheckoutNonce: jest.fn(),
    recordPaymentSession: jest.fn(),
  }
  const query = {
    graph: jest.fn(),
  }
  const scope = {
    resolve: jest.fn((key: string) => {
      if (key === ContainerRegistrationKeys.QUERY) return query
      if (key === "whatsapp") return whatsapp
      throw new Error(`Unexpected scope key ${key}`)
    }),
  }

  function response() {
    const res = {
      statusCode: 200,
      body: undefined as unknown,
      status: jest.fn((code: number) => {
        res.statusCode = code
        return res
      }),
      json: jest.fn((body: unknown) => {
        res.body = body
        return res
      }),
    }
    return res
  }

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.CHECKOUT_TOKEN_SECRET = secret
    process.env.STRIPE_API_KEY = "sk_test_local"
  })

  it("keeps checkout status readable after the one-time nonce is consumed", async () => {
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "ready",
        cart_id: "cart-1",
        checkout_nonce_consumed_at: new Date(),
        completed_order_id: null,
        currency_code: "eur",
        recalculated_total: 60,
        expires_at: expiresAt,
      },
    ])
    query.graph.mockResolvedValue({
      data: [
        {
          id: "cart-1",
          email: "buyer@example.invalid",
          currency_code: "eur",
          total: 60,
          items: [],
        },
      ],
    })
    const res = response()

    await GET(
      { params: { token }, scope, requestId: "request-1" } as never,
      res as never
    )

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual(
      expect.objectContaining({
        checkout: expect.objectContaining({
          status: "ready",
          total: 60,
        }),
      })
    )
  })

  it("shows a completed order after a delayed 3DS return", async () => {
    const expiredToken = createCheckoutToken(
      {
        intentId: "intent-1",
        cartId: "cart-1",
        expiresAt: new Date(Date.now() - 60_000),
      },
      secret,
      "nonce-expired"
    )
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "completed",
        cart_id: "cart-1",
        completed_order_id: "order-1",
        currency_code: "eur",
        recalculated_total: 60,
        expires_at: new Date(Date.now() - 60_000),
      },
    ])
    query.graph.mockResolvedValue({
      data: [
        {
          id: "cart-1",
          email: "buyer@example.invalid",
          currency_code: "eur",
          total: 60,
          items: [],
        },
      ],
    })
    const res = response()

    await GET(
      {
        params: { token: expiredToken },
        scope,
        requestId: "request-expired",
      } as never,
      res as never
    )

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual(
      expect.objectContaining({
        checkout: expect.objectContaining({
          status: "completed",
          order_id: "order-1",
        }),
      })
    )
  })

  it("rejects a second payment-session claim without creating a PaymentIntent", async () => {
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        status: "ready",
        checkout_nonce_hash: hashCheckoutNonce("nonce-1"),
        expires_at: expiresAt,
      },
    ])
    query.graph
      .mockResolvedValueOnce({
        data: [{ id: "cart-1", payment_collection: null }],
      })
      .mockResolvedValueOnce({
        data: [{ id: "cart-1", payment_collection: null }],
      })
      .mockResolvedValueOnce({
        data: [{ id: "cart-1", payment_collection: null }],
      })
    whatsapp.claimCheckoutNonce
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    mockedCreatePaymentCollection.mockReturnValue({
      run: jest.fn().mockResolvedValue({
        result: { id: "payment-collection-1" },
      }),
    } as never)
    mockedCreatePaymentSessions.mockReturnValue({
      run: jest.fn().mockResolvedValue({
        result: {
          id: "payment-session-1",
          provider_id: "pp_stripe_stripe",
          data: { id: "pi_1", client_secret: "secret-1" },
        },
      }),
    } as never)

    const first = response()
    await POST(
      { params: { token }, scope, requestId: "request-1" } as never,
      first as never
    )
    const second = response()
    await POST(
      { params: { token }, scope, requestId: "request-2" } as never,
      second as never
    )

    expect(first.statusCode).toBe(200)
    expect(second.statusCode).toBe(409)
    expect(second.body).toEqual(
      expect.objectContaining({ code: "checkout_nonce_used" })
    )
    expect(mockedCreatePaymentSessions).toHaveBeenCalledTimes(1)
  })

  it("returns retryable 503 when Stripe cannot validate an existing session", async () => {
    whatsapp.listOrderIntents.mockResolvedValue([
      {
        id: "intent-1",
        instance_id: "local-t01",
        status: "ready",
        checkout_nonce_hash: hashCheckoutNonce("nonce-1"),
        expires_at: expiresAt,
      },
    ])
    query.graph.mockResolvedValue({
      data: [
        {
          id: "cart-1",
          payment_collection: {
            id: "payment-collection-1",
            payment_sessions: [
              {
                id: "payment-session-1",
                provider_id: "pp_stripe_stripe",
                status: "pending",
                data: { id: "pi_1", client_secret: "secret-1" },
              },
            ],
          },
        },
      ],
    })
    mockedRetrievePaymentIntent.mockRejectedValue(
      new Error("Stripe unavailable")
    )
    const res = response()

    await POST(
      { params: { token }, scope, requestId: "request-stripe-down" } as never,
      res as never
    )

    expect(res.statusCode).toBe(503)
    expect(res.body).toEqual(
      expect.objectContaining({
        code: "stripe_unavailable",
        retryable: true,
      })
    )
  })
})
