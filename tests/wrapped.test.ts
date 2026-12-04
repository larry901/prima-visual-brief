import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { chicagoWallTimeToUtc } from '../lib/portal/cycle'
import { MemoryStore } from '../lib/portal/memory-store'
import { clearNotionCache, type NotionFetch } from '../lib/portal/notion-edits'
import type { ClientInput } from '../lib/portal/types'
import { snapshotFromNotionPage, type NotionEditSnapshot } from '../lib/portal/video-progress'
import {
  buildWrappedSlides,
  classifyVideoType,
  clientMayOpenWrapped,
  countYearShoots,
  emptyWrappedStats,
  fieldsFromRecord,
  fillUnlocked,
  listingDrafts,
  parseWrappedSave,
  parseWrappedStats,
  primaWrappedEnabled,
  publicShareVisible,
  wrappedModalHeadline,
  wrappedModalSeenKey,
  wrappedPromptChoice,
  serializeWrappedStats,
  thumbnailFromLink,
  slidesFromFields,
  slidesFromStats,
  summarizeWrappedEdits,
  videoEmbed,
  WRAPPED_YEAR,
  type WrappedSlideInput,
} from '../lib/portal/wrapped'
import { exampleWrappedRecord, WRAPPED_EXAMPLE } from '../lib/portal/wrapped-example'
import { loadWrappedNotionPrefill } from '../lib/portal/wrapped-notion'
import { findWrappedShare, issueWrappedShare, readWrappedShareToken, revokeWrappedShare } from '../lib/portal/wrapped-share'

const CLIENT = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const SECRET = 'test-dashboard-password'

function clientInput(overrides: Partial<ClientInput> = {}): ClientInput {
  return {
    name: 'Maya Reyes',
    email: 'maya.reyes@example.com',
    company: 'Reyes Home Group',
    kind: 'subscription',
    planSize: 2,
    renewalDate: '2026-12-01',
    schedulingLink: 'https://example.com/schedule/reyes-home-group',
    frameioUrl: null,
    active: true,
    ...overrides,
  }
}

function at(day: string): string {
  return chicagoWallTimeToUtc(day, 10, 0).toISOString()
}

function edit(overrides: Partial<NotionEditSnapshot> = {}): NotionEditSnapshot {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    name: 'Cortlandt at dawn',
    status: 'Completed',
    clientIds: [CLIENT],
    shotOn: '2026-03-02',
    dueOn: null,
    dueText: null,
    completedOn: '2026-03-08',
    lastEditedAt: null,
    hasVideoType: true,
    videoType: 'Walkthrough',
    videoUrl: 'https://example.com/videos/cortlandt',
    ...overrides,
  }
}

function baseSlides(overrides: Partial<WrappedSlideInput> = {}): WrappedSlideInput {
  return {
    year: WRAPPED_YEAR,
    clientName: WRAPPED_EXAMPLE.name,
    company: WRAPPED_EXAMPLE.company,
    headline: '',
    awardText: '',
    videoMessageUrl: null,
    shoots: null,
    videosDelivered: null,
    reels: null,
    walkthroughs: null,
    neighborhoods: [],
    topVideoTitle: '',
    topVideoDetail: '',
    topVideoThumbnail: '',
    listingsFilmed: null,
    shareUrl: null,
    ...overrides,
  }
}

describe('Prima Wrapped flag', () => {
  it('stays off unless the env var is exactly true', () => {
    assert.equal(primaWrappedEnabled({}), false)
    assert.equal(primaWrappedEnabled({ PRIMA_WRAPPED_ENABLED: '' }), false)
    assert.equal(primaWrappedEnabled({ PRIMA_WRAPPED_ENABLED: '1' }), false)
    assert.equal(primaWrappedEnabled({ PRIMA_WRAPPED_ENABLED: 'TRUE' }), false)
    assert.equal(primaWrappedEnabled({ PRIMA_WRAPPED_ENABLED: 'true' }), true)
    assert.equal(clientMayOpenWrapped({ enabled: false, published: true, active: true }), false)
    assert.equal(clientMayOpenWrapped({ enabled: true, published: false, active: true }), false)
    assert.equal(clientMayOpenWrapped({ enabled: true, published: true, active: false }), false)
    assert.equal(clientMayOpenWrapped({ enabled: true, published: true, active: true }), true)
    assert.equal(publicShareVisible({ enabled: true, published: true, active: true }), true)
    assert.equal(publicShareVisible({ enabled: false, published: true, active: true }), false)
  })
})

