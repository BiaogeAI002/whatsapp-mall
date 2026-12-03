import type { MedusaContainer } from "@medusajs/framework/types"
import { expirePendingWhatsAppQuotes } from "../workflows/expire-whatsapp-quotes"

export default async function expireWhatsAppQuotesJob(
  container: MedusaContainer
) {
  await expirePendingWhatsAppQuotes(container)
}

export const config = {
  name: "expire-whatsapp-quotes",
  schedule: "* * * * *",
}
