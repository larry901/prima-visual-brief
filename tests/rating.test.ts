import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { MemoryStore } from '../lib/portal/memory-store'
import {
  addCalendarMonths,
  clientShouldSeeRatingPrompt,
  dismissRatingPrompt,
  formatRatingAverage,
  offerGoogleReview,
  parseRatingSubmission,
  ratingCooldownElapsed,
  ratingPromptDue,
  readGoogleReviewUrl,
  recordGoogleReviewClick,
  submitClientRating,
  summarizeRatings,
  type RatingPromptAppointment,
} from '../lib/portal/rating'
import type { NewAppointment } from '../lib/portal/types'

const REVIEW_URL = 'https://example.com/review'
const NOW = new Date('2026-06-15T18:00:00.000Z')

function shoot(overrides: Partial<RatingPromptAppointment> = {}): RatingPromptAppointment {
  return {
    createdAt: '2026-06-01T15:00:00.000Z',
    startAt: '2026-06-20T15:00:00.000Z',
    status: 'scheduled',
    needsReview: false,
    appointmentType: 'Listing Shoot',
    ...overrides,
  }
}

function due(
  appointments: RatingPromptAppointment[],
  lastPromptedAt: string | null = null,
  now = NOW,
) {
  return ratingPromptDue({ appointments, lastPromptedAt, now })
}

async function clientWithShoot(createdAt = '2026-06-01T15:00:00.000Z', startAt = '2026-08-01T15:00:00.000Z') {
  const store = new MemoryStore()
  const client = await store.createClient({
    name: 'Maya Chen',
    email: 'maya.chen@example.com',
    company: 'Harbor & Co Realty',
    kind: 'subscription',
    planSize: 4,
    renewalDate: '2026-12-15',
    schedulingLink: null,
    active: true,
    frameioUrl: null,
  })
  const row: NewAppointment = {
    clientId: client.id,
    acuityAppointmentId: 'example-shoot-1',
    appointmentType: 'Listing Shoot',
    startAt,
    status: 'scheduled',
    source: 'acuity_email',
    clientEmail: client.email,
    clientName: client.name,
    rawSubject: null,
    needsReview: false,
    reviewReason: null,
  }
  const appointment = await store.insertAppointment(row)
  appointment.createdAt = createdAt
  return { store, client, appointment }
}

describe('rating prompt trigger', () => {
  it('asks when an upcoming shoot has never been asked about', () => {
    assert.equal(due([shoot()]), true)
    assert.equal(due([shoot({ createdAt: null })]), true)
  })

  it('skips past shoots, cancellations, discovery calls, and rows waiting for review', () => {
    assert.equal(due([shoot({ startAt: '2026-06-01T15:00:00.000Z' })]), false)
    assert.equal(due([shoot({ status: 'cancelled' })]), false)
    assert.equal(due([shoot({ needsReview: true })]), false)
    assert.equal(due([shoot({ appointmentType: 'Discovery Call' })]), false)
    assert.equal(due([shoot({ appointmentType: 'Discovery' })]), false)
    assert.equal(due([shoot({ status: 'rescheduled' })]), true)
  })

  it('does not ask again inside three calendar months, even for a newer shoot', () => {
    const asked = '2026-05-15T18:00:00.000Z'
    assert.equal(due([shoot({ createdAt: '2026-06-10T15:00:00.000Z' })], asked), false)
    assert.equal(ratingCooldownElapsed(asked, NOW), false)
  })

  it('asks again after three months only when a newer upcoming shoot exists', () => {
    const asked = '2026-01-15T18:00:00.000Z'
    assert.equal(ratingCooldownElapsed(asked, new Date('2026-04-15T17:59:59.999Z')), false)
    assert.equal(ratingCooldownElapsed(asked, new Date('2026-04-15T18:00:00.000Z')), true)
    assert.equal(due([shoot({ createdAt: '2026-01-01T15:00:00.000Z' })], asked), false)
    assert.equal(due([shoot({ createdAt: '2026-05-01T15:00:00.000Z' })], asked), true)
  })

  it('clamps the cooldown month so January 31 lands on the last valid day', () => {
    const prompted = new Date('2026-01-31T12:00:00.000Z')
    const ready = addCalendarMonths(prompted, 3)
    assert.equal(ready.toISOString(), '2026-04-30T12:00:00.000Z')
    assert.equal(ratingCooldownElapsed(prompted.toISOString(), new Date('2026-04-29T12:00:00.000Z')), false)
    assert.equal(ratingCooldownElapsed(prompted.toISOString(), ready), true)
  })
})

