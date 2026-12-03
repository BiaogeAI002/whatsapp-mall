import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import {
  addShippingMethodToCartWorkflow,
  createCartWorkflow,
  createReservationsWorkflow,
} from "@medusajs/medusa/core-flows"
import {
  createCheckoutToken,
  extractOfficialOrderMessages,
  type MetaOrderItem,
  type MetaPayload,
} from "../modules/whatsapp/domain"
import {
  WHATSAPP_MODULE,
} from "../modules/whatsapp"
import type WhatsAppModuleService from "../modules/whatsapp/service"

const QUOTE_TTL_MS = 30 * 60 * 1000

export async function processInboxEvent(
  container: MedusaContainer,
  eventId: string,
  now = new Date()
) {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const [event] = await whatsapp.listInboxEvents({ id: eventId }, { take: 1 })

  if (!event || event.processing_status !== "pending") {
    return { status: "skipped" as const }
  }
  if (!(await whatsapp.claimInboxEvent(event.id))) {
    return { status: "claimed_elsewhere" as const }
  }

  const messages = extractOfficialOrderMessages(
    event.payload as MetaPayload,
    event.instance_id
  )
  const message = messages.find((candidate) => candidate.messageId === event.message_id)
  if (!message) {
    await whatsapp.markInboxProcessed({
      eventId: event.id,
      status: "ignored",
      error: "No supported WhatsApp order message was found.",
    })
    return { status: "ignored" as const }
  }

  const currencyCodes = [...new Set(message.items.map((item) => item.currency))]
  if (currencyCodes.length !== 1) {
    const error = "WhatsApp order contains mixed currencies."
    await whatsapp.markOrderIntentFailed({
      intentId: (
        await whatsapp.createOrderIntent({
          inboxEventId: event.id,
          message,
          currencyCode: currencyCodes[0] ?? "usd",
          metaTotal: sumMetaTotal(message),
          expiresAt: new Date(now.getTime() + QUOTE_TTL_MS),
        })
      ).intent.id,
      code: "mixed_currency",
      message: error,
    })
    await whatsapp.markInboxProcessed({
      eventId: event.id,
      status: "failed",
      error,
    })
    return { status: "failed" as const, error }
  }

  const currencyCode = currencyCodes[0]
  const expiresAt = new Date(now.getTime() + QUOTE_TTL_MS)
  const { intent } = await whatsapp.createOrderIntent({
    inboxEventId: event.id,
    message,
    currencyCode,
    metaTotal: sumMetaTotal(message),
    expiresAt,
  })

  if (intent.status === "ready") {
    await whatsapp.markInboxProcessed({ eventId: event.id, status: "processed" })
    return { status: "duplicate_ready" as const, intentId: intent.id }
  }

  try {
    const mappedItems: Array<{
      item: MetaOrderItem
      mapping: { variant_id: string; sku: string }
    }> = []
    for (const item of message.items) {
      const mapping = await whatsapp.getRetailerMapping({
        instanceId: message.instanceId,
        catalogId: message.catalogId,
        productRetailerId: item.product_retailer_id,
      })
      if (!mapping) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `No variant mapping for product_retailer_id=${item.product_retailer_id}.`
        )
      }
      mappedItems.push({ item, mapping })
    }

    const { data: regions } = await query.graph({
      entity: "region",
      fields: ["id", "currency_code"],
      filters: { currency_code: currencyCode },
    })
    const region = regions[0]
    if (!region) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `No Medusa Region found for currency ${currencyCode}.`
      )
    }

    const { result: cart } = await createCartWorkflow(container).run({
      input: {
        region_id: region.id,
        email: `whatsapp-${hashRecipient(message.customerKey)}@example.invalid`,
        items: mappedItems.map(({ item, mapping }) => ({
          variant_id: mapping.variant_id,
          quantity: item.quantity,
        })),
        metadata: {
          whatsapp_order_intent_id: intent.id,
          whatsapp_waba_id: message.wabaId,
          whatsapp_message_id: message.messageId,
        },
      },
    })
    const { data: shippingOptions } = await query.graph({
      entity: "shipping_option",
      fields: ["id", "name"],
      filters: { name: "Standard Shipping" },
    })
    const shippingOption = shippingOptions[0]
    if (!shippingOption) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No Standard Shipping option is configured for the T01 region."
      )
    }
    await addShippingMethodToCartWorkflow(container).run({
      input: {
        cart_id: cart.id,
        options: [{ id: shippingOption.id }],
      },
    })

    const { data: cartSnapshots } = await query.graph({
      entity: "cart",
      fields: [
        "id",
        "total",
        "currency_code",
        "items.id",
        "items.variant_id",
      ],
      filters: { id: cart.id },
    })
    const cartTotal = Number(cartSnapshots[0]?.total)
    if (!Number.isFinite(cartTotal)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Medusa did not return a numeric total for cart ${cart.id}.`
      )
    }

    const { data: locations } = await query.graph({
      entity: "stock_location",
      fields: ["id"],
    })
    const locationId = process.env.M0_STOCK_LOCATION_ID || locations[0]?.id
    if (!locationId) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No stock location is available for inventory reservation."
      )
    }

    const reservationInput: Array<{
      inventory_item_id: string
      location_id: string
      quantity: number
      line_item_id?: string
      external_id: string
      description: string
      created_by: string
      metadata: Record<string, unknown>
    }> = []
    for (const { item, mapping } of mappedItems) {
      const { data: inventoryItems } = await query.graph({
        entity: "inventory_item",
        fields: ["id", "sku"],
        filters: { sku: mapping.sku },
      })
      const inventoryItem = inventoryItems[0]
      if (!inventoryItem) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `No inventory item found for SKU ${mapping.sku}.`
        )
      }

      const lineItem = cartSnapshots[0]?.items?.find(
        (candidate) => candidate?.variant_id === mapping.variant_id
      )
      reservationInput.push({
        inventory_item_id: inventoryItem.id,
        location_id: locationId,
        quantity: item.quantity,
        line_item_id: lineItem?.id,
        external_id: intent.id,
        description: `WhatsApp checkout reservation for ${intent.id}`,
        created_by: "whatsapp-mall-t01",
        metadata: {
          order_intent_id: intent.id,
          expires_at: expiresAt.toISOString(),
        },
      })
    }

    const { result: reservations } = await createReservationsWorkflow(container).run({
      input: { reservations: reservationInput },
    })

    const secret = requireEnv("CHECKOUT_TOKEN_SECRET")
    const checkoutToken = createCheckoutToken(
      {
        intentId: intent.id,
        cartId: cart.id,
        expiresAt,
      },
      secret
    )
    const checkoutBaseUrl = requireEnv("CHECKOUT_BASE_URL").replace(/\/$/, "")
    const checkoutUrl = `${checkoutBaseUrl}/checkout?token=${encodeURIComponent(checkoutToken)}`

    await whatsapp.markOrderIntentReady({
      intentId: intent.id,
      cartId: cart.id,
      cartTotal,
      reservationIds: reservations.map((reservation) => reservation.id),
      checkoutUrl,
    })

    await whatsapp.enqueueOutbox({
      eventKey: `checkout-link:${intent.id}`,
      topic: "whatsapp.checkout_link.ready",
      payload: {
        intent_id: intent.id,
        customer_key: message.customerKey,
        checkout_url: checkoutUrl,
        expires_at: expiresAt.toISOString(),
        amount: cartTotal,
        currency_code: cart.currency_code,
      },
    })

    await whatsapp.markInboxProcessed({ eventId: event.id, status: "processed" })

    return {
      status: "ready" as const,
      intentId: intent.id,
      cartId: cart.id,
      reservationIds: reservations.map((reservation) => reservation.id),
      checkoutUrl,
    }
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error)
    logger.error(
      `WhatsApp inbox ${event.id} failed: ${
        error instanceof Error ? error.stack ?? messageText : messageText
      }`
    )
    await whatsapp.markOrderIntentFailed({
      intentId: intent.id,
      code: "order_intent_processing_failed",
      message: messageText,
    })
    await whatsapp.markInboxProcessed({
      eventId: event.id,
      status: "failed",
      error: messageText,
    })
    return { status: "failed" as const, error: messageText }
  }
}

export async function processPendingWhatsAppInbox(
  container: MedusaContainer,
  now = new Date()
) {
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const events = await whatsapp.pendingInboxEvents(20)
  const results: Array<Awaited<ReturnType<typeof processInboxEvent>>> = []
  for (const event of events) {
    results.push(await processInboxEvent(container, event.id, now))
  }
  return results
}

function sumMetaTotal(message: {
  items: Array<{ item_price: number; quantity: number }>
}): number {
  return message.items.reduce(
    (sum, item) => sum + item.item_price * item.quantity,
    0
  )
}

function hashRecipient(value: string): string {
  return Buffer.from(value).toString("hex").slice(0, 24)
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
