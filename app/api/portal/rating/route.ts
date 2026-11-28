import { NextResponse } from 'next/server'
import {
  clientShouldSeeRatingPrompt,
  readGoogleReviewUrl,
  submitClientRating,
} from '@/lib/portal/rating'
import { readPortalClient } from '@/lib/portal/session'
import { getPortalStore } from '@/lib/portal/store'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await readPortalClient(store)
    if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const show = await clientShouldSeeRatingPrompt(store, client.id)
    return NextResponse.json({ show })
  } catch (error) {
    console.error('Rating prompt check failed:', error)
    return NextResponse.json({ error: 'Could not check the rating prompt' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await readPortalClient(store)
    if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = await request.json().catch(() => null)
    const result = await submitClientRating(
      store,
      client.id,
      body,
      new Date(),
      readGoogleReviewUrl(process.env.GOOGLE_REVIEW_URL),
    )
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({
      ok: true,
      ratingId: result.rating.id,
      googleReviewUrl: result.googleReviewUrl,
    })
  } catch (error) {
    console.error('Rating submit failed:', error)
    return NextResponse.json({ error: 'Could not save the rating' }, { status: 500 })
  }
}
