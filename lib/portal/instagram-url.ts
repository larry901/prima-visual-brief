/** Public Instagram reel and post links that can be turned into a stored cover. */

export const INSTAGRAM_COVER_ERROR = "Couldn't pull the cover from Instagram. Upload the image instead."

const PAGE_HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com'])
const SHORTCODE = /^[A-Za-z0-9_-]{5,30}$/
const BLOB_HOST = /^[a-z0-9]+\.public\.blob\.vercel-storage\.com$/i

export interface InstagramMedia {
  kind: 'reel' | 'post'
  code: string
  /** Query and hash removed. `/reels/` is folded into `/reel/`. */
  canonicalUrl: string
  embedUrl: string
  /** Kind-specific `/media/?size=l` URL. Reels also have `postMediaUrl`. */
  mediaUrl: string
  /** Instagram serves the image redirect for reels on `/p/<code>/media/`. */
  postMediaUrl: string
}

export function parseInstagramMediaUrl(raw: string): InstagramMedia | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500) return null
  if (!/\s/.test(trimmed)) {
    const direct = parseInstagramUrl(trimmed)
    if (direct) return direct
  }
  const found = trimmed.match(/https:\/\/[^\s<>"]+/gi)
  if (!found || found.length !== 1) return null
  return parseInstagramUrl(found[0].replace(/[),.;]+$/, ''))
}

function parseInstagramUrl(value: string): InstagramMedia | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  if (!PAGE_HOSTS.has(url.hostname.toLowerCase().replace(/\.$/, ''))) return null
  const parts = url.pathname.split('/').filter(Boolean)
  for (let index = 0; index < parts.length - 1; index += 1) {
    const segment = parts[index].toLowerCase()
    if (segment !== 'reel' && segment !== 'reels' && segment !== 'p') continue
    const code = parts[index + 1]
    if (!SHORTCODE.test(code)) return null
    const kind = segment === 'p' ? 'post' : 'reel'
    const path = kind === 'post' ? 'p' : 'reel'
    const canonicalUrl = `https://www.instagram.com/${path}/${code}/`
    return {
      kind,
      code,
      canonicalUrl,
      embedUrl: `${canonicalUrl}embed/captioned/`,
      mediaUrl: `${canonicalUrl}media/?size=l`,
      postMediaUrl: `https://www.instagram.com/p/${code}/media/?size=l`,
    }
  }
  return null
}

function hostIs(hostname: string, root: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return host === root || host.endsWith(`.${root}`)
}

export function isInstagramPageHost(hostname: string): boolean {
  return PAGE_HOSTS.has(hostname.toLowerCase().replace(/\.$/, ''))
}

/** Hosts that serve a public Instagram image. Not a reason to store that host's URL. */
export function isInstagramImageHost(hostname: string): boolean {
  return hostIs(hostname, 'instagram.com') || hostIs(hostname, 'cdninstagram.com') || hostIs(hostname, 'fbcdn.net')
}

/** A CDN address expires and blocks hotlinking. It is never a saved thumbnail. */
export function isInstagramCdnUrl(value: string): boolean {
  const found = value.trim().match(/https:\/\/[^\s<>"]+/gi)
  const candidates: string[] = found ? [...found] : []
  if (candidates.length === 0 && value.trim()) candidates.push(value.trim())
  return candidates.some((candidate) => {
    try {
      const url = new URL(candidate.replace(/[),.;]+$/, ''))
      if (url.protocol !== 'https:') return false
      const host = url.hostname.toLowerCase()
      return hostIs(host, 'cdninstagram.com') || hostIs(host, 'fbcdn.net')
    } catch {
      return false
    }
  })
}

export function isUnresolvedInstagramImage(value: string): boolean {
  return parseInstagramMediaUrl(value) != null || isInstagramCdnUrl(value)
}

/** An og:image or embed image we are willing to download. Static logos are skipped. */
export function isDownloadableImageUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  const host = url.hostname.toLowerCase()
  if (!isInstagramImageHost(host)) return false
  if (host.startsWith('static.')) return false
  if (url.pathname.includes('/rsrc.php') || url.pathname.startsWith('/static/')) return false
  return true
}

export function isPortalBlobUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
    return BLOB_HOST.test(url.hostname)
  } catch {
    return false
  }
}

function decodeHtml(value: string): string {
  let current = value.trim()
  for (let pass = 0; pass < 2; pass += 1) {
    const next = current
      .replace(/&amp;/gi, '&')
      .replace(/&quot;|&#0*34;/gi, '"')
      .replace(/&apos;|&#0*39;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => fromCodePoint(Number.parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, num: string) => fromCodePoint(Number(num)))
    if (next === current) break
    current = next
  }
  return current.trim()
}

function fromCodePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code >= 0x110000) return ''
  return String.fromCodePoint(code)
}

function tagAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(tag))) {
    attrs[match[1].toLowerCase()] = decodeHtml(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attrs
}

function httpsUrl(value: string): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return url.toString()
  } catch {
    return null
  }
}

/** Every https og:image on the page, in document order. The first one is the usual cover. */
export function extractOgImages(html: string): string[] {
  const primary: string[] = []
  const secure: string[] = []
  const tags = html.match(/<meta\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    const attrs = tagAttrs(tag)
    const key = (attrs.property || attrs.name || '').toLowerCase()
    const content = httpsUrl(attrs.content || '')
    if (!content) continue
    if (key === 'og:image' || key === 'og:image:url') primary.push(content)
    else if (key === 'og:image:secure_url') secure.push(content)
  }
  return primary.length > 0 ? primary : secure
}

export function extractOgImage(html: string): string | null {
  return extractOgImages(html)[0] ?? null
}

/** Cover on an embed page: a usable og:image, then a public image in the markup. */
export function extractEmbedCover(html: string): string | null {
  const og = extractOgImages(html).find((item) => isDownloadableImageUrl(item))
  if (og) return og
  const tags = html.match(/<img\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    const src = httpsUrl(tagAttrs(tag).src || '')
    if (src && isDownloadableImageUrl(src)) return src
  }
  return null
}
