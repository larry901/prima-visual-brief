import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { NextRequest, NextResponse } from 'next/server'
import { hubDenied, requireHubStaff } from '@/lib/hub/guard'
import { getPortalStore } from '@/lib/portal/store'
import {
  WRAPPED_VIDEO_FAILED,
  WRAPPED_VIDEO_UNAUTHORIZED,
  WRAPPED_VIDEO_UNCONFIGURED,
  wrappedVideoTokenDecision,
} from '@/lib/portal/wrapped-video'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const noStore = { 'Cache-Control': 'no-store' }

function uploadError(error: unknown) {
  if (error instanceof Error && typeof (error as Error & { status?: unknown }).status === 'number') {
    const status = (error as Error & { status: number }).status
    return NextResponse.json({ error: error.message }, { status, headers: noStore })
  }
  console.error('Wrapped video upload error:', error instanceof Error ? error.message : 'error')
  return NextResponse.json({ error: WRAPPED_VIDEO_FAILED }, { status: 400, headers: noStore })
}

/**
 * Mints a client token so the browser can upload a video straight to Blob.
 * The file never hits this function. The dashboard staff session is required;
 * a missing session is rejected before a token is issued.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const staff = await requireHubStaff()
  if (hubDenied(staff)) {
    return NextResponse.json({ error: WRAPPED_VIDEO_UNAUTHORIZED }, { status: 401, headers: noStore })
  }

  const blobToken = process.env.BLOB_READ_WRITE_TOKEN
  if (!blobToken) {
    return NextResponse.json({ error: WRAPPED_VIDEO_UNCONFIGURED }, { status: 503, headers: noStore })
  }

  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'Invalid client' }, { status: 400, headers: noStore })
  }

  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await store.getClient(id)
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404, headers: noStore })
  } catch {
    console.error('Wrapped video route could not read the client')
    return NextResponse.json({ error: WRAPPED_VIDEO_FAILED }, { status: 500, headers: noStore })
  }

  let body: HandleUploadBody
  try {
    body = (await req.json()) as HandleUploadBody
  } catch {
    return NextResponse.json({ error: WRAPPED_VIDEO_FAILED }, { status: 400, headers: noStore })
  }

  try {
    const json = await handleUpload({
      request: req,
      body,
      token: blobToken,
      onBeforeGenerateToken: async (pathname) => {
        const decision = wrappedVideoTokenDecision(id, pathname)
        if (!decision.ok) throw Object.assign(new Error(decision.error), { status: decision.status })
        return {
          allowedContentTypes: decision.allowedContentTypes,
          maximumSizeInBytes: decision.maximumSizeInBytes,
          addRandomSuffix: true,
          allowOverwrite: false,
          validUntil: decision.validUntil,
        }
      },
    })
    return NextResponse.json(json, { headers: noStore })
  } catch (error) {
    return uploadError(error)
  }
}
