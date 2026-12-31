// Settings — everything about your account in one place, reached from the
// profile menu (VOIDAJ-Blueprint.md §10), laid out like Nuel's mockup: your
// card at the top, then Account, Privacy, Notifications, Verification,
// Payments (coming soon), Appearance, Security, Preferences, Help &
// Support, Terms & Policies and Data.
import { PlanSettings } from '../components/Plans.jsx'
import { useEffect, useRef, useState } from 'react'
import { BankPicker } from '../components/BankPicker.jsx'
import { askConfirm } from '../components/ConfirmHost.jsx'
import { Link, NavLink, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { CHARTER } from '../data/seed.js'
import { Icon, IconTile } from '../components/Icons.jsx'
import { Avatar } from '../components/bits.jsx'
import { Eagle } from '../components/Eagle.jsx'
import { FEATURES } from '../features.js'
import { CONTACT_EMAIL } from '../contact.js'
import { COUNTRIES, flagOf, countryName } from '../countries.js'
import { VERIFICATION_IS_REAL } from '../verification.js'
import { IdVerify } from '../components/IdVerify.jsx'
import { MyAsks, useInterests } from '../components/Asks.jsx'
import { interestList } from '../interests.js'
import { AlertSettings } from '../components/Alerts.jsx'
import { PauseAccount, DeleteAccount, RecentlyDeleted, Standing } from '../components/AccountCare.jsx'
import { ReportProblem, VerificationRequest, ArchivedPosts } from '../components/Dec18.jsx'
import { BlueCheck } from '../components/Badges.jsx'

const SECTIONS = [
  { id: 'account', icon: 'user', tone: 'blue', label: 'Account', sub: 'Name, username, email, phone, password' },
  { id: 'privacy', icon: 'eye', tone: 'violet', label: 'Privacy', sub: 'Who sees your location and can message you' },
  { id: 'notifications', icon: 'bell', tone: 'orange', label: 'Notifications', sub: 'What you hear about, and how' },
  { id: 'verification', icon: 'badge-check', tone: 'green', label: 'Verification', sub: 'ID check and the blue Verified check' },
  { id: 'payments', icon: 'wallet', tone: 'teal', label: 'Payments', sub: 'Get paid for jobs, your card for hiring' },
  { id: 'plan', icon: 'award', tone: 'violet', label: 'Subscription & Plans', sub: 'Your plan, what you’re using and what you’ve paid for' },
  { id: 'appearance', icon: 'moon', tone: 'indigo', label: 'Appearance', sub: 'Light or dark mode' },
  { id: 'standing', icon: 'shield', tone: 'green', label: 'Account standing', sub: 'Any warnings or limits on your account' },
  { id: 'security', icon: 'lock', tone: 'red', label: 'Security', sub: 'Sign-ins and devices' },
  { id: 'preferences', icon: 'sparkle', tone: 'pink', label: 'Preferences', sub: 'Language, location, accessibility, interests' },
  { id: 'help', icon: 'info', tone: 'blue', label: 'Help & Support', sub: 'Get help or report a problem' },
  { id: 'terms', icon: 'book', tone: 'navy', label: 'Terms & Policies', sub: 'The VOIDAJ Charter and how we use your data' },
  { id: 'data', icon: 'layers', tone: 'yellow', label: 'Data', sub: 'Get deleted things back, download your data, pause or delete your account' },
]

export default function Settings() {
  // On phones /settings is the list itself; a section opens on its own.
  const { section: picked } = useParams()
  const section = picked ?? 'account'
  const { user, loading } = useApp()
  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  const current = SECTIONS.find((s) => s.id === section)
  if (!current) return <Navigate to="/settings" replace />

  const Body = { account: Account, privacy: Privacy, security: Security, standing: Standing, notifications: Notifications, verification: Verification, payments: Payments, plan: PlanSettings, appearance: Appearance, preferences: Preferences, help: Help, terms: Terms, data: Data }[section]
  return (
    <div className={`page settings-page settings2 ${picked ? 'is-section' : 'is-index'}`}>
      <header className="page-head"><h1>Settings</h1></header>
      <Link to="/profile/me" className="card settings-me card-link">
        <Avatar user={user} size={52} />
        <span><b>{user.name}</b><em>{user.handle}</em></span>
        <span className="btn primary small">Edit profile</span>
      </Link>
      <div className="settings-grid">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <NavLink key={s.id} to={`/settings/${s.id}`} end className={s.id === section ? 'active' : ''}>
              <IconTile name={s.icon} tone={s.tone} size={36} iconSize={17} />
              <span><strong>{s.label}</strong><span className="meta-dim">{s.sub}</span></span>
              <Icon name="chevron-right" size={16} className="settings-chev" />
            </NavLink>
          ))}
        </nav>
        <div className="settings-body">
          <Link to="/settings" className="settings-back"><Icon name="back" size={16} /> Settings</Link>
          <h2 className="settings-title">{current.label}</h2>
          <Body />
        </div>
      </div>
    </div>
  )
}

// ── Verification, Payments, Appearance, Terms ───────────────────────
function Verification() {
  const { user } = useApp()
  return (
    <>
      <div className="verify-explain">
        <p><Icon name="badge-check" size={16} className="id-check" /> <b>ID checked</b> means the VOIDAJ team watched a short video of you looking up, down, left and right: you’re a real person. It protects people from scams and is what verified-only jobs ask for.</p>
        <p><BlueCheck size={17} /> <b>Verified</b> is the blue check, like Instagram’s: an authentic, notable account, business, community or event. You ask for it once your ID check is approved.</p>
      </div>
      {/* Nuel, Dec 24: the ID check "should be done first before requesting
          verification". Where ID checks aren't available, asking stays open. */}
      <Block title="Step 1 · ID check: prove you’re a real person"
        sub="The green ID checked badge on your profile and VOIDAJ ID, and access to verified-only jobs.">
        <IdVerify />
      </Block>
      <Block title="Step 2 · Get the blue check (Verified)"
        sub="Ask the VOIDAJ team to verify your account, business, trade (Verified Pro), community or event.">
        {user.idVerified ? <VerificationRequest /> : (
          <p className="meta-dim"><Icon name="lock" size={14} /> Finish step 1 first. Once the team has approved your ID check, you can ask for the blue check here.</p>
        )}
      </Block>
      <Block title="Email" sub={user.email || ''}>
        {user.emailConfirmed !== false
          ? <p className="settings-ok"><Icon name="badge-check" size={16} /> Your email is confirmed.</p>
          : <p className="meta-dim">Not confirmed yet. Type the 6-digit code from your inbox into the bar at the top of the page.</p>}
      </Block>
      <Block title="Phone">
        <Soon>Confirming your phone with a text message.</Soon>
      </Block>
    </>
  )
}

