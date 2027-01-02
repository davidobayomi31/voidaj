// Start a community. Whoever starts it owns it and moderates it; the
// shared Charter is always one of its rules. Starting one is a referral
// unlock (Local Voice, /invite); joining is open to everyone.
import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { addCommunity } from '../communities.js'
import { CHARTER } from '../data/seed.js'
import { Icon } from '../components/Icons.jsx'
import { CoverPicker } from '../components/CoverPicker.jsx'
import { CategorySelect } from '../components/Categories.jsx'
import { useUnlocks, LockedNoteFor, nextStepText } from '../unlocks.jsx'

// Each with its name under it (Nuel, Dec 24: "those things should have
// description to them"). The first six show; the rest open with "More icons".
const ICONS = [['community', 'Community'], ['users', 'People'], ['briefcase', 'Business'], ['camera', 'Photography'], ['code', 'Tech'], ['store', 'Shops'], ['leaf', 'Nature'], ['book', 'Learning'], ['megaphone', 'News'], ['heart', 'Care'], ['globe', 'Travel'], ['star', 'Fans'], ['wrench', 'Trades'], ['smile', 'Fun']]
const FEW_ICONS = 6
const ACCENTS = ['#C0342A', '#1F5FA8', '#1B7F3B', '#6B3FA0', '#B45309', '#0F6E6E', '#8A5D0B', '#A8306A']
const ACCENT_NAMES = ['Red', 'Blue', 'Green', 'Purple', 'Orange', 'Teal', 'Gold', 'Pink']

