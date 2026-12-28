// Report control. Posts and takes go to that community's moderators; jobs
// and people go to the VOIDAJ team (Admin → Safety → Reports).
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { Icon } from './Icons.jsx'
import { fitMenu } from '../menuFit.js'

const REASONS = ['Spam or self-promotion', 'Harassment or abuse', 'Off-topic', 'Misinformation', 'Breaks community rules']
// Jobs and people have their own reasons (Dec 3: scam jobs, impersonators).
export const REPORT_REASONS = {
  job: ['Scam or fraud', 'Asks for money up front', 'Fake or misleading listing', 'Asks to pay or talk outside VOIDAJ', 'Spam', 'Something else'],
  user: ['Fake account or pretending to be someone', 'Scam or fraud', 'Harassment or abuse', 'Spam', 'Looks under age', 'Something else'],
}

export function ReportButton({ targetType, targetId, size = 13, label = 'Report' }) {
  const { user } = useApp()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState(false)

  const file = async (reason) => {
    try { await api.report(targetType, targetId, reason); setDone(true) } catch (e) { window.alert(e.message) }
    setOpen(false)
  }

  if (done) return <span className="report-done"><Icon name="check" size={size} /> {targetType === 'job' || targetType === 'user' ? 'Reported. Our team will look at it.' : 'Reported'}</span>

  return (
    <span className="report-wrap">
      <button
        className="report-btn"
        onClick={() => (user ? setOpen((o) => !o) : navigate('/auth'))}
        aria-label="Report"
      >
        <Icon name="flag" size={size} /> {label}
      </button>
      {open && (
        <div className="report-menu" role="menu" ref={fitMenu}>
          <div className="report-menu-head">Why are you reporting this?</div>
          {(REPORT_REASONS[targetType] || REASONS).map((r) => (
            <button key={r} className="report-reason" onClick={() => file(r)}>{r}</button>
          ))}
        </div>
      )}
    </span>
  )
}
