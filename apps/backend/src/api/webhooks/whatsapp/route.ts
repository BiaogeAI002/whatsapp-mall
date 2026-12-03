import type {
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import {
  extractOfficialOrderMessages,
  verifyMetaSignature,
  type MetaPayload,
} from "../../../modules/whatsapp/domain"
import { WHATSAPP_MODULE } from "../../../modules/whatsapp"
import type WhatsAppModuleService from "../../../modules/whatsapp/service"
import { processInboxEvent } from "../../../workflows/process-whatsapp-inbox"

/**
 * @oas [get] /webhooks/whatsapp
 * operationId: VerifyWhatsAppWebhook
 * summary: Verify a Meta WhatsApp webhook subscription.
 * x-authenticated: false
 * tags:
 *   - WhatsApp
 * responses:
 *   "200":
 *     description: The challenge value expected by Meta.
 *   "403":
 *     description: The verification token is invalid.
 */
export async function GET(
  req: MedusaRequest,
  res: MedusaResponse
) {
  const mode = req.query["hub.mode"]
  const token = req.query["hub.verify_token"]
  const challenge = req.query["hub.challenge"]
  const expected = process.env.WHATSAPP_VERIFY_TOKEN

  if (mode !== "subscribe" || !expected || token !== expected) {
    res.sendStatus(403)
    return
  }

  res.status(200).send(String(challenge ?? ""))
}

/**
 * @oas [post] /webhooks/whatsapp
 * operationId: ReceiveWhatsAppWebhook
 * summary: Receive a signed Meta WhatsApp webhook.
 * x-authenticated: false
 * tags:
 *   - WhatsApp
 * responses:
 *   "200":
 *     description: The webhook was durably recorded in the inbox.
 *   "401":
 *     description: The X-Hub-Signature-256 header is invalid.
 */
export async function POST(
  req: MedusaRequest,
  res: MedusaResponse
) {
  const appSecret = process.env.WHATSAPP_APP_SECRET
  const allowUnsigned =
    process.env.WHATSAPP_ALLOW_UNSIGNED_TEST_PAYLOADS === "true"
  const signature = req.headers["x-hub-signature-256"] as string | undefined

  if (
    !allowUnsigned &&
    !verifyMetaSignature(req.rawBody, signature, appSecret)
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Invalid X-Hub-Signature-256."
    )
  }

  const payload = req.body as MetaPayload
  const instanceId = process.env.INSTANCE_ID || "local-t01"
  const messages = extractOfficialOrderMessages(payload, instanceId)
  const expectedWabaId = process.env.WHATSAPP_WABA_ID
  const expectedPhoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (
    messages.some(
      (message) =>
        (expectedWabaId && message.wabaId !== expectedWabaId) ||
        (expectedPhoneNumberId &&
          message.phoneNumberId !== expectedPhoneNumberId)
    )
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "WhatsApp WABA or phone number does not match this instance."
    )
  }
  const whatsapp = req.scope.resolve<WhatsAppModuleService>(WHATSAPP_MODULE)
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const recorded: Array<{ event_id: string; duplicate: boolean }> = []

  for (const message of messages) {
    const result = await whatsapp.recordInbound({
      instanceId,
      wabaId: message.wabaId,
      messageId: message.messageId,
      eventType: "order",
      payload: payload as Record<string, unknown>,
    })
    recorded.push({
      event_id: result.event.id,
      duplicate: result.duplicate,
    })

    if (!result.duplicate) {
      void processInboxEvent(req.scope, result.event.id).catch((error) => {
        logger.error(
          `WhatsApp inbox processing failed after acknowledgement: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      })
    }
  }

  res.status(200).json({
    received: true,
    events: recorded,
  })
}
