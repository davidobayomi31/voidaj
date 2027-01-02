// What a discount code takes off a price, in hundredths. The page and the
// server both use this, so the price shown is the price charged. A card can't
// be charged nothing, so at least LEAST is left to pay.
export const LEAST = 10000 // ₦100
export function takesOff(code, price) {
  const off = code.percent ? Math.floor((price * code.percent) / 100 / 100) * 100 : Number(code.amount) || 0
  return Math.max(0, Math.min(off, price - LEAST))
}
export const CODE_FOR = [['plan', 'Plans'], ['addon', 'Single tools'], ['slot', 'More room']]
