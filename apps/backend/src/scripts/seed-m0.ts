import type { ExecArgs } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createStockLocationsWorkflow,
  createStoresWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import { WHATSAPP_MODULE } from "../modules/whatsapp"
import type WhatsAppModuleService from "../modules/whatsapp/service"

const INSTANCE_ID = process.env.INSTANCE_ID || "local-t01"
const PRODUCT_HANDLE = "whatsapp-mall-t01-alpha"
const VARIANT_SKU = "T01-ALPHA"
const RETAILER_ID = "t01-alpha"

export default async function seedM0({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const whatsapp = container.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const link = container.resolve(ContainerRegistrationKeys.LINK)

  const { data: existingChannels } = await query.graph({
    entity: "sales_channel",
    fields: ["id", "name"],
  })
  let salesChannel: { id: string } | undefined = existingChannels[0]
  if (!salesChannel) {
    const { result } = await createSalesChannelsWorkflow(container).run({
      input: {
        salesChannelsData: [
          {
            name: "WhatsApp Direct",
            description: "Sales channel for the T01 WhatsApp minimum chain.",
          },
        ],
      },
    })
    salesChannel = result[0]
  }
  if (!salesChannel) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Unable to create the T01 sales channel."
    )
  }

  const { data: existingKeys } = await query.graph({
    entity: "api_key",
    fields: ["id", "title", "type"],
  })
  if (!existingKeys.some((key) => key.type === "publishable")) {
    const { result: keys } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          {
            title: "T01 Storefront",
            type: "publishable",
            created_by: "m0-seed",
          },
        ],
      },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: {
        id: keys[0].id,
        add: [salesChannel.id],
      },
    })
  }

  const { data: existingStores } = await query.graph({
    entity: "store",
    fields: ["id"],
  })
  if (!existingStores[0]) {
    await createStoresWorkflow(container).run({
      input: {
        stores: [
          {
            name: "WhatsApp Mall T01",
            supported_currencies: [
              { currency_code: "eur", is_default: true },
              { currency_code: "usd", is_default: false },
            ],
            default_sales_channel_id: salesChannel.id,
          },
        ],
      },
    })
  }

  const { data: existingRegions } = await query.graph({
    entity: "region",
    fields: ["id", "name", "currency_code"],
  })
  let region: { id: string } | undefined = existingRegions.find(
    (candidate) => candidate.currency_code === "eur"
  )
  if (!region) {
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: "T01 Europe",
            currency_code: "eur",
            countries: ["se"],
            payment_providers: ["pp_system_default", "pp_stripe_stripe"],
          },
        ],
      },
    })
    region = result[0]
  }
  if (!region) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Unable to create or resolve the T01 Region."
    )
  }

  // The migration seed enables only manual payments. T01 must exercise the
  // official Stripe provider, so keep both COD and Stripe available in the
  // local Region while preserving its existing countries and currency.
  await updateRegionsWorkflow(container).run({
    input: {
      selector: { id: region.id },
      update: {
        payment_providers: [
          "pp_system_default",
          ...(process.env.STRIPE_API_KEY ? ["pp_stripe_stripe"] : []),
        ],
      },
    },
  })

  const { data: existingTaxRegions } = await query.graph({
    entity: "tax_region",
    fields: ["id", "country_code"],
  })
  if (!existingTaxRegions.some((candidate) => candidate.country_code === "se")) {
    await createTaxRegionsWorkflow(container).run({
      input: [{ country_code: "se", provider_id: "tp_system" }],
    })
  }

  const { data: existingLocations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name"],
  })
  let stockLocation: { id: string } | undefined = existingLocations[0]
  if (!stockLocation) {
    const { result } = await createStockLocationsWorkflow(container).run({
      input: {
        locations: [
          {
            name: "T01 Digital Warehouse",
            address: {
              city: "Stockholm",
              country_code: "SE",
              address_1: "Local verification only",
            },
          },
        ],
      },
    })
    stockLocation = result[0]
    if (!stockLocation) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Unable to create the T01 stock location."
      )
    }
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: {
        id: stockLocation.id,
        add: [salesChannel.id],
      },
    })
  }

  const { data: existingProducts } = await query.graph({
    entity: "product",
    fields: ["id", "handle"],
  })
  const { data: shippingProfiles } = await query.graph({
    entity: "shipping_profile",
    fields: ["id", "type"],
  })
  const shippingProfile =
    shippingProfiles.find((candidate) => candidate.type === "default") ??
    shippingProfiles[0]
  if (!shippingProfile) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "No shipping profile is available for the T01 product."
    )
  }

  if (!existingProducts.some((product) => product.handle === PRODUCT_HANDLE)) {
    await createProductsWorkflow(container).run({
      input: {
        products: [
          {
            title: "T01 Verification Product",
            handle: PRODUCT_HANDLE,
            description:
              "Local-only product used to verify the WhatsApp order-to-Medusa chain.",
            status: ProductStatus.PUBLISHED,
            shipping_profile_id: shippingProfile.id,
            thumbnail:
              "https://medusa-public-images.s3.eu-west-1.amazonaws.com/coffee-mug.png",
            images: [
              {
                url: "https://medusa-public-images.s3.eu-west-1.amazonaws.com/coffee-mug.png",
              },
            ],
            sales_channels: [{ id: salesChannel.id }],
            options: [{ title: "Format", values: ["Digital"] }],
            variants: [
              {
                title: "Digital",
                sku: VARIANT_SKU,
                manage_inventory: true,
                options: { Format: "Digital" },
                prices: [
                  { amount: 25, currency_code: "eur" },
                  { amount: 27, currency_code: "usd" },
                ],
              },
            ],
          },
        ],
      },
    })
    logger.info(`Created T01 product ${PRODUCT_HANDLE}.`)
  }

  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: ["id", "sku", "product.id", "product.handle"],
    filters: { sku: VARIANT_SKU },
  })
  const variant = variants[0]
  if (!variant) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Variant ${VARIANT_SKU} was not created.`
    )
  }

  if (!variant.product?.id) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Variant ${VARIANT_SKU} has no linked product.`
    )
  }
  const productId = variant.product.id
  const { data: productShippingProfiles } = await query.graph({
    entity: "product_shipping_profile",
    fields: ["product_id", "shipping_profile_id"],
    filters: { product_id: productId },
  })
  if (!productShippingProfiles.some((relation) => relation.shipping_profile_id)) {
    await link.create({
      [Modules.PRODUCT]: { product_id: productId },
      [Modules.FULFILLMENT]: { shipping_profile_id: shippingProfile.id },
    })
  }

  const { data: inventoryItems } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "sku", "location_levels.location_id"],
    filters: { sku: VARIANT_SKU },
  })
  const inventoryItem = inventoryItems[0]
  if (!inventoryItem) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Inventory item ${VARIANT_SKU} was not created.`
    )
  }

  if (!inventoryItem.location_levels?.length) {
    await createInventoryLevelsWorkflow(container).run({
      input: {
        inventory_levels: [
          {
            inventory_item_id: inventoryItem.id,
            location_id: stockLocation.id,
            stocked_quantity: 10,
          },
        ],
      },
    })
  }

  await whatsapp.createRetailerMappingIfMissing({
    instanceId: INSTANCE_ID,
    productRetailerId: RETAILER_ID,
    variantId: variant.id,
    sku: VARIANT_SKU,
  })

  logger.info(
    JSON.stringify({
      event: "m0.seed.complete",
      product_handle: PRODUCT_HANDLE,
      variant_id: variant.id,
      sku: VARIANT_SKU,
      product_retailer_id: RETAILER_ID,
      region_id: region.id,
      stock_location_id: stockLocation.id,
    })
  )
}
