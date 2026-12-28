// Advanced notification filters (a plan tool, Nuel, Dec 27): which kinds of
// notification to leave out, whose to show, and communities to keep quiet.
// Used by the page and by the server, so the bell counts the same things.
export const NOTICE_KINDS = [
  ['sparks', 'Sparks on your posts'],
  ['comments', 'Takes on your posts'],
  ['looms', 'Looms of your posts'],
  ['threads', 'More takes on posts you took on'],
  ['followers', 'New followers'],
  ['connections', 'New connections'],
  ['communityPosts', 'New posts in your communities'],
]
export const NOTICE_FROM = [['everyone', 'Everyone'], ['following', 'People you follow'], ['checked', 'People with a checked ID']]
export const NO_FILTER = { off: [], from: 'everyone', communities: [] }

export function cleanNoticeFilter(v) {
  const list = (x) => (Array.isArray(x) ? [...new Set(x.filter((y) => typeof y === 'string' && y.length <= 80))] : [])
  return {
    off: list(v?.off).filter((k) => NOTICE_KINDS.some(([id]) => id === k)),
    from: NOTICE_FROM.some(([id]) => id === v?.from) ? v.from : 'everyone',
    communities: list(v?.communities).slice(0, 200),
  }
}
export const filterOn = (f) => !!f && (f.off.length > 0 || f.from !== 'everyone' || f.communities.length > 0)

// Only the kinds above are ever left out. People asking to join your
// community, offers on your jobs, being added to a group and posts from
// accounts whose bell you turned on always come through.
const MOST = { followers: 20, comments: 20, connections: 20, sparks: 30, looms: 20, threads: 20, communityPosts: 15 }
export function applyNoticeFilter(all, f, following) {
  const out = {}
  for (const [k, list] of Object.entries(all)) {
    if (!MOST[k]) { out[k] = list.slice(0, k === 'bellPosts' || k === 'groupAdds' ? 20 : 30); continue }
    out[k] = f.off.includes(k) ? [] : list.filter((n) => (f.from === 'following' ? following.has(n.user.id) : f.from === 'checked' ? n.user.idVerified : true)
      && !(k === 'communityPosts' && f.communities.includes(n.communityId))).slice(0, MOST[k])
  }
  return out
}
