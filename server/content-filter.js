// A first line of defence for what VOIDAJ is for: jobs, business and
// neighbours, so a professional tone. This catches plainly abusive slurs
// and explicit sexual words in text before it's saved. It is a starter
// list: extend it without a deploy by setting BLOCKED_WORDS (comma
// separated) on Vercel. It does NOT look at photos or videos: that needs
// an image-moderation service (see DO-LATER.md).
const BUILT_IN = [
  'nigger', 'nigga', 'faggot', 'fag', 'retard', 'kike', 'chink', 'spic', 'tranny',
  'cunt', 'whore', 'slut', 'bitch', 'fuck', 'fucking', 'motherfucker', 'shit', 'asshole',
  'porn', 'pornography', 'nude', 'nudes', 'blowjob', 'handjob', 'pussy', 'boobs', 'titties', 'xxx', 'onlyfans',
]

const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' }

function words() {
  const extra = String(process.env.BLOCKED_WORDS || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean)
  return new Set([...BUILT_IN, ...extra])
}

// Lower-case, undo common look-alike characters (f*ck stays caught by
// the star being dropped), and squeeze repeats ("fuuuck" → "fuck").
export function normalize(text) {
  return String(text || '').toLowerCase()
    .replace(/[0134578@$]/g, (c) => LEET[c] || c)
    .replace(/[_\-.]+/g, '')
    .replace(/(.)\1{2,}/g, '$1')
}

// Returns the first blocked word found, or null.
export function findBlocked(...texts) {
  const list = words()
  for (const t of texts) {
    if (!t) continue
    for (const w of normalize(t).split(/[^a-z*]+/)) {
      if (!w) continue
      if (!w.includes('*')) { if (list.has(w)) return w; continue }
      // "f*ck": a star stands for the missing letter(s)
      if (w.replace(/\*/g, '').length < 2) continue
      const re = new RegExp('^' + w.replace(/\*+/g, '[a-z]{1,2}') + '$')
      for (const b of list) if (re.test(b)) return b
    }
  }
  return null
}

// Usernames run words together ("fuck_you" has no spaces), so the worst
// words are looked for anywhere in the name. Only words that don't turn up
// inside real names are on this list ("Shittu" and "Spicer" are surnames);
// the rest count when they stand alone between dots, underscores or numbers.
const ANYWHERE = ['nigger', 'nigga', 'faggot', 'fuck', 'asshole', 'bitch', 'whore', 'porn', 'pussy', 'blowjob', 'handjob', 'onlyfans']
export function usernameBlocked(name) {
  const plain = String(name || '').toLowerCase()
  const joined = normalize(plain).replace(/[^a-z]/g, '')
  return ANYWHERE.some((w) => joined.includes(w)) || !!findBlocked(plain, ...plain.split(/[_.]+/), ...plain.split(/[_.0-9]+/))
}

// For routes: sends a 400 and returns false when the text is blocked.
export function textAllowed(res, ...texts) {
  const hit = findBlocked(...texts)
  if (!hit) return true
  res.status(400).json({ error: 'That has language VOIDAJ doesn’t allow. Keep it respectful and professional, then try again.' })
  return false
}
