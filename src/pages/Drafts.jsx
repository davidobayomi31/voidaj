import { Navigate } from 'react-router-dom'
import { useApp } from '../state.jsx'
import { DraftsList } from '../components/Drafts.jsx'

export default function Drafts() {
  const { user, loading } = useApp()
  if (loading) return <div className="page"><p className="meta-dim">Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  return (
    <div className="page drafts-page">
      <header className="page-head"><h1>Drafts and scheduled posts</h1><p className="meta-dim">Only you can see these.</p></header>
      <DraftsList />
    </div>
  )
}
