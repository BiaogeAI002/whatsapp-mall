import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { processPendingWhatsAppInbox } from "../workflows/process-whatsapp-inbox"

export default async function processWhatsAppInboxJob(
  container: MedusaContainer
) {
  const results = await processPendingWhatsAppInbox(container)
  if (results.length) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .info(`Processed ${results.length} WhatsApp inbox event(s).`)
  }
}

export const config = {
  name: "process-whatsapp-inbox",
  schedule: "*/5 * * * * *",
}
