import { isAuthenticated } from '@/lib/auth'
import { getPortalStore } from '@/lib/portal/store'
import { emptyWrappedStats, primaWrappedEnabled, slidesFromStats, WRAPPED_YEAR } from '@/lib/portal/wrapped'
import { storyCardFromSlides, storyImageAllowed, storyImageDenied } from '@/lib/portal/wrapped-story-card'
import { renderStoryCardResponse } from '@/lib/portal/wrapped-story-png'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Staff preview PNG. The feature flag is not required, matching /dashboard/clients/[id]/wrapped?preview=1. */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!(await isAuthenticated())) return storyImageDenied()
  const id = Number(params.id)
  if (!Number.isInteger(id)) return storyImageDenied()
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await store.getClient(id)
    if (!client) return storyImageDenied()
    const record = await store.getWrapped(client.id, WRAPPED_YEAR)
    if (
      !storyImageAllowed({
        audience: 'staff',
        enabled: primaWrappedEnabled(),
        published: record?.published === true,
        active: client.active,
        signedIn: true,
      })
    ) {
      return storyImageDenied()
    }
    const card = storyCardFromSlides(
      slidesFromStats({
        year: record?.year ?? WRAPPED_YEAR,
        clientName: client.name,
        company: client.company,
        headline: record?.headline ?? '',
        awardText: record?.awardText ?? '',
        videoMessageUrl: record?.videoMessageUrl ?? null,
        stats: record?.stats ?? emptyWrappedStats(),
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
