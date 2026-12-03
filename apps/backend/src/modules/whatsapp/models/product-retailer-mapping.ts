import { model } from "@medusajs/framework/utils"

export const WhatsAppProductRetailerMapping = model
  .define("whatsapp_product_retailer_mapping", {
    id: model.id().primaryKey(),
    mapping_key: model.text().unique(),
    instance_id: model.text(),
    catalog_id: model.text().nullable(),
    product_retailer_id: model.text(),
    variant_id: model.text(),
    sku: model.text(),
    active: model.boolean().default(true),
  })
  .indexes([
    {
      on: ["instance_id", "catalog_id", "product_retailer_id"],
    },
  ])

export default WhatsAppProductRetailerMapping
