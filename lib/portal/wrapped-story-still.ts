import { lookup } from 'node:dns/promises'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { isFetchableStoryStill, isPrivateAddress, storyStillFilePath } from './wrapped-story-card'

const MAX_STILL_BYTES = 8_000_000
const MAX_REDIRECTS = 3

export type StoryLookup = (hostname: string) => Promise<{ address: string }[]>

export interface StoryStillOptions {
  fetchImpl?: typeof fetch
  lookupImpl?: StoryLookup
  publicDir?: string
  readFileImpl?: (file: string) => Promise<Uint8Array>
  maxBytes?: number
}

/** Load a still for ImageResponse. A bad or remote failure returns null so the card still renders. */
export async function loadStoryStill(url: string | null | undefined, options: StoryStillOptions = {}): Promise<string | null> {
  const trimmed = (url ?? '').trim()
  if (!trimmed) return null
  const maxBytes = options.maxBytes ?? MAX_STILL_BYTES
  try {
    if (trimmed.startsWith('/')) {
      const file = storyStillFilePath(options.publicDir ?? path.join(process.cwd(), 'public'), trimmed)
      if (!file) return null
      const bytes = await (options.readFileImpl ?? readFile)(file)
      return bytesToDataUrl(bytes, maxBytes)
    }
    if (!isFetchableStoryStill(trimmed)) return null
    const bytes = await readRemoteStill(trimmed, options.fetchImpl ?? fetch, options.lookupImpl ?? defaultLookup, maxBytes)
    return bytes ? bytesToDataUrl(bytes, maxBytes) : null
  } catch {
    return null
  }
}

async function defaultLookup(hostname: string): Promise<{ address: string }[]> {
  const results = await lookup(hostname, { all: true, verbatim: true })
  return results.map((entry) => ({ address: entry.address }))
}

async function readRemoteStill(start: string, fetchImpl: typeof fetch, lookupImpl: StoryLookup, maxBytes: number): Promise<Uint8Array | null> {
  let current = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!isFetchableStoryStill(current)) return null
    const host = new URL(current).hostname
    const addresses = await lookupImpl(host)
    if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) return null
    const response = await fetchImpl(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'image/png,image/jpeg,image/gif,image/*' },
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) return null
      current = new URL(location, current).toString()
      continue
    }
    if (!response.ok) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null
    if (!sniffImage(bytes)) return null
    return bytes
  }
  return null
}

function bytesToDataUrl(bytes: Uint8Array, maxBytes: number): string | null {
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null
  const mime = sniffImage(bytes)
  if (!mime) return null
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
}

/** ImageResponse embeds png, jpeg, and gif. Other types are skipped instead of failing the card. */
export function sniffImage(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/gif' | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif'
  return null
}
