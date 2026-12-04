import { clientMayOpenWrapped, publicShareVisible, thumbnailFromLink, type WrappedSlide } from './wrapped'

/** Instagram story canvas. Text stays inside the safe box below. */
export const STORY_IMAGE_WIDTH = 1080
export const STORY_IMAGE_HEIGHT = 1920

/** iOS story chrome covers roughly this much. Keep words out of both bands. */
export const STORY_SAFE_TOP = 250
export const STORY_SAFE_BOTTOM = 300

export const STORY_WORDMARK = 'brief.primavisual.io'
export const STORY_IMAGE_FILENAME = 'prima-wrapped.png'

export const STORY_GOLD = '#B0892F'
export const STORY_GREEN = '#435A57'

export interface StoryCardContent {
  year: number
  clientName: string
  company: string
  award: string
  stats: { value: string; label: string }[]
  neighborhoods: string[]
  topVideoTitle: string
  /** Same-site path or https still already resolved by thumbnailFromLink. */
  thumbnailUrl: string | null
  example: boolean
}

export function storyCardFromShare(
  slide: Extract<WrappedSlide, { kind: 'share' }>,
  options?: { example?: boolean },
): StoryCardContent {
  return {
    year: slide.year,
    clientName: slide.clientName,
    company: slide.company,
    award: slide.award,
    stats: slide.stats.map((stat) => ({ value: stat.value, label: stat.label })),
    neighborhoods: [...slide.neighborhoods],
    topVideoTitle: slide.topVideoTitle,
    thumbnailUrl: slide.thumbnailUrl,
    example: options?.example === true,
  }
}

export function storyCardFromSlides(slides: readonly WrappedSlide[], options?: { example?: boolean }): StoryCardContent | null {
  const slide = slides.find((item) => item.kind === 'share')
  if (!slide || slide.kind !== 'share') return null
  return storyCardFromShare(slide, options)
}

export type StoryImageAudience = 'public' | 'client' | 'staff'

/**
 * Public and portal images follow the same flag, publish, and active rules as the story pages.
 * Staff preview does not consult the flag, so the dashboard can open the card while it is off.
 * A public request never receives an unpublished or inactive client.
 */
export function storyImageAllowed(args: {
  audience: StoryImageAudience
  enabled: boolean
  published: boolean
  active: boolean
  signedIn: boolean
}): boolean {
  if (args.audience === 'staff') return args.signedIn
  if (args.audience === 'client') {
    return (
      args.signedIn &&
      clientMayOpenWrapped({ enabled: args.enabled, published: args.published, active: args.active })
    )
  }
  return publicShareVisible({ enabled: args.enabled, published: args.published, active: args.active })
}

export function storyImageDenied(): Response {
  return new Response(null, {
    status: 404,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

export function wrappedStoryImagePath(token: string): string {
  return `/wrapped/${encodeURIComponent(token)}/story.png`
}

export function portalWrappedStoryImagePath(): string {
  return '/portal/wrapped/story.png'
}

export function staffClientStoryImagePath(clientId: number): string {
  return `/dashboard/clients/${clientId}/wrapped/story.png`
}

export function exampleStoryImagePath(): string {
  return '/dashboard/wrapped/example/story.png'
}

export type StorySharePlan = 'files' | 'tab' | 'download'

/** File share when the browser can hand Instagram a File. Otherwise save, or open a tab on iOS Safari. */
export function storySharePlan(args: { canShareFiles: boolean; iosSafari: boolean }): StorySharePlan {
  if (args.canShareFiles) return 'files'
  if (args.iosSafari) return 'tab'
  return 'download'
}

/**
 * iPhone and iPad Safari. Other iOS browsers include CriOS, FxiOS, or EdgiOS and take the download path.
 * iPadOS Safari reports a Macintosh UA, so a touch Mac platform counts when the UA is still Safari.
 */
export function isIosSafari(userAgent: string, platform = '', maxTouchPoints = 0): boolean {
  const ua = userAgent || ''
  if (/CriOS|FxiOS|EdgiOS|EdgA|OPiOS|DuckDuckGo|OPT\//.test(ua)) return false
  if (/Chrome|Chromium|Android|Firefox|FxiOS/.test(ua)) return false
  const device = /iPhone|iPad|iPod/.test(ua)
  const iPadOs = platform === 'MacIntel' && maxTouchPoints > 1
  if (!device && !iPadOs) return false
  return /Safari/.test(ua) || device
}

/** A same-site public file, or null when the path escapes the public directory. */
export function storyStillFilePath(publicDir: string, urlPath: string): string | null {
  if (!urlPath.startsWith('/') || urlPath.startsWith('//') || urlPath.includes('\\') || urlPath.includes('\0')) return null
  let decoded = urlPath
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]?.split('#')[0] ?? urlPath)
  } catch {
    return null
  }
  if (decoded.includes('\\') || decoded.includes('\0')) return null
  const parts = decoded.split('/').filter((part) => part.length > 0)
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..')) return null
  const root = resolvePath(publicDir)
  const full = resolvePath(root, ...parts)
  if (full !== root && !full.startsWith(root + pathSep())) return null
  return full
}

function pathSep(): string {
  return process.platform === 'win32' ? '\\' : '/'
}

function resolvePath(root: string, ...parts: string[]): string {
  const sep = pathSep()
  const base = root.replace(/[\\/]+$/, '') || sep
  if (parts.length === 0) return base
  return [base, ...parts].join(sep)
}

export function isPrivateAddress(address: string): boolean {
  const host = address.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0] ?? ''
  if (host.startsWith('::ffff:')) return isPrivateAddress(host.slice('::ffff:'.length))
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (match) {
    const parts = match.slice(1).map(Number)
    if (parts.some((part) => part > 255)) return true
    const a = parts[0] ?? 0
    const b = parts[1] ?? 0
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a === 192 && b === 0) return true
    if (a === 198 && (b === 18 || b === 19)) return true
    if (a >= 224) return true
    return false
  }
  if (host.includes(':')) {
    if (host === '::1' || host === '::') return true
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true
    return false
  }
  return false
}

function isIpLiteral(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '')
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':') || /^\d+$/.test(host)
}

/** Https stills the share slide already accepts. IP literals and local names are refused before any fetch. */
export function isFetchableStoryStill(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false
  if (url.port && url.port !== '443') return false
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false
  if (host === 'metadata.google.internal' || host.endsWith('.internal')) return false
  if (isIpLiteral(host) || isPrivateAddress(host)) return false
  const resolved = thumbnailFromLink(raw)
  return resolved === raw || resolved === url.toString()
}
