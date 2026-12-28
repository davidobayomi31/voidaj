// New event, Post a job and Offer a service as pages of their own (they used
// to open on top of another page, or inside a list). The old links still
// work and land here.
import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '../state.jsx'
import * as api from '../api.js'
import { EventForm } from '../components/EventForm.jsx'
import { PostJobForm } from './Jobs.jsx'
import { ServiceForm } from './Services.jsx'
import { AdvertiseForm } from '../components/AdsRail.jsx'

function FormPage({ title, sub, children }) {
  const { user, loading } = useApp()
  if (loading) return <div className="page"><p className="meta-dim" style={{ marginTop: 40 }}>Loading…</p></div>
  if (!user) return <Navigate to="/auth" replace />
  return (
    <div className="page form-page">
      <header className="page-head"><h1>{title}</h1><p className="meta-dim">{sub}</p></header>
      {children}
    </div>
  )
}
// Cancel goes back to wherever they came from.
function useLeave(to) {
  const navigate = useNavigate()
  return () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate(to))
}

export function NewEventPage() {
  const navigate = useNavigate()
  const leave = useLeave('/events')
  return (
    <FormPage title="New event" sub="A meetup, a class, a party. Your draft is saved on this device as you type.">
      <EventForm onCancel={leave} onCreated={(ev) => navigate(`/event/${ev.id}`, { replace: true })} />
    </FormPage>
  )
}

export function NewAdvertPage() {
  const leave = useLeave('/adverts')
  return (
    <FormPage title="New advert" sub="The VOIDAJ team looks at every advert before it goes live.">
      <AdvertiseForm onClose={leave} />
    </FormPage>
  )
}

export function NewJobPage() {
  const navigate = useNavigate()
  const leave = useLeave('/jobs')
  const [params] = useSearchParams()
  if (params.get('kind') === 'service') return <Navigate to="/services/new" replace />
  return (
    <FormPage title="Post a job" sub="Say what you need done, and people nearby can offer to help.">
      <PostJobForm startCategory={params.get('category')} onClose={leave} onCreated={(j) => navigate(`/jobs?job=${j.id}`, { replace: true })} />
    </FormPage>
  )
}

export function ServicePage() {
  const { id } = useParams()
  const { user } = useApp()
  const navigate = useNavigate()
  const leave = useLeave('/services?view=mine')
  const [start, setStart] = useState(id ? null : {})
  const [error, setError] = useState('')
  useEffect(() => {
    if (!id || !user) return
    api.getService(id).then((s) => (s.isMine ? setStart(s) : setError('You can only edit your own services.'))).catch((e) => setError(e.message))
  }, [id, user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <FormPage title={id ? 'Edit your service' : 'Offer a service'} sub="Say what you can do, show past work, and when you’re free.">
      {error ? <p className="auth-error" role="alert">{error}</p> : !start ? <p className="meta-dim">Loading…</p>
        : <ServiceForm start={start} onClose={leave} onDone={() => navigate('/services?view=mine', { replace: true })} />}
    </FormPage>
  )
}
