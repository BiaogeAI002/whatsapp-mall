import { defineMiddlewares } from "@medusajs/framework/http"

export default defineMiddlewares({
  routes: [
    {
      method: ["POST"],
      matcher: "/webhooks/whatsapp",
      bodyParser: {
        preserveRawBody: true,
        sizeLimit: "1mb",
      },
    },
  ],
})
