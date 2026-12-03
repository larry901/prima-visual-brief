import { put } from '@vercel/blob'
import { HEIC_UNSUPPORTED_MESSAGE, PHOTO_SIZE_MESSAGE, PHOTO_TYPE_MESSAGE } from '@/app/brief/prepare-script-photo'
import { assessImageBytes, pullInstagramCover, type InstagramCoverMethod } from './instagram-cover'
import { INSTAGRAM_COVER_ERROR, isPortalBlobUrl, parseInstagramMediaUrl } from './instagram-url'
import { SCRIPT_PHOTO_MAX_BYTES, looksLikeHeic, type ScriptPhotoType } from '../script-photos'

const UNCONFIGURED = 'Photo upload is not configured.'
const UPLOAD_FAILED = 'That photo could not be uploaded.'

export type StoredImage = { ok: true; url: string } | { ok: false; error: string; status: number }

export type StoredCover = { ok: true; url: string; method: InstagramCoverMethod } | { ok: false; error: string; status: number }

function extension(contentType: ScriptPhotoType): string {
  if (contentType === 'image/png') return 'png'
  if (contentType === 'image/webp') return 'webp'
  if (contentType === 'image/gif') return 'gif'
  return 'jpg'
}

/** Put image bytes in the public Blob store. The returned URL is the only value worth saving. */
export async function storeWrappedImage(bytes: Uint8Array, contentType: ScriptPhotoType): Promise<StoredImage> {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token) return { ok: false, error: UNCONFIGURED, status: 503 }
  const checked = assessImageBytes(bytes, contentType)
  if (!checked || checked !== contentType) return { ok: false, error: PHOTO_TYPE_MESSAGE, status: 400 }
  try {
    const blob = await put(`wrapped/covers/${crypto.randomUUID()}.${extension(contentType)}`, Buffer.from(bytes), {
      access: 'public',
      token,
      contentType,
      addRandomSuffix: true,
    })
    if (!isPortalBlobUrl(blob.url)) return { ok: false, error: UPLOAD_FAILED, status: 502 }
    return { ok: true, url: blob.url }
  } catch {
    console.error('Wrapped image was not stored')
    return { ok: false, error: UPLOAD_FAILED, status: 502 }
  }
}

export async function storeUploadedImage(file: Blob): Promise<StoredImage> {
  if (file.size <= 0) return { ok: false, error: PHOTO_TYPE_MESSAGE, status: 400 }
  if (file.size > SCRIPT_PHOTO_MAX_BYTES) return { ok: false, error: PHOTO_SIZE_MESSAGE, status: 400 }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (looksLikeHeic(bytes)) return { ok: false, error: HEIC_UNSUPPORTED_MESSAGE, status: 400 }
  const sniffed = assessImageBytes(bytes, file.type || null)
  if (!sniffed) return { ok: false, error: PHOTO_TYPE_MESSAGE, status: 400 }
  return storeWrappedImage(bytes, sniffed)
}

/** Download a public cover and store our own copy. Never returns the CDN address. */
export async function storeInstagramCover(raw: string): Promise<StoredCover> {
  const media = parseInstagramMediaUrl(raw)
  if (!media) return { ok: false, error: 'Paste an Instagram reel or post link.', status: 400 }
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { ok: false, error: UNCONFIGURED, status: 503 }
  const cover = await pullInstagramCover(media)
  if (!cover) return { ok: false, error: INSTAGRAM_COVER_ERROR, status: 422 }
  const stored = await storeWrappedImage(cover.bytes, cover.contentType)
  if (!stored.ok) {
    if (stored.status === 503) return stored
    return { ok: false, error: INSTAGRAM_COVER_ERROR, status: 422 }
  }
  return { ok: true, url: stored.url, method: cover.method }
}

/**
 * Replace Instagram page links with stored covers before the draft is validated.
 * A failed pull leaves the record unsaved. CDN addresses are left for the parser to reject.
 */
export async function replaceInstagramCovers(
  body: unknown,
): Promise<{ ok: true; value: unknown } | { ok: false; error: string; status: number }> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: true, value: body }
  const record = { ...(body as Record<string, unknown>) }
  const cache = new Map<string, Promise<StoredCover>>()
  const resolve = (raw: string) => {
    const media = parseInstagramMediaUrl(raw)
    if (!media) return null
    const existing = cache.get(media.canonicalUrl)
    if (existing) return existing
    const job = storeInstagramCover(raw)
    cache.set(media.canonicalUrl, job)
    return job
  }
  if (typeof record.topVideoThumbnail === 'string') {
    const job = resolve(record.topVideoThumbnail)
    if (job) {
      const stored = await job
      if (!stored.ok) return stored
      record.topVideoThumbnail = stored.url
    }
  }
  if (Array.isArray(record.topListings)) {
    const next = []
    for (const entry of record.topListings) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        next.push(entry)
        continue
      }
      const listing = { ...(entry as Record<string, unknown>) }
      const title = typeof listing.title === 'string' ? listing.title.trim() : ''
      if (title && typeof listing.thumbnail === 'string') {
        const job = resolve(listing.thumbnail)
        if (job) {
          const stored = await job
          if (!stored.ok) return stored
          listing.thumbnail = stored.url
        }
      }
      next.push(listing)
    }
    record.topListings = next
  }
  return { ok: true, value: record }
}
