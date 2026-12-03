import { WRAPPED_ANNOUNCEMENT } from '@/lib/portal/wrapped'

/** Lasting portal link. Shown on every visit after the one-time pop-up. */
export default function WrappedAnnouncement({ href }: { href: string }) {
  return (
    <div className="wrapped-announce" role="region" aria-label="Prima Wrapped">
      <a href={href}>{WRAPPED_ANNOUNCEMENT}</a>
    </div>
  )
}
