import { redirect } from 'next/navigation'
import WrappedAnnouncement from '@/app/portal/wrapped/WrappedAnnouncement'
import WrappedStory from '@/app/portal/wrapped/WrappedStory'
import { isAuthenticated } from '@/lib/auth'
import { clientCallToAction, slidesFromStats, WRAPPED_YEAR } from '@/lib/portal/wrapped'
import { WRAPPED_EXAMPLE, exampleWrappedRecord } from '@/lib/portal/wrapped-example'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Prima Wrapped example',
  robots: { index: false, follow: false },
}

/** Staff-only look at the slide design. Uses fictional Maya Reyes, not a roster client. */
export default async function WrappedExamplePage({
  searchParams,
}: {
  searchParams: { view?: string; slide?: string; still?: string }
}) {
  if (!(await isAuthenticated())) redirect('/dashboard')
  const record = exampleWrappedRecord()
  const cta = clientCallToAction(WRAPPED_EXAMPLE.schedulingLink)
  const slides = slidesFromStats({
    year: record.year,
    clientName: WRAPPED_EXAMPLE.name,
    company: WRAPPED_EXAMPLE.company,
    headline: record.headline,
    awardText: record.awardText,
    videoMessageUrl: record.videoMessageUrl,
    stats: record.stats,
    ...cta,
    shareUrl: 'https://example.com/wrapped/reyes-home-group',
  })

  if (searchParams.view === 'bar') {
    return (
      <div className="portal">
        <main className="portal-shell">
          <WrappedAnnouncement year={WRAPPED_YEAR} href="/portal/wrapped" persist={false} />
          <header className="portal-top">
            <p className="portal-wordmark">Prima Visual</p>
          </header>
          <div className="portal-layout">
            <p className="portal-kicker">Client portal</p>
            <h1>Maya</h1>
            <p className="portal-company">{WRAPPED_EXAMPLE.company}</p>
          </div>
        </main>
      </div>
    )
  }

  const slide = Number(searchParams.slide ?? '0')
  return (
    <div className="portal">
      <WrappedStory
        slides={slides}
        layout="screen"
        autoAdvance={searchParams.still !== '1'}
        initialSlide={Number.isFinite(slide) ? slide : 0}
        exitHref="/dashboard/clients"
        label="Maya Reyes 2026 Prima Wrapped example"
      />
    </div>
  )
}
