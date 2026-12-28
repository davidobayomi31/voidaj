// Nuel, Dec 5: ID photos are never stored as plain images, and a check
// waits until someone reviews it (David, Dec 27).
import { describe, expect, it } from 'vitest'
import { seal, unseal, remindAboutChecks } from '../server/id-checks.js'
import { q } from '../server/db.js'
import { app, request } from './helpers.js'

describe('ID photo handling', () => {
  it('seals and unseals, and the sealed text gives nothing away', () => {
    const photo = 'data:image/jpeg;base64,' + 'A'.repeat(200)
    const sealed = seal(photo)
    expect(sealed.startsWith('enc:v1:')).toBe(true)
    expect(sealed).not.toContain('data:image')
    expect(unseal(sealed)).toBe(photo)
    expect(unseal('data:image/png;base64,old')).toBe('data:image/png;base64,old')
  })
  it('keeps a waiting check until someone reviews it, and reminds the team once a day', async () => {
    const id = `idc-wait${Date.now()}`, DAY = 86400000
    await q.run(`INSERT INTO id_checks (id, user_id, doc_type, legal_name, selfie, status, created_at)
      VALUES (?, 'u-nobody', 'liveness', ?, ?, 'pending', ?)`, id, seal('A Name'), seal('video'), Date.now() - 40 * DAY)
    const was = process.env.CRON_SECRET
    process.env.CRON_SECRET = 'test-cron'
    const hourly = () => request(app).get('/api/cron/payments').set('Authorization', 'Bearer test-cron')
    try { expect((await hourly()).status).toBe(200) } finally { if (was === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = was }
    const row = await q.get('SELECT * FROM id_checks WHERE id = ?', id)
    expect(row.status).toBe('pending')
    expect(unseal(row.selfie)).toBe('video')
    expect(Number(row.reminded_at)).toBeGreaterThan(Date.now() - 60000)
    expect(await remindAboutChecks()).toBe(0) // already told today
    await q.run('UPDATE id_checks SET reminded_at = ?', Date.now() - 2 * DAY)
    expect(await remindAboutChecks()).toBeGreaterThan(0)
    await q.run('DELETE FROM id_checks WHERE id = ?', id)
  })
})
