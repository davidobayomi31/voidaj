// What must be true of any feed the server hands out. Used on voidaj.com by
// smoke-pages.mjs, so what it says never includes a name or any words.
export function feedProblems(posts, { guest = false } = {}) {
  const out = []
  const again = posts.length - new Set(posts.map((p) => p.id)).size
  if (again) out.push(`${again} post(s) are in it twice`)
  // Sample posts always follow the real ones, so order is checked among the
  // real ones only.
  const times = posts.filter((p) => !p.author?.sample && !p.author?.isSeed).map((p) => new Date(p.createdAt).getTime())
  const late = times.filter((t, i) => i && t > times[i - 1]).length
  if (times.some(Number.isNaN)) out.push('a post has no date')
  if (late) out.push(`${late} post(s) are out of order`)
  if (guest) {
    const shut = posts.filter((p) => ['followers', 'private'].includes(p.audience)).length
    if (shut) out.push(`${shut} post(s) meant for followers are shown to everyone`)
  }
  if (posts.some((p) => !p.author?.name)) out.push('a post has nobody’s name on it')
  return out.join(', ')
}
