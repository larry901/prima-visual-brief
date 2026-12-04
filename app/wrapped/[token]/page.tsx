import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import WrappedStory from '@/app/portal/wrapped/WrappedStory'
import { originFromHeaders } from '@/lib/portal/origin'
import { getPortalStore } from '@/lib/portal/store'
import {
  primaWrappedEnabled,
  publicShareVisible,
  slidesFromStats,
  wrappedSharePath,
} from '@/lib/portal/wrapped'
import { wrappedStoryImagePath } from '@/lib/portal/wrapped-story-card'
import { findWrappedShare } from '@/lib/portal/wrapped-share'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Prima Wrapped',
  robots: { index: false, follow: false },
}

export default async function PublicWrappedPage({ params }: { params: { token: string } }) {
  if (!primaWrappedEnabled()) notFound()
  const store = getPortalStore()
  await store.ensureReady()
  const found = await findWrappedShare(store, params.token)
  if (!found || !publicShareVisible({ enabled: true, published: found.wrapped.published, active: found.client.active })) {
    notFound()
  }
  const slides = slidesFromStats({
    year: found.wrapped.year,
    clientName: found.client.name,
    company: found.client.company,
    headline: found.wrapped.headline,
    awardText: found.wrapped.awardText,
    videoMessageUrl: found.wrapped.videoMessageUrl,
    stats: found.wrapped.stats,
    shareUrl: `${originFromHeaders(headers())}${wrappedSharePath(params.token)}`,
  })
  return (
    <div className="portal">
      <WrappedStory
        slides={slides}
        layout="screen"
        storyImageUrl={wrappedStoryImagePath(params.token)}
        label={`${found.client.name} ${found.wrapped.year} Prima Wrapped`}
      />
    </div>
  )
}
