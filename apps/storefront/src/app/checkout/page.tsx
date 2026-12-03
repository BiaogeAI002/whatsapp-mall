import { CheckoutClient } from "./payment"

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token } = await searchParams

  return (
    <main style={{ maxWidth: 680, margin: "0 auto", padding: "48px 20px" }}>
      <section
        style={{
          background: "#fff",
          border: "1px solid #e4e4e7",
          borderRadius: 16,
          padding: 28,
        }}
      >
        <p style={{ margin: 0, color: "#71717a", fontSize: 13 }}>
          WhatsApp Mall · T01 local checkout
        </p>
        <h1 style={{ margin: "8px 0 24px", fontSize: 30 }}>Review and pay</h1>
        {token ? (
          <CheckoutClient token={token} />
        ) : (
          <p role="alert">Missing checkout token.</p>
        )}
      </section>
    </main>
  )
}
