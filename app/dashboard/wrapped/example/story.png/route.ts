import { isAuthenticated } from '@/lib/auth'
import { primaWrappedEnabled, slidesFromStats } from '@/lib/portal/wrapped'
import { WRAPPED_EXAMPLE, exampleWrappedRecord } from '@/lib/portal/wrapped-example'
import { storyCardFromSlides, storyImageAllowed, storyImageDenied } from '@/lib/portal/wrapped-story-card'
import { renderStoryCardResponse } from '@/lib/portal/wrapped-story-png'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Fictional Maya Reyes card for staff. Does not read the roster and ignores the feature flag. */
export async function GET(request: Request) {
  const signedIn = await isAuthenticated()
  if (
    !storyImageAllowed({
      audience: 'staff',
      enabled: primaWrappedEnabled(),
      published: false,
      active: false,
      signedIn,
    })
  ) {
    return storyImageDenied()
  }
  const record = exampleWrappedRecord()
  if (new URL(request.url).searchParams.get('card') === 'business') record.stats.shareCardName = 'business'
  const card = storyCardFromSlides(
    slidesFromStats({
      year: record.year,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      headline: record.headline,
      awardText: record.awardText,
      videoMessageUrl: record.videoMessageUrl,
      stats: record.stats,
      shareUrl: null,
    }),
    { example: true },
  )
  if (!card) return storyImageDenied()
  return renderStoryCardResponse(card)
}