// Quick Job payments are live once Paystack is switched on
// (server/payments.js); the rest of Nuel's Oct 27 payment designs are still
// to come (DO-LATER.md).
const PAY_SOON = [
  ['wallet', 'Wallet', 'Add funds and pay for things on VOIDAJ'],
  ['heart', 'Support a creator', 'One-off or monthly tips'],
]

function PaySoonList({ withJobs }) {
  const rows = withJobs ? [...PAY_SOON, ['hand-coins', 'Quick Job payments', 'The worker gets the full price, straight to their bank']] : PAY_SOON
  return (
    <ul className="settings-pay-list">
      {rows.map(([icon, title, sub]) => (
        <li key={title} className="card"><Icon name={icon} size={18} /><span><b>{title}</b><em>{sub}</em></span><span className="soon-badge">Soon</span></li>
      ))}
    </ul>
  )
}

// A worker's bank account, which Paystack pays job money into. Adding or
// changing it takes a code from the member's email; a change takes effect
// some hours later (founders set how many) and can be cancelled until then (server/payments.js).
const fmtWhen = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function PayoutCode({ pending, onSaved }) {
  const [code, setCode] = useState('')
  const save = useSaver()
  const cancel = useSaver()
  return (
    <form className="settings-form" onSubmit={(e) => { e.preventDefault(); save.run(async () => onSaved(await api.confirmPayout(code)), 'Bank account confirmed') }}>
      <p className="meta-dim">We emailed you a 6-digit code to confirm <b>{pending.bankName} ••••{pending.last4}</b> ({pending.accountName}). It works for 30 minutes.</p>
      {pending.nameMatches === false && (
        <p className="settings-pay-warn" role="status">
          Your bank has this account as <b>{pending.accountName}</b>, which doesn’t match the legal name you entered ({pending.legalName}). Check it’s the right account. If it is, you can still confirm it.
        </p>
      )}
      <Field label="Code from your email">
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="482915" required />
      </Field>
      <div className="settings-actions">
        <button type="button" className="btn ghost small" disabled={cancel.busy} onClick={() => cancel.run(async () => onSaved(await api.cancelPayout()))}>Cancel</button>
        <button className="btn primary small" disabled={save.busy || code.length !== 6}>{save.busy ? 'Checking…' : 'Confirm'}</button>
        {save.note}
      </div>
    </form>
  )
}

// The name on the bank account, as the member writes it. Kept apart from the
// profile name (which can be a nickname) and never shown on the profile: the
// server checks the bank's name for the account against it.
const LEGAL_LABEL = 'Legal name (as on your bank account)'
const LEGAL_HINT = 'First name and surname, as your bank has them. It stays private: it isn’t shown on your profile, and your profile name doesn’t change.'
const legalNameReady = (s) => s.trim().split(/\s+/).filter((w) => /\p{L}/u.test(w)).length >= 2

// For a bank account added before legal names were asked for, or to correct
// one. Nothing waits on it.
function LegalNameForm({ current, onSaved, onCancel }) {
  const [name, setName] = useState(current.legalName || '')
  const save = useSaver()
  return (
    <form className="settings-form settings-legal-name" onSubmit={(e) => { e.preventDefault(); save.run(async () => { onSaved(await api.saveLegalName(name)); onCancel?.() }, 'Legal name saved') }}>
      {!current.legalName && (
        <p className="meta-dim">Add your legal name, so we can check that <b>{current.bankName} ••••{current.last4}</b> is your account. Payments keep going to it in the meantime.</p>
      )}
      <Field label={LEGAL_LABEL} hint={LEGAL_HINT}>
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 100))} autoComplete="name" placeholder="Adaeze Grace Sampleton" required />
      </Field>
      <div className="settings-actions">
        {onCancel && <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>}
        <button className="btn primary small" disabled={save.busy || !legalNameReady(name) || name.trim() === current.legalName}>{save.busy ? 'Saving…' : 'Save legal name'}</button>
        {save.note}
      </div>
    </form>
  )
}

