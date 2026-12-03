const { loadEnv, defineConfig } = require("@medusajs/framework/utils")
const path = require("node:path")

loadEnv(process.env.NODE_ENV || "development", process.cwd())

const whatsappModulePath =
  process.env.MEDUSA_USE_COMPILED_MODULES === "true"
    ? path.resolve(process.cwd(), ".medusa/server/src/modules/whatsapp")
    : "./src/modules/whatsapp"

const paymentProviders = process.env.STRIPE_API_KEY
  ? [
      {
        resolve: "@medusajs/payment-stripe",
        id: "stripe",
        options: {
          apiKey: process.env.STRIPE_API_KEY,
          webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
          capture: true,
        },
      },
    ]
  : []

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    redisUrl: process.env.REDIS_URL,
    http: {
      storeCors: process.env.STORE_CORS,
      adminCors: process.env.ADMIN_CORS,
      authCors: process.env.AUTH_CORS,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    },
  },
  modules: [
    {
      resolve: whatsappModulePath,
    },
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: paymentProviders,
      },
    },
  ],
})