export default function NewCommunity() {
  const { user, loading, setUser } = useApp()
  const navigate = useNavigate()
  const [moreIcons, setMoreIcons] = useState(false)
  const [form, setForm] = useState({
    name: '', tagline: '', description: '', scope: 'local', city: '',
    tags: '', rules: ['', ''], icon: 'community', accent: ACCENTS[0], cover: '', category: '', keepFor: '', needsApproval: false, chat: true, staffPosts: false,
  })
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const pick = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const unlocks = useUnlocks()

  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  if (unlocks.ready && !unlocks.has('start-community')) {
    return (
      <div className="page new-community">
        <section className="new-community-head">
          <h1>Start a community</h1>
          <p className="section-sub">You can join any community now. Starting your own is something you unlock.</p>
        </section>
        <div className="card new-community-form">
          <LockedNoteFor data={unlocks.data} id="start-community" />
          <p className="meta-dim">You have {unlocks.data.friends} active {unlocks.data.friends === 1 ? 'friend' : 'friends'}: {nextStepText(unlocks.data)}.</p>
          <div className="composer-foot">
            <button type="button" className="btn ghost small" onClick={() => navigate('/communities')}>Find a community</button>
            <button type="button" className="btn primary small" onClick={() => navigate('/invite')}><Icon name="user-plus" size={14} /> Invite friends</button>
          </div>
        </div>
      </div>
    )
  }

  const submit = async (e) => {
    e.preventDefault()
    if (form.name.trim().length < 3 || !form.category || busy) return
    setBusy(true)
    try {
      const { community, user: me } = await api.createCommunity({
        ...form, chatOff: !form.chat,
        city: form.city || user.city,
        tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
        rules: form.rules.map((r) => r.trim()).filter(Boolean),
      })
      addCommunity(community)
      setUser(me)
      navigate(`/community/${community.id}`)
    } catch (err) { alert(err.message); setBusy(false) }
  }

  return (
    <div className="page new-community">
      <section className="new-community-head">
        <h1>Start a community</h1>
        <p className="section-sub">Your community, your culture. Every community runs itself — and all of them share one Charter.</p>
      </section>

      <form className="card new-community-form" onSubmit={submit}>
        <label className="field">
          <span>Name</span>
          <input className="job-input" value={form.name} onChange={set('name')} placeholder="e.g. Surulere Runners" maxLength={60} autoFocus required />
        </label>
        <label className="field">
          <span>In one line</span>
          <input className="job-input" value={form.tagline} onChange={set('tagline')} placeholder="What brings people here?" maxLength={120} />
        </label>
        <label className="field">
          <span>About</span>
          <textarea className="composer-body" value={form.description} onChange={set('description')} rows={3} maxLength={1000} placeholder="Who it’s for, what you do together, how often you meet." />
        </label>

        <div className="field">
          <span>Where</span>
          <div className="privacy-toggle">
            <button type="button" className={`toggle-seg ${form.scope === 'local' ? 'active' : ''}`} onClick={() => pick('scope', 'local')}><Icon name="map-pin" size={13} /> A city</button>
            <button type="button" className={`toggle-seg ${form.scope === 'global' ? 'active' : ''}`} onClick={() => pick('scope', 'global')}><Icon name="globe" size={13} /> Anywhere</button>
          </div>
          {form.scope === 'local' && (
            <input className="job-input" value={form.city} onChange={set('city')} placeholder={user.city || 'Your city'} maxLength={40} aria-label="City" />
          )}
        </div>

        <label className="field" htmlFor="community-category">
          <span>Category</span>
          <CategorySelect id="community-category" value={form.category} onChange={(v) => pick('category', v)} />
        </label>

        <label className="field">
          <span>How long should it stay up? <em>It comes down when the time is up</em></span>
          <select className="job-select" value={form.keepFor} onChange={(e) => pick('keepFor', e.target.value)}>
            <option value="">No end. Keep it open</option>
            <option value="1m">1 month</option>
            <option value="3m">3 months</option>
            <option value="6m">6 months</option>
            <option value="1y">1 year</option>
          </select>
        </label>

        <label className="check-row approval-check">
          <input type="checkbox" checked={form.needsApproval} onChange={(e) => pick('needsApproval', e.target.checked)} />
          <span><b>Approve new members</b> · people ask to join, you accept or decline them, and only members see the posts and events</span>
        </label>

        <div className="field">
          <span>Who can post?</span>
          <div className="privacy-toggle" role="radiogroup" aria-label="Who can post?">
            <button type="button" role="radio" aria-checked={!form.staffPosts} className={`toggle-seg ${!form.staffPosts ? 'active' : ''}`} onClick={() => pick('staffPosts', false)}><Icon name="users" size={13} /> Every member</button>
            <button type="button" role="radio" aria-checked={form.staffPosts} className={`toggle-seg ${form.staffPosts ? 'active' : ''}`} onClick={() => pick('staffPosts', true)}><Icon name="shield" size={13} /> Only you and your team</button>
          </div>
        </div>
        <label className="check-row approval-check">
          <input type="checkbox" checked={form.chat} onChange={(e) => pick('chat', e.target.checked)} />
          <span><b>Group chat</b> · {form.needsApproval ? 'members can chat with each other in real time' : 'members can chat in real time, and people who haven’t joined see the latest messages'}</span>
        </label>

        <label className="field">
          <span>Topics <em>comma-separated</em></span>
          <input className="job-input" value={form.tags} onChange={set('tags')} placeholder="running, fitness, mornings" maxLength={150} />
        </label>

        <CoverPicker kind="community" value={form.cover} onChange={(url) => pick('cover', url)} onBusy={setUploading} />

        <div className="field">
          <span>Look</span>
          <div className="choice-icons-named" role="radiogroup" aria-label="Icon">
            {/* Folded, the picked one still shows. */}
            {ICONS.filter(([i], n) => moreIcons || n < FEW_ICONS || i === form.icon).map(([i, label]) => (
              <button key={i} type="button" role="radio" aria-checked={form.icon === i} className={`choice-named ${form.icon === i ? 'on' : ''}`} onClick={() => pick('icon', i)}>
                <span className={`choice-icon ${form.icon === i ? 'on' : ''}`} style={{ color: form.accent }}><Icon name={i} size={18} /></span>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="link-btn choice-more" aria-expanded={moreIcons} onClick={() => setMoreIcons((m) => !m)}>{moreIcons ? 'Show fewer icons' : 'More icons'}</button>
          <div className="choice-row" role="radiogroup" aria-label="Colour">
            {ACCENTS.map((c, n) => (
              <button key={c} type="button" role="radio" aria-checked={form.accent === c} aria-label={ACCENT_NAMES[n]} title={ACCENT_NAMES[n]}
                className={`choice-swatch ${form.accent === c ? 'on' : ''}`} style={{ background: c }} onClick={() => pick('accent', c)} />
            ))}
          </div>
        </div>

        <div className="field">
          <span>Community rules</span>
          {form.rules.map((r, i) => (
            <input key={i} className="job-input" value={r} maxLength={160} placeholder={i === 0 ? 'e.g. Be on time — we start at 6 sharp.' : 'Another rule (optional)'}
              onChange={(e) => setForm((f) => ({ ...f, rules: f.rules.map((x, n) => (n === i ? e.target.value : x)) }))} aria-label={`Rule ${i + 1}`} />
          ))}
          {form.rules.length < 8 && (
            <button type="button" className="link-btn" onClick={() => setForm((f) => ({ ...f, rules: [...f.rules, ''] }))}><Icon name="plus" size={12} /> Another rule</button>
          )}
          <div className="charter-note"><Icon name="shield" size={13} /><span>Always included: follow the VOIDAJ Charter. {CHARTER[0]}</span></div>
        </div>

        <div className="composer-foot">
          <span className="meta-dim"><Icon name="sparkle" size={13} /> You’ll be its owner — you can add admins and moderators later.</span>
          <button className="btn primary" disabled={form.name.trim().length < 3 || !form.category || busy || uploading}>{busy ? 'Starting…' : 'Start community'}</button>
        </div>
      </form>
    </div>
  )
}
