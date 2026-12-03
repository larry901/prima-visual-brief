import { SCRIPT_PHOTO_MAX_BYTES, sniffImageType, type ScriptPhotoType } from '../script-photos'
import {
  extractEmbedCover,
  extractOgImages,
  isDownloadableImageUrl,
  isInstagramPageHost,
  type InstagramMedia,
} from './instagram-url'

/** A normal desktop browser. No cookies, no login, no API key. */
export const INSTAGRAM_BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const HTML_LIMIT = 1_500_000
const ATTEMPT_MS = 8_000
const BUDGET_MS = 14_000

export type InstagramCoverMethod = 'og:image' | 'embed' | 'media'

export interface PulledCover {
  bytes: Uint8Array
  contentType: ScriptPhotoType
  method: InstagramCoverMethod
}

export type InstagramFetch = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Sniff an image and reject anything that is not a JPEG, PNG, WebP, or GIF within the size cap.
 * A login wall is HTML and fails the sniff.
 */
export function assessImageBytes(bytes: Uint8Array, header: string | null): ScriptPhotoType | null {
  if (bytes.byteLength < 3 || bytes.byteLength > SCRIPT_PHOTO_MAX_BYTES) return null
  const sniffed = sniffImageType(bytes)
  if (!sniffed) return null
  const declared = declaredType(header)
  if (declared?.startsWith('text/') || declared === 'application/json' || declared === 'application/xhtml+xml') return null
  if (declared?.startsWith('image/') && declared !== sniffed) return null
  return sniffed
}

function declaredType(header: string | null): string | null {
  const raw = (header ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (!raw) return null
  if (raw === 'image/jpg' || raw === 'image/pjpeg') return 'image/jpeg'
  return raw
}

/**
 * Fetch the public page and return cover bytes.
 * og:image first, then the embed page, then the `/media/?size=l` redirect.
 * The caller stores the bytes. The Instagram CDN address is not returned for saving.
 */
export async function pullInstagramCover(media: InstagramMedia, fetchImpl: InstagramFetch = fetch): Promise<PulledCover | null> {
  const deadline = Date.now() + BUDGET_MS
  const pageHtml = await readText(media.canonicalUrl, fetchImpl, deadline)
  if (pageHtml) {
    const og = extractOgImages(pageHtml).find((item) => isDownloadableImageUrl(item))
    if (og) {
      const image = await readImage(og, fetchImpl, deadline)
      if (image) return { ...image, method: 'og:image' }
    }
  }
  const embedHtml = await readText(media.embedUrl, fetchImpl, deadline)
  if (embedHtml) {
    const embedded = extractEmbedCover(embedHtml)
    if (embedded) {
      const image = await readImage(embedded, fetchImpl, deadline)
      if (image) return { ...image, method: 'embed' }
    }
  }
  const mediaUrls = [media.mediaUrl]
  if (media.postMediaUrl !== media.mediaUrl) mediaUrls.push(media.postMediaUrl)
  for (const mediaUrl of mediaUrls) {
    const fromMedia = await readImage(mediaUrl, fetchImpl, deadline)
    if (fromMedia) return { ...fromMedia, method: 'media' }
  }
  return null
}

async function readText(url: string, fetchImpl: InstagramFetch, deadline: number): Promise<string | null> {
  const response = await request(url, fetchImpl, deadline, (target) => isInstagramPageHost(target.hostname), 'text/html,application/xhtml+xml')
  if (!response) return null
  const bytes = await readLimited(response, HTML_LIMIT)
  if (!bytes) return null
  return new TextDecoder().decode(bytes)
}

async function readImage(
  url: string,
  fetchImpl: InstagramFetch,
  deadline: number,
): Promise<{ bytes: Uint8Array; contentType: ScriptPhotoType } | null> {
  const response = await request(
    url,
    fetchImpl,
    deadline,
    (target) => isDownloadableImageUrl(target.toString()),
    'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
  )
  if (!response) return null
  const bytes = await readLimited(response, SCRIPT_PHOTO_MAX_BYTES)
  if (!bytes) return null
  const contentType = assessImageBytes(bytes, response.headers.get('content-type'))
  if (!contentType) return null
  return { bytes, contentType }
}

async function request(
  url: string,
  fetchImpl: InstagramFetch,
  deadline: number,
  allow: (url: URL) => boolean,
  accept: string,
  depth = 0,
): Promise<Response | null> {
  if (depth > 4 || Date.now() >= deadline) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null
  if (!allow(parsed)) return null
  const remaining = Math.min(ATTEMPT_MS, deadline - Date.now())
  if (remaining < 500) return null
  let response: Response
  try {
    response = await fetchImpl(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(remaining),
      headers: {
        'User-Agent': INSTAGRAM_BROWSER_UA,
        Accept: accept,
        'Accept-Language': 'en-US,en;q=0.9',
      },
    })
  } catch {
    return null
  }
  const location = response.headers.get('location')
  if (location && (response.status === 0 || (response.status >= 300 && response.status < 400))) {
    await cancelBody(response)
    try {
      return await request(new URL(location, parsed).toString(), fetchImpl, deadline, allow, accept, depth + 1)
    } catch {
      return null
    }
  }
  if (response.status < 200 || response.status >= 300) {
    await cancelBody(response)
    return null
  }
  if (response.url) {
    try {
      const finalUrl = new URL(response.url)
      if (finalUrl.href !== parsed.href && !allow(finalUrl)) {
        await cancelBody(response)
        return null
      }
    } catch {
      await cancelBody(response)
      return null
    }
  }
  return response
}

async function readLimited(response: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) {
    await cancelBody(response)
    return null
  }
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer())
    return buffer.byteLength > max ? null : buffer
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > max) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel()
  } catch {
    // The body is unused.
  }
}