describe('google review link', () => {
  it('accepts an http(s) url and ignores everything else', () => {
    assert.equal(readGoogleReviewUrl('  https://example.com/review  '), 'https://example.com/review')
    assert.equal(readGoogleReviewUrl('http://example.com/review'), 'http://example.com/review')
    assert.equal(readGoogleReviewUrl(''), null)
    assert.equal(readGoogleReviewUrl('   '), null)
    assert.equal(readGoogleReviewUrl(undefined), null)
    assert.equal(readGoogleReviewUrl('not a url'), null)
    assert.equal(readGoogleReviewUrl('javascript:alert(1)'), null)
  })

  it('offers the link at every star rating until it has been opened once', () => {
    for (const stars of [1, 2, 3, 4, 5]) {
      assert.equal(offerGoogleReview({ stars, googleReviewUrl: REVIEW_URL, googleReviewClickedAt: null }), true)
    }
    assert.equal(offerGoogleReview({ stars: 1, googleReviewUrl: null, googleReviewClickedAt: null }), false)
    assert.equal(offerGoogleReview({ stars: 5, googleReviewUrl: REVIEW_URL, googleReviewClickedAt: '2026-01-01T00:00:00.000Z' }), false)
  })
})

describe('rating submission', () => {
  it('requires an integer star rating and a short note', () => {
    assert.equal(parseRatingSubmission(null).ok, false)
    assert.equal(parseRatingSubmission({ stars: 0 }).ok, false)
    assert.equal(parseRatingSubmission({ stars: 6 }).ok, false)
    assert.equal(parseRatingSubmission({ stars: 4.5 }).ok, false)
    assert.equal(parseRatingSubmission({ stars: '5' }).ok, false)
    const trimmed = parseRatingSubmission({ stars: 4, note: '  Morning light.  ' })
    assert.equal(trimmed.ok, true)
    if (trimmed.ok) assert.equal(trimmed.note, 'Morning light.')
    const empty = parseRatingSubmission({ stars: 2 })
    assert.equal(empty.ok, true)
    if (empty.ok) assert.equal(empty.note, '')
    assert.equal(parseRatingSubmission({ stars: 3, note: 'x'.repeat(1001) }).ok, false)
  })

  it('stores a private rating, then refuses another until the window opens', async () => {
    const { store, client } = await clientWithShoot()
    const saved = await submitClientRating(
      store,
      client.id,
      { stars: 1, note: '  The crew was kind.  ' },
      new Date('2026-06-15T18:00:00.000Z'),
      REVIEW_URL,
    )
    assert.equal(saved.ok, true)
    if (!saved.ok) return
    assert.equal(saved.rating.stars, 1)
    assert.equal(saved.rating.note, 'The crew was kind.')
    assert.equal(saved.rating.googleReviewClicked, false)
    assert.equal(saved.googleReviewUrl, REVIEW_URL)
    const state = await store.getRatingState(client.id)
    assert.equal(state.lastPromptedAt, '2026-06-15T18:00:00.000Z')
    const again = await submitClientRating(
      store,
      client.id,
      { stars: 5, note: '' },
      new Date('2026-06-15T18:05:00.000Z'),
      REVIEW_URL,
    )
    assert.equal(again.ok, false)
    if (!again.ok) assert.equal(again.status, 409)
    assert.equal((await store.listClientRatings()).length, 1)
  })

  it('hides the Google button when the url is unset, including a five-star rating', async () => {
    const { store, client } = await clientWithShoot()
    const saved = await submitClientRating(
      store,
      client.id,
      { stars: 5, note: '' },
      new Date('2026-06-15T18:00:00.000Z'),
      null,
    )
    assert.equal(saved.ok, true)
    if (saved.ok) assert.equal(saved.googleReviewUrl, null)
  })

  it('records one Google open and never offers the button again', async () => {
    const { store, client, appointment } = await clientWithShoot('2025-12-15T15:00:00.000Z')
    const first = await submitClientRating(
      store,
      client.id,
      { stars: 2, note: '' },
      new Date('2026-01-15T18:00:00.000Z'),
      REVIEW_URL,
    )
    assert.equal(first.ok, true)
    if (!first.ok) return
    assert.equal(first.googleReviewUrl, REVIEW_URL)
    const opened = await recordGoogleReviewClick(store, client.id, first.rating.id, new Date('2026-01-15T18:05:00.000Z'), REVIEW_URL)
    assert.equal(opened.ok, true)
    if (opened.ok) assert.equal(opened.url, REVIEW_URL)
    const againClick = await recordGoogleReviewClick(store, client.id, first.rating.id, new Date('2026-02-01T18:00:00.000Z'), REVIEW_URL)
    assert.equal(againClick.ok, true)
    const state = await store.getRatingState(client.id)
    assert.equal(state.googleReviewClickedAt, '2026-01-15T18:05:00.000Z')
    const stored = (await store.listClientRatings())[0]
    assert.equal(stored.googleReviewClicked, true)

    appointment.createdAt = '2026-05-01T15:00:00.000Z'
    const later = await submitClientRating(
      store,
      client.id,
      { stars: 5, note: 'Still great.' },
      new Date('2026-05-02T18:00:00.000Z'),
      REVIEW_URL,
    )
    assert.equal(later.ok, true)
    if (later.ok) assert.equal(later.googleReviewUrl, null)
  })

  it('does not record a Google open for another client or without a url', async () => {
    const { store, client } = await clientWithShoot()
    const other = await store.createClient({
      name: 'Andre Walsh',
      email: 'andre.walsh@example.com',
      company: 'Walsh Group',
      kind: 'project',
      planSize: null,
      renewalDate: null,
      schedulingLink: null,
      active: true,
      frameioUrl: null,
    })
    const saved = await submitClientRating(store, client.id, { stars: 4 }, new Date('2026-06-15T18:00:00.000Z'), REVIEW_URL)
    assert.equal(saved.ok, true)
    if (!saved.ok) return
    const foreign = await recordGoogleReviewClick(store, other.id, saved.rating.id, NOW, REVIEW_URL)
    assert.equal(foreign.ok, false)
    if (!foreign.ok) assert.equal(foreign.status, 404)
    const unset = await recordGoogleReviewClick(store, client.id, saved.rating.id, NOW, null)
    assert.equal(unset.ok, false)
    if (!unset.ok) assert.equal(unset.status, 404)
    assert.equal((await store.listClientRatings())[0].googleReviewClicked, false)
    assert.equal((await store.getRatingState(client.id)).googleReviewClickedAt, null)
  })

  it('treats a dismiss as being asked and does not store a rating', async () => {
    const { store, client } = await clientWithShoot()
    assert.equal(await clientShouldSeeRatingPrompt(store, client.id, new Date('2026-06-15T18:00:00.000Z')), true)
    await dismissRatingPrompt(store, client.id, new Date('2026-06-15T18:00:00.000Z'))
    assert.equal((await store.listClientRatings()).length, 0)
    assert.equal((await store.getRatingState(client.id)).lastPromptedAt, '2026-06-15T18:00:00.000Z')
    assert.equal(await clientShouldSeeRatingPrompt(store, client.id, new Date('2026-07-01T18:00:00.000Z')), false)
  })

  it('drops ratings when the client is removed', async () => {
    const { store, client } = await clientWithShoot()
    await submitClientRating(store, client.id, { stars: 3, note: 'Note' }, NOW, null)
    await store.deleteClient(client.id)
    assert.equal((await store.listClientRatings()).length, 0)
    assert.equal((await store.getRatingState(client.id)).lastPromptedAt, null)
  })
})

