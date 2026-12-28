// When part of the app can't be shown, only that part says so. Without this
// one failed file (a weak signal, or a tab left open while VOIDAJ was
// updated and its old files went) turned the whole screen blank.
import React from 'react'
import { useLocation } from 'react-router-dom'

const MISSING = /dynamically imported module|importing a module script|module script failed|preload css/i
const KEY = 'voidaj_reloaded_at'
// A file that's gone is usually an update: loading the page again gets the
// new one. Once a minute at most, so it can never go round and round.
export function shouldReload(error, now = Date.now()) {
  if (!MISSING.test(String(error?.message || error)) || navigator.onLine === false) return false
  try {
    if (now - (Number(sessionStorage.getItem(KEY)) || 0) < 60_000) return false
    sessionStorage.setItem(KEY, String(now))
    return true
  } catch { return false }
}

export class Catch extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) { if (this.props.reload && shouldReload(error)) window.location.reload() }
  // Going to another page tries again.
  componentDidUpdate(was) { if (this.state.error && was.at !== this.props.at) this.setState({ error: null }) }
  render() { return this.state.error ? this.props.fallback : this.props.children }
}

export function CatchPage({ children }) {
  const { pathname } = useLocation()
  return (
    <Catch at={pathname} reload fallback={(
      <div className="page"><div className="card ghost-card left" role="alert" style={{ marginTop: 40 }}>
        <p><strong>This page didn’t load.</strong><br />Check your connection, then try again.</p>
        <button type="button" className="btn primary small" onClick={() => window.location.reload()}>Try again</button>
      </div></div>
    )}>{children}</Catch>
  )
}