function PayoutForm({ current, pending, hours, onSaved, others }) {
  const [banks, setBanks] = useState(null)
  const [bankCode, setBankCode] = useState('')
  const [account, setAccount] = useState('')
  const [legalName, setLegalName] = useState(current?.legalName || '')
  const [editingName, setEditingName] = useState(false)
  const [editing, setEditing] = useState(!current)
  const [banksError, setBanksError] = useState('')
  const save = useSaver()
  const cancel = useSaver()
  useEffect(() => {
    if (editing && !banks) api.payoutBanks().then(setBanks).catch(() => { setBanks([]); setBanksError('We couldn’t load the list of banks. Try again in a few minutes.') })
  }, [editing, banks])
  if (pending && !pending.confirmed) return <PayoutCode pending={pending} onSaved={(r) => { onSaved(r); setEditing(false) }} />
  if (!editing) {
    return (
      <>
        {current && (
          <div className="settings-pay-saved">
            <Icon name="check" size={16} />
            <span><b>{current.accountName}</b><em>{current.bankName} · ••••{current.last4}{current.legalName && ` · Legal name: ${current.legalName}`}</em></span>
            {current.legalName && !editingName && <button className="btn ghost small" onClick={() => setEditingName(true)}>Edit name</button>}
            {!pending && <button className="btn ghost small" onClick={() => setEditing(true)}>Change</button>}
          </div>
        )}
        {current && (!current.legalName || editingName) && (
          <LegalNameForm current={current} onSaved={onSaved} onCancel={current.legalName ? () => setEditingName(false) : null} />
        )}
        {pending?.confirmed && (
          <div className="settings-pay-saved pending">
            <Icon name="clock" size={16} />
            <span><b>Changing to {pending.bankName} ••••{pending.last4}</b><em>From {fmtWhen(pending.effectiveAt)}. Until then, payments go to your current account. Wasn’t you? Cancel it and change your password.</em></span>
            <button className="btn ghost small" disabled={cancel.busy} onClick={() => cancel.run(async () => onSaved(await api.cancelPayout()), 'Change cancelled')}>Cancel change</button>
          </div>
        )}
        {cancel.note}
      </>
    )
  }
  const submit = (e) => {
    e.preventDefault()
    save.run(async () => { const r = await api.savePayout(bankCode, account, legalName); onSaved(r); setEditing(false) })
  }
  return (
    <form className="settings-form" onSubmit={submit}>
      <Field label={LEGAL_LABEL} hint={LEGAL_HINT}>
        <input value={legalName} onChange={(e) => setLegalName(e.target.value.slice(0, 100))} autoComplete="name" placeholder="Adaeze Grace Sampleton" required />
      </Field>
      <BankPicker banks={banks} value={bankCode} onChange={setBankCode} others={others} />
      {banksError && <p className="auth-error" role="alert">{banksError}</p>}
      <Field label="Account number" hint={current ? `We check the name on the account with your bank and email you a code. The change takes effect ${hours} hours later.` : '10 digits. We check the name on the account with your bank and email you a code.'}>
        <input value={account} onChange={(e) => setAccount(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" placeholder="0123456789" required />
      </Field>
      <div className="settings-actions">
        {current && <button type="button" className="btn ghost small" onClick={() => setEditing(false)}>Cancel</button>}
        <button className="btn primary small" disabled={save.busy || !bankCode || account.length !== 10 || !legalNameReady(legalName)}>{save.busy ? 'Checking…' : 'Continue'}</button>
        {save.note}
      </div>
    </form>
  )
}

const PAY_COUNTRIES = { NG: ['Nigeria', 'Nigerian'], CA: ['Canada', 'Canadian'], US: ['United States', 'US'] }

// A Canadian or US bank account, added on Stripe's own page.
function StripePayout({ payout, country }) {
  const go = useSaver()
  const open = () => go.run(async () => { window.location.href = await api.startStripeAccount(country) }, 'Opening Stripe…')
  const where = PAY_COUNTRIES[country][1]
  if (payout && payout.country !== country && payout.submitted) {
    return <p className="meta-dim">Your bank account is in {PAY_COUNTRIES[payout.country]?.[0] || 'another country'}, so you can’t be paid for {where} jobs. Contact us if you’ve moved.</p>
  }
  const mine = payout?.country === country ? payout : null
  if (mine?.ready) {
    return (
      <div className="settings-pay-saved">
        <Icon name="check" size={16} />
        <span><b>{mine.bankName || 'Your bank account is ready'}</b><em>{mine.last4 ? `••••${mine.last4} · ` : ''}Paid by Stripe</em></span>
        <a className="btn ghost small" href="https://connect.stripe.com/express_login" target="_blank" rel="noreferrer">Change on Stripe</a>
      </div>
    )
  }
  return (
    <>
      <p className="meta-dim">
        {mine?.submitted ? 'Stripe is checking your details. If it needs anything else, you’ll see it on their page.'
          : mine ? 'You haven’t finished adding your bank account yet.'
            : `You’ll add your ${where} bank account on Stripe’s own page. Stripe also asks for ID details, to check it’s you. VOIDAJ never sees them.`}
      </p>
      <div className="settings-actions">
        <button className="btn primary small" disabled={go.busy} onClick={open}>{mine ? 'Continue on Stripe' : 'Add your bank account'}</button>
        {go.note}
      </div>
    </>
  )
}

function Payments() {
  const { user } = useApp()
  const [me, setMe] = useState(null)
  const [params, setParams] = useSearchParams()
  const [picked, setPicked] = useState(params.get('country'))
  const [note, setNote] = useState(null)
  const card = useSaver()
  useEffect(() => { api.myPayments().then(setMe).catch(() => setMe({ enabled: false })) }, [])
  // Back from Stripe after adding a bank account.
  const fromStripe = params.get('stripe')
  useEffect(() => {
    if (!fromStripe) return
    api.syncStripeAccount().then(setMe).catch((e) => setNote({ ok: false, text: e.message }))
      .finally(() => setParams((p) => { p.delete('stripe'); return p }, { replace: true }))
  }, [fromStripe]) // eslint-disable-line react-hooks/exhaustive-deps
  // Back from Paystack or Stripe after saving a card.
  const reference = params.get('reference') || params.get('trxref')
  useEffect(() => {
    if (params.get('paystack') !== 'card' || !reference) return
    api.verifyPayment(reference)
      .then((r) => { setMe(r); setNote(r.ok ? { ok: true, text: r.provider === 'stripe' ? 'Card saved. Nothing was charged.' : 'Card saved. The ₦50 check is being returned to your card; your bank may take a few days to show it.' } : { ok: false, text: 'That card couldn’t be saved. Try another card.' }) })
      .catch((e) => setNote({ ok: false, text: e.message }))
      .finally(() => setParams((p) => { p.delete('paystack'); p.delete('reference'); p.delete('trxref'); return p }, { replace: true }))
  }, [reference]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) return <p className="meta-dim">Loading…</p>
  if (!me.enabled) {
    return (
      <>
        <div className="card settings-soon-card">
          <IconTile name="wallet" tone="teal" size={52} />
          <div><strong>Payments are coming soon</strong><span className="meta-dim">Here’s what’s on the way.</span></div>
        </div>
        <PaySoonList withJobs />
      </>
    )
  }
  const countries = [...(me.paystack === false ? [] : ['NG']), ...(me.stripe?.countries || [])]
  const country = [picked, me.stripe?.payout?.country, user?.country].find((c) => countries.includes(c)) || countries[0]
  const stripe = country !== 'NG'
  const saved = stripe ? me.stripe.card : me.card
  const where = PAY_COUNTRIES[country][1]
  const addCard = () => card.run(async () => { window.location.href = await api.startCardSetup(undefined, stripe ? country : undefined) }, stripe ? 'Opening Stripe…' : 'Opening Paystack…')
  return (
    <>
      {countries.length > 1 && (
        <Block title="Your bank’s country" sub="Paid jobs stay inside one country. The card that pays and the bank account that’s paid both have to be from the country the job is priced in.">
          <div className="pay-countries" role="group" aria-label="Your bank’s country">
            {countries.map((c) => <button key={c} type="button" className={`btn small ${c === country ? 'primary' : 'ghost'}`} aria-pressed={c === country} onClick={() => { setPicked(c); setNote(null) }}>{PAY_COUNTRIES[c][0]}</button>)}
          </div>
        </Block>
      )}
      <Block title="Get paid for jobs" sub="When you do a paid Quick Job, the full agreed price goes straight to this account. VOIDAJ takes no cut and never holds the money.">
        {stripe ? <StripePayout key={country} payout={me.stripe.payout} country={country} />
          : <PayoutForm current={me.payout} pending={me.pendingPayout} hours={me.payoutHours} onSaved={setMe} others={countries.length > 1} />}
      </Block>

      <Block title="Card for hiring" sub={`Saved securely by ${stripe ? 'Stripe' : 'Paystack'}. It’s only charged when a job you hired for is done: the agreed price plus the card processing fee. It can’t be removed while a job you hired for is still going, but you can replace it.`}>
        {saved ? (
          <div className="settings-pay-saved">
            <Icon name="wallet" size={16} />
            <span><b>{saved.brand} ••••{saved.last4}</b><em>{[saved.bank, saved.exp && `expires ${saved.exp}`].filter(Boolean).join(' · ')}</em></span>
            <button className="btn ghost small" disabled={card.busy} onClick={addCard}>Replace</button>
            <button className="btn ghost small" disabled={card.busy} onClick={() => card.run(async () => setMe(await api.removeCard(stripe ? 'stripe' : undefined)), 'Card removed')}>Remove</button>
          </div>
        ) : (
          <div className="settings-actions">
            <button className="btn primary small" disabled={card.busy} onClick={addCard}>
              <Icon name="plus" size={14} /> Add a card
            </button>
            <span className="meta-dim">{stripe ? `Use a ${where} card. Nothing is charged to save it.` : 'We check it with a ₦50 charge that’s returned to you. Your bank may take a few days to show it.'}</span>
          </div>
        )}
        {stripe && saved?.country && saved.country !== country && <p className="meta-dim">This isn’t a {where} card, so it can’t pay for {where} jobs. Replace it with one that is.</p>}
        {card.note}
        {note && <span className={`settings-note ${note.ok ? 'ok' : 'bad'}`} role="status">{note.ok && <Icon name="check" size={13} />} {note.text}</span>}
      </Block>

      <div className="side-card-head" style={{ marginTop: 8 }}>Coming soon</div>
      <PaySoonList />
    </>
  )
}

function Appearance() {
  return <ThemeBlock />
}

function Terms() {
  return (
    <>
      <Block title="Terms and Conditions of Use" sub="The full terms you agreed to when you joined">
        <p className="meta-dim">All 18 sections: acceptance, eligibility, acceptable use, your content, privacy, verification, jobs, events, advertising, moderation and more.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link to="/terms" className="btn ghost small">Read the Terms</Link>
          <Link to="/privacy" className="btn ghost small">Privacy Policy</Link>
        </div>
      </Block>
      <Block title="Who can use VOIDAJ" sub="Minimum age">
        <p className="meta-dim">You must be at least <strong>16 years old</strong> to create a VOIDAJ account or use VOIDAJ. By creating an account you confirm that you are 16 or older. If we learn that someone under 16 has an account, we may close it.</p>
      </Block>
      <Block title="The VOIDAJ Charter" sub="Applies in every community, in every city.">
        <ol className="settings-charter">{CHARTER.map((c) => <li key={c}>{c}</li>)}</ol>
      </Block>
      <Block title="Your data">
        <p className="meta-dim">Your location is only shared at the level you choose in Privacy. You can download everything we hold about you, or delete your account, under Data.</p>
        <Link to="/settings/data" className="btn ghost small">Go to Data</Link>
      </Block>
    </>
  )
}

// ── Building blocks ──────────────────────────────────────────────────
function Block({ title, sub, children, danger }) {
  return (
    <section className={`card settings-block ${danger ? 'danger' : ''}`}>
      <div className="settings-block-head">
        <strong>{title}</strong>
        {sub && <span className="meta-dim">{sub}</span>}
      </div>
      {children}
    </section>
  )
}

function Field({ label, hint, children }) {
  return (
    <label className="settings-field">
      <span className="settings-label">{label}</span>
      {children}
      {hint && <span className="meta-dim settings-hint">{hint}</span>}
    </label>
  )
}

function Toggle({ label, sub, checked, onChange, disabled }) {
  return (
    <label className={`settings-toggle ${disabled ? 'disabled' : ''}`}>
      <span><strong>{label}</strong>{sub && <span className="meta-dim">{sub}</span>}</span>
      <input type="checkbox" role="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  )
}

function Choice({ name, value, options, onChange }) {
  return (
    <div className="settings-choices" role="radiogroup">
      {options.map((o) => (
        <label key={o.id} className={`settings-choice ${value === o.id ? 'on' : ''}`}>
          <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} />
          <span><strong>{o.label}</strong><span className="meta-dim">{o.sub}</span></span>
        </label>
      ))}
    </div>
  )
}

function Soon({ children }) {
  return <p className="settings-soon"><span className="addhub-soon">Soon</span> {children}</p>
}

// Save state for a form: a brief "Saved" after success, the server's
// message after a failure.
function useSaver() {
  const [state, setState] = useState({ busy: false, msg: null, ok: false })
  const run = async (fn, okMsg = 'Saved') => {
    setState({ busy: true, msg: null, ok: false })
    try { await fn(); setState({ busy: false, msg: okMsg, ok: true }) }
    catch (e) { setState({ busy: false, msg: e.message, ok: false }) }
  }
  const note = state.msg && <span className={`settings-note ${state.ok ? 'ok' : 'bad'}`} role="status">{state.ok && <Icon name="check" size={13} />} {state.msg}</span>
  return { busy: state.busy, run, note }
}

// Settings that save the moment they change (toggles and choices).
function useInstantSettings() {
  const { user, saveProfile } = useApp()
  const { run, note } = useSaver()
  // One at a time, in order: two quick changes sent together could each be
  // saved over the other.
  const last = useRef(Promise.resolve())
  const set = (patch) => run(() => (last.current = last.current.catch(() => {}).then(() => saveProfile({ settings: patch }))))
  return { settings: user.settings, set, note }
}

// ── Account ──────────────────────────────────────────────────────────
function Account() {
  const { user, saveProfile, setUser } = useApp()
  const [info, setInfo] = useState({ name: user.name, handle: (user.handle || '').replace(/^@/, ''), phone: user.phone || '', phoneCountry: user.country || 'NG' })
  const infoSave = useSaver()
  const [email, setEmail] = useState({ email: user.email || '', password: '' })
  const emailSave = useSaver()
  // A new address takes effect when its code is typed into the bar at the
  // top, so the box has to follow the account.
  useEffect(() => { setEmail((f) => ({ ...f, email: user.email || '' })) }, [user.email])
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const pwSave = useSaver()

  const saveInfo = (e) => {
    e.preventDefault()
    infoSave.run(async () => { const u = await saveProfile(info); setInfo((f) => ({ ...f, phone: u.phone || '' })) })
  }
  const saveEmail = (e) => {
    e.preventDefault()
    emailSave.run(async () => { setUser(await api.changeEmail(email.email, email.password)); setEmail((f) => ({ ...f, password: '' })) }, email.email.trim().toLowerCase() === user.email ? 'Email kept' : 'We emailed you a code. Type it in the box at the top of this page')
  }
  const savePw = (e) => {
    e.preventDefault()
    pwSave.run(async () => {
      if (pw.next !== pw.confirm) throw new Error('The new passwords don’t match.')
      await api.changePassword(pw.current, pw.next)
      setPw({ current: '', next: '', confirm: '' })
      if (user.hasPassword === false) setUser(await api.me())
    }, 'Password changed — other devices have been signed out')
  }

  return (
    <>
      <Block title="Personal information" sub="How you appear across Voidaj.">
        <form className="settings-form" onSubmit={saveInfo}>
          <div className="settings-row">
            <Field label="Name"><input value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} required /></Field>
            <Field label="Username" hint="3–20 letters, numbers, underscores or full stops. You can change it 3 times in 30 days.">
              <span className="settings-prefixed"><span>@</span><input value={info.handle} onChange={(e) => setInfo({ ...info, handle: e.target.value })} required /></span>
            </Field>
          </div>
          <Field label="Phone" hint="Optional. Only you can see this. Saved in the international format.">
            <span className="phone-field">
              <select value={info.phoneCountry} onChange={(e) => setInfo({ ...info, phoneCountry: e.target.value })} aria-label="Country code">
                {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flagOf(c.code)} +{c.dial}</option>)}
              </select>
              <input type="tel" value={info.phone} onChange={(e) => setInfo({ ...info, phone: e.target.value })} placeholder={info.phoneCountry === 'NG' ? '0801 234 5678' : 'Phone number'} autoComplete="tel" />
            </span>
          </Field>
          <div className="settings-actions">
            <button className="btn primary small" disabled={infoSave.busy}>Save</button>
            {infoSave.note}
          </div>
        </form>
        <p className="meta-dim settings-foot">Headline, bio, skills and portfolio are edited on <Link to="/profile/me">your profile</Link>.</p>
      </Block>

      {(user.linked?.google || user.linked?.apple) && (
        <Block title="Signed in with" sub="You can use these as well as your email.">
          <ul className="settings-consequences">
            {user.linked.google && <li>Google</li>}
            {user.linked.apple && <li>Apple</li>}
          </ul>
        </Block>
      )}

      <Block title="Email" sub={user.hasPassword === false ? 'Used to sign in.' : 'Used to sign in. Confirm with your password to change it.'}>
        <form className="settings-form" onSubmit={saveEmail}>
          <div className="settings-row">
            <Field label="Email address"><input type="email" value={email.email} onChange={(e) => setEmail({ ...email, email: e.target.value })} required /></Field>
            {user.hasPassword !== false && <Field label="Current password"><input type="password" value={email.password} onChange={(e) => setEmail({ ...email, password: e.target.value })} required autoComplete="current-password" /></Field>}
          </div>
          <div className="settings-actions">
            <button className="btn primary small" disabled={emailSave.busy || (email.email === user.email && !user.emailPending)}>Update email</button>
            {emailSave.note}
          </div>
        </form>
      </Block>

      <Block title="Password" sub={user.hasPassword === false ? 'You signed up with Google or Apple. Add a password to sign in with your email too.' : 'Changing it signs you out everywhere else.'}>
        <form className="settings-form" onSubmit={savePw}>
          {user.hasPassword !== false && <Field label="Current password"><input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" /></Field>}
          <div className="settings-row">
            <Field label="New password" hint="At least 6 characters."><input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required minLength={6} autoComplete="new-password" /></Field>
            <Field label="Confirm new password"><input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required minLength={6} autoComplete="new-password" /></Field>
          </div>
          <div className="settings-actions">
            <button className="btn primary small" disabled={pwSave.busy}>{user.hasPassword === false ? 'Add password' : 'Change password'}</button>
            {pwSave.note}
          </div>
        </form>
      </Block>

      <Block title="Account" sub="The basics of your membership.">
        <ul className="settings-facts">
          <li><span>Member since</span><strong>{user.createdAt ? new Date(Number(user.createdAt)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</strong></li>
          <li><span>ID verification</span><strong>{!VERIFICATION_IS_REAL ? <span className="meta-dim">Not switched on yet</span> : user.idVerified ? <span className="verified-tag"><Icon name="badge-check" size={13} /> Verified</span> : <Link to="/jobs">Get verified</Link>}</strong></li>
          <li><span>Communities</span><strong>{user.communities.length}</strong></li>
        </ul>
        <p className="meta-dim settings-foot">To leave Voidaj, go to <Link to="/settings/data">Data</Link>.</p>
      </Block>
    </>
  )
}

// ── Privacy ──────────────────────────────────────────────────────────
function Privacy() {
  const { user, saveProfile } = useApp()
  const { settings, set, note } = useInstantSettings()
  const loc = useSaver()
  return (
    <>
      <Block title="Who can see your profile" sub="Your page and the posts on it. Others only see your name, @username and photo. Posts in a community stay visible there.">
        <Choice name="profile" value={settings.who.profile} onChange={(v) => set({ who: { profile: v } })} options={[
          { id: 'everyone', label: 'Everyone', sub: 'Anyone, signed in or not' },
          { id: 'members', label: 'Members only', sub: 'People signed in to VOIDAJ' },
          { id: 'connections', label: 'Connections only', sub: 'Only people you’ve connected with' },
        ]} />
      </Block>

      <Block title="Location visibility" sub="What other members see about where you are.">
        <Choice name="privacy" value={user.privacy} onChange={(v) => loc.run(() => saveProfile({ privacy: v }))} options={[
          { id: 'exact', label: 'Show my area', sub: [user.area || 'Your area', user.city].filter(Boolean).join(', ') },
          { id: 'city-only', label: 'City only', sub: user.city || 'Your city' },
          { id: 'hidden', label: 'Hidden', sub: 'No location on your profile' },
        ]} />
        {loc.note}
      </Block>

      <Block title="Who can message you" sub="Applies to new conversations. People you’ve already talked to can always reply.">
        <Choice name="messages" value={settings.messages} onChange={(v) => set({ messages: v })} options={[
          { id: 'everyone', label: 'Everyone', sub: 'Any member can start a conversation' },
          { id: 'connections', label: 'Connections only', sub: 'Only people you’re connected with' },
          { id: 'nobody', label: 'Nobody', sub: 'No new conversations' },
        ]} />
        {note}
      </Block>

      <Block title="Who can reach you" sub="Connections are the people you’ve connected with, not everyone who connected with you.">
        {REACH.map(([k, label, sub]) => (
          <label key={k} className="privacy-row"><span><b>{label}</b><em>{sub}</em></span>
            <select value={settings.who[k]} onChange={(e) => set({ who: { [k]: e.target.value } })}>
              <option value="everyone">Everyone</option><option value="connections">Connections</option><option value="nobody">Nobody</option>
            </select>
          </label>
        ))}
      </Block>

      <Block title="What people see">
        {SEEN.map(([k, label, sub]) => <Toggle key={k} label={label} sub={sub} checked={settings.show[k]} onChange={(v) => set({ show: { [k]: v } })} />)}
        <p className="meta-dim">Who sees that you’re going to an event is chosen on each event, when you say you’re going.</p>
      </Block>

      <Block title="Picked for you">
        {PICKED.map(([k, label, sub]) => <Toggle key={k} label={label} sub={sub} checked={settings.show[k]} onChange={(v) => set({ show: { [k]: v } })} />)}
      </Block>

      <Muted />
      <Blocked />

      <Block title="Your data">
        <p className="meta-dim">Download a copy of what you’ve put on VOIDAJ, or pause or delete your account, from <Link to="/settings/account">Account</Link>.</p>
      </Block>
    </>
  )
}
const REACH = [
  ['connect', 'Connect with you', 'Who can add you to their connections'],
  ['invites', 'Invite you', 'To events, group chats and business teams'],
  ['tags', 'Tag you', 'Who can write your @username in a post or take'],
  ['takes', 'Leave takes on your posts', 'Takes already there stay'],
  ['looms', 'Loom your posts', 'Who can share your posts to their feed or a community'],
]
const SEEN = [
  ['online', 'When you’re online', 'The green dot and when you were last here'],
  ['receipts', 'When you’ve read a message', 'If this is off, you don’t see it for others either'],
  ['connections', 'Your followers, following and connections', 'The lists of names. The numbers still show'],
  ['communities', 'Your communities', 'On your profile and in member lists. People inside a community still see you there'],
  ['search', 'Find you in search', 'People who already follow or connected with you still can'],
  ['suggested', 'Suggest you to people', 'In People like you and the list of new members'],
]
const PICKED = [
  ['personal', 'Suggestions based on your interests', 'People, communities, events and jobs on the For you page'],
  ['localAds', 'Adverts based on where you live', 'If this is off, you only see adverts meant for everyone'],
]

// People you've muted or restricted, from the ••• on their profile.
function Muted() {
  const [people, setPeople] = useState(null)
  useEffect(() => { api.myMutes().then(setPeople).catch(() => setPeople([])) }, [])
  const undo = async (id) => { await api.setMute(id, null); setPeople((p) => p.filter((x) => x.id !== id)) }
  return (
    <Block title="Muted and restricted people" sub="Muted: you don’t see their posts, and nothing they do notifies you. Restricted: the same, and only the two of you see their takes on your posts. They aren’t told.">
      {people === null ? <p className="meta-dim">Loading…</p> : !people.length ? <p className="meta-dim">Nobody. Mute or restrict someone from the ••• on their profile.</p> : (
        <ul className="settings-blocked">
          {people.map((p) => (
            <li key={p.id}><Avatar user={p} size={30} /><span>{p.name} <em>{p.kind === 'restrict' ? 'Restricted' : 'Muted'}</em></span>
              <button className="btn ghost small" onClick={() => undo(p.id)}>{p.kind === 'restrict' ? 'Unrestrict' : 'Unmute'}</button></li>
          ))}
        </ul>
      )}
    </Block>
  )
}

// People you've blocked: they can't message you and you don't see their
// posts. Block someone from the ••• on their profile.
function Blocked() {
  const [people, setPeople] = useState(null)
  useEffect(() => { api.myBlocks().then(setPeople).catch(() => setPeople([])) }, [])
  const unblock = async (id) => { await api.toggleBlock(id); setPeople((p) => p.filter((x) => x.id !== id)) }
  return (
    <Block title="Blocked people" sub="They can’t message you, and you don’t see their posts. Block someone from their profile.">
      {people === null ? <p className="meta-dim">Loading…</p> : !people.length ? <p className="meta-dim">You haven’t blocked anyone.</p> : (
        <ul className="settings-blocked">
          {people.map((p) => (
            <li key={p.id}><Avatar user={p} size={30} /><span>{p.name} <em>{p.handle}</em></span>
              <button className="btn ghost small" onClick={() => unblock(p.id)}>Unblock</button></li>
          ))}
        </ul>
      )}
    </Block>
  )
}

// ── Security ─────────────────────────────────────────────────────────
function describeAgent(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : ''
  return { label: os ? `${browser} on ${os}` : browser, phone: /iPhone|Android/.test(ua) }
}

function Security() {
  const [logins, setLogins] = useState(null)
  const out = useSaver()
  useEffect(() => { api.listLogins().then(setLogins).catch(() => setLogins([])) }, [])
  return (
    <>
      <Block title="Recent sign-ins" sub="Where your account has been signed in. Don’t recognise one? Change your password.">
        {logins === null ? <p className="meta-dim">Loading…</p> : logins.length === 0 ? (
          <p className="meta-dim">No sign-ins recorded yet — they’ll appear from your next sign-in.</p>
        ) : (
          <ul className="settings-logins">
            {logins.map((l, i) => {
              const d = describeAgent(l.userAgent)
              return (
                <li key={l.id}>
                  <span className="notif-icon"><Icon name={d.phone ? 'phone' : 'globe'} size={16} /></span>
                  <span className="settings-login-text">
                    <strong>{d.label}{i === 0 && <span className="you-badge">Latest</span>}</strong>
                    <span className="meta-dim">{new Date(l.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}{l.ip && ` · ${l.ip}`}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        <div className="settings-actions">
          <button className="btn ghost small" disabled={out.busy} onClick={async () => { if (await askConfirm({ title: 'Sign out other devices?', body: 'Every other phone and computer signed in to your account will be signed out. This one stays.', confirm: 'Sign them out', danger: true })) out.run(api.logoutOthers, 'Signed out of every other device') }}>
            <Icon name="log-out" size={14} /> Sign out other devices
          </button>
          {out.note}
        </div>
      </Block>

      <Block title="Password">
        <p className="meta-dim">Change your password from <Link to="/settings">Account</Link>.</p>
      </Block>

      <Block title="Two-factor authentication">
        <Soon>A code from your phone on top of your password when you sign in.</Soon>
      </Block>
    </>
  )
}

// ── Notifications ────────────────────────────────────────────────────
function Notifications() {
  const { settings, set, note } = useInstantSettings()
  const n = settings.notify
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'))

  const setPush = async (on) => {
    if (on && perm === 'default') {
      const p = await Notification.requestPermission()
      setPerm(p)
      if (p !== 'granted') return
    }
    set({ notify: { push: on } })
  }

  return (
    <>
      <Block title="What to notify me about" sub="These decide what shows in your Notifications and on the bell.">
        <div className="settings-toggles">
          <Toggle label="Messages" sub="New direct messages" checked={n.messages} onChange={(v) => set({ notify: { messages: v } })} />
          <Toggle label="Jobs" sub="New jobs that match what you do, and interest in jobs you post" checked={n.jobs} onChange={(v) => set({ notify: { jobs: v } })} />
          <Toggle label="Communities" sub="New posts in your communities, and reports in ones you help run" checked={n.community} onChange={(v) => set({ notify: { community: v } })} />
          <Toggle label="Events" sub="A reminder the day before an event you’re going to" checked={n.events} onChange={(v) => set({ notify: { events: v } })} />
        </div>
        {note}
      </Block>

      <Block title="How to reach me">
        <div className="settings-toggles">
          <Toggle
            label="Browser notifications" checked={n.push && perm === 'granted'} onChange={setPush} disabled={perm === 'unsupported' || perm === 'denied'}
            sub={perm === 'denied' ? 'Blocked in your browser’s site settings — allow notifications there first.' : perm === 'unsupported' ? 'This browser doesn’t support notifications.' : 'A pop-up for new messages while VOIDAJ is open in another tab'}
          />
        </div>
      </Block>

      <AlertSettings settings={settings} set={set} ui={{ Block, Toggle, Choice }} />

      <Block title="Emails" sub="Which emails we send you. Each one also has a link to stop it.">
        <div className="settings-toggles">
          <Toggle label="Jobs and services" sub="Someone wants your job or service, or makes an offer" checked={settings.email.jobs} onChange={(v) => set({ email: { jobs: v } })} />
          <Toggle label="Your posts" sub="A post is about to leave the feed, or a scheduled one didn’t go up" checked={settings.email.posts} onChange={(v) => set({ email: { posts: v } })} />
          <Toggle label="News and offers from VOIDAJ" sub="Off unless you turn it on" checked={settings.email.news} onChange={(v) => set({ email: { news: v } })} />
        </div>
        <p className="meta-dim settings-foot">These always come: sign-in codes and security, receipts, refunds and plan reminders, jobs you’ve agreed to, tickets, and anything about warnings, limits or deleting your account.</p>
      </Block>
    </>
  )
}

// ── Appearance ───────────────────────────────────────────────────────
const THEME_OPTIONS = [
  { id: 'system', icon: 'monitor', label: 'System', sub: 'Match this device' },
  { id: 'light', icon: 'sun', label: 'Light', sub: 'Always light (default)' },
  { id: 'dark', icon: 'moon', label: 'Dark', sub: 'Always dark' },
]

const ACCENT_OPTIONS = [
  { id: 'mono', label: 'Black and white', sub: 'The usual look' },
  { id: 'blue', label: 'Ocean' },
  { id: 'violet', label: 'Violet' },
  { id: 'green', label: 'Forest' },
  { id: 'orange', label: 'Sunset' },
  { id: 'rose', label: 'Rose' },
]

function ThemeBlock() {
  const { theme, setTheme, accent, setAccent } = useApp()
  return (
    <Block title="Appearance" sub="Choose how VOIDAJ looks. System follows your phone or computer’s setting.">
      <div className="theme-picker" role="radiogroup" aria-label="Theme">
        {THEME_OPTIONS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={theme === o.id} aria-label={`${o.label} theme`}
            className={`theme-option theme-${o.id} ${theme === o.id ? 'on' : ''}`} onClick={() => setTheme(o.id).catch(() => {})}>
            <span className="theme-swatch" aria-hidden="true"><span /><span /></span>
            <span className="theme-option-label"><Icon name={o.icon} size={15} /> {o.label}</span>
            <span className="meta-dim">{o.sub}</span>
          </button>
        ))}
      </div>
      <span className="accent-head">Colour</span>
      <div className="accent-picker" role="radiogroup" aria-label="Colour theme">
        {ACCENT_OPTIONS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={accent === o.id}
            className={`accent-option ${accent === o.id ? 'on' : ''}`} onClick={() => setAccent(o.id).catch(() => {})}>
            <span className={`accent-dot accent-${o.id}`} aria-hidden="true">{accent === o.id && <Icon name="check" size={16} />}</span>
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </Block>
  )
}

// ── Preferences ──────────────────────────────────────────────────────
function Preferences() {
  const { user, saveProfile } = useApp()
  const { settings, set, note } = useInstantSettings()
  const [place, setPlace] = useState({ country: user.country || 'NG', city: user.city || '', area: user.area || '' })
  const placeSave = useSaver()
  const [interests, setInterests] = useState(user.interests)
  const interestSave = useSaver()
  const choices = useInterests()
  // A question answered below can add or take off interests.
  useEffect(() => setInterests(user.interests), [user.interests.join()]) // eslint-disable-line
  const toggleTag = (t) => setInterests((list) => (list.includes(t) ? list.filter((x) => x !== t) : [...list, t]))

  return (
    <>
      <Block title="Language">
        <Field label="App language">
          <select className="job-select" value={settings.language} onChange={(e) => set({ language: e.target.value })}>
            <option value="en">English</option>
          </select>
        </Field>
        <Soon>Yoruba, Hausa, Igbo, Pidgin and French.</Soon>
      </Block>

      <Block title="Location" sub="Your home base — it shapes My City, nearby jobs and local events.">
        <form className="settings-form" onSubmit={(e) => { e.preventDefault(); placeSave.run(() => saveProfile(place)) }}>
          <Field label="Country" hint="Sets your currency, the time zone of events you make, and what’s available to you.">
            <select className="job-select" value={place.country} onChange={(e) => setPlace({ ...place, country: e.target.value })}>
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flagOf(c.code)} {c.name}</option>)}
            </select>
          </Field>
          <div className="settings-row">
            <Field label="City"><input value={place.city} onChange={(e) => setPlace({ ...place, city: e.target.value })} required /></Field>
            <Field label="Area" hint="Shown only if your location visibility allows it."><input value={place.area} onChange={(e) => setPlace({ ...place, area: e.target.value })} placeholder="e.g. Yaba" /></Field>
          </div>
          <div className="settings-actions">
            <button className="btn primary small" disabled={placeSave.busy}>Save</button>
            {placeSave.note}
          </div>
        </form>
      </Block>

      <Block title="Accessibility">
        <div className="settings-toggles">
          <Toggle label="Reduce motion" sub="Turn off animations and moving effects" checked={settings.reduceMotion} onChange={(v) => set({ reduceMotion: v })} />
          <Toggle label="Larger text" sub="Make everything a little bigger" checked={settings.largeText} onChange={(v) => set({ largeText: v })} />
        </div>
        {note}
      </Block>

      <Block title="Content preferences" sub="Your interests decide which people, communities and events are suggested to you.">
        <div className="settings-tags">
          {interestList(choices, { keep: user.interests }).map(([id, label]) => (
            <button key={id} type="button" className={`settings-tag ${interests.includes(id) ? 'on' : ''}`} aria-pressed={interests.includes(id)} onClick={() => toggleTag(id)}>
              {interests.includes(id) && <Icon name="check" size={12} />} {label}
            </button>
          ))}
        </div>
        <div className="settings-actions">
          <button className="btn primary small" disabled={interestSave.busy} onClick={() => interestSave.run(() => saveProfile({ interests }))}>Save interests</button>
          {interestSave.note}
        </div>
      </Block>

      <Block title="Questions you’ve answered" sub="Only you see these. Change them any time.">
        <MyAsks />
      </Block>
    </>
  )
}

// ── Help & Support ───────────────────────────────────────────────────
const FAQ = [
  ['How do I start a community?', 'Open Add Hub and choose Community. You become its owner and can appoint admins and moderators from its Manage tab.'],
  ['How do I get verified?', 'Go to Quick Jobs and choose Get verified. Verified members can take verified-only jobs.'],
  ['Who can see where I am?', 'Only what you allow in Settings → Privacy → Location visibility.'],
  ['How do I report something?', 'Every post and comment has a Report button. A community’s moderators review reports.'],
]

function Help() {
  const { setAssistantOpen } = useApp()
  const [form, setForm] = useState({ kind: 'problem', body: '' })
  const send = useSaver()
  const submit = (e) => {
    e.preventDefault()
    send.run(async () => { await api.sendSupport({ ...form, page: document.referrer }); setForm({ kind: 'problem', body: '' }) }, 'Sent — thank you. The team reads every report.')
  }
  return (
    <>
      <Block title="Help">
        <div className="settings-faq">
          {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p className="meta-dim">{a}</p></details>)}
        </div>
      </Block>

      <Block title="Report a problem" sub="Something broken, confusing or missing? Tell us, with a screenshot or a voice note if it’s easier.">
        <ReportProblem />
      </Block>

      <Block title="Support contact email" sub="Prefer email? Write to us and a person will reply.">
        <a className="btn brand-outline small" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </Block>

      {FEATURES.companion && (
        <Block title="Contact support" sub="For quick questions about how Voidaj works, the Companion can usually answer straight away.">
          <button className="btn brand-outline small" onClick={() => setAssistantOpen(true)}><Eagle size={18} /> Ask the Companion</button>
        </Block>
      )}
    </>
  )
}

// ── Data ─────────────────────────────────────────────────────────────
function Data() {
  return (
    <>
      <Block title="Drafts and scheduled posts" sub="Posts you’ve saved for later, or set to go up at a time you picked.">
        <Link to="/drafts" className="btn ghost small">Open drafts</Link>
      </Block>
      <Block title="Recently deleted" sub="What you’ve deleted waits here in case you change your mind.">
        <RecentlyDeleted />
      </Block>
      <Block title="Archived posts" sub="Public posts leave the feed after 90 days and wait here. Bring any back for another 90 days.">
        <ArchivedPosts />
      </Block>
      <Block title="Download your data" sub="A copy of everything Voidaj holds about you — profile, communities, posts, comments, messages, jobs and sign-ins — as one JSON file.">
        <a className="btn ghost small" href={api.exportUrl} download><Icon name="arrow-down" size={14} /> Download my data</a>
      </Block>

      <Block title="Ask about your data" sub="Correct something you can’t change yourself, ask us to stop using your data in some way, or make a privacy complaint. A person on the team reads it. This is free on every plan.">
        <ReportProblem start="data" />
      </Block>

      <Block title="Pause your account" sub="Hide it for a while without deleting anything.">
        <PauseAccount />
      </Block>

      <Block title="Delete your account" danger>
        <DeleteAccount />
      </Block>
    </>
  )
}
