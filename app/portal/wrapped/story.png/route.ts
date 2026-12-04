import { readPortalClient } from '@/lib/portal/session'
import { getPortalStore } from '@/lib/portal/store'
import { primaWrappedEnabled, slidesFromStats, WRAPPED_YEAR } from '@/lib/portal/wrapped'
import { storyCardFromSlides, storyImageAllowed, storyImageDenied } from '@/lib/portal/wrapped-story-card'
import { renderStoryCardResponse } from '@/lib/portal/wrapped-story-png'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Logged-in portal client. Hidden unless Wrapped is on, published, and the client is active. */
export async function GET() {
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await readPortalClient(store)
    if (!client) return storyImageDenied()
    const record = await store.getWrapped(client.id, WRAPPED_YEAR)
    if (
      !record ||
      !storyImageAllowed({
        audience: 'client',
        enabled: primaWrappedEnabled(),
        published: record.published,
        active: client.active,
        signedIn: true,
      })
    ) {
      return storyImageDenied()
    }
    const card = storyCardFromSlides(
      slidesFromStats({
        year: record.year,
        clientName: client.name,
        company: client.company,
        headline: record.headline,
        awardText: record.awardText,
        videoMessageUrl: record.videoMessageUrl,
        stats: record.stats,
        shareUrl: null,
      }),
    )
    if (!card) return storyImageDenied()
    return renderStoryCardResponse(card)
  } catch {
    console.error('Wrapped story image failed')
    return new Response(null, { status: 500, headers: { 'Cache-Control': 'private, no-store' } })
  }
}
