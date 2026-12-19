// Nuel, Dec 5: ID photos are never stored as plain images, and checks that
// sit unreviewed are cleared after 14 days.
import { describe, expect, it } from 'vitest'
import { seal, unseal, RETENTION_MS, expireOldChecks } from '../server/id-checks.js'
import { q } from '../server/db.js'

describe('ID photo handling', () => {
  it('seals and unseals, and the sealed text gives nothing away', () => {
    const photo = 'data:image/jpeg;base64,' + 'A'.repeat(200)
    const sealed = seal(photo)
    expect(sealed.startsWith('enc:v1:')).toBe(true)
    expect(sealed).not.toContain('data:image')
    expect(unseal(sealed)).toBe(photo)
    expect(unseal('data:image/png;base64,old')).toBe('data:image/png;base64,old')
  })
  it('expires a pending check older than 14 days and wipes its photos', async () => {
    const id = `idc-test${Date.now()}`
    await q.run(`INSERT INTO id_checks (id, user_id, doc_type, legal_name, document, selfie, status, created_at)
      VALUES (?, 'u-nobody', 'passport', ?, ?, ?, 'pending', ?)`, id, seal('A Name'), seal('doc'), seal('selfie'), Date.now() - RETENTION_MS - 1000)
    await expireOldChecks()
    const row = await q.get('SELECT * FROM id_checks WHERE id = ?', id)
    expect(row.status).toBe('expired')
    expect(row.document).toBeNull()
    expect(row.selfie).toBeNull()
    expect(row.legal_name).toBeNull()
  })
})
