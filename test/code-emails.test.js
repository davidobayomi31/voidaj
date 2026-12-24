// Every email with a code in it can be copied in one tap (David, Dec 24).
import { describe, expect, it } from 'vitest'
import { codeEmail, resetEmail, adminCodeEmail } from '../server/email-templates.js'

describe('emails with a code', () => {
  for (const [what, make] of [['sign-up', codeEmail], ['password reset', resetEmail], ['admin', adminCodeEmail]]) {
    it(`${what}: a copy button, and a code with no space in it`, () => {
      const mail = make({ name: 'Ada Obi', code: '012345' })
      // The code sits after the #, which browsers never send to the server.
      expect(mail.html).toContain('href="https://voidaj.com/copy-code.html#012345"')
      const shown = mail.html.match(/user-select:all;">([\s\S]*?)<\/td>/)[1].replace(/<[^>]+>/g, '')
      expect(shown).toBe('012345')
      expect(mail.text).toContain('012345')
      expect(mail.html).toContain('Hi Ada')
    })
  }

  it('keeps the admin code out of the subject and the preview line', () => {
    const mail = adminCodeEmail({ name: 'Ada', code: '012345' })
    expect(mail.subject).not.toContain('012345')
    expect(mail.html.match(/display:none[^>]*>([^<]*)</)[1]).not.toContain('012345')
  })
})
