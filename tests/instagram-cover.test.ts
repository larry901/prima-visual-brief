import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { SCRIPT_PHOTO_MAX_BYTES } from '../lib/script-photos'
import { assessImageBytes, pullInstagramCover, type InstagramFetch } from '../lib/portal/instagram-cover'
import {
  INSTAGRAM_COVER_ERROR,
  extractEmbedCover,
  extractOgImage,
  extractOgImages,
  isDownloadableImageUrl,
  isPortalBlobUrl,
  isUnresolvedInstagramImage,
  parseInstagramMediaUrl,
} from '../lib/portal/instagram-url'
import { parseWrappedSave, parseWrappedStats, thumbnailFromLink } from '../lib/portal/wrapped'

const fixture = readFileSync(new URL('./fixtures/instagram-reel.html', import.meta.url), 'utf8')
const REEL = 'DWgxDXWkbDs'
const COVER = 'https://scontent.cdninstagram.com/v/fake/cover.jpg?stp=dst-jpg&_nc_ht=scontent.cdninstagram.com'

function jpegBytes(): Uint8Array {
  return Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01)
}

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

function jpegResponse(header = 'image/jpeg'): Response {
  return new Response(Buffer.from(jpegBytes()), { status: 200, headers: { 'content-type': header } })
}

function saveBody(thumbnail: string, listingThumbnail = ''): Record<string, unknown> {
  return {
    published: false,
    headline: '',
    awardText: '',
    videoMessageUrl: '',
    shoots: '',
    videosDelivered: '',
    reels: '',
    walkthroughs: '',
    neighborhoods: '',
    topVideoTitle: 'Dawn',
    topVideoDetail: '',
    topVideoThumbnail: thumbnail,
    listingsFilmed: '',
    topListings: listingThumbnail ? [{ title: 'Heights', views: '1', thumbnail: listingThumbnail }] : [],
    locks: { shoots: false, videosDelivered: false, reels: false, walkthroughs: false, topVideo: true },
  }
}

describe('Instagram URL detection', () => {
  it('normalizes reel, reels, and post links and drops the query string', () => {
    const reel = parseInstagramMediaUrl(`https://www.instagram.com/reel/${REEL}/?igsh=tracking&utm_source=ig`)
    assert.equal(reel?.kind, 'reel')
    assert.equal(reel?.code, REEL)
    assert.equal(reel?.canonicalUrl, `https://www.instagram.com/reel/${REEL}/`)
    assert.equal(reel?.embedUrl, `https://www.instagram.com/reel/${REEL}/embed/captioned/`)
    assert.equal(reel?.mediaUrl, `https://www.instagram.com/reel/${REEL}/media/?size=l`)
    assert.equal(reel?.postMediaUrl, `https://www.instagram.com/p/${REEL}/media/?size=l`)

    const reels = parseInstagramMediaUrl(`https://instagram.com/reels/${REEL}`)
    assert.equal(reels?.canonicalUrl, `https://www.instagram.com/reel/${REEL}/`)
    assert.equal(reels?.embedUrl, `https://www.instagram.com/reel/${REEL}/embed/captioned/`)

    const post = parseInstagramMediaUrl('https://m.instagram.com/p/AbC123_xy-z/?hl=en#ignored')
    assert.equal(post?.kind, 'post')
    assert.equal(post?.code, 'AbC123_xy-z')
    assert.equal(post?.canonicalUrl, 'https://www.instagram.com/p/AbC123_xy-z/')
    assert.equal(post?.mediaUrl, 'https://www.instagram.com/p/AbC123_xy-z/media/?size=l')

    const nested = parseInstagramMediaUrl(`https://www.instagram.com/someaccount/reel/${REEL}/`)
    assert.equal(nested?.canonicalUrl, `https://www.instagram.com/reel/${REEL}/`)

    const caption = parseInstagramMediaUrl(`Watch this https://www.instagram.com/reel/${REEL}/`)
    assert.equal(caption?.code, REEL)
  })

  it('rejects links that are not a public reel or post', () => {
    assert.equal(parseInstagramMediaUrl(`http://www.instagram.com/reel/${REEL}/`), null)
    assert.equal(parseInstagramMediaUrl(`https://user:pass@www.instagram.com/reel/${REEL}/`), null)
    assert.equal(parseInstagramMediaUrl(`https://www.instagram.com:444/reel/${REEL}/`), null)
    assert.equal(parseInstagramMediaUrl(`https://www.instagram.com.evil.test/reel/${REEL}/`), null)
    assert.equal(parseInstagramMediaUrl('https://www.instagram.com/reel/abcd/'), null)
    assert.equal(parseInstagramMediaUrl('https://www.instagram.com/stories/someone/1234567890/'), null)
    assert.equal(parseInstagramMediaUrl('https://www.youtube.com/watch?v=abcdefghijk'), null)
    assert.equal(parseInstagramMediaUrl(`https://www.instagram.com/reel/${REEL}/ and https://www.instagram.com/p/AbC123_xy-z/`), null)
  })
})

