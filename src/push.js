// This device's phone or computer notifications (server/alerts.js, public/sw.js).
import * as api from './api.js'

export const pushWorks = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
// Apple only allows them once VOIDAJ is on the Home Screen.
export const needsHomeScreen = () => /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches && !navigator.standalone
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0))
const current = async () => (pushWorks() ? (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null : null)
export const deviceOn = async () => !!(await current().catch(() => null)) && Notification.permission === 'granted'

export async function turnOn(key) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Your browser is blocking notifications for VOIDAJ. Allow them in its site settings, then try again.')
  await navigator.serviceWorker.register('/sw.js')
  const reg = await navigator.serviceWorker.ready
  const old = await reg.pushManager.getSubscription()
  // Signed up with an older key: that one can't be used any more.
  if (old && api.pushSaved() !== key) await old.unsubscribe().catch(() => {})
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })
  await api.pushOn(sub.toJSON())
  try { localStorage.setItem('voidaj-push-key', key) } catch { /* private mode */ }
}
export async function turnOff() {
  const sub = await current().catch(() => null)
  try { localStorage.removeItem('voidaj-push-key') } catch { /* private mode */ }
  if (!sub) return
  await api.pushOff(sub.endpoint).catch(() => {})
  await sub.unsubscribe().catch(() => {})
}