describe('Wrapped portal prompt', () => {
  it('shows the pop-up until this client has seen it, then the bar', () => {
    assert.equal(wrappedPromptChoice(null), 'modal')
    assert.equal(wrappedPromptChoice(''), 'modal')
    assert.equal(wrappedPromptChoice('0'), 'modal')
    assert.equal(wrappedPromptChoice('1'), 'bar')
  })

  it('keys the seen flag per client and year', () => {
    assert.equal(wrappedModalSeenKey(4, 2026), 'prima-wrapped-modal-seen-4-2026')
    assert.notEqual(wrappedModalSeenKey(4, 2026), wrappedModalSeenKey(9, 2026))
    assert.notEqual(wrappedModalSeenKey(4, 2026), wrappedModalSeenKey(4, 2027))
  })

  it('uses the first name in the pop-up headline when one is on file', () => {
    assert.equal(wrappedModalHeadline('Maya', 2026), 'Maya, your 2026 Wrapped is here')
    assert.equal(wrappedModalHeadline('  ', 2026), 'Your 2026 Wrapped is here')
    assert.equal(wrappedModalHeadline('', WRAPPED_YEAR), 'Your 2026 Wrapped is here')
  })
})

describe('Wrapped shoot counts', () => {
  it('counts 2026 bookings and skips cancelled, discovery, review, and other years', () => {
    const count = countYearShoots(
      [
        { appointmentType: 'Listing Shoot', startAt: at('2026-04-04'), status: 'scheduled' },
        { appointmentType: 'Listing Shoot', startAt: at('2026-05-05'), status: 'rescheduled' },
        { appointmentType: 'Listing Shoot', startAt: at('2026-06-06'), status: 'cancelled' },
        { appointmentType: 'Discovery Call', startAt: at('2026-07-07'), status: 'scheduled' },
        { appointmentType: 'Listing Shoot', startAt: at('2026-08-08'), status: 'scheduled', needsReview: true },
        { appointmentType: 'Listing Shoot', startAt: at('2025-12-31'), status: 'scheduled' },
        { appointmentType: 'Strategy Call', startAt: at('2026-09-09'), status: 'scheduled' },
      ],
      ['Listing Shoot'],
      2026,
    )
    assert.equal(count, 2)
  })
})

