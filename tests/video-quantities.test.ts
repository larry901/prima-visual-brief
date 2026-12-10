import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { changedBriefFields } from '../lib/brief-logic'
import { buildBriefEmailHtml } from '../lib/email'
import { buildNotionMarkdown } from '../lib/notion-copy'
import {
  MAX_VIDEO_QUANTITY,
  canonicalVideoQuantities,
  countVideoDeliverables,
  parseVideoSelection,
  quantityFor,
  readVideoQuantities,
  videoTypeLabel,
} from '../lib/video-quantities'

const listing = ['Listing Tour', 'Agent Intro']

describe('video quantities', () => {
  it('reads a missing count as 1 and labels only counts above 1', () => {
    assert.equal(quantityFor('Listing Tour', null), 1)
    assert.equal(quantityFor('Listing Tour', {}), 1)
    assert.equal(quantityFor('Listing Tour', readVideoQuantities(null)), 1)
    assert.equal(quantityFor('Listing Tour', readVideoQuantities(undefined)), 1)
    assert.equal(quantityFor('Listing Tour', readVideoQuantities('')), 1)
    assert.equal(quantityFor('Listing Tour', readVideoQuantities('not json')), 1)
    assert.equal(videoTypeLabel('Listing Tour', null), 'Listing Tour')
    assert.equal(videoTypeLabel('Listing Video', { 'Listing Video': 2 }), 'Listing Video x2')
    assert.equal(videoTypeLabel('Listing Tour', { 'Listing Tour': 1 }), 'Listing Tour')
    assert.equal(videoTypeLabel('Agent Intro', { 'Listing Tour': 2 }).includes('x'), false)
  })

  it('drops counts that are not a whole number from 1 to the max', () => {
    const parsed = readVideoQuantities('{"Listing Tour":2,"Agent Intro":0,"Custom":1.5,"Neighborhood Tour":11,"Just Listed / Just Sold":"2"}')
    assert.deepEqual(parsed, { 'Listing Tour': 2 })
    assert.equal(quantityFor('Agent Intro', parsed), 1)
    assert.equal(MAX_VIDEO_QUANTITY, 10)
  })

  it('counts two listing videos as two deliverables', () => {
    assert.equal(countVideoDeliverables(listing, { 'Listing Tour': 2 }), 3)
    assert.equal(countVideoDeliverables(listing, null), 2)
    assert.equal(countVideoDeliverables(['Listing Video'], { 'Listing Video': 2 }), 2)
  })

  it('accepts a missing map as 1 and rejects a bad count on a selected type only', () => {
    const omitted = parseVideoSelection(listing, undefined)
    assert.equal(omitted.ok, true)
    if (omitted.ok) assert.deepEqual(omitted.value.videoQuantities, { 'Listing Tour': 1, 'Agent Intro': 1 })

    const missingKey = parseVideoSelection(listing, { 'Listing Tour': 2 })
    assert.equal(missingKey.ok, true)
    if (missingKey.ok) {
      assert.deepEqual(missingKey.value.videoQuantities, { 'Listing Tour': 2, 'Agent Intro': 1 })
    }

    const extra = parseVideoSelection(['Listing Tour'], { 'Listing Tour': 2, Custom: 4 })
    assert.equal(extra.ok, true)
    if (extra.ok) assert.deepEqual(extra.value.videoQuantities, { 'Listing Tour': 2 })

    const ignoredBad = parseVideoSelection(['Listing Tour'], { 'Listing Tour': 2, Custom: 0 })
    assert.equal(ignoredBad.ok, true)

    for (const bad of [0, 11, 1.5, '2', true, -1]) {
      const parsed = parseVideoSelection(['Listing Tour'], { 'Listing Tour': bad })
      assert.equal(parsed.ok, false)
      if (!parsed.ok) assert.match(parsed.error, /1 to 10/)
    }

    assert.equal(parseVideoSelection([], {}).ok, false)
    assert.equal(parseVideoSelection('Listing Tour', {}).ok, false)
    assert.equal(parseVideoSelection(['Listing Tour'], []).ok, false)
    assert.equal(parseVideoSelection(['  Listing Tour  ', 'Listing Tour'], null).ok, true)
    const trimmed = parseVideoSelection(['  Listing Tour  '], null)
    if (trimmed.ok) assert.deepEqual(trimmed.value.videoTypes, ['Listing Tour'])
  })

  it('treats an older brief and an all-ones save as the same quantities', () => {
    assert.equal(canonicalVideoQuantities(null), canonicalVideoQuantities('{"Listing Tour":1,"Agent Intro":1}'))
    assert.equal(
      canonicalVideoQuantities('{"Agent Intro":2,"Listing Tour":2}'),
      canonicalVideoQuantities('{"Listing Tour":2,"Agent Intro":2}'),
    )
    const before = { video_types: '["Listing Tour"]', video_quantities: null }
    const same = { video_types: '["Listing Tour"]', video_quantities: '{"Listing Tour":1}' }
    assert.deepEqual(changedBriefFields(before, same), [])
    const raised = { video_types: '["Listing Tour"]', video_quantities: '{"Listing Tour":2}' }
    assert.deepEqual(changedBriefFields(before, raised), ['Video quantities'])
  })

  it('shows the count in Notion copy and the brief email, with no suffix at 1', () => {
    const quantities = { 'Listing Tour': 2, 'Agent Intro': 1 }
    const notion = buildNotionMarkdown({
      agentName: 'Maya Chen',
      propertyAddress: '12 Oak St',
      shootDate: '2026-11-14T18:00:00.000Z',
      submittedAt: '2026-11-01T18:00:00.000Z',
      videoTypes: listing,
      videoQuantities: quantities,
      videoDetails: {},
      driveLink: null,
      assetNotes: null,
    })
    assert.match(notion, /## Listing Tour x2/)
    assert.match(notion, /## Agent Intro$/)
    assert.equal(notion.includes('x1'), false)
    assert.equal(notion.includes('Agent Intro x'), false)

    const one = buildNotionMarkdown({
      agentName: 'Maya Chen',
      propertyAddress: '12 Oak St',
      shootDate: '2026-11-14T18:00:00.000Z',
      submittedAt: '2026-11-01T18:00:00.000Z',
      videoTypes: ['Listing Tour'],
      videoType: 'Listing Tour',
      videoQuantities: { 'Listing Tour': 2 },
      videoDetails: { 'Listing Tour': { script: 'Slow pan' } },
      driveLink: null,
      assetNotes: null,
    })
    assert.match(one, /^# Listing Tour x2 — 12 Oak St/)

    const html = buildBriefEmailHtml({
      clientName: 'maya.chen@example.com',
      agentName: 'Maya Chen',
      propertyAddress: '12 Oak St',
      shootDate: '2026-11-14',
      agentOnSite: 'Yes',
      videoTypes: listing,
      videoQuantities: quantities,
      videoDetails: {},
      fileNames: [],
    })
    assert.match(html, /Listing Tour x2/)
    assert.match(html, />Agent Intro</)
    assert.equal(html.includes('x1'), false)
    assert.equal(html.includes('Agent Intro x'), false)
  })
})
