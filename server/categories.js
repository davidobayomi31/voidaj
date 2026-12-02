// The shared Event & Community categories (Nuel, Nov 12). Labels and icons
// live in src/categories.js; the server only needs to know which ids exist.
export const CATEGORY_IDS = [
  'music', 'social', 'business', 'tech', 'sports', 'arts', 'education', 'causes',
  'food', 'travel', 'health', 'faith', 'culture', 'hobbies', 'family', 'other',
]
// Not on the list? People can type their own (Nuel, Nov 29: "allow the
// option to input a category ... just in case it's not part of initial
// suggestions"). It's kept as "custom:<text>" and filed under Other.
export const CUSTOM = 'custom:'
const customText = (v) => String(v).slice(CUSTOM.length).replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40)
export function cleanCategory(v) {
  if (CATEGORY_IDS.includes(v)) return v
  if (typeof v === 'string' && v.startsWith(CUSTOM)) {
    const t = customText(v)
    return t.length >= 2 ? CUSTOM + t : 'other'
  }
  return null
}
