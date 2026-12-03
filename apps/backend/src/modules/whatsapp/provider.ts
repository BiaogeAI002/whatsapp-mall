export type WhatsAppTemplateMessage = {
  to: string
  template: string
  language: string
  variables: Record<string, string>
}

export interface WhatsAppProvider {
  sendTemplate(message: WhatsAppTemplateMessage): Promise<{
    providerMessageId: string
  }>
}

export class LoggingWhatsAppProvider implements WhatsAppProvider {
  async sendTemplate(message: WhatsAppTemplateMessage) {
    const providerMessageId = `simulated_${Date.now()}`
    console.log(
      JSON.stringify({
        level: "info",
        service: "whatsapp-provider",
        mode: "simulation",
        provider_message_id: providerMessageId,
        template: message.template,
        language: message.language,
        recipient_suffix: message.to.slice(-4),
      })
    )
    return { providerMessageId }
  }
}
