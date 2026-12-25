// Does LiveKit answer with the keys in .env? Opens a room, reads it back and
// closes it. Prints no keys. Run: node scripts/live-check.mjs
import 'dotenv/config'
import { RoomServiceClient } from 'livekit-server-sdk'

const [url, key, secret] = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'].map((k) => (process.env[k] || '').trim())
const missing = Object.entries({ LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret }).filter(([, v]) => !v).map(([k]) => k)
if (missing.length) { console.error(`Missing in .env: ${missing.join(', ')}`); process.exit(1) }
if (!/^wss:\/\//.test(url)) { console.error('LIVEKIT_URL should start with wss://'); process.exit(1) }
const rooms = new RoomServiceClient(url.replace(/^ws/, 'http'), key, secret)
const name = `voidaj-check-${Date.now()}`
try {
  await rooms.createRoom({ name, emptyTimeout: 10 })
  const found = await rooms.listRooms([name])
  await rooms.deleteRoom(name)
  if (found.length !== 1) throw new Error('the room was not there after opening it')
  console.log('LiveKit works: a room opened and closed.')
} catch (e) { console.error('LiveKit refused:', e.message); process.exit(1) }
