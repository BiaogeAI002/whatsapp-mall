const {
  loadEnv,
  defineConfig,
  MedusaError,
} = require("@medusajs/framework/utils")
const path = require("node:path")

loadEnv(process.env.NODE_ENV || "development", process.cwd())

function assertProductionConfiguration() {
  if (process.env.NODE_ENV !== "production") {
    return
  }

  const requiredSecrets = [
    "JWT_SECRET",
    "COOKIE_SECRET",
    "WHATSAPP_APP_SECRET",
    "WHATSAPP_VERIFY_TOKEN",
    "CHECKOUT_TOKEN_SECRET",
  ]
  for (const name of requiredSecrets) {
    const value = process.env[name]
    if (!value || value.length < 32 || value.startsWith("local-")) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `${name} must be a non-local production secret of at least 32 characters.`
      )
    }
  }
  for (const name of [
    "INSTANCE_ID",
    "WHATSAPP_WABA_ID",
    "WHATSAPP_PHONE_NUMBER_ID",
    "CHECKOUT_BASE_URL",
    "DATABASE_URL",
    "REDIS_URL",
  ]) {
    if (!process.env[name]) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `${name} is required in production.`
      )
    }
  }
  const databaseUrl = new URL(process.env.DATABASE_URL)
  const databasePassword = decodeURIComponent(databaseUrl.password)
  if (
    !databasePassword ||
    databasePassword === "medusa_local_only" ||
    databasePassword.length < 16
  ) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "DATABASE_URL must not use the local/default database password in production."
    )
  }
  for (const name of ["STORE_CORS", "ADMIN_CORS", "AUTH_CORS"]) {
    if (
      !process.env[name] ||
      /(?:^|[/,])(?:localhost|127\.0\.0\.1)(?::|\/|,|$)/i.test(
        process.env[name]
      )
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `${name} must use production origins, not localhost.`
      )
    }
  }
  for (const name of ["CHECKOUT_BASE_URL", "REDIS_URL"]) {
    if (
      /(?:^|\/\/)(?:localhost|127\.0\.0\.1)(?::|\/|$)/i.test(
        process.env[name]
      )
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `${name} must not point at localhost in production.`
      )
    }
  }
  if (process.env.WHATSAPP_ALLOW_UNSIGNED_TEST_PAYLOADS === "true") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "WHATSAPP_ALLOW_UNSIGNED_TEST_PAYLOADS must be false in production."
    )
  }
  if (process.env.STRIPE_API_KEY) {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
    if (
      !webhookSecret ||
      webhookSecret.length < 32 ||
      webhookSecret.startsWith("local-")
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "STRIPE_WEBHOOK_SECRET must be a non-local production secret of at least 32 characters."
      )
    }
  }
}

assertProductionConfiguration()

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

const distributedLocking = process.env.REDIS_URL
  ? [
      {
        resolve: "@medusajs/medusa/locking",
        options: {
          providers: [
            {
              resolve: "@medusajs/medusa/locking-redis",
              id: "locking-redis",
              is_default: true,
              options: {
                redisUrl: process.env.REDIS_URL,
              },
            },
          ],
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
    ...distributedLocking,
  ],
})
