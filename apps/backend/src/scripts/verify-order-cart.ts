import type { ExecArgs } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

export default async function verifyOrderCartQuery({ container }: ExecArgs) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { data: links } = await query.graph({
    entity: "order_cart",
    fields: ["cart_id", "order_id"],
    filters: {},
  })

  const link = links.find((candidate) => candidate.cart_id && candidate.order_id)
  if (!link) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "No order_cart link is available for the T01 smoke verification."
    )
  }

  logger.info(
    JSON.stringify({
      event: "t01.order_cart.query.verified",
      cart_id: link.cart_id,
      order_id: link.order_id,
    })
  )
}
