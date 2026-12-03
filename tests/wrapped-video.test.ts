import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseWrappedSave, videoEmbed } from '../lib/portal/wrapped'
import {
  WRAPPED_VIDEO_COMPAT_HINT,
  WRAPPED_VIDEO_EMPTY_ERROR,
  WRAPPED_VIDEO_MAX_BYTES,
  WRAPPED_VIDEO_SIZE_ERROR,
  WRAPPED_VIDEO_TOKEN_TTL_MS,
  WRAPPED_VIDEO_TYPE_ERROR,
  assessWrappedVideoFile,
  contentTypeForUploadPath,
  directVideoFileUrl,
  isStoredWrappedVideoUrl,
  uploadFailureMessage,
  wrappedVideoTokenDecision,
  wrappedVideoUsesMultipart,
} from '../lib/portal/wrapped-video'

const locks = { shoots: false, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false }

function saveBody(videoMessageUrl: string) {
  return {
    published: false,
    headline: '',
    awardText: '',
    videoMessageUrl,
    shoots: '',
    videosDelivered: '',
    reels: '',
    walkthroughs: '',
    neighborhoods: '',
    topVideoTitle: '',
    topVideoDetail: '',
    topVideoThumbnail: '',
    listingsFilmed: '',
    locks,
  }
}