describe('Wrapped Notion prefill', () => {
  it('counts delivered videos, splits type when the field exists, and keeps overrides free of that list', () => {
    const summary = summarizeWrappedEdits(
      [
        edit(),
        edit({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
          name: 'Yale Street reel',
          videoType: 'Reel',
          shotOn: '2026-06-18',
          completedOn: '2026-06-22',
          videoUrl: null,
        }),
        edit({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
          name: 'Heights bungalow',
          status: 'Edit Started',
          shotOn: '2026-11-02',
          completedOn: null,
        }),
        edit({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
          name: 'Last December',
          shotOn: '2025-12-20',
          completedOn: '2026-01-04',
        }),
        edit({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
          name: 'Undated cut',
          shotOn: null,
          completedOn: null,
          status: 'Completed',
        }),
        edit({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
          name: 'Someone else',
          clientIds: [OTHER],
        }),
      ],
      2026,
      CLIENT,
    )
    assert.equal(summary.available, true)
    assert.equal(summary.typeFieldFound, true)
    assert.equal(summary.videosDelivered, 2)
    assert.equal(summary.reels, 1)
    assert.equal(summary.walkthroughs, 1)
    assert.deepEqual(summary.candidates.map((item) => item.title), ['Yale Street reel', 'Cortlandt at dawn'])
    assert.equal(summary.edits.some((item) => item.title === 'Heights bungalow' && !item.counted), true)
    assert.equal(summary.edits.some((item) => item.title === 'Undated cut' && item.reason === 'No date, not counted'), true)
    assert.equal(summary.edits.some((item) => item.title === 'Last December'), false)
    assert.equal(summary.edits.some((item) => item.title === 'Someone else'), false)
    assert.match(summary.note, /missing from Notion/i)
  })

  it('leaves the split empty when Notion has no type property', () => {
    const summary = summarizeWrappedEdits(
      [edit({ hasVideoType: false, videoType: null, name: 'Walkthrough in the title' })],
      2026,
      CLIENT,
    )
    assert.equal(summary.typeFieldFound, false)
    assert.equal(summary.videosDelivered, 1)
    assert.equal(summary.reels, null)
    assert.equal(summary.walkthroughs, null)
  })

  it('does not prefill an unlinked client', () => {
    const summary = summarizeWrappedEdits([edit()], 2026, null)
    assert.equal(summary.linked, false)
    assert.equal(summary.videosDelivered, null)
    assert.equal(summary.candidates.length, 0)
  })

  it('reads optional type and link properties and ignores everything else', () => {
    const page = snapshotFromNotionPage({
      object: 'page',
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      properties: {
        'Video Name': { type: 'title', title: [{ plain_text: 'Cortlandt at dawn' }] },
        Status: { type: 'status', status: { name: 'Completed' } },
        Client: { type: 'relation', relation: [{ id: CLIENT }] },
        'Date Shot': { type: 'date', date: { start: '2026-03-02' } },
        'Completed Date': { type: 'date', date: { start: '2026-03-08' } },
        Type: { type: 'select', select: { name: 'Reel' } },
        Link: { type: 'url', url: 'https://example.com/videos/cortlandt' },
      },
    })
    assert.equal(page?.hasVideoType, true)
    assert.equal(page?.videoType, 'Reel')
    assert.equal(page?.videoUrl, 'https://example.com/videos/cortlandt')
    const plain = snapshotFromNotionPage({
      object: 'page',
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      properties: {
        'Video Name': { type: 'title', title: [{ plain_text: 'Cortlandt at dawn' }] },
        Status: { type: 'status', status: { name: 'Completed' } },
        Client: { type: 'relation', relation: [{ id: CLIENT }] },
      },
    })
    assert.equal(plain?.hasVideoType, false)
    assert.equal(plain?.videoUrl, null)
    assert.equal(classifyVideoType('Brand Reel'), 'reel')
    assert.equal(classifyVideoType('Property walk-through'), 'walkthrough')
    assert.equal(classifyVideoType('Social cut'), 'other')
  })

  it('queries Notion and does not write', async () => {
    const previousToken = process.env.NOTION_TOKEN
    const previousBase = process.env.NOTION_API_BASE
    process.env.NOTION_TOKEN = 'test-notion-token'
    process.env.NOTION_API_BASE = 'http://notion.test'
    clearNotionCache()
    const calls: { url: string; method: string }[] = []
    const fetchImpl: NotionFetch = async (input, init) => {
      const method = init.method ?? 'GET'
      calls.push({ url: String(input), method })
      if (method !== 'POST' || !String(input).endsWith('/query')) {
        throw new Error(`unexpected Notion call ${method} ${String(input)}`)
      }
      return new Response(
        JSON.stringify({
          results: [
            {
              object: 'page',
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
              properties: {
                'Video Name': { type: 'title', title: [{ plain_text: 'Cortlandt at dawn' }] },
                Status: { type: 'status', status: { name: 'Sent for Approval' } },
                Client: { type: 'relation', relation: [{ id: CLIENT }] },
                'Date Shot': { type: 'date', date: { start: '2026-03-02' } },
                'Video Type': { type: 'select', select: { name: 'Walkthrough' } },
              },
            },
          ],
          has_more: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    try {
      const summary = await loadWrappedNotionPrefill(CLIENT, 2026, { fetchImpl, fresh: true })
      assert.equal(calls.length, 1)
      assert.equal(summary.videosDelivered, 1)
      assert.equal(summary.walkthroughs, 1)
      assert.equal(summary.candidates[0]?.title, 'Cortlandt at dawn')
    } finally {
      if (previousToken === undefined) delete process.env.NOTION_TOKEN
      else process.env.NOTION_TOKEN = previousToken
      if (previousBase === undefined) delete process.env.NOTION_API_BASE
      else process.env.NOTION_API_BASE = previousBase
      clearNotionCache()
    }
  })
})

describe('Wrapped slides', () => {
  it('hides empty stats and a missing video, and keeps the public page off the scheduling link', () => {
    const sparse = buildWrappedSlides(baseSlides({ shoots: 0, videosDelivered: null, videoMessageUrl: 'notaurl' }))
    assert.deepEqual(sparse.map((slide) => slide.id), ['intro', 'share'])

    const full = slidesFromStats({
      year: WRAPPED_YEAR,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      headline: exampleWrappedRecord().headline,
      awardText: exampleWrappedRecord().awardText,
      videoMessageUrl: 'https://example.com/larry.mp4',
      stats: exampleWrappedRecord().stats,
      shareUrl: 'https://example.com/wrapped/reyes-home-group',
    })
    assert.deepEqual(full.map((slide) => slide.id), [
      'intro',
      'shoots',
      'videos',
      'reels',
      'walkthroughs',
      'neighborhoods',
      'top-listings',
      'top-video',
      'award',
      'result',
      'message',
      'share',
    ])
    const shootsSlide = full.find((slide) => slide.id === 'shoots')
    assert.equal(shootsSlide?.kind, 'stat')
    if (shootsSlide?.kind === 'stat') assert.equal(shootsSlide.detail, '9 as a team, 5 solo')
    const ending = full[full.length - 1]
    assert.equal(ending.kind, 'share')
    if (ending.kind === 'share') {
      assert.equal(ending.shareUrl, 'https://example.com/wrapped/reyes-home-group')
      assert.equal(ending.thumbnailUrl, '/wrapped/example-hero.jpg')
      assert.deepEqual(ending.stats.map((stat) => stat.label), ['shoots', 'videos', 'filmed'])
      assert.equal(JSON.stringify(ending).includes('as a team'), false)
    }
    const pack = full.find((slide) => slide.id === 'top-listings')
    assert.equal(pack?.kind, 'pack')
    if (pack?.kind === 'pack') {
      assert.equal(pack.title, 'Top 5 Listings')
      assert.deepEqual(
        pack.items.map((item) => item.title),
        ['Heights Bungalow', 'Montrose Townhome', 'Memorial Contemporary', 'Rice Military Loft', 'Garden Oaks Cottage'],
      )
      assert.equal(pack.items[0]?.views, '48.2K')
      assert.equal(pack.items[0]?.imageUrl, '/wrapped/example-heights.jpg')
      assert.equal(/sold|days on market/i.test(JSON.stringify(pack)), false)
    }
    const result = full.find((slide) => slide.id === 'result')
    assert.equal(result?.kind, 'result')
    if (result?.kind === 'result') assert.equal(result.line, '14 Filmed')
    const filmedOnly = buildWrappedSlides(baseSlides({ listingsFilmed: 3 }))
    const filmed = filmedOnly.find((slide) => slide.id === 'result')
    if (filmed?.kind === 'result') assert.equal(filmed.line, '3 Filmed')
    assert.equal(buildWrappedSlides(baseSlides()).some((slide) => slide.id === 'result'), false)
    const blob = JSON.stringify(full)
    assert.equal(blob.includes('schedule'), false)
    assert.equal(blob.includes('frame.io'), false)
    assert.equal(blob.includes('Book your 2027'), false)
    assert.equal(blob.includes('@'), false)
    assert.equal(blob.includes(WRAPPED_EXAMPLE.name), true)
    assert.equal(/sold/i.test(blob), false)
    assert.equal(thumbnailFromLink('https://www.youtube.com/watch?v=abcdefghijk'), 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')
    assert.equal(thumbnailFromLink('https://vimeo.com/123456'), null)
    assert.equal(thumbnailFromLink('https://example.com/still.jpg'), 'https://example.com/still.jpg')
  })

  it('builds a muted inline embed for a file, YouTube, and Vimeo', () => {
    const file = videoEmbed('https://example.com/larry.mp4')
    assert.equal(file?.kind, 'file')
    const youtube = videoEmbed('https://www.youtube.com/watch?v=abcdefghijk')
    assert.equal(youtube?.kind, 'youtube')
    assert.match(youtube?.src ?? '', /mute=1/)
    assert.match(youtube?.soundSrc ?? '', /mute=0/)
    const vimeo = videoEmbed('https://vimeo.com/123456')
    assert.equal(vimeo?.kind, 'vimeo')
    assert.match(vimeo?.src ?? '', /muted=1/)
    assert.equal(videoEmbed('http://example.com/larry.mp4'), null)
    assert.equal(videoEmbed('javascript:alert(1)'), null)
  })
})

describe('Wrapped top listings', () => {
  it('treats a missing list as empty and hides the slide', () => {
    const legacy = parseWrappedStats({ shoots: 4, topVideoTitle: 'Dawn' })
    assert.deepEqual(legacy.topListings, [])
    assert.deepEqual(parseWrappedStats('{"shoots":2}').topListings, [])
    const hidden = buildWrappedSlides(baseSlides({ shoots: 3 }))
    assert.equal(hidden.some((slide) => slide.kind === 'pack'), false)
  })

  it('keeps up to five cards, drops blanks, and rejects a bad image', () => {
    const parsed = parseWrappedStats({
      topListings: [
        { title: ' Heights Bungalow ', views: '48.2K', thumbnail: 'https://www.youtube.com/watch?v=abcdefghijk' },
        { title: '   ', views: '1', thumbnail: 'nope' },
        { title: 'Second', views: '12K views', thumbnail: '/wrapped/example-montrose.jpg' },
        { title: 'Third', views: '9', thumbnail: '' },
        { title: 'Fourth', views: '8', thumbnail: '' },
        { title: 'Fifth', views: '7', thumbnail: '' },
        { title: 'Sixth', views: '6', thumbnail: '' },
      ],
    })
    assert.equal(parsed.topListings.length, 5)
    assert.equal(parsed.topListings[0]?.title, 'Heights Bungalow')
    assert.equal(parsed.topListings.some((item) => item.title === 'Sixth'), false)
    const again = parseWrappedStats(serializeWrappedStats(parsed))
    assert.deepEqual(again.topListings, parsed.topListings)
    const slides = buildWrappedSlides(baseSlides({ topListings: parsed.topListings }))
    const pack = slides.find((slide) => slide.kind === 'pack')
    assert.equal(pack?.kind, 'pack')
    if (pack?.kind === 'pack') {
      assert.equal(pack.items[0]?.imageUrl, 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')
      assert.equal(/sold|days on market/i.test(JSON.stringify(pack)), false)
    }
    const bad = parseWrappedSave({
      published: false,
      headline: '',
      awardText: '',
      videoMessageUrl: '',
      shoots: '',
      videosDelivered: '',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      topListings: [{ title: 'Heights Bungalow', views: '48.2K', thumbnail: 'not a url' }],
      locks: { shoots: false, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(bad.ok, false)
    const saved = parseWrappedSave({
      published: false,
      headline: '',
      awardText: '',
      videoMessageUrl: '',
      shoots: '4',
      videosDelivered: '',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      topListings: [{ title: 'Heights Bungalow', views: '48.2K', thumbnail: 'https://example.com/house.jpg' }],
      locks: { shoots: true, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(saved.ok, true)
    if (saved.ok) {
      assert.equal(saved.value.stats.topListings[0]?.title, 'Heights Bungalow')
      assert.equal(saved.value.stats.topListings[0]?.views, '48.2K')
    }
    const drafts = listingDrafts(parsed.topListings.slice(0, 2))
    assert.equal(drafts.length, 5)
    assert.equal(drafts[2]?.title, '')
  })
})

describe('Wrapped shoots breakdown', () => {
  it('treats a missing breakdown as blank and clips a long one', () => {
    assert.equal(emptyWrappedStats().shootsDetail, '')
    assert.equal(parseWrappedStats({ shoots: 25, shootsOverridden: true }).shootsDetail, '')
    assert.equal(parseWrappedStats('{"shoots":14}').shootsDetail, '')
    assert.equal(parseWrappedStats({ shootsDetail: `  ${'a'.repeat(90)}  ` }).shootsDetail, 'a'.repeat(80))
    assert.equal(parseWrappedStats({ shootsDetail: '   ' }).shootsDetail, '')

    const saved = parseWrappedSave({
      published: false,
      headline: '',
      awardText: '',
      videoMessageUrl: '',
      shoots: '25',
      shootsDetail: '  15 as a team, 10 solo  ',
      videosDelivered: '',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      locks: { shoots: true, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(saved.ok, true)
    if (saved.ok) assert.equal(saved.value.stats.shootsDetail, '15 as a team, 10 solo')

    const omitted = parseWrappedSave({
      published: false,
      headline: '',
      awardText: '',
      videoMessageUrl: '',
      shoots: '25',
      videosDelivered: '',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      locks: { shoots: true, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(omitted.ok, true)
    if (omitted.ok) assert.equal(omitted.value.stats.shootsDetail, '')

    const tooLong = parseWrappedSave({
      published: false,
      headline: '',
      awardText: '',
      videoMessageUrl: '',
      shoots: '25',
      shootsDetail: `  ${'b'.repeat(90)}`,
      videosDelivered: '',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      locks: { shoots: false, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(tooLong.ok, true)
    if (tooLong.ok) assert.equal(tooLong.value.stats.shootsDetail, 'b'.repeat(80))
  })

  it('shows the breakdown under the shoots number and leaves a blank one off the slide', () => {
    const shown = slidesFromStats({
      year: WRAPPED_YEAR,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      headline: '',
      awardText: '',
      videoMessageUrl: null,
      stats: { ...emptyWrappedStats(), shoots: 25, shootsDetail: '15 as a team, 10 solo' },
      shareUrl: null,
    })
    const shoots = shown.find((slide) => slide.id === 'shoots')
    assert.equal(shoots?.kind, 'stat')
    if (shoots?.kind === 'stat') {
      assert.equal(shoots.value, '25')
      assert.equal(shoots.label, 'shoots together')
      assert.equal(shoots.detail, '15 as a team, 10 solo')
    }
    const share = shown.find((slide) => slide.id === 'share')
    assert.equal(share?.kind, 'share')
    if (share?.kind === 'share') assert.equal(JSON.stringify(share).includes('15 as a team'), false)

    const hidden = slidesFromStats({
      year: WRAPPED_YEAR,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      headline: '',
      awardText: '',
      videoMessageUrl: null,
      stats: { ...emptyWrappedStats(), shoots: 25, shootsDetail: '   ' },
      shareUrl: null,
    })
    const plain = hidden.find((slide) => slide.id === 'shoots')
    assert.equal(plain?.kind, 'stat')
    if (plain?.kind === 'stat') assert.equal(plain.detail, undefined)
  })

  it('keeps a saved breakdown in the editor fields', () => {
    const saved = exampleWrappedRecord()
    saved.stats.shootsDetail = '9 as a team, 5 solo'
    const fields = fieldsFromRecord(saved, {
      shoots: 14,
      videosDelivered: 22,
      reels: 9,
      walkthroughs: 11,
      typeFieldFound: true,
    })
    assert.equal(fields.shootsDetail, '9 as a team, 5 solo')
    const preview = slidesFromFields({
      year: WRAPPED_YEAR,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      fields,
      shareUrl: null,
    })
    const previewShoots = preview.find((slide) => slide.id === 'shoots')
    assert.equal(previewShoots?.kind, 'stat')
    if (previewShoots?.kind === 'stat') assert.equal(previewShoots.detail, '9 as a team, 5 solo')
    const cleared = fieldsFromRecord(null, {
      shoots: 14,
      videosDelivered: null,
      reels: null,
      walkthroughs: null,
      typeFieldFound: false,
    })
    assert.equal(cleared.shootsDetail, '')
  })
})

describe('Wrapped share card name', () => {
  function saveBody(extra: Record<string, unknown> = {}) {
    return {
      published: false,
      headline: '',
      awardText: '',
      videoMessageUrl: '',
      shoots: '14',
      videosDelivered: '',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      locks: { shoots: true, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false },
      ...extra,
    }
  }

  function shareOf(slides: ReturnType<typeof slidesFromStats>) {
    const share = slides.find((slide) => slide.id === 'share')
    assert.equal(share?.kind, 'share')
    if (share?.kind !== 'share') throw new Error('missing share slide')
    return share
  }

  it('defaults a missing choice to the person and stores business only for that exact value', () => {
    assert.equal(emptyWrappedStats().shareCardName, 'person')
    assert.equal(parseWrappedStats({ shoots: 14 }).shareCardName, 'person')
    assert.equal(parseWrappedStats('{"shoots":14}').shareCardName, 'person')
    assert.equal(parseWrappedStats({ shareCardName: 'business' }).shareCardName, 'business')
    assert.equal(parseWrappedStats({ shareCardName: '  business  ' }).shareCardName, 'business')
    assert.equal(parseWrappedStats({ shareCardName: 'Business' }).shareCardName, 'person')
    assert.equal(parseWrappedStats({ shareCardName: true }).shareCardName, 'person')
    const roundTrip = parseWrappedStats(serializeWrappedStats({ ...emptyWrappedStats(), shareCardName: 'business' }))
    assert.equal(roundTrip.shareCardName, 'business')

    const saved = parseWrappedSave(saveBody({ shareCardName: 'business' }))
    assert.equal(saved.ok, true)
    if (saved.ok) assert.equal(saved.value.stats.shareCardName, 'business')
    const omitted = parseWrappedSave(saveBody())
    assert.equal(omitted.ok, true)
    if (omitted.ok) assert.equal(omitted.value.stats.shareCardName, 'person')
    const junk = parseWrappedSave(saveBody({ shareCardName: 'company' }))
    assert.equal(junk.ok, true)
    if (junk.ok) assert.equal(junk.value.stats.shareCardName, 'person')
  })

  it('keeps the person on the share slide unless business name is chosen', () => {
    const person = slidesFromStats({
      year: WRAPPED_YEAR,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      headline: '',
      awardText: 'The early-morning specialist',
      videoMessageUrl: null,
      stats: emptyWrappedStats(),
      shareUrl: null,
    })
    const share = shareOf(person)
    assert.equal(share.clientName, 'Maya Reyes')
    assert.equal(share.company, 'Reyes Home Group')
    const credit = [share.company, share.clientName, '@prima.visual'].filter(Boolean).join('   ·   ')
    assert.equal(credit, 'Reyes Home Group   ·   Maya Reyes   ·   @prima.visual')
  })

  it('puts the company on the share slide and leaves the person on the other slides', () => {
    const stats = { ...exampleWrappedRecord().stats, shareCardName: 'business' as const }
    const slides = slidesFromStats({
      year: WRAPPED_YEAR,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      headline: exampleWrappedRecord().headline,
      awardText: exampleWrappedRecord().awardText,
      videoMessageUrl: 'https://example.com/larry.mp4',
      stats,
      shareUrl: 'https://example.com/wrapped/reyes-home-group',
    })
    const share = shareOf(slides)
    assert.equal(share.clientName, 'Reyes Home Group')
    assert.equal(share.company, '')
    assert.equal(share.award, 'The early-morning specialist')
    const credit = [share.company, share.clientName, '@prima.visual'].filter(Boolean).join('   ·   ')
    assert.equal(credit, 'Reyes Home Group   ·   @prima.visual')
    assert.equal(JSON.stringify(share).includes('Maya'), false)
    const intro = slides.find((slide) => slide.id === 'intro')
    assert.equal(intro?.kind, 'intro')
    if (intro?.kind === 'intro') {
      assert.equal(intro.clientName, 'Maya Reyes')
      assert.equal(intro.company, 'Reyes Home Group')
    }
    const message = slides.find((slide) => slide.id === 'message')
    assert.equal(message?.kind, 'video')
    if (message?.kind === 'video') assert.equal(message.title, 'For Maya')
    const pack = slides.find((slide) => slide.id === 'top-listings')
    assert.equal(pack?.kind, 'pack')
    if (pack?.kind === 'pack') {
      assert.equal(pack.clientName, 'Maya Reyes')
      assert.equal(pack.company, 'Reyes Home Group')
    }
  })

  it('falls back to the person when business name is set and the company is blank', () => {
    for (const company of ['', '   ']) {
      const slides = slidesFromStats({
        year: WRAPPED_YEAR,
        clientName: '  Maya Reyes  ',
        company,
        headline: '',
        awardText: '',
        videoMessageUrl: null,
        stats: { ...emptyWrappedStats(), shareCardName: 'business' },
        shareUrl: null,
      })
      const share = shareOf(slides)
      assert.equal(share.clientName, 'Maya Reyes')
      assert.equal(share.company, '')
      const intro = slides.find((slide) => slide.id === 'intro')
      if (intro?.kind === 'intro') assert.equal(intro.clientName, 'Maya Reyes')
    }
  })

  it('previews the editor choice on the share slide and keeps it with the saved row', () => {
    const saved = exampleWrappedRecord()
    saved.stats.shareCardName = 'business'
    const fields = fieldsFromRecord(saved, {
      shoots: 14,
      videosDelivered: 22,
      reels: 9,
      walkthroughs: 11,
      typeFieldFound: true,
    })
    assert.equal(fields.shareCardName, 'business')
    const preview = slidesFromFields({
      year: WRAPPED_YEAR,
      clientName: WRAPPED_EXAMPLE.name,
      company: WRAPPED_EXAMPLE.company,
      fields,
      shareUrl: null,
    })
    const share = shareOf(preview)
    assert.equal(share.clientName, 'Reyes Home Group')
    assert.equal(JSON.stringify(share).includes('Maya'), false)
    const cleared = fieldsFromRecord(null, {
      shoots: 14,
      videosDelivered: null,
      reels: null,
      walkthroughs: null,
      typeFieldFound: false,
    })
    assert.equal(cleared.shareCardName, 'person')
  })
})

describe('Wrapped editor locks', () => {
  it('keeps a manual number when the suggestion changes', () => {
    const saved = exampleWrappedRecord()
    saved.stats.shoots = 9
    saved.stats.shootsOverridden = true
    saved.stats.videosDeliveredOverridden = false
    saved.stats.reelsOverridden = false
    saved.stats.walkthroughsOverridden = false
    const fields = fieldsFromRecord(saved, {
      shoots: 14,
      videosDelivered: 22,
      reels: 9,
      walkthroughs: 11,
      typeFieldFound: true,
    })
    assert.equal(fields.shoots, '9')
    assert.equal(fields.locks.shoots, true)
    assert.equal(fields.videosDelivered, '22')
    const refreshed = fillUnlocked(fields, {
      shoots: 20,
      videosDelivered: 30,
      reels: 12,
      walkthroughs: 15,
      typeFieldFound: true,
    })
    assert.equal(refreshed.shoots, '9')
    assert.equal(refreshed.videosDelivered, '30')
    assert.equal(refreshed.reels, '12')
  })

  it('rejects a bad video link and stores lock flags with the numbers', () => {
    const bad = parseWrappedSave({
      published: true,
      headline: 'Hello',
      awardText: '',
      videoMessageUrl: 'http://example.com/larry.mp4',
      shoots: '9',
      videosDelivered: '22',
      reels: '',
      walkthroughs: '',
      neighborhoods: 'The Heights',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      locks: { shoots: true, videosDelivered: false, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(bad.ok, false)
    const saved = parseWrappedSave({
      published: false,
      headline: '  Your year on film. ',
      awardText: '',
      videoMessageUrl: '',
      shoots: '9',
      videosDelivered: '',
      reels: 'nope',
      walkthroughs: '',
      neighborhoods: 'The Heights\n\nMontrose',
      topVideoTitle: 'Cortlandt at dawn',
      topVideoDetail: '',
      topVideoThumbnail: 'not a url',
      listingsFilmed: '14',
      locks: { shoots: true, videosDelivered: true, reels: false, walkthroughs: false, topVideo: true },
    })
    assert.equal(saved.ok, false)
    const good = parseWrappedSave({
      published: true,
      headline: 'Your year on film.',
      awardText: 'The early-morning specialist',
      videoMessageUrl: 'https://youtu.be/abcdefghijk',
      shoots: '9',
      videosDelivered: '',
      reels: '',
      walkthroughs: '',
      neighborhoods: 'The Heights\nMontrose',
      topVideoTitle: 'Cortlandt at dawn',
      topVideoDetail: 'March 2, 2026',
      topVideoThumbnail: 'https://www.youtube.com/watch?v=abcdefghijk',
      listingsFilmed: '14',
      locks: { shoots: true, videosDelivered: true, reels: false, walkthroughs: false, topVideo: true },
    })
    assert.equal(good.ok, true)
    if (good.ok) {
      assert.equal(good.value.stats.shoots, 9)
      assert.equal(good.value.stats.shootsOverridden, true)
      assert.equal(good.value.stats.videosDelivered, null)
      assert.equal(good.value.stats.videosDeliveredOverridden, true)
      assert.deepEqual(good.value.stats.neighborhoods, ['The Heights', 'Montrose'])
      assert.equal(good.value.videoMessageUrl, 'https://youtu.be/abcdefghijk')
      assert.equal(good.value.stats.listingsFilmed, 14)
      assert.equal(good.value.stats.topVideoThumbnail, 'https://www.youtube.com/watch?v=abcdefghijk')
    }
  })
})

describe('Wrapped share links', () => {
  it('stores a hash, survives a content save, and dies when revoked', async () => {
    const store = new MemoryStore()
    const client = await store.createClient(clientInput())
    const draft = parseWrappedSave({
      published: true,
      headline: 'Your year on film.',
      awardText: '',
      videoMessageUrl: '',
      shoots: '4',
      videosDelivered: '6',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      locks: { shoots: true, videosDelivered: true, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(draft.ok, true)
    if (!draft.ok) return
    await store.saveWrapped(client.id, WRAPPED_YEAR, draft.value)
    const token = await issueWrappedShare(store, client.id, WRAPPED_YEAR, SECRET)
    assert.equal(JSON.stringify(store.data).includes(token), false)
    const found = await findWrappedShare(store, token)
    assert.equal(found?.client.name, 'Maya Reyes')
    assert.equal(found?.wrapped.published, true)
    const again = parseWrappedSave({
      published: true,
      headline: 'Updated',
      awardText: '',
      videoMessageUrl: '',
      shoots: '4',
      videosDelivered: '8',
      reels: '',
      walkthroughs: '',
      neighborhoods: '',
      topVideoTitle: '',
      topVideoDetail: '',
      topVideoThumbnail: '',
      listingsFilmed: '',
      locks: { shoots: true, videosDelivered: true, reels: false, walkthroughs: false, topVideo: false },
    })
    assert.equal(again.ok, true)
    if (!again.ok) return
    const saved = await store.saveWrapped(client.id, WRAPPED_YEAR, again.value)
    assert.equal(readWrappedShareToken(saved, SECRET), token)
    assert.equal(saved.stats.videosDelivered, 8)
    await revokeWrappedShare(store, client.id, WRAPPED_YEAR)
    assert.equal(await findWrappedShare(store, token), null)
    await store.deleteClient(client.id)
    assert.equal(store.data.wrapped.length, 0)
  })
})
