'use client'

import { useEffect, useId, useRef, useState } from 'react'
import {
  WRAPPED_MODAL_COPY,
  wrappedModalHeadline,
  wrappedModalSeenKey,
  wrappedPromptChoice,
} from '@/lib/portal/wrapped'
import WrappedAnnouncement from './WrappedAnnouncement'

type Phase = 'pending' | 'modal' | 'bar'

function focusableIn(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')).filter(
    (el) => !el.hasAttribute('disabled'),
  )
}

/**
 * First portal visit with a published Wrapped: a centered pop-up.
 * Dismissing it, or opening Wrapped from it, stores that choice for this client
 * and leaves the announcement bar in its place on later visits.
 */
export default function WrappedPrompt({
  year,
  href,
  clientId,
  firstName,
  force,
}: {
  year: number
  href: string
  clientId: number
  firstName: string
  /** Staff preview. Skips storage so the example can reopen either state. */
  force?: 'modal' | 'bar'
}) {
  const titleId = useId()
  const copyId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLAnchorElement>(null)
  const [phase, setPhase] = useState<Phase>(force ?? 'pending')
  const seenKey = wrappedModalSeenKey(clientId, year)

  useEffect(() => {
    if (force) return
    try {
      setPhase(wrappedPromptChoice(window.localStorage.getItem(seenKey)))
    } catch {
      setPhase('modal')
    }
  }, [force, seenKey])

  const remember = () => {
    if (force) return
    try {
      window.localStorage.setItem(seenKey, '1')
    } catch {
      // The pop-up still closes for this view when storage is blocked.
    }
  }

  const showBar = () => {
    remember()
    setPhase('bar')
  }

  const showBarRef = useRef(showBar)
  showBarRef.current = showBar

  useEffect(() => {
    if (phase !== 'modal') return
    const dialog = dialogRef.current
    primaryRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        showBarRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const items = focusableIn(dialog)
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault()
          last.focus()
        }
        return
      }
      if (active === last || !dialog.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKey)
    }
  }, [phase])

  if (phase === 'bar') return <WrappedAnnouncement href={href} />
  if (phase !== 'modal') return null

  return (
    <div
      className="wrapped-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) showBar()
      }}
    >
      <div
        ref={dialogRef}
        className="wrapped-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={copyId}
      >
        <button type="button" className="wrapped-modal-close" aria-label="Close" onClick={showBar}>
          ×
        </button>
        <p className="wrapped-modal-kicker">{year} Wrapped</p>
        <h2 id={titleId}>{wrappedModalHeadline(firstName, year)}</h2>
        <div className="wrapped-modal-rule" aria-hidden="true" />
        <p id={copyId} className="wrapped-modal-copy">{WRAPPED_MODAL_COPY}</p>
        <a
          ref={primaryRef}
          className="wrapped-modal-open"
          href={href}
          onClick={() => {
            remember()
            // After the browser follows the link. Unmounting the link inside the click cancels it.
            window.setTimeout(() => setPhase('bar'), 0)
          }}
          onAuxClick={() => {
            remember()
          }}
        >
          Open your Wrapped
        </a>
        <button type="button" className="wrapped-modal-later" onClick={showBar}>
          Maybe later
        </button>
      </div>
    </div>
  )
}
