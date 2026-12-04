import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { slidesFromStats, WRAPPED_YEAR } from '../lib/portal/wrapped'
import { WRAPPED_EXAMPLE, exampleWrappedRecord } from '../lib/portal/wrapped-example'
import {
  STORY_IMAGE_HEIGHT,
  STORY_IMAGE_WIDTH,
  STORY_SAFE_BOTTOM,
  STORY_SAFE_TOP,
  STORY_WORDMARK,
  exampleStoryImagePath,
  isFetchableStoryStill,
  isIosSafari,
  isPrivateAddress,
  portalWrappedStoryImagePath,
  staffClientStoryImagePath,
  storyCardFromSlides,
  storyImageAllowed,
  storyImageDenied,
  storySharePlan,
  storyStillFilePath,
  wrappedStoryImagePath,
} from '../lib/portal/wrapped-story-card'
import { loadStoryStill } from '../lib/portal/wrapped-story-still'
import { renderStoryCardResponse } from '../lib/portal/wrapped-story-png'

const PNG_1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const YT = 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg'
const BLOB = 'https://abc123.public.blob.vercel-storage.com/wrapped/covers/still.jpg'

function exampleCard() {
  const record = exampleWrappedRecord()
  return storyCardFromSlides(
    slidesFromStats({
      year: record.year,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      headline: record.headline,
      awardText: record.awardText,
      videoMessageUrl: record.videoMessageUrl,
      stats: record.stats,
      shareUrl: 'https://example.com/wrapped/reyes-home-group',
    }),
    { example: true },
  )
}

function publicLookup() {
  return async () => [{ address: '142.250.190.78' }]
}

describe('Wrapped story image access', () => {
  it('keeps unpublished and flag-off stories off the public and portal routes', () => {
    assert.equal(storyImageAllowed({ audience: 'public', enabled: true, published: true, active: true, signedIn: false }), true)
    assert.equal(storyImageAllowed({ audience: 'public', enabled: false, published: true, active: true, signedIn: false }), false)
    assert.equal(storyImageAllowed({ audience: 'public', enabled: true, published: false, active: true, signedIn: false }), false)
    assert.equal(storyImageAllowed({ audience: 'public', enabled: true, published: true, active: false, signedIn: false }), false)
    assert.equal(storyImageAllowed({ audience: 'client', enabled: true, published: true, active: true, signedIn: true }), true)
    assert.equal(storyImageAllowed({ audience: 'client', enabled: true, published: true, active: true, signedIn: false }), false)
    assert.equal(storyImageAllowed({ audience: 'client', enabled: false, published: true, active: true, signedIn: true }), false)
    assert.equal(storyImageAllowed({ audience: 'client', enabled: true, published: false, active: true, signedIn: true }), false)
  })

  it('lets signed-in staff preview while the flag is off, and hides the card from everyone else', () => {
    assert.equal(storyImageAllowed({ audience: 'staff', enabled: false, published: false, active: false, signedIn: true }), true)
    assert.equal(storyImageAllowed({ audience: 'staff', enabled: false, published: true, active: true, signedIn: false }), false)
    const denied = storyImageDenied()
    assert.equal(denied.status, 404)
    assert.equal(denied.headers.get('cache-control'), 'private, no-store')
  })

  it('points each surface at its own story image', () => {
    assert.equal(wrappedStoryImagePath('abc/def'), '/wrapped/abc%2Fdef/story.png')
    assert.equal(portalWrappedStoryImagePath(), '/portal/wrapped/story.png')
    assert.equal(staffClientStoryImagePath(12), '/dashboard/clients/12/wrapped/story.png')
    assert.equal(exampleStoryImagePath(), '/dashboard/wrapped/example/story.png')
  })

  it('wires the routes through the visibility helper', () => {
    const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    const publicRoute = read('app/wrapped/[token]/story.png/route.ts')
    const portalRoute = read('app/portal/wrapped/story.png/route.ts')
    const staffRoute = read('app/dashboard/clients/[id]/wrapped/story.png/route.ts')
    const exampleRoute = read('app/dashboard/wrapped/example/story.png/route.ts')
    assert.match(publicRoute, /primaWrappedEnabled/)
    assert.match(publicRoute, /audience: 'public'/)
    assert.match(portalRoute, /audience: 'client'/)
    assert.match(staffRoute, /audience: 'staff'/)
    assert.match(exampleRoute, /audience: 'staff'/)
    assert.match(exampleRoute, /exampleWrappedRecord/)
    assert.match(exampleRoute, /searchParams\.get\('card'\)/)
    assert.equal(/audience: 'staff'/.test(publicRoute), false)
    assert.equal(/audience: 'public'/.test(staffRoute), false)
  })
})

