// The footer founders can change in Admin → Dashboard Settings → Footer.
// What it starts with, and what may go in it, is in src/footer.js.
import q from './db.js'
import { requireAuth } from './auth.js'
import { isFounder, audit } from './founder.js'
import { FOOTER, cleanFooter, footerFor } from '../src/footer.js'

const saved = async () => {
  const row = await q.get("SELECT value FROM site_settings WHERE id = 'footer'")
  return row ? JSON.parse(row.value) : FOOTER
}
export function footerRoutes(app, { requireAdmin }) {
  app.get('/api/footer', async (req, res) => {
    const f = footerFor(await saved(), !!req.userId)
    res.json({ text: f.text, social: f.social, sections: f.sections })
  })
  app.get('/api/admin/footer', requireAuth, requireAdmin, async (req, res) => res.json({ footer: await saved(), founder: isFounder(req.userRow) }))
  // { footer } saves it, { reset: true } goes back to the one it came with.
  app.put('/api/admin/footer', requireAuth, requireAdmin, async (req, res) => {
    if (!isFounder(req.userRow)) return res.status(403).json({ error: 'Only founders can change the footer.' })
    if (req.body?.reset === true) await q.run("DELETE FROM site_settings WHERE id = 'footer'")
    else {
      let next
      try { next = cleanFooter(req.body?.footer) } catch (e) { return res.status(400).json({ error: e.message }) }
      if (!next.sections.length) return res.status(400).json({ error: 'Keep at least one section.' })
      await q.run("INSERT INTO site_settings (id, value) VALUES ('footer', ?) ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value", JSON.stringify(next))
    }
    await audit(q, req, 'site.changed', req.body?.reset === true ? 'footer put back to the original' : 'footer changed')
    res.json({ footer: await saved(), founder: true })
  })
}
