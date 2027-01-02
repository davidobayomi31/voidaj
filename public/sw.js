// Shows VOIDAJ notifications when the site is closed (server/alerts.js).
// It keeps no copies of pages, so nobody is ever left on an old version.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data.json() } catch { /* shown plainly below */ }
  e.waitUntil((async () => {
    // Someone looking at VOIDAJ sees it there already. Safari has to show
    // every one it gets.
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const safari = /Safari\//.test(self.navigator.userAgent) && !/Chrome|Chromium|Edg/.test(self.navigator.userAgent)
    if (!safari && d.tag !== 'test' && open.some((c) => c.focused)) return
    await self.registration.showNotification(d.title || 'VOIDAJ', { body: d.body || 'You have a new notification.', icon: '/voidaj-icon-512.png', badge: '/voidaj-icon-512.png', tag: d.tag || undefined, data: { link: d.link || '/notifications' } })
  })())
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  // Only ever a page of this site.
  let url = new URL(e.notification.data?.link || '/', self.location.origin)
  if (url.origin !== self.location.origin) url = new URL('/', self.location.origin)
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const page = open.find((c) => new URL(c.url).origin === url.origin)
    if (page) { await page.focus().catch(() => {}); if ('navigate' in page) return page.navigate(url.href).catch(() => self.clients.openWindow(url.href)) }
    return self.clients.openWindow(url.href)
  })())
})
