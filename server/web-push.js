// ── Sending to a phone or computer (Web Push) ─────────────────────────
// The browser gives each device an address at Google, Apple, Mozilla or
// Microsoft. What we send there is locked so only that device can read it
// (RFC 8291) and signed with VOIDAJ's own key (RFC 8292). Written with
// Node's own crypto: nothing extra to install.
// Off until VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set
// (node scripts/push-keys.mjs makes a pair).
import crypto from 'crypto'

const b64 = (b) => Buffer.from(b).toString('base64url')
const raw = (s) => Buffer.from(String(s || ''), 'base64url')
export const pushKey = () => (process.env.VAPID_PUBLIC_KEY || '').trim()
export const pushReady = () => raw(pushKey()).length === 65 && raw((process.env.VAPID_PRIVATE_KEY || '').trim()).length === 32

// Only the push services browsers really use: the address comes from the
// browser, and the server must never be sent somewhere else with it.
const HOSTS = [/^fcm\.googleapis\.com$/, /^(.+\.)?push\.services\.mozilla\.com$/, /^(.+\.)?push\.apple\.com$/, /^(.+\.)?notify\.windows\.com$/]
export function cleanSub(s) {
  const endpoint = String(s?.endpoint || '')
  let u
  try { u = new URL(endpoint) } catch { return null }
  if (u.protocol !== 'https:' || u.port || u.username || endpoint.length > 1000 || !HOSTS.some((h) => h.test(u.hostname))) return null
  const p256dh = String(s?.keys?.p256dh || ''), auth = String(s?.keys?.auth || '')
  return raw(p256dh).length === 65 && raw(p256dh)[0] === 4 && raw(auth).length === 16 ? { endpoint, p256dh, auth } : null
}

// `fixed` is only for checking against the example in the standard.
export function lock(text, { p256dh, auth }, fixed = {}) {
  const ua = raw(p256dh)
  const ecdh = crypto.createECDH('prime256v1')
  if (fixed.key) ecdh.setPrivateKey(raw(fixed.key)); else ecdh.generateKeys()
  const mine = ecdh.getPublicKey()
  const salt = fixed.salt ? raw(fixed.salt) : crypto.randomBytes(16)
  const hkdf = (key, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, s, info, n))
  const ikm = hkdf(ecdh.computeSecret(ua), raw(auth), Buffer.concat([Buffer.from('WebPush: info\0'), ua, mine]), 32)
  const cipher = crypto.createCipheriv('aes-128-gcm', hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
  const size = Buffer.alloc(4); size.writeUInt32BE(4096)
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, body])
}

export function vapid(endpoint, at = Date.now()) {
  const pub = raw(pushKey())
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)), d: (process.env.VAPID_PRIVATE_KEY || '').trim() } })
  const head = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(at / 1000) + 12 * 3600, sub: 'mailto:hello@voidaj.com' }))}`
  return `vapid t=${head}.${b64(crypto.sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }))}, k=${pushKey()}`
}

// 'gone' when the device isn't signed up any more, so it can be forgotten.
export async function sendPush(sub, data, { urgent = false } = {}) {
  const r = await fetch(sub.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), body: lock(JSON.stringify(data), sub),
    headers: { Authorization: vapid(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: urgent ? 'high' : 'normal' },
  }).catch(() => null)
  return !r ? 'failed' : r.status === 404 || r.status === 410 ? 'gone' : r.ok ? 'sent' : 'failed'
}