describe('og:image extraction', () => {
  it('reads the cover from the fictional fixture and decodes entities', () => {
    const image = extractOgImage(fixture)
    assert.ok(image)
    const url = new URL(image ?? '')
    assert.equal(url.protocol, 'https:')
    assert.equal(url.hostname, 'scontent.cdninstagram.com')
    assert.equal(url.pathname, '/v/fake/cover.jpg')
    assert.equal(url.searchParams.get('stp'), 'dst-jpg')
    assert.equal(url.searchParams.get('_nc_ht'), 'scontent.cdninstagram.com')
    assert.equal(image?.includes('&amp;'), false)
    assert.equal(isDownloadableImageUrl(image ?? ''), true)
  })

  it('reads a content attribute that comes before property', () => {
    const html = '<meta content="https://scontent.cdninstagram.com/v/fake/second.jpg?a=1&amp;b=2" property="og:image">'
    const image = extractOgImage(html)
    const url = new URL(image ?? '')
    assert.equal(url.pathname, '/v/fake/second.jpg')
    assert.equal(url.searchParams.get('a'), '1')
    assert.equal(url.searchParams.get('b'), '2')
  })

  it('returns null when the page has no og:image', () => {
    assert.equal(extractOgImage('<html><head><title>Login</title></head><body>Log in</body></html>'), null)
    assert.equal(extractOgImages('<meta property="og:title" content="Nope">').length, 0)
  })

  it('keeps a static logo out of the download list and uses an embed image', () => {
    const logo = 'https://static.cdninstagram.com/rsrc.php/v3/logo.png'
    assert.equal(isDownloadableImageUrl(logo), false)
    assert.equal(isDownloadableImageUrl('http://127.0.0.1/secret.jpg'), false)
    assert.equal(isDownloadableImageUrl('https://169.254.169.254/latest/meta-data'), false)
    assert.equal(isDownloadableImageUrl('https://evil.example/a.jpg'), false)
    const embed = '<img class="EmbeddedMediaImage" src="https://scontent-a.cdninstagram.com/v/fake/embed-cover.jpg" />'
    assert.equal(extractEmbedCover(embed), 'https://scontent-a.cdninstagram.com/v/fake/embed-cover.jpg')
    const withOg = `<meta property="og:image" content="${COVER}" />${embed}`
    assert.equal(extractEmbedCover(withOg), new URL(COVER).toString())
  })
})

