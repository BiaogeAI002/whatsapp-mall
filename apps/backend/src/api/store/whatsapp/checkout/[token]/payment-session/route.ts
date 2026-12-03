import type {
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import {
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows"
import { verifyCheckoutToken } from "../../../../../../modules/whatsapp/domain"

/**
 * @oas [post] /store/whatsapp/checkout/{token}/payment-session
 * operationId: CreateWhatsAppStripeSession
 * summary: Create a Stripe Payment Element session for a WhatsApp cart.
 * x-authenticated: false
 * tags:
 *   - WhatsApp
 * parameters:
 *   - in: path
 *     name: token
 *     required: true
 *     schema:
 *       type: string
 * responses:
 *   "200":
 *     description: Stripe client secret and payment collection ID.
 *   "503":
 *     description: Stripe test credentials are not configured.
 */
export async function POST(
  req: MedusaRequest,
  res: MedusaResponse
) {
  if (!process.env.STRIPE_API_KEY) {
    res.status(503).json({
      code: "stripe_not_configured",
      message_key: "payment.stripe_not_configured",
      retryable: false,
      correlation_id: req.requestId,
    })
    return
  }

  const parsed = verifyCheckoutToken(
    String(req.params.token),
    requireEnv("CHECKOUT_TOKEN_SECRET")
  )
  if (!parsed.ok) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      `Checkout token is ${parsed.reason}.`
    )
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["id", "payment_collection.id"],
    filters: { id: parsed.cartId },
  })
  let paymentCollectionId = carts[0]?.payment_collection?.id
  if (!paymentCollectionId) {
    const { result: paymentCollection } =
      await createPaymentCollectionForCartWorkflow(req.scope).run({
        input: {
          cart_id: parsed.cartId,
          metadata: {
            whatsapp_order_intent_id: parsed.intentId,
          },
        },
      })
    paymentCollectionId = paymentCollection.id
  }

  let session: {
    id: string
    provider_id: string
    data?: Record<string, unknown>
  }
  try {
    const result = await createPaymentSessionsWorkflow(req.scope).run({
      input: {
        payment_collection_id: paymentCollectionId,
        provider_id: "pp_stripe_stripe",
      },
    })
    session = result.result
  } catch {
    res.status(503).json({
      code: "stripe_unavailable",
      message_key: "payment.stripe_unavailable",
      retryable: true,
      correlation_id: req.requestId,
    })
    return
  }

  res.json({
    payment: {
      session_id: session.id,
      provider_id: session.provider_id,
      client_secret: session.data?.client_secret,
    },
  })
}

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${name} is required.`
    )
  }
  return value
}