describe('staff rating summary', () => {
  it('averages every rating and keeps the newest one per client', () => {
    const summary = summarizeRatings([
      { id: 1, clientId: 7, stars: 2, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 2, clientId: 7, stars: 5, createdAt: '2026-03-01T00:00:00.000Z' },
      { id: 3, clientId: 8, stars: 4, createdAt: '2026-02-01T00:00:00.000Z' },
    ])
    assert.equal(summary.count, 3)
    assert.equal(summary.average, 3.7)
    assert.deepEqual(summary.byClient.get(7), { latestStars: 5, average: 3.5, count: 2 })
    assert.deepEqual(summary.byClient.get(8), { latestStars: 4, average: 4, count: 1 })
    assert.equal(formatRatingAverage(5), '5')
    assert.equal(formatRatingAverage(3.7), '3.7')
    assert.equal(summarizeRatings([]).average, null)
  })

  it('lists stored ratings newest first', async () => {
    const { store, client } = await clientWithShoot('2025-12-01T00:00:00.000Z')
    await submitClientRating(store, client.id, { stars: 3, note: 'First' }, new Date('2026-01-01T00:00:00.000Z'), null)
    const appointment = (await store.listAppointmentsForClient(client.id))[0]
    appointment.createdAt = '2026-05-01T00:00:00.000Z'
    await submitClientRating(store, client.id, { stars: 5, note: 'Second' }, new Date('2026-05-02T00:00:00.000Z'), null)
    const notes = (await store.listClientRatings()).map((rating) => rating.note)
    assert.deepEqual(notes, ['Second', 'First'])
  })
})

describe('rating prompt does not email', () => {
  it('does not import mail from the rating path', () => {
    const files = [
      'lib/portal/rating.ts',
      'app/portal/RatingPrompt.tsx',
      'app/api/portal/rating/route.ts',
      'app/api/portal/rating/dismiss/route.ts',
      'app/api/portal/rating/google/route.ts',
    ]
    for (const file of files) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
      assert.equal(/resend|lib\/email|lib\/portal\/mail|lib\/portal\/email/.test(source), false, file)
    }
  })
})
