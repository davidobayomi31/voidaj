// The footer's Accessibility link. Says what's there and what isn't; don't
// claim a standard nobody has tested us against.
import { Link } from 'react-router-dom'
import { CONTACT_EMAIL } from '../contact.js'
import { LegalPage, Section } from '../components/LegalPage.jsx'

export default function Accessibility() {
  return (
    <LegalPage title="Accessibility">
      <Section title="What we want">
        <p>VOIDAJ should work for everyone, including people who use a screen reader, a keyboard, larger text or less movement on screen.</p>
      </Section>
      <Section title="What you can change">
        <ul>
          <li>Make text larger, or turn off animations, in <Link to="/settings/preferences">Settings → Preferences</Link>. If your device already asks for less motion, many of our animations follow it.</li>
          <li>Pick light, dark or the same as your device in <Link to="/settings/appearance">Settings → Appearance</Link>.</li>
          <li>You can zoom in on every page with your browser.</li>
        </ul>
      </Section>
      <Section title="What still needs work">
        <ul>
          <li>VOIDAJ hasn’t been checked by an independent accessibility expert, so we don’t claim to meet a particular standard.</li>
          <li>Photos and videos that members post may not have descriptions or captions.</li>
          <li>The map is hard to use without seeing it. The same events, communities, jobs, services and businesses are also on their own pages as lists.</li>
          <li>VOIDAJ is only in English for now.</li>
        </ul>
      </Section>
      <Section title="Tell us">
        <p>If something is hard to use, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Say which page it was, what you were trying to do, and the device or tool you use.</p>
      </Section>
    </LegalPage>
  )
}