describe('Wrapped story share plan', () => {
  it('shares a file when the browser can, otherwise downloads, and opens a tab on iOS Safari', () => {
    assert.equal(storySharePlan({ canShareFiles: true, iosSafari: true }), 'files')
    assert.equal(storySharePlan({ canShareFiles: true, iosSafari: false }), 'files')
    assert.equal(storySharePlan({ canShareFiles: false, iosSafari: true }), 'tab')
    assert.equal(storySharePlan({ canShareFiles: false, iosSafari: false }), 'download')
  })

  it('treats iPhone and iPad Safari as the long-press fallback', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
    const chromeIos =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1'
    const android =
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
    assert.equal(isIosSafari(iphone), true)
    assert.equal(isIosSafari(chromeIos), false)
    assert.equal(isIosSafari(android), false)
    assert.equal(isIosSafari(mac, 'MacIntel', 0), false)
    assert.equal(isIosSafari(mac, 'MacIntel', 5), true)
  })
})

describe('Wrapped story card', () => {
  it('uses the share slide, including the example still, and keeps type inside the safe box', () => {
    const card = exampleCard()
    assert.ok(card)
    assert.equal(card?.clientName, 'Maya Reyes')
    assert.equal(card?.company, 'Reyes Home Group')
    assert.equal(card?.year, WRAPPED_YEAR)
    assert.equal(card?.award, 'The early-morning specialist')
    assert.deepEqual(
      card?.stats.map((stat) => `${stat.value} ${stat.label}`),
      ['14 shoots', '22 videos', '14 filmed'],
    )
    assert.deepEqual(card?.neighborhoods, ['The Heights', 'Montrose', 'Rice Military'])
    assert.equal(card?.topVideoTitle, 'Cortlandt at dawn')
    assert.equal(card?.thumbnailUrl, '/wrapped/example-hero.jpg')
    assert.equal(card?.example, true)
    assert.equal(STORY_WORDMARK, 'brief.primavisual.io')
    assert.equal(STORY_IMAGE_WIDTH, 1080)
    assert.equal(STORY_IMAGE_HEIGHT, 1920)
    assert.equal(STORY_SAFE_TOP, 250)
    assert.equal(STORY_SAFE_BOTTOM, 300)
    assert.equal(STORY_SAFE_TOP + STORY_SAFE_BOTTOM < STORY_IMAGE_HEIGHT, true)
  })

  it('follows a business-name share slide and leaves the person off the story card', () => {
    const record = exampleWrappedRecord()
    record.stats.shareCardName = 'business'
    const card = storyCardFromSlides(
      slidesFromStats({
        year: record.year,
        clientName: WRAPPED_EXAMPLE.name,
        company: WRAPPED_EXAMPLE.company,
        headline: record.headline,
        awardText: record.awardText,
        videoMessageUrl: record.videoMessageUrl,
        stats: record.stats,
        shareUrl: null,
      }),
      { example: true },
    )
    assert.ok(card)
    assert.equal(card?.clientName, 'Reyes Home Group')
    assert.equal(card?.company, '')
    assert.equal(JSON.stringify(card).includes('Maya'), false)
    assert.equal(card?.award, 'The early-morning specialist')
  })
})

