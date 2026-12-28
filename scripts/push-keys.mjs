// Makes the pair of keys phone and computer notifications need. Put them in
// Vercel as VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, and keep the second one
// secret. Make them once: changing them signs every device out of
// notifications.
import crypto from 'crypto'

const pair = crypto.createECDH('prime256v1')
pair.generateKeys()
const pad = (b, n) => Buffer.concat([Buffer.alloc(n - b.length), b])
console.log(`VAPID_PUBLIC_KEY=${pair.getPublicKey().toString('base64url')}\nVAPID_PRIVATE_KEY=${pad(pair.getPrivateKey(), 32).toString('base64url')}`)
