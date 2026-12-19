import { useEffect, useState } from 'react'
import { onUploadProgress } from '../upload.js'

// A small bar while photos and videos upload before a post or message is
// sent (src/upload.js), with a way to stop it. Big videos take a while on
// mobile data, so people need to see it moving.
export default function UploadProgress() {
  const [p, setP] = useState(null)
  useEffect(() => onUploadProgress(setP), [])
  if (!p) return null
  const pct = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0
  return (
    <div className="upload-progress" role="status" aria-live="polite">
      <div className="upload-progress-row">
        <span className="upload-progress-label">{p.label || 'Uploading'}</span>
        <span className="upload-progress-pct">{pct}%</span>
        {p.cancel && <button type="button" className="upload-progress-cancel" onClick={p.cancel}>Cancel</button>}
      </div>
      <div className="upload-progress-bar"><i style={{ width: pct + '%' }} /></div>
    </div>
  )
}
