// Every Founder Dashboard section renders from the server's own numbers
// (built here from a small fake database), for admins and for founders.
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { buildFounderStats } from '../../server/founder.js'
import {
  FounderOverview, UsersGrowth, Engagement, CommunitiesEvents, BusinessSkills, JobsServices, AdsPromotions,
  Geographic, SafetyStats, ReportsExports, PeriodBar,
} from './FounderDashboard.jsx'

const now = Date.now()
const rows = {
  users: [
    { id: 'a', created_at: now - 3600e3, last_seen_at: now, onboarded: 1, country: 'NG', city: 'Lagos', skills: '["Design"]' },
    { id: 'b', created_at: now - 40 * 864e5, onboarded: 0, country: 'GH', city: 'Accra' },
    { id: 's', created_at: now, is_seed: 1 },
  ],
  posts: [{ id: 'p1', author_id: 'a', community_id: 'c1', created_at: now - 1000 }],
  comments: [{ post_id: 'p1', author_id: 'b', created_at: now - 500 }],
  communities: [{ id: 'c1', name: 'Lagos Devs', category: 'tech', created_at: now - 1e6 }],
  events: [{ id: 'e1', creator_id: 'a', category: 'music', city: 'Lagos', date: '2099-01-01', created_at: now - 1e5 }],
  reports: [{ id: 'r1', target_type: 'post', reason: 'spam', status: 'open', created_at: now - 1e4 }],
}
const fakeQ = { all: async (sql) => { const t = /FROM (\w+)/.exec(sql)?.[1]; return rows[t] || [] }, get: async () => null }

describe('Founder Dashboard sections', () => {
  it('render the server’s numbers without breaking', async () => {
    const data = await buildFounderStats(fakeQ, { days: 30 }, now)
    // Real accounts only: the sample account isn't counted.
    expect(data.overview.totalUsers).toBe(2)
    expect(data.users.monthlyActive).toBe(2)
    const state = { data: { ...data, founder: false, money: null }, error: '' }
    const go = vi.fn()
    for (const Section of [FounderOverview, UsersGrowth, Engagement, CommunitiesEvents, BusinessSkills, JobsServices, AdsPromotions, Geographic, SafetyStats]) {
      const { unmount } = render(<MemoryRouter><Section state={state} go={go} /></MemoryRouter>)
      unmount()
    }
    render(<MemoryRouter><FounderOverview state={state} go={go} /></MemoryRouter>)
    expect(screen.getByText('Total registered users')).toBeTruthy()
    expect(screen.getByText('Founders and the developer')).toBeTruthy()
  })

  it('shows money on the overview for founders', async () => {
    const data = await buildFounderStats(fakeQ, { days: 7 }, now)
    const money = { adRevenue: { value: 150000, previous: 100000, change: 50 }, promotionRevenue: { value: 0, previous: 0, change: 0 },
      totalExpenses: { value: 30000, previous: 0, change: null }, operatingResult: { value: 120000, previous: 100000, change: 20 } }
    render(<MemoryRouter><FounderOverview state={{ data: { ...data, founder: true, money } }} go={() => {}} /></MemoryRouter>)
    expect(screen.getByText('Advertising revenue')).toBeTruthy()
    expect(screen.getByText('▲ 50%')).toBeTruthy()
  })

  it('has the period filters and the exports', () => {
    render(<MemoryRouter><PeriodBar value={{ days: 30 }} onChange={() => {}} countries={[{ label: 'NG', count: 2 }]} /></MemoryRouter>)
    for (const label of ['Today', '7 days', '30 days', '90 days', 'Custom']) expect(screen.getByRole('button', { name: new RegExp(label) })).toBeTruthy()
    render(<MemoryRouter><ReportsExports filters={{ days: 7 }} founder={false} label="Last 7 days" /></MemoryRouter>)
    expect(screen.getByRole('link', { name: /Download summary/ }).getAttribute('href')).toBe('/api/admin/report.csv?days=7')
  })
})