describe('Wrapped video upload', () => {
  it('accepts mp4, quicktime, and webm, including an iPhone file with an empty type', () => {
    const mp4 = assessWrappedVideoFile(7, { name: 'note.mp4', type: 'video/mp4', size: 12 })
    assert.equal(mp4.ok, true)
    if (mp4.ok) {
      assert.equal(mp4.contentType, 'video/mp4')
      assert.equal(mp4.pathname, 'wrapped/videos/7/message.mp4')
    }
    const mov = assessWrappedVideoFile(7, { name: 'IMG_0001.MOV', type: '', size: 50 * 1024 * 1024 })
    assert.equal(mov.ok, true)
    if (mov.ok) {
      assert.equal(mov.contentType, 'video/quicktime')
      assert.equal(mov.pathname, 'wrapped/videos/7/message.mov')
    }
    const webm = assessWrappedVideoFile(7, { name: 'note.webm', type: 'video/webm; codecs=vp9', size: 20 })
    assert.equal(webm.ok, true)
    if (webm.ok) assert.equal(webm.pathname, 'wrapped/videos/7/message.webm')
    const octet = assessWrappedVideoFile(4, { name: 'clip.mp4', type: 'application/octet-stream', size: 20 })
    assert.equal(octet.ok, true)
    if (octet.ok) assert.equal(octet.contentType, 'video/mp4')
  })

  it('rejects the wrong type, an empty file, and anything over 200 MB', () => {
    assert.equal(assessWrappedVideoFile(7, { name: 'photo.jpg', type: 'image/jpeg', size: 20 }).ok, false)
    assert.deepEqual(assessWrappedVideoFile(7, { name: 'clip.mov', type: 'video/hevc', size: 20 }), {
      ok: false,
      error: WRAPPED_VIDEO_TYPE_ERROR,
    })
    assert.deepEqual(assessWrappedVideoFile(7, { name: 'clip.mov', type: 'video/quicktime', size: 0 }), {
      ok: false,
      error: WRAPPED_VIDEO_EMPTY_ERROR,
    })
    assert.equal(assessWrappedVideoFile(7, { name: 'clip.mp4', type: 'video/mp4', size: WRAPPED_VIDEO_MAX_BYTES }).ok, true)
    assert.deepEqual(assessWrappedVideoFile(7, { name: 'clip.mp4', type: 'video/mp4', size: WRAPPED_VIDEO_MAX_BYTES + 1 }), {
      ok: false,
      error: WRAPPED_VIDEO_SIZE_ERROR,
    })
    assert.equal(assessWrappedVideoFile(0, { name: 'clip.mp4', type: 'video/mp4', size: 20 }).ok, false)
    assert.equal(wrappedVideoUsesMultipart(8 * 1024 * 1024), false)
    assert.equal(wrappedVideoUsesMultipart(8 * 1024 * 1024 + 1), true)
  })

  it('only mints a token for this client’s video path', () => {
    const now = 1_700_000_000_000
    const mov = wrappedVideoTokenDecision(7, 'wrapped/videos/7/message.mov', now)
    assert.equal(mov.ok, true)
    if (mov.ok) {
      assert.deepEqual(mov.allowedContentTypes, ['video/quicktime'])
      assert.equal(mov.maximumSizeInBytes, WRAPPED_VIDEO_MAX_BYTES)
      assert.equal(mov.validUntil, now + WRAPPED_VIDEO_TOKEN_TTL_MS)
    }
    assert.equal(contentTypeForUploadPath(7, 'wrapped/videos/7/message.mp4'), 'video/mp4')
    assert.equal(contentTypeForUploadPath(7, 'wrapped/videos/7/message.webm'), 'video/webm')
    for (const pathname of [
      'wrapped/videos/8/message.mov',
      'wrapped/videos/7/../8/message.mov',
      'wrapped/videos/7/message.mov/extra',
      'wrapped/videos/7/other.mov',
      'wrapped/videos/7/message.MP4',
      'wrapped/covers/message.mov',
      'wrapped/videos/7/message.mov%00.mp4',
    ]) {
      const decision = wrappedVideoTokenDecision(7, pathname, now)
      assert.equal(decision.ok, false, pathname)
    }
    assert.equal(wrappedVideoTokenDecision(-1, 'wrapped/videos/7/message.mov', now).ok, false)
  })

  it('recognizes the stored Blob URL and a direct file preview', () => {
    const stored = 'https://abc123.public.blob.vercel-storage.com/wrapped/videos/7/message-a1B2c3_d.mov'
    assert.equal(isStoredWrappedVideoUrl(7, stored), true)
    assert.equal(isStoredWrappedVideoUrl(8, stored), false)
    assert.equal(isStoredWrappedVideoUrl(7, 'https://abc123.public.blob.vercel-storage.com/wrapped/videos/7/message.mov'), false)
    assert.equal(
      isStoredWrappedVideoUrl(7, 'https://abc123.public.blob.vercel-storage.com/wrapped/covers/message-a1B2c3.mov'),
      false,
    )
    assert.equal(isStoredWrappedVideoUrl(7, 'https://evil.example/wrapped/videos/7/message-a1B2c3.mov'), false)
    assert.equal(directVideoFileUrl(stored), stored)
    assert.equal(directVideoFileUrl('https://example.com/demo-message.mp4'), 'https://example.com/demo-message.mp4')
    assert.equal(directVideoFileUrl('https://example.com/demo-message.webm?raw=1'), 'https://example.com/demo-message.webm?raw=1')
    assert.equal(directVideoFileUrl('https://www.youtube.com/watch?v=abcdefghijk'), null)
    assert.equal(directVideoFileUrl('https://vimeo.com/123456'), null)
    assert.equal(directVideoFileUrl('http://example.com/demo-message.mp4'), null)
    const mov = videoEmbed(stored)
    assert.equal(mov?.kind, 'file')
    assert.equal(mov?.src, stored)
    assert.match(WRAPPED_VIDEO_COMPAT_HINT, /Most Compatible/)
  })

  it('keeps an https file URL saveable and turns Blob size errors into a clear message', () => {
    const url = 'https://abc123.public.blob.vercel-storage.com/wrapped/videos/7/message-a1B2c3.mov'
    const saved = parseWrappedSave(saveBody(url))
    assert.equal(saved.ok, true)
    if (saved.ok) assert.equal(saved.value.videoMessageUrl, url)
    const blocked = parseWrappedSave(saveBody('http://example.com/larry.mov'))
    assert.equal(blocked.ok, false)
    assert.equal(uploadFailureMessage(new Error('Body size of 9 bytes exceeds the maximum allowed size of 4 bytes')), WRAPPED_VIDEO_SIZE_ERROR)
    assert.equal(uploadFailureMessage(new Error('content type is not allowed')), WRAPPED_VIDEO_TYPE_ERROR)
    assert.equal(uploadFailureMessage(new Error('network down')), 'That video could not be uploaded.')
  })
})
