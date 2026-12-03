/** @type {import('next').NextConfig} */
if (process.env.NODE_ENV === "production") {
  const backendUrl = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
  if (!backendUrl) {
    throw new Error(
      "NEXT_PUBLIC_MEDUSA_BACKEND_URL is required for a production storefront build."
    )
  }
  const hostname = new URL(backendUrl).hostname
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    throw new Error(
      "NEXT_PUBLIC_MEDUSA_BACKEND_URL must not point at localhost in production."
    )
  }
}

const nextConfig = {
  poweredByHeader: false,
  agentRules: false,
}

module.exports = nextConfig
