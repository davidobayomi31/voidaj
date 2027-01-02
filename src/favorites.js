// ── Favorites ────────────────────────────────────────────────────────
// Anything a member hearts to find again: a community, post, person, job
// or event. UI only for now — favorites are kept in this browser, not on
// the server, so they don't follow the member to another device yet.
// Each one keeps the title and link it was saved with. Every account has its
// own list, and signed-out visitors have one between them.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { FEATURES } from './features.js'
import { stashItems, stashPosts, track } from './api.js'

// Until Dec 29 the whole browser shared this one list. The first account to
// sign in takes it over; until then it stays put and nobody sees it.
const OLD_KEY = 'voidaj:favorites'
const keyFor = (who) => `${OLD_KEY}:${who || 'guest'}`
const listeners = new Set()
let owner // undefined until we know who's here, null when signed out
let cache = null

const same = (a, kind, id) => a.kind === kind && a.id === id
// `first` wins where both lists have the same thing.
const merge = (first, rest) => [...first, ...rest.filter((r) => !first.some((f) => same(f, r.kind, r.id)))]

function load(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(list) ? list : []
  } catch { return [] }
}
function save(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); return true } catch { return false /* private mode: keep in memory */ }
}

function read() {
  cache ??= owner === undefined ? [] : load(keyFor(owner))
  return cache
}

function write(next) {
  cache = next
  if (owner !== undefined) save(keyFor(owner), next)
  listeners.forEach((l) => l())
}

// Who's here: an account's id, null when signed out, undefined while the page
// is still finding out (src/state.jsx).
export function setStashOwner(who) {
  if (who === owner) return
  // Anything saved while the page was still finding out belongs to them.
  const early = owner === undefined && cache ? cache : []
  owner = who
  cache = null
  if (who !== undefined) {
    const old = who ? load(OLD_KEY) : []
    if (early.length || old.length) {
      cache = merge(early, merge(load(keyFor(who)), old))
      // The old list only goes once it's safely in its new place.
      if (save(keyFor(who), cache) && old.length) localStorage.removeItem(OLD_KEY)
    }
  }
  listeners.forEach((l) => l())
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }

export const useFavorites = () => useSyncExternalStore(subscribe, read)

// Asks the server which saved things can still be opened. One that can't
// (deleted, taken down, followers-only, a block) loses the words copied here
// but keeps its place, so it comes back if the thing does. The rest get their
// current title. If the server can't be asked, nothing changes.
export const GONE_TITLE = 'This post isn’t available right now'
const NOUNS = { post: 'post', job: 'listing', event: 'event', community: 'community', person: 'profile', business: 'business page' }
const goneTitle = (kind) => (kind === 'post' ? GONE_TITLE : `This ${NOUNS[kind]} isn’t available right now`)
// Events from the app's sample calendar aren't kept on the server.
const checkable = (f) => !!NOUNS[f.kind] && (f.kind !== 'event' || /^ev[-_]/.test(f.id))
// Posts have their own question (who may see one is more involved). Either
// way the answer is a list of { id, title } for what can still be opened.
const ask = {
  post: (list) => stashPosts(list.map((f) => f.id)).then((rows) => Array.isArray(rows) && rows.map((r) => ({ ...r, kind: 'post' }))),
  other: (list) => stashItems(list.map((f) => `${f.kind}:${f.id}`)),
}
export async function checkStash() {
  const who = owner
  const all = read().filter(checkable)
  for (const [how, ids] of [['post', all.filter((f) => f.kind === 'post')], ['other', all.filter((f) => f.kind !== 'post')]]) {
    for (let i = 0; i < ids.length; i += 50) {
      const asked = ids.slice(i, i + 50)
      const found = await Promise.resolve().then(() => ask[how](asked)).catch(() => null)
      if (owner !== who) return
      if (!Array.isArray(found)) continue
      const open = new Map(found.map((x) => [`${x.kind}:${x.id}`, x.title]))
      let changed = false
      const next = read().map((f) => {
        const key = `${f.kind}:${f.id}`
        if (!asked.some((a) => same(a, f.kind, f.id))) return f
        if (open.has(key) ? !f.gone && f.title === open.get(key) : f.gone) return f
        changed = true
        if (!open.has(key)) return { ...f, title: goneTitle(f.kind), subtitle: '', gone: true }
        const { gone, ...back } = f
        return { ...back, title: open.get(key) }
      })
      if (changed) write(next)
    }
  }
}

// The list for pages that show the saved words. Everything says "Loading…"
// until it's been checked, so words that should be gone don't flash up.
export function useCheckedFavorites() {
  const list = useFavorites()
  const who = useSyncExternalStore(subscribe, () => owner)
  const [checked, setChecked] = useState(undefined)
  useEffect(() => {
    if (who === undefined) return
    let on = true
    checkStash().finally(() => { if (on) setChecked(who) })
    return () => { on = false }
  }, [who])
  return who !== undefined && checked === who ? list : list.map((f) => (checkable(f) && !f.gone ? { ...f, title: 'Loading…', subtitle: '' } : f))
}

export const isFavorite = (list, kind, id) => list.some((f) => same(f, kind, id))

// item: { kind, id, title, subtitle, href }
export function toggleFavorite(item) {
  const list = read()
  if (isFavorite(list, item.kind, item.id)) write(list.filter((f) => !same(f, item.kind, item.id)))
  else { write([{ ...item, savedAt: Date.now() }, ...list]); track('stash_created', item.kind) }
}

export const removeFavorite = (kind, id) => write(read().filter((f) => !same(f, kind, id)))

// ── Stash: saves sorted into collections (Nuel's mockup v2.0) ────────
// A save with no collection is in "All Stash".
export const STASH_COLLECTIONS = [
  { id: 'all', label: 'All Stash', icon: 'layers' },
  { id: 'jobs', label: 'Jobs & Opportunities', icon: 'briefcase' },
  { id: 'events', label: 'Events', icon: 'calendar' },
  { id: 'businesses', label: 'Businesses', icon: 'store' },
  ...(FEATURES.trips ? [{ id: 'trips', label: 'Trips', icon: 'car' }] : []),
  { id: 'ideas', label: 'Ideas & Inspiration', icon: 'sparkle' },
]

export const stashOf = (list, kind, id) => list.find((f) => same(f, kind, id))

// Put an item in a collection (or move it there if it's already stashed).
export function stash(item, collection = 'all') {
  const all = read()
  const list = all.filter((f) => !same(f, item.kind, item.id))
  // Counted for the Founder Dashboard when it's a new save, not a move.
  if (list.length === all.length) track('stash_created', item.kind)
  write([{ ...item, collection, savedAt: Date.now() }, ...list])
}
