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
import {
  hashCheckoutNonce,
  verifyCheckoutToken,
} from "../../../../../../modules/whatsapp/domain"
import { WHATSAPP_MODULE } from "../../../../../../modules/whatsapp"
import type WhatsAppModuleService from "../../../../../../modules/whatsapp/service"
import { retrieveStripePaymentIntent } from "../../../../../../modules/whatsapp/stripe-client"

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
  const whatsapp = req.scope.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const [intent] = await whatsapp.listOrderIntents(
    { id: parsed.intentId, cart_id: parsed.cartId },
    { take: 1 }
  )
  if (
    !intent ||
    intent.status !== "ready" ||
    intent.checkout_nonce_hash !== hashCheckoutNonce(parsed.nonce) ||
    intent.expires_at <= new Date()
  ) {
    res.status(409).json({
      code: "checkout_not_ready",
      message_key: "checkout.not_ready",
      retryable: false,
      correlation_id: req.requestId,
    })
    return
  }

  const loadCart = async () => {
    const { data: carts } = await query.graph({
      entity: "cart",
      fields: [
        "id",
        "payment_collection.id",
        "payment_collection.payment_sessions.id",
        "payment_collection.payment_sessions.provider_id",
        "payment_collection.payment_sessions.data",
        "payment_collection.payment_sessions.status",
      ],
      filters: { id: parsed.cartId },
    })
    return carts[0]
  }

  const existingPayment = async () => {
    const cart = await loadCart()
    const session = cart?.payment_collection?.payment_sessions?.find(
      (candidate) =>
        candidate?.provider_id === "pp_stripe_stripe" &&
        ["pending", "requires_more", "authorized", "captured", "pending_authorization"].includes(
          candidate.status
        )
    )
    const clientSecret = session?.data?.client_secret
    const paymentIntentId = getPaymentIntentId(session?.data)
    if (
      !session ||
      typeof clientSecret !== "string" ||
      typeof paymentIntentId !== "string"
    ) {
      return undefined
    }
    const paymentIntent = await retrieveStripePaymentIntent(paymentIntentId)
    if (paymentIntent.status === "canceled") {
      return undefined
    }
    return {
      session_id: session.id,
      provider_id: session.provider_id,
      client_secret: clientSecret,
      stripe_payment_intent_id: paymentIntentId,
    }
  }

  let reusablePayment:
    | Awaited<ReturnType<typeof existingPayment>>
    | undefined
  try {
    reusablePayment = await existingPayment()
  } catch {
    res.status(503).json({
      code: "stripe_unavailable",
      message_key: "payment.stripe_unavailable",
      retryable: true,
      correlation_id: req.requestId,
    })
    return
  }
  if (reusablePayment) {
    await whatsapp.recordPaymentSession({
      intentId: parsed.intentId,
      paymentSessionId: reusablePayment.session_id,
      stripePaymentIntentId: reusablePayment.stripe_payment_intent_id,
    })
    res.json({
      payment: {
        session_id: reusablePayment.session_id,
        provider_id: reusablePayment.provider_id,
        client_secret: reusablePayment.client_secret,
      },
    })
    return
  }

  const nonceHash = hashCheckoutNonce(parsed.nonce)
  const claimed = await whatsapp.claimCheckoutNonce({
    intentId: parsed.intentId,
    nonceHash,
  })
  if (!claimed) {
    res.status(409).json({
      code: "checkout_nonce_used",
      message_key: "checkout.nonce_used",
      retryable: false,
      correlation_id: req.requestId,
    })
    return
  }

  let session: {
    id: string
    provider_id: string
    data?: Record<string, unknown>
  }
  try {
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

    const result = await createPaymentSessionsWorkflow(req.scope).run({
      input: {
        payment_collection_id: paymentCollectionId,
        provider_id: "pp_stripe_stripe",
        data: {
          metadata: {
            whatsapp_order_intent_id: parsed.intentId,
            whatsapp_cart_id: parsed.cartId,
            whatsapp_instance_id:
              process.env.INSTANCE_ID ?? intent.instance_id,
          },
        },
      },
    })
    session = result.result
    if (!session.data?.client_secret) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Stripe payment session did not return a client secret."
      )
    }
  } catch {
    await whatsapp.releaseCheckoutNonce({
      intentId: parsed.intentId,
      nonceHash,
    })
    res.status(503).json({
      code: "stripe_unavailable",
      message_key: "payment.stripe_unavailable",
      retryable: true,
      correlation_id: req.requestId,
    })
    return
  }

  const stripePaymentIntentId =
    getPaymentIntentId(session.data)
  await whatsapp.recordPaymentSession({
    intentId: parsed.intentId,
    paymentSessionId: session.id,
    stripePaymentIntentId,
  })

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

function getPaymentIntentId(
  data: Record<string, unknown> | undefined
): string | undefined {
  if (typeof data?.id === "string") {
    return data.id
  }
  const clientSecret = data?.client_secret
  if (typeof clientSecret === "string" && clientSecret.startsWith("pi_")) {
    return clientSecret.split("_secret_")[0]
  }
  return undefined
}
