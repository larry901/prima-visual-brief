import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { originFromHeaders } from '@/lib/portal/origin'
import { readPortalClient } from '@/lib/portal/session'
import { getPortalStore } from '@/lib/portal/store'
import {
  clientMayOpenWrapped,
  primaWrappedEnabled,
  slidesFromStats,
  WRAPPED_YEAR,
  wrappedSharePath,
} from '@/lib/portal/wrapped'
import { portalWrappedStoryImagePath } from '@/lib/portal/wrapped-story-card'
import { readWrappedShareToken } from '@/lib/portal/wrapped-share'
import PortalLogin from '../PortalLogin'
import WrappedStory from './WrappedStory'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Your Prima Wrapped',
  robots: { index: false, follow: false },
}

export default async function ClientWrappedPage() {
  if (!primaWrappedEnabled()) notFound()
  const store = getPortalStore()
  await store.ensureReady()
  const client = await readPortalClient(store)
  if (!client) return <PortalLogin error={null} />
  const record = await store.getWrapped(client.id, WRAPPED_YEAR)
  if (!record || !clientMayOpenWrapped({ enabled: true, published: record.published, active: client.active })) {
    notFound()
  }
  let shareUrl: string | null = null
  try {
    const token = readWrappedShareToken(record)
    if (token) shareUrl = `${originFromHeaders(headers())}${wrappedSharePath(token)}`
  } catch {
    shareUrl = null
  }
  const slides = slidesFromStats({
    year: record.year,
    clientName: client.name,
    company: client.company,
    headline: record.headline,
    awardText: record.awardText,
    videoMessageUrl: record.videoMessageUrl,
    stats: record.stats,
    shareUrl,
  })
  return (
    <WrappedStory
      slides={slides}
      layout="screen"
      exitHref="/portal"
      storyImageUrl={portalWrappedStoryImagePath()}
      label={`${client.name} ${record.year} Prima Wrapped`}
    />
  )
}
