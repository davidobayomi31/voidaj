import { Navigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { HandoverList } from '../components/HandOver.jsx'

export default function Handovers() {
  const { user, loading } = useApp()
  if (loading) return <div className="page"><p className="meta-dim">Loading…</p></div>
  if (!user) return <Navigate to="/auth?mode=login" replace />
  return <div className="page handovers-page"><header className="page-head"><h1>Handovers</h1><p className="meta-dim">Communities, business pages and events passing from one person to another.</p></header><HandoverList /></div>
}
