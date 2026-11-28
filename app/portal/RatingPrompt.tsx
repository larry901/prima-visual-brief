'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

const POLL_MS = 20_000

export default function RatingPrompt({ initiallyOpen }: { initiallyOpen: boolean }) {
  const titleId = useId()
  const noteId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const settled = useRef(false)
  const dismissRef = useRef<() => void>(() => {})
  const [open, setOpen] = useState(initiallyOpen)
  const [stars, setStars] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [phase, setPhase] = useState<'ask' | 'thanks'>('ask')
  const [ratingId, setRatingId] = useState<number | null>(null)
  const [googleReviewUrl, setGoogleReviewUrl] = useState<string | null>(null)
  const [googleOpened, setGoogleOpened] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const node = dialogRef.current
    node?.focus()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      dismissRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      document.removeEventListener('keydown', onKey)
    }
  }, [open, phase])

  useEffect(() => {
    if (open || settled.current) return
    let cancelled = false
    const check = async () => {
      if (cancelled || settled.current) return
      try {
        const response = await fetch('/api/portal/rating', { cache: 'no-store' })
        if (!response.ok) return
        const data = await response.json()
        if (!cancelled && data.show === true && !settled.current) setOpen(true)
      } catch {
        // The portal stays usable when the check cannot reach the server.
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check()
    }, POLL_MS)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [open])

  async function dismiss() {
    if (busy) return
    if (phase === 'thanks' || settled.current) {
      settled.current = true
      setOpen(false)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/portal/rating/dismiss', { method: 'POST' })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        setError(data?.error || 'Could not close this. Try again.')
        setBusy(false)
        return
      }
      settled.current = true
      setBusy(false)
      setOpen(false)
    } catch {
      setError('Could not close this. Try again.')
      setBusy(false)
    }
  }
  dismissRef.current = () => {
    void dismiss()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (stars == null || busy) return
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/portal/rating', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stars, note }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        setError(data?.error || 'Could not send that. Try again.')
        setBusy(false)
        return
      }
      settled.current = true
      setRatingId(typeof data?.ratingId === 'number' ? data.ratingId : null)
      setGoogleReviewUrl(typeof data?.googleReviewUrl === 'string' ? data.googleReviewUrl : null)
      setPhase('thanks')
      setBusy(false)
    } catch {
      setError('Could not send that. Try again.')
      setBusy(false)
    }
  }

  async function openGoogle() {
    if (!googleReviewUrl || ratingId == null || busy) return
    const popup = window.open('', '_blank')
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/portal/rating/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ratingId }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || typeof data?.url !== 'string') {
        popup?.close()
        setError(data?.error || 'Could not open the Google review. Try again.')
        setBusy(false)
        return
      }
      if (popup) {
        popup.opener = null
        popup.location.href = data.url
      }
      setGoogleOpened(true)
      setGoogleReviewUrl(null)
      setBusy(false)
    } catch {
      popup?.close()
      setError('Could not open the Google review. Try again.')
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <div
      className="portal-rating-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) void dismiss()
      }}
    >
      <div
        ref={dialogRef}
        className="portal-rating-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <button
          type="button"
          className="portal-rating-close"
          aria-label="Close"
          disabled={busy}
          onClick={() => void dismiss()}
        >
          ×
        </button>
        {phase === 'ask' ? (
          <form onSubmit={submit}>
            <p className="portal-kicker">Prima Visual</p>
            <h2 id={titleId}>How are we doing?</h2>
            <p className="portal-lede">Tap a star. A note is optional.</p>
            <StarPicker value={stars} disabled={busy} onChange={setStars} />
            <label className="portal-label" htmlFor={noteId}>Note (optional)</label>
            <textarea
              id={noteId}
              className="portal-input portal-rating-note"
              maxLength={1000}
              rows={3}
              value={note}
              disabled={busy}
              onChange={(event) => setNote(event.target.value)}
            />
            {error ? <p className="portal-error">{error}</p> : null}
            <button type="submit" className="portal-btn portal-rating-submit" disabled={busy || stars == null}>
              {busy ? 'Sending…' : 'Send'}
            </button>
            <button type="button" className="portal-text-btn portal-rating-later" disabled={busy} onClick={() => void dismiss()}>
              Not now
            </button>
          </form>
        ) : (
          <div>
            <p className="portal-kicker">Prima Visual</p>
            <h2 id={titleId}>Thank you</h2>
            {googleReviewUrl ? (
              <p className="portal-lede">
                A Google review is optional, and it is there for any rating.
              </p>
            ) : (
              <p className="portal-lede">This stays with the Prima Visual team.</p>
            )}
            {googleOpened ? <p className="portal-muted">Opened in a new tab.</p> : null}
            {googleReviewUrl ? (
              <button type="button" className="portal-btn portal-rating-submit" disabled={busy} onClick={() => void openGoogle()}>
                {busy ? 'Opening…' : 'Leave us a Google review'}
              </button>
            ) : null}
            {error ? <p className="portal-error">{error}</p> : null}
            <button type="button" className="portal-text-btn portal-rating-later" disabled={busy} onClick={() => void dismiss()}>
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function StarPicker({
  value,
  disabled,
  onChange,
}: {
  value: number | null
  disabled: boolean
  onChange: (stars: number) => void
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
      return
    }
    event.preventDefault()
    const current = value ?? 0
    const next = event.key === 'ArrowRight' || event.key === 'ArrowUp'
      ? Math.min(5, current + 1)
      : Math.max(1, current - 1)
    onChange(next === 0 ? 1 : next)
  }

  return (
    <div
      role="radiogroup"
      aria-label="Rating from 1 to 5 stars"
      className="portal-rating-stars"
      onKeyDown={onKeyDown}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const selected = value != null && star <= value
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
            className={selected ? 'is-on' : undefined}
            disabled={disabled}
            onClick={() => onChange(star)}
          >
            ★
          </button>
        )
      })}
    </div>
  )
}
