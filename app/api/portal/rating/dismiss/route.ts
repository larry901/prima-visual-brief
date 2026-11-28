import { NextResponse } from 'next/server'
import { dismissRatingPrompt } from '@/lib/portal/rating'
import { readPortalClient } from '@/lib/portal/session'
import { getPortalStore } from '@/lib/portal/store'

export const dynamic = 'force-dynamic'

export async function POST() {
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await readPortalClient(store)
    if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    await dismissRatingPrompt(store, client.id)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Rating dismiss failed:', error)
    return NextResponse.json({ error: 'Could not dismiss the rating prompt' }, { status: 500 })
  }
}
