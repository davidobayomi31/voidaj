// "Something not working?" on one page of its own, so it can be reached from
// the menu, the footer and the sign-in screen, signed in or not. What's sent
// lands in Admin → Safety → Tickets (server/dec18.js).
import { useLocation } from 'react-router-dom'
import { ReportProblem } from '../components/Dec18.jsx'

export default function Report() {
  // The page they were on when they tapped the link, so the team knows where to look.
  const from = useLocation().state?.from || ''
  return (
    <div className="page">
      <h1>Report a problem</h1>
      <p className="meta-dim">Something broken, confusing or missing? Tell us what happened. It goes straight to the VOIDAJ team.</p>
      <div className="card"><ReportProblem page={from} /></div>
    </div>
  )
}
