import type { ExecArgs } from "@medusajs/framework/types"
import { expirePendingWhatsAppQuotes } from "../workflows/expire-whatsapp-quotes"

export default async function expireQuotes({ args, container }: ExecArgs) {
  const now = args[0] ? new Date(args[0]) : new Date()
  const expired = await expirePendingWhatsAppQuotes(container, now)

  console.log(
    JSON.stringify({
      event: "whatsapp.quotes.expired",
      now: now.toISOString(),
      expired,
    })
  )
}
