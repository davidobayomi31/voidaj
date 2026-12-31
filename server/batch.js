// ── Many small look-ups, one trip ────────────────────────────────────
// Showing 160 posts used to make about 1,250 separate trips to the database:
// eight for every post, five at a time. Pages got slower with every post
// anyone made (found Dec 29). Look-ups asked for in the same moment now wait
// for each other and go as one query. Nothing is kept afterwards, so every
// answer is as fresh as before.

// `load(ids, group)` answers with a Map from id to value. `group` is usually
// the viewer: different people's look-ups never share a query.
export function batch(load, missing = () => undefined) {
  const waiting = new Map()
  const send = async (group) => {
    const asks = waiting.get(group)
    waiting.delete(group)
    try {
      const found = await load([...asks.keys()], group)
      for (const [id, people] of asks) for (const p of people) p.ok(found.has(id) ? found.get(id) : missing())
    } catch (e) {
      for (const people of asks.values()) for (const p of people) p.no(e)
    }
  }
  return (id, group = '') => new Promise((ok, no) => {
    if (!waiting.has(group)) { waiting.set(group, new Map()); setImmediate(send, group) }
    const asks = waiting.get(group)
    if (!asks.has(id)) asks.set(id, [])
    asks.get(id).push({ ok, no })
  })
}

// Rows as a Map, for `load`.
export const byId = (rows) => new Map(rows.map((r) => [r.id, r]))
// The same, with a list for each id (an empty one when there's nothing).
export const listsById = (ids, rows, key) => {
  const out = new Map(ids.map((id) => [id, []]))
  for (const r of rows) out.get(r[key])?.push(r)
  return out
}
// And with one value for each id.
export const counts = (rows, value = 'n') => new Map(rows.map((r) => [r.id, r[value]]))
export const zero = () => 0