describe('Instagram cover fetch', () => {
  function tracked(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): InstagramFetch & { calls: string[] } {
    const calls: string[] = []
    const impl: InstagramFetch = async (input, init) => {
      calls.push(input)
      const headers = new Headers(init?.headers)
      assert.equal(init?.redirect, 'manual')
      assert.equal(init?.credentials, 'omit')
      assert.match(headers.get('user-agent') ?? '', /Mozilla\/5.0/)
      assert.equal(headers.get('cookie'), null)
      assert.equal(headers.get('authorization'), null)
      return handler(input, init)
    }
    return Object.assign(impl, { calls })
  }

  it('uses og:image and does not ask the embed page', async () => {
    const media = parseInstagramMediaUrl(`https://www.instagram.com/reel/${REEL}/?igsh=1`)
    assert.ok(media)
    const og = extractOgImage(fixture)
    assert.ok(og)
    const fetchImpl = tracked((url) => {
      if (url === media?.canonicalUrl) return htmlResponse(fixture)
      if (url === og) return jpegResponse()
      throw new Error(`unexpected ${url}`)
    })
    const pulled = await pullInstagramCover(media, fetchImpl)
    assert.equal(pulled?.method, 'og:image')
    assert.equal(pulled?.contentType, 'image/jpeg')
    assert.deepEqual(fetchImpl.calls, [media.canonicalUrl, og])
  })

  it('skips a logo, then uses the embed page', async () => {
    const media = parseInstagramMediaUrl(`https://www.instagram.com/p/AbC123_xy-z/`)
    assert.ok(media)
    const embedImage = 'https://scontent-a.cdninstagram.com/v/fake/embed-cover.jpg'
    const fetchImpl = tracked((url) => {
      if (url === media?.canonicalUrl) {
        return htmlResponse('<meta property="og:image" content="https://static.cdninstagram.com/rsrc.php/v3/logo.png" />')
      }
      if (url === media?.embedUrl) return htmlResponse(`<img class="EmbeddedMediaImage" src="${embedImage}" />`)
      if (url === embedImage) return jpegResponse()
      throw new Error(`unexpected ${url}`)
    })
    const pulled = await pullInstagramCover(media, fetchImpl)
    assert.equal(pulled?.method, 'embed')
    assert.equal(fetchImpl.calls.includes(media.mediaUrl), false)
  })

  it('uses the post media redirect when the reel media URL is missing', async () => {
    const media = parseInstagramMediaUrl(`https://www.instagram.com/reel/${REEL}/`)
    assert.ok(media)
    const cdn = 'https://scontent.cdninstagram.com/v/fake/from-post-media.jpg'
    const fetchImpl = tracked((url) => {
      if (url === media?.canonicalUrl || url === media?.embedUrl) return htmlResponse('<html><title>Login</title></html>')
      if (url === media?.mediaUrl) return htmlResponse('missing', 404)
      if (url === media?.postMediaUrl) return new Response(null, { status: 302, headers: { location: cdn } })
      if (url === cdn) return jpegResponse()
      throw new Error(`unexpected ${url}`)
    })
    const pulled = await pullInstagramCover(media, fetchImpl)
    assert.equal(pulled?.method, 'media')
    assert.equal(fetchImpl.calls.includes(media.postMediaUrl), true)
  })

  it('follows the media redirect when the pages have no cover', async () => {
    const media = parseInstagramMediaUrl(`https://www.instagram.com/reel/${REEL}/`)
    assert.ok(media)
    const cdn = 'https://scontent.cdninstagram.com/v/fake/from-media.jpg'
    const fetchImpl = tracked((url) => {
      if (url === media?.canonicalUrl || url === media?.embedUrl) return htmlResponse('<html><title>Login</title></html>')
      if (url === media?.mediaUrl) return new Response(null, { status: 302, headers: { location: cdn } })
      if (url === cdn) return jpegResponse()
      throw new Error(`unexpected ${url}`)
    })
    const pulled = await pullInstagramCover(media, fetchImpl)
    assert.equal(pulled?.method, 'media')
    assert.ok(pulled && pulled.bytes[0] === 0xff)
  })

  it('does not download a private or non-Instagram address', async () => {
    const media = parseInstagramMediaUrl(`https://www.instagram.com/reel/${REEL}/`)
    assert.ok(media)
    const fetchImpl = tracked((url) => {
      if (url === media?.canonicalUrl) {
        return htmlResponse(
          [
            '<meta property="og:image" content="http://127.0.0.1/secret.jpg" />',
            '<meta property="og:image" content="https://169.254.169.254/latest/meta-data" />',
          ].join(''),
        )
      }
      if (url === media?.embedUrl) return htmlResponse('<html></html>')
      if (url === media?.mediaUrl || url === media?.postMediaUrl) {
        return new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } })
      }
      throw new Error(`unexpected ${url}`)
    })
    const pulled = await pullInstagramCover(media, fetchImpl)
    assert.equal(pulled, null)
    assert.equal(fetchImpl.calls.some((url) => url.includes('127.0.0.1') || url.includes('169.254.169.254')), false)
  })

  it('rejects an oversized or non-image body', async () => {
    const media = parseInstagramMediaUrl(`https://www.instagram.com/reel/${REEL}/`)
    assert.ok(media)
    const og = extractOgImage(fixture)
    assert.ok(og)
    const fetchImpl = tracked((url) => {
      if (url === media?.canonicalUrl) return htmlResponse(fixture)
      if (url === og) {
        return new Response(Buffer.from(jpegBytes()), {
          status: 200,
          headers: { 'content-type': 'image/jpeg', 'content-length': String(SCRIPT_PHOTO_MAX_BYTES + 1) },
        })
      }
      if (url === media?.embedUrl) return htmlResponse('<html></html>')
      if (url === media?.mediaUrl || url === media?.postMediaUrl) return htmlResponse('<html>login</html>', 200)
      throw new Error(`unexpected ${url}`)
    })
    assert.equal(await pullInstagramCover(media, fetchImpl), null)
  })
})

