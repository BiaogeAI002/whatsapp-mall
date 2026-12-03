import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = {
  title: "WhatsApp Mall Checkout",
  description: "Local T01 checkout verification",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily:
            "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
          background: "#f5f5f4",
          color: "#18181b",
        }}
      >
        {children}
      </body>
    </html>
  )
}
