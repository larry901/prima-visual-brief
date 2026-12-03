import { NextResponse } from 'next/server'
import { hubDenied, requireHubStaff } from '@/lib/hub/guard'
import { INSTAGRAM_COVER_ERROR, parseInstagramMediaUrl } from '@/lib/portal/instagram-url'
import { getPortalStore } from '@/lib/portal/store'
import { storeInstagramCover, storeUploadedImage } from '@/lib/portal/wrapped-image'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 25

/**
 * Staff-only. Stores a Wrapped cover in Blob and returns the public URL.
 * `example` skips the client row so a fetch can be tried without writing Wrapped.
 * Other ids match the rest of the dashboard Wrapped routes: staff session, then a real client.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const staff = await requireHubStaff()
  if (hubDenied(staff)) return staff
  if (params.id !== 'example') {
    const id = Number(params.id)
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid client' }, { status: 400 })
    try {
      const store = getPortalStore()
      await store.ensureReady()
      const client = await store.getClient(id)
      if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    } catch {
      console.error('Wrapped image route could not read the client')
      return NextResponse.json({ error: 'Could not upload that image' }, { status: 500 })
    }
  }

  const contentType = request.headers.get('content-type') ?? ''
  const upload = contentType.includes('multipart/form-data')
  try {
    if (upload) {
      const form = await request.formData()
      const file = form.get('file')
      if (!(file instanceof Blob)) return NextResponse.json({ error: 'Choose an image.' }, { status: 400 })
      const stored = await storeUploadedImage(file)
      if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status })
      return NextResponse.json({ url: stored.url })
    }
    const body = (await request.json().catch(() => null)) as { url?: unknown } | null
    const url = body && typeof body.url === 'string' ? body.url : ''
    if (!parseInstagramMediaUrl(url)) {
      return NextResponse.json({ error: 'Paste an Instagram reel or post link.' }, { status: 400 })
    }
    const stored = await storeInstagramCover(url)
    if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status })
    return NextResponse.json({ url: stored.url, method: stored.method })
  } catch {
    console.error(upload ? 'Wrapped upload failed' : 'Instagram cover route failed')
    return NextResponse.json(
      { error: upload ? 'That photo could not be uploaded.' : INSTAGRAM_COVER_ERROR },
      { status: 500 },
    )
  }
}
