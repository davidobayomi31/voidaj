// Photo filters for the photo editor (Dec 23). Four for everyone, and four
// more that Resident unlocks (a referral unlock, /invite).
//
// Each filter is a list of CSS filter steps. The preview uses them as a CSS
// `filter`; the saved photo applies the same steps to its pixels as one
// colour matrix, because canvas filters don't work in every browser
// (older iPhones ignore ctx.filter).
export const PHOTO_FILTERS = [
  { id: 'none', name: 'Original', steps: [] },
  { id: 'bright', name: 'Bright', steps: [['brightness', 1.12], ['contrast', 1.05]] },
  { id: 'warm', name: 'Warm', steps: [['sepia', 0.22], ['saturate', 1.25]] },
  { id: 'mono', name: 'Mono', steps: [['grayscale', 1], ['contrast', 1.1]] },
  // Resident (5 active friends, or the Resident citizen level).
  { id: 'vintage', name: 'Vintage', steps: [['sepia', 0.55], ['contrast', 0.92], ['brightness', 1.06]], unlock: 'photo-filters' },
  { id: 'cool', name: 'Cool', steps: [['hue-rotate', -12], ['saturate', 1.15], ['brightness', 1.03]], unlock: 'photo-filters' },
  { id: 'drama', name: 'Drama', steps: [['contrast', 1.35], ['saturate', 1.2], ['brightness', 0.94]], unlock: 'photo-filters' },
  { id: 'fade', name: 'Fade', steps: [['contrast', 0.82], ['brightness', 1.1], ['saturate', 0.8]], unlock: 'photo-filters' },
]

export const filterById = (id) => PHOTO_FILTERS.find((f) => f.id === id) || PHOTO_FILTERS[0]

export function cssFilter(steps) {
  if (!steps?.length) return 'none'
  return steps.map(([k, v]) => (k === 'hue-rotate' ? `hue-rotate(${v}deg)` : `${k}(${v})`)).join(' ')
}

// One step as a 3×4 matrix: rows are R, G, B; columns multiply R, G, B and
// the last adds an offset (0 to 255). From the Filter Effects spec.
function stepMatrix([k, a]) {
  const g = 1 - a
  switch (k) {
    case 'brightness': return [[a, 0, 0, 0], [0, a, 0, 0], [0, 0, a, 0]]
    case 'contrast': { const o = 255 * (0.5 - 0.5 * a); return [[a, 0, 0, o], [0, a, 0, o], [0, 0, a, o]] }
    case 'saturate': return [
      [0.213 + 0.787 * a, 0.715 - 0.715 * a, 0.072 - 0.072 * a, 0],
      [0.213 - 0.213 * a, 0.715 + 0.285 * a, 0.072 - 0.072 * a, 0],
      [0.213 - 0.213 * a, 0.715 - 0.715 * a, 0.072 + 0.928 * a, 0]]
    case 'grayscale': return [
      [0.2126 + 0.7874 * g, 0.7152 - 0.7152 * g, 0.0722 - 0.0722 * g, 0],
      [0.2126 - 0.2126 * g, 0.7152 + 0.2848 * g, 0.0722 - 0.0722 * g, 0],
      [0.2126 - 0.2126 * g, 0.7152 - 0.7152 * g, 0.0722 + 0.9278 * g, 0]]
    case 'sepia': return [
      [0.393 + 0.607 * g, 0.769 - 0.769 * g, 0.189 - 0.189 * g, 0],
      [0.349 - 0.349 * g, 0.686 + 0.314 * g, 0.168 - 0.168 * g, 0],
      [0.272 - 0.272 * g, 0.534 - 0.534 * g, 0.131 + 0.869 * g, 0]]
    case 'hue-rotate': {
      const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
      return [
        [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0],
        [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283, 0],
        [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0]]
    }
    default: return [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]
  }
}

// b applied after a.
function compose(b, a) {
  return [0, 1, 2].map((i) => [
    ...[0, 1, 2].map((j) => b[i][0] * a[0][j] + b[i][1] * a[1][j] + b[i][2] * a[2][j]),
    b[i][0] * a[0][3] + b[i][1] * a[1][3] + b[i][2] * a[2][3] + b[i][3],
  ])
}

// The steps in order, as one matrix. (CSS clamps between steps; one matrix
// doesn't, which only matters for extreme settings like these never use.)
export function filterMatrix(steps) {
  return (steps || []).reduce((m, st) => compose(stepMatrix(st), m), stepMatrix(['none']))
}

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v)

// Applies a filter to an RGBA pixel array in place (ImageData.data).
export function applyFilter(data, steps) {
  if (!steps?.length) return data
  const m = filterMatrix(steps)
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    data[i] = clamp(m[0][0] * r + m[0][1] * g + m[0][2] * b + m[0][3])
    data[i + 1] = clamp(m[1][0] * r + m[1][1] * g + m[1][2] * b + m[1][3])
    data[i + 2] = clamp(m[2][0] * r + m[2][1] * g + m[2][2] * b + m[2][3])
  }
  return data
}