describe('Wrapped story stills', () => {
  it('reads a same-site jpeg and skips a path that leaves the public folder', async () => {
    const root = path.join(process.cwd(), 'public')
    const local = await loadStoryStill('/wrapped/example-hero.jpg', { publicDir: root })
    assert.equal(local?.startsWith('data:image/jpeg;base64,'), true)
    assert.equal(await loadStoryStill('/wrapped/example-still.svg', { publicDir: root }), null)
    assert.equal(storyStillFilePath(root, '/wrapped/../../package.json'), null)
    assert.equal(storyStillFilePath(root, '/wrapped/%2e%2e/package.json'), null)
    assert.equal(await loadStoryStill('/wrapped/../../package.json', { publicDir: root }), null)
  })

  it('embeds a blob or YouTube still and drops the card photo when the fetch fails', async () => {
    let calls = 0
    const fetchImpl: typeof fetch = async () => {
      calls += 1
      return new Response(PNG_1, { status: 200, headers: { 'content-type': 'image/png' } })
    }
    const blob = await loadStoryStill(BLOB, { fetchImpl, lookupImpl: publicLookup() })
    const thumb = await loadStoryStill(YT, { fetchImpl, lookupImpl: publicLookup() })
    assert.equal(blob?.startsWith('data:image/png;base64,'), true)
    assert.equal(thumb?.startsWith('data:image/png;base64,'), true)
    assert.equal(calls, 2)

    const missing = await loadStoryStill(YT, {
      lookupImpl: publicLookup(),
      fetchImpl: async () => new Response('no', { status: 404 }),
    })
    assert.equal(missing, null)

    const html = await loadStoryStill(BLOB, {
      lookupImpl: publicLookup(),
      fetchImpl: async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    })
    assert.equal(html, null)
  })

  it('does not fetch private hosts, page links, or a redirect onto one', async () => {
    assert.equal(isPrivateAddress('127.0.0.1'), true)
    assert.equal(isPrivateAddress('10.0.0.8'), true)
    assert.equal(isPrivateAddress('169.254.169.254'), true)
    assert.equal(isPrivateAddress('8.8.8.8'), false)
    assert.equal(isFetchableStoryStill('https://127.0.0.1/a.jpg'), false)
    assert.equal(isFetchableStoryStill('https://www.youtube.com/watch?v=abcdefghijk'), false)
    assert.equal(isFetchableStoryStill(YT), true)
    assert.equal(isFetchableStoryStill(BLOB), true)

    let fetched = false
    const blocked = await loadStoryStill('https://169.254.169.254/latest/meta-data.jpg', {
      fetchImpl: async () => {
        fetched = true
        return new Response(PNG_1)
      },
    })
    assert.equal(blocked, null)
    assert.equal(fetched, false)

    const lookedUp = await loadStoryStill(YT, {
      lookupImpl: async () => [{ address: '10.1.1.1' }],
      fetchImpl: async () => {
        fetched = true
        return new Response(PNG_1)
      },
    })
    assert.equal(lookedUp, null)
    assert.equal(fetched, false)

    const redirected = await loadStoryStill(YT, {
      lookupImpl: publicLookup(),
      fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/secret.jpg' } }),
    })
    assert.equal(redirected, null)
  })
})

describe('Wrapped story png', () => {
  it('renders the example card at story size, with or without a still', { timeout: 20000 }, async () => {
    const card = exampleCard()
    assert.ok(card)
    if (!card) return
    const withStill = await renderStoryCardResponse(card)
    assert.equal(withStill.status, 200)
    assert.match(withStill.headers.get('content-type') || '', /image\/png/)
    assert.equal(withStill.headers.get('cache-control'), 'private, no-store')
    const bytes = Buffer.from(await withStill.arrayBuffer())
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(bytes.subarray(12, 16).toString('ascii'), 'IHDR')
    assert.equal(bytes.readUInt32BE(16), 1080)
    assert.equal(bytes.readUInt32BE(20), 1920)

    const plain = await renderStoryCardResponse({ ...card, thumbnailUrl: '/wrapped/example-still.svg' })
    assert.equal(plain.status, 200)
    const plainBytes = Buffer.from(await plain.arrayBuffer())
    assert.equal(plainBytes.readUInt32BE(16), 1080)
    assert.equal(plainBytes.readUInt32BE(20), 1920)
  })
})
