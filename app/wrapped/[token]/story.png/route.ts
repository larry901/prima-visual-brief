import { getPortalStore } from '@/lib/portal/store'
import { primaWrappedEnabled, slidesFromStats } from '@/lib/portal/wrapped'
import { findWrappedShare } from '@/lib/portal/wrapped-share'
import { storyCardFromSlides, storyImageAllowed, storyImageDenied } from '@/lib/portal/wrapped-story-card'
import { renderStoryCardResponse } from '@/lib/portal/wrapped-story-png'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Public share-card PNG. Same flag, publish, and active rules as /wrapped/[token]. */
export async function GET(_request: Request, { params }: { params: { token: string } }) {
  const enabled = primaWrappedEnabled()
  if (!enabled) return storyImageDenied()
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const found = await findWrappedShare(store, params.token)
    if (
      !found ||
      !storyImageAllowed({
        audience: 'public',
        enabled,
        published: found.wrapped.published,
        active: found.client.active,
        signedIn: false,
      })
    ) {
      return storyImageDenied()
    }
    const card = storyCardFromSlides(
      slidesFromStats({
        year: found.wrapped.year,
        clientName: found.client.name,
        company: found.client.company,
        headline: found.wrapped.headline,
        awardText: found.wrapped.awardText,
        videoMessageUrl: found.wrapped.videoMessageUrl,
        stats: found.wrapped.stats,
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