describe('image bytes', () => {
  it('accepts a sniffed jpeg and rejects html, a type mismatch, and a file over 8 MB', () => {
    assert.equal(assessImageBytes(jpegBytes(), 'image/jpeg'), 'image/jpeg')
    assert.equal(assessImageBytes(jpegBytes(), 'application/octet-stream'), 'image/jpeg')
    assert.equal(assessImageBytes(jpegBytes(), null), 'image/jpeg')
    assert.equal(assessImageBytes(jpegBytes(), 'image/png'), null)
    assert.equal(assessImageBytes(Uint8Array.from(Buffer.from('<html>login</html>')), 'text/html'), null)
    const huge = new Uint8Array(SCRIPT_PHOTO_MAX_BYTES + 1)
    huge.set(jpegBytes())
    assert.equal(assessImageBytes(huge, 'image/jpeg'), null)
  })
})

describe('Wrapped save refuses a raw Instagram address', () => {
  it('rejects a reel link and a CDN url, and still accepts the older image links', () => {
    const reel = parseWrappedSave(saveBody(`https://www.instagram.com/reel/${REEL}/?igsh=1`))
    assert.equal(reel.ok, false)
    if (!reel.ok) assert.equal(reel.error, INSTAGRAM_COVER_ERROR)

    const cdn = parseWrappedSave(saveBody('https://scontent.cdninstagram.com/v/fake/cover.jpg'))
    assert.equal(cdn.ok, false)
    if (!cdn.ok) assert.equal(cdn.error, INSTAGRAM_COVER_ERROR)

    const listing = parseWrappedSave(saveBody('', `https://www.instagram.com/p/AbC123_xy-z/`))
    assert.equal(listing.ok, false)

    const youtube = parseWrappedSave(saveBody('https://www.youtube.com/watch?v=abcdefghijk'))
    assert.equal(youtube.ok, true)
    const photo = parseWrappedSave(saveBody('https://example.com/still.jpg'))
    assert.equal(photo.ok, true)
    const relative = parseWrappedSave(saveBody('/wrapped/example-still.svg'))
    assert.equal(relative.ok, true)
    const blob = 'https://abc123.public.blob.vercel-storage.com/wrapped/covers/cover.jpg'
    const stored = parseWrappedSave(saveBody(blob, blob))
    assert.equal(stored.ok, true)
    if (stored.ok) {
      assert.equal(stored.value.stats.topVideoThumbnail, blob)
      assert.equal(stored.value.stats.topListings[0]?.thumbnail, blob)
    }

    assert.equal(thumbnailFromLink(`https://www.instagram.com/reel/${REEL}/`), null)
    assert.equal(thumbnailFromLink('https://scontent.cdninstagram.com/v/fake/cover.jpg'), null)
    assert.equal(thumbnailFromLink(blob), blob)
    assert.equal(isPortalBlobUrl(blob), true)
    assert.equal(isUnresolvedInstagramImage(`https://www.instagram.com/reels/${REEL}/`), true)

    const stats = parseWrappedStats({
      topVideoTitle: 'Dawn',
      topVideoThumbnail: 'https://scontent.cdninstagram.com/v/fake/cover.jpg',
      topListings: [{ title: 'Heights', views: '1', thumbnail: `https://www.instagram.com/reel/${REEL}/` }],
    })
    assert.equal(stats.topVideoThumbnail, '')
    assert.equal(stats.topListings[0]?.title, 'Heights')
    assert.equal(stats.topListings[0]?.thumbnail, '')
  })
})
