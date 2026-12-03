import { isPortalBlobUrl } from './instagram-url'
import { videoEmbed } from './wrapped'

/** Staff uploads for Larry's video message. Bytes go to Blob from the browser. */
export const WRAPPED_VIDEO_MAX_BYTES = 200 * 1024 * 1024

/** Multipart starts above one Blob part so a 10–50 MB iPhone video can retry a failed part. */
export const WRAPPED_VIDEO_MULTIPART_OVER = 8 * 1024 * 1024

export const WRAPPED_VIDEO_TOKEN_TTL_MS = 60 * 60 * 1000

export const WRAPPED_VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const
export type WrappedVideoType = (typeof WRAPPED_VIDEO_TYPES)[number]

export const WRAPPED_VIDEO_TYPE_ERROR = 'Choose an MP4, MOV, or WebM video.'
export const WRAPPED_VIDEO_SIZE_ERROR = 'That video is over 200 MB.'
export const WRAPPED_VIDEO_EMPTY_ERROR = 'That video file is empty.'
export const WRAPPED_VIDEO_FAILED = 'That video could not be uploaded.'
export const WRAPPED_VIDEO_UNCONFIGURED = 'Video upload is not configured.'
export const WRAPPED_VIDEO_UNAUTHORIZED = 'Sign in to the dashboard to upload a video.'
export const WRAPPED_VIDEO_COMPAT_HINT = 'MP4 or iPhone “Most Compatible” works best.'

const TYPE_SET = new Set<string>(WRAPPED_VIDEO_TYPES)

const EXTENSION: Record<WrappedVideoType, 'mp4' | 'mov' | 'webm'> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
}

function isWrappedVideoType(value: string): value is WrappedVideoType {
  return TYPE_SET.has(value)
}

function extensionOf(name: string): string {
  const base = name.trim().toLowerCase()
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1)
}

/** Browser type when it is one we store. An empty type falls back to the file extension. */
export function wrappedVideoContentType(file: { name: string; type: string }): WrappedVideoType | null {
  const type = file.type.toLowerCase().split(';')[0]?.trim() ?? ''
  if (isWrappedVideoType(type)) return type
  if (type && type !== 'application/octet-stream') return null
  const ext = extensionOf(file.name)
  if (ext === 'mp4') return 'video/mp4'
  if (ext === 'mov') return 'video/quicktime'
  if (ext === 'webm') return 'video/webm'
  return null
}

export function wrappedVideoUploadPath(clientId: number, contentType: WrappedVideoType): string {
  return `wrapped/videos/${clientId}/message.${EXTENSION[contentType]}`
}

export function wrappedVideoUsesMultipart(size: number): boolean {
  return size > WRAPPED_VIDEO_MULTIPART_OVER
}

export function assessWrappedVideoFile(
  clientId: number,
  file: { name: string; type: string; size: number },
): { ok: true; contentType: WrappedVideoType; pathname: string } | { ok: false; error: string } {
  if (!Number.isInteger(clientId) || clientId <= 0) return { ok: false, error: 'Invalid client' }
  if (file.size <= 0) return { ok: false, error: WRAPPED_VIDEO_EMPTY_ERROR }
  if (file.size > WRAPPED_VIDEO_MAX_BYTES) return { ok: false, error: WRAPPED_VIDEO_SIZE_ERROR }
  const contentType = wrappedVideoContentType(file)
  if (!contentType) return { ok: false, error: WRAPPED_VIDEO_TYPE_ERROR }
  return { ok: true, contentType, pathname: wrappedVideoUploadPath(clientId, contentType) }
}

/** The pathname the browser may ask a token for. Blob adds the random suffix itself. */
export function contentTypeForUploadPath(clientId: number, pathname: string): WrappedVideoType | null {
  if (!Number.isInteger(clientId) || clientId <= 0) return null
  if (pathname.includes('..') || pathname.includes('\\') || pathname.includes('\0') || pathname.includes('%')) return null
  const prefix = `wrapped/videos/${clientId}/message.`
  if (!pathname.startsWith(prefix)) return null
  const ext = pathname.slice(prefix.length)
  if (ext === 'mp4') return 'video/mp4'
  if (ext === 'mov') return 'video/quicktime'
  if (ext === 'webm') return 'video/webm'
  return null
}

export function wrappedVideoTokenDecision(
  clientId: number,
  pathname: string,
  now = Date.now(),
):
  | {
      ok: true
      allowedContentTypes: WrappedVideoType[]
      maximumSizeInBytes: number
      validUntil: number
    }
  | { ok: false; error: string; status: number } {
  const contentType = contentTypeForUploadPath(clientId, pathname)
  if (!contentType) return { ok: false, error: WRAPPED_VIDEO_FAILED, status: 400 }
  return {
    ok: true,
    allowedContentTypes: [contentType],
    maximumSizeInBytes: WRAPPED_VIDEO_MAX_BYTES,
    validUntil: now + WRAPPED_VIDEO_TOKEN_TTL_MS,
  }
}

const STORED_PATH = /^\/wrapped\/videos\/([1-9]\d*)\/message-[A-Za-z0-9_-]{1,128}\.(mp4|mov|webm)$/

/** A Blob URL this upload is allowed to write back into the video message field. */
export function isStoredWrappedVideoUrl(clientId: number, value: string): boolean {
  if (!Number.isInteger(clientId) || clientId <= 0) return false
  if (!isPortalBlobUrl(value)) return false
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(value).pathname)
  } catch {
    return false
  }
  if (pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').includes('..')) return false
  const match = STORED_PATH.exec(pathname)
  return match != null && Number(match[1]) === clientId
}

const DIRECT_FILE = /\.(mp4|m4v|mov|webm)$/i

/** https file the story player treats as a <video>, not a YouTube or Vimeo embed. */
export function directVideoFileUrl(raw: string): string | null {
  const embed = videoEmbed(raw)
  if (!embed || embed.kind !== 'file') return null
  try {
    const url = new URL(embed.src)
    if (!DIRECT_FILE.test(url.pathname)) return null
    return embed.src
  } catch {
    return null
  }
}

export function uploadFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (/maximum|too large|exceeds/i.test(message)) return WRAPPED_VIDEO_SIZE_ERROR
  if (/content[- ]?type|not allowed|unsupported/i.test(message)) return WRAPPED_VIDEO_TYPE_ERROR
  return WRAPPED_VIDEO_FAILED
}
