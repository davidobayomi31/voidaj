// ── About VOIDAJ, and where to get help ──────────────────────────────
// The footer's About and Help links (Nuel's new footer, Dec 3) land here.
// Public like Privacy and Terms: a visitor can read it before joining.
import { Link } from 'react-router-dom'
import { CONTACT_EMAIL } from '../contact.js'
import { COMPANY, COMPANY_COUNTRY } from '../company.js'
import { SOCIAL } from '../social.js'
import { LegalPage, Section } from '../components/LegalPage.jsx'

export default function About() {
  return (
    <LegalPage title="About VOIDAJ">
      <Section title="Connect. Discover. Grow.">
        <p>VOIDAJ is a community network for the people, communities and opportunities around you: find people in your city, join communities, go to events, post and find work, and support local businesses.</p>
        <p>VOIDAJ is operated by <strong>{COMPANY}</strong>, a company registered in {COMPANY_COUNTRY}.</p>
      </Section>
      <Section title="Help">
        <div id="help" />
        <ul>
          <li>To change your name, photo, privacy or notifications, open <Link to="/settings">Settings</Link>.</li>
          <li>To report a post, take, person or business, tap the flag on it. Our team reviews every report.</li>
          <li>The rules everyone agrees to are the <Link to="/terms#charter">Community Guidelines</Link>. How we handle your information is in the <Link to="/privacy">Privacy Policy</Link>.</li>
          <li>For anything else, email us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</li>
        </ul>
      </Section>
      {SOCIAL.length > 0 && (
        <Section title="Follow VOIDAJ">
          <ul>{SOCIAL.map((x) => <li key={x.id}>{x.label}: <a href={x.url} target="_blank" rel="noopener noreferrer">{x.handle}</a></li>)}</ul>
        </Section>
      )}
    </LegalPage>
  )
}
