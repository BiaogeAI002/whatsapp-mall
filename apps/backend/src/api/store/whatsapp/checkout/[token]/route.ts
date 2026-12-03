import type {
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { verifyCheckoutToken } from "../../../../../modules/whatsapp/domain"
import { WHATSAPP_MODULE } from "../../../../../modules/whatsapp"
import type WhatsAppModuleService from "../../../../../modules/whatsapp/service"

/**
 * @oas [get] /store/whatsapp/checkout/{token}
 * operationId: ResolveWhatsAppCheckout
 * summary: Resolve a one-time WhatsApp checkout token to its Medusa cart.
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
 *     description: The checkout context.
 *   "401":
 *     description: The token is invalid or expired.
 */
export async function GET(
  req: MedusaRequest,
  res: MedusaResponse
) {
  const secret = requireEnv("CHECKOUT_TOKEN_SECRET")
  const parsed = verifyCheckoutToken(
    String(req.params.token),
    secret,
    new Date(),
    true
  )
  if (!parsed.ok) {
    res.status(parsed.reason === "expired" ? 410 : 401).json({
      code: parsed.reason,
      message_key: `checkout.${parsed.reason}`,
      retryable: false,
      correlation_id: req.requestId,
    })
    return
  }

  const whatsapp = req.scope.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const [intent] = await whatsapp.listOrderIntents(
    { id: parsed.intentId, cart_id: parsed.cartId },
    { take: 1 }
  )
  if (!intent || !["ready", "completed"].includes(intent.status)) {
    res.status(410).json({
      code: "checkout_not_ready",
      message_key: "checkout.not_ready",
      retryable: false,
      correlation_id: req.requestId,
    })
    return
  }
  if (intent.status !== "completed" && intent.expires_at <= new Date()) {
    res.status(410).json({
      code: "expired",
      message_key: "checkout.expired",
      retryable: false,
      correlation_id: req.requestId,
    })
    return
  }

  const { data: carts } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "email",
      "currency_code",
      "total",
      "items.id",
      "items.title",
      "items.quantity",
      "items.unit_price",
    ],
    filters: { id: parsed.cartId },
  })
  const cart = carts[0]
  if (!cart) {
    if (intent.status === "completed") {
      res.json({
        checkout: {
          intent_id: intent.id,
          cart_id: parsed.cartId,
          status: intent.status,
          order_id: intent.completed_order_id,
          currency_code: intent.currency_code,
          total: intent.recalculated_total,
          expires_at: intent.expires_at,
          items: [],
        },
      })
      return
    }
    res.status(404).json({
      code: "cart_not_found",
      message_key: "checkout.cart_not_found",
      retryable: false,
      correlation_id: req.requestId,
    })
    return
  }

  res.json({
    checkout: {
      intent_id: intent.id,
      cart_id: cart.id,
      status: intent.status,
      order_id: intent.completed_order_id,
      currency_code: cart.currency_code,
      total: Number(cart.total),
      expires_at: intent.expires_at,
      items: cart.items,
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
