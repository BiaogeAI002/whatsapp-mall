import { getStripeSmallestUnit } from "../stripe-client"

describe("Stripe currency precision", () => {
  it("uses two, zero and three-decimal currency rules", () => {
    expect(getStripeSmallestUnit(60, "eur")).toBe(6000)
    expect(getStripeSmallestUnit(60, "jpy")).toBe(60)
    expect(getStripeSmallestUnit(1.234, "kwd")).toBe(1240)
  })
})
