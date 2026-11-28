import { NextResponse } from 'next/server'
import { readGoogleReviewUrl, recordGoogleReviewClick } from '@/lib/portal/rating'
import { readPortalClient } from '@/lib/portal/session'
import { getPortalStore } from '@/lib/portal/store'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await readPortalClient(store)
    if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = await request.json().catch(() => null)
    const ratingId =
      body && typeof body === 'object' && typeof (body as { ratingId?: unknown }).ratingId === 'number'
        ? (body as { ratingId: number }).ratingId
        : Number.NaN
    const result = await recordGoogleReviewClick(
      store,
      client.id,
      ratingId,
      new Date(),
      readGoogleReviewUrl(process.env.GOOGLE_REVIEW_URL),
    )
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ ok: true, url: result.url })
  } catch (error) {
    console.error('Google review click failed:', error)
    return NextResponse.json({ error: 'Could not record the Google review' }, { status: 500 })
  }
}
