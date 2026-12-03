'use client'

import { useEffect, useState } from 'react'
import { WRAPPED_ANNOUNCEMENT, wrappedDismissKey } from '@/lib/portal/wrapped'

export default function WrappedAnnouncement({
  year,
  href,
  persist = true,
}: {
  year: number
  href: string
  persist?: boolean
}) {
  const [visible, setVisible] = useState(!persist)

  useEffect(() => {
    if (!persist) return
    try {
      setVisible(window.localStorage.getItem(wrappedDismissKey(year)) !== '1')
    } catch {
      setVisible(true)
    }
  }, [persist, year])

  if (!visible) return null

  const dismiss = () => {
    if (persist) {
      try {
        window.localStorage.setItem(wrappedDismissKey(year), '1')
      } catch {
        // The bar still closes for this view when storage is blocked.
      }
    }
    setVisible(false)
  }

  return (
    <div className="wrapped-announce" role="region" aria-label="Prima Wrapped">
      <a href={href}>{WRAPPED_ANNOUNCEMENT}</a>
      <button type="button" onClick={dismiss} aria-label="Dismiss announcement">
        Close
      </button>
    </div>
  )
}
