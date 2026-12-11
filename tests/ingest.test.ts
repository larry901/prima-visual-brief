import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MemoryStore } from '../lib/portal/memory-store'
import { applyIngestEvent, handleAcuityIngest, parseIngestBody, type IngestEvent } from '../lib/portal/ingest'
import type { IngestStore } from '../lib/portal/types'

const START = '2026-11-18T16:00:00.000Z'
const LATER = '2026-11-20T16:00:00.000Z'

function event(overrides: Partial<IngestEvent> = {}): IngestEvent {
  return {
    event: 'new',
    client_email: 'Maya.Chen@example.com',
    client_name: 'Maya Chen',
    appointment_type: 'Listing Shoot',
    start: START,
    acuity_appointment_id: 'acuity-1',
    raw_subject: 'New Appointment: Listing Shoot with Maya Chen',
    ...overrides,
  }
}

async function roster() {
  const store = new MemoryStore()
  await store.createClient({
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
  return store
}

describe('acuity ingest', () => {
  it('creates a shoot, then treats the same payload as unchanged', async () => {
    const store = await roster()
    const created = await applyIngestEvent(event(), store)
    const again = await applyIngestEvent(event(), store)
    assert.equal(created.action, 'created')
    assert.equal(created.needs_review, false)
    assert.equal(again.action, 'unchanged')
    assert.equal(again.appointment_id, created.appointment_id)
    assert.equal(store.data.appointments.length, 1)
    assert.equal(store.data.appointments[0].clientEmail, 'maya.chen@example.com')
    assert.equal(store.data.appointments[0].status, 'scheduled')
  })

  it('reschedules by acuity id and does not let a repeated new event rewind it', async () => {
    const store = await roster()
    await applyIngestEvent(event(), store)
    const moved = await applyIngestEvent(event({ event: 'rescheduled', start: LATER, raw_subject: 'Appointment Rescheduled: Listing Shoot' }), store)
    assert.equal(moved.action, 'updated')
    assert.equal(store.data.appointments[0].status, 'rescheduled')
    assert.equal(store.data.appointments[0].startAt, LATER)
    const replay = await applyIngestEvent(event(), store)
    assert.equal(replay.action, 'unchanged')
    assert.equal(store.data.appointments[0].startAt, LATER)
    assert.equal(store.data.appointments.length, 1)
  })

  it('cancels by acuity id and ignores a later new event for that id', async () => {
    const store = await roster()
    await applyIngestEvent(event(), store)
    const cancelled = await applyIngestEvent(event({ event: 'cancelled' }), store)
    const again = await applyIngestEvent(event({ event: 'cancelled' }), store)
    const revived = await applyIngestEvent(event(), store)
    assert.equal(cancelled.action, 'updated')
    assert.equal(again.action, 'unchanged')
    assert.equal(revived.action, 'unchanged')
    assert.equal(store.data.appointments[0].status, 'cancelled')
  })

  it('keeps unmatched emails for review instead of dropping them', async () => {
    const store = await roster()
    const first = await applyIngestEvent(event({
      client_email: 'jordan.guest@example.com',
      client_name: 'Jordan Guest',
      acuity_appointment_id: 'acuity-guest',
    }), store)
    const second = await applyIngestEvent(event({
      client_email: 'jordan.guest@example.com',
      client_name: 'Jordan Guest',
      acuity_appointment_id: 'acuity-guest',
    }), store)
    assert.equal(first.action, 'created')
    assert.equal(first.needs_review, true)
    assert.equal(first.review_reason, 'unmatched_client')
    assert.equal(second.action, 'unchanged')
    const review = await store.listNeedsReview()
    assert.equal(review.length, 1)
    assert.equal(review[0].clientId, null)
  })

  it('updates the only open appointment when a reschedule has no acuity id', async () => {
    const store = await roster()
    await applyIngestEvent(event({ acuity_appointment_id: undefined }), store)
    const moved = await applyIngestEvent(event({
      event: 'rescheduled',
      start: LATER,
      acuity_appointment_id: undefined,
    }), store)
    const replay = await applyIngestEvent(event({
      event: 'rescheduled',
      start: LATER,
      acuity_appointment_id: undefined,
    }), store)
    assert.equal(moved.action, 'updated')
    assert.equal(replay.action, 'unchanged')
    assert.equal(store.data.appointments.length, 1)
    assert.equal(store.data.appointments[0].startAt, LATER)
  })

  it('does not guess when several shoots could match a reschedule', async () => {
    const store = await roster()
    await applyIngestEvent(event({ acuity_appointment_id: undefined, start: START }), store)
    await applyIngestEvent(event({ acuity_appointment_id: undefined, start: '2026-11-19T16:00:00.000Z' }), store)
    const ambiguous = await applyIngestEvent(event({
      event: 'rescheduled',
      start: LATER,
      acuity_appointment_id: undefined,
    }), store)
    assert.equal(ambiguous.needs_review, true)
    assert.equal(ambiguous.review_reason, 'ambiguous_reschedule')
    const open = await store.listOpenAppointments('maya.chen@example.com', 'Listing Shoot')
    assert.equal(open.length, 2)
    assert.ok(open.every((row) => row.startAt !== LATER))
  })

  it('stores a property address and keeps it when a later event omits it', async () => {
    const store = await roster()
    const created = await applyIngestEvent(event({ location: '  1426 Cortlandt St  ' }), store)
    assert.equal(created.action, 'created')
    assert.equal(store.data.appointments[0].location, '1426 Cortlandt St')
    const replay = await applyIngestEvent(event({ location: '1426 Cortlandt St' }), store)
    assert.equal(replay.action, 'unchanged')

    const moved = await applyIngestEvent(event({ event: 'rescheduled', start: LATER }), store)
    assert.equal(moved.action, 'updated')
    assert.equal(store.data.appointments[0].location, '1426 Cortlandt St')
    assert.equal(store.data.appointments[0].startAt, LATER)

    const relocated = await applyIngestEvent(event({ event: 'rescheduled', start: LATER, location: '88 Yale St' }), store)
    assert.equal(relocated.action, 'updated')
    assert.equal(store.data.appointments[0].location, '88 Yale St')
    const samePlace = await applyIngestEvent(event({ event: 'rescheduled', start: LATER, location: '88 Yale St' }), store)
    assert.equal(samePlace.action, 'unchanged')

    const blank = await applyIngestEvent(event({ location: '   ' }), store)
    assert.equal(blank.action, 'unchanged')
    assert.equal(store.data.appointments[0].location, '88 Yale St')
    assert.equal(store.data.appointments[0].status, 'rescheduled')

    const cleared = await applyIngestEvent(event({ location: null }), store)
    assert.equal(cleared.action, 'updated')
    assert.equal(store.data.appointments[0].location, null)
    assert.equal(store.data.appointments[0].status, 'rescheduled')
  })

  it('keeps the address when a reschedule email has no acuity id', async () => {
    const store = await roster()
    await applyIngestEvent(event({ acuity_appointment_id: undefined, location: '12 Oak St' }), store)
    const moved = await applyIngestEvent(event({
      event: 'rescheduled',
      start: LATER,
      acuity_appointment_id: undefined,
    }), store)
    assert.equal(moved.action, 'updated')
    assert.equal(store.data.appointments.length, 1)
    assert.equal(store.data.appointments[0].startAt, LATER)
    assert.equal(store.data.appointments[0].location, '12 Oak St')
  })

  it('fills in an address on a repeated new booking and does not wipe it when cancelled', async () => {
    const store = await roster()
    await applyIngestEvent(event(), store)
    const filled = await applyIngestEvent(event({ location: '12 Oak St' }), store)
    assert.equal(filled.action, 'updated')
    assert.equal(store.data.appointments[0].location, '12 Oak St')
    const cancelled = await applyIngestEvent(event({ event: 'cancelled' }), store)
    assert.equal(cancelled.action, 'updated')
    assert.equal(store.data.appointments[0].status, 'cancelled')
    assert.equal(store.data.appointments[0].location, '12 Oak St')
  })

  it('accepts property_address as the booking location and rejects a non-string', () => {
    const fromAlias = parseIngestBody({ ...event(), property_address: '  88 Yale St  ' })
    assert.equal(fromAlias.ok, true)
    if (fromAlias.ok) assert.equal(fromAlias.value.location, '88 Yale St')

    const locationWins = parseIngestBody({ ...event(), location: '12 Oak St', property_address: '88 Yale St' })
    assert.equal(locationWins.ok, true)
    if (locationWins.ok) assert.equal(locationWins.value.location, '12 Oak St')

    const omitted = parseIngestBody(event())
    assert.equal(omitted.ok, true)
    if (omitted.ok) assert.equal(omitted.value.location, undefined)

    const badLocation = parseIngestBody({ ...event(), location: 12 })
    assert.equal(badLocation.ok, false)
    const badAddress = parseIngestBody({ ...event(), property_address: { street: '12 Oak' } })
    assert.equal(badAddress.ok, false)
  })

  it('matches a natural-key replay of a new booking', async () => {
    const store = await roster()
    const created = await applyIngestEvent(event({ acuity_appointment_id: undefined }), store)
    const again = await applyIngestEvent(event({
      acuity_appointment_id: undefined,
      start: '2026-11-18T10:00:00-06:00',
    }), store)
    assert.equal(created.action, 'created')
    assert.equal(again.action, 'unchanged')
    assert.equal(store.data.appointments.length, 1)
  })
})

describe('renamed Prima shoot types', () => {
  const DAY = 'Prima Visual Shoot Day'
  const PLUS = 'Prima Visual Shoot Plus'
  const PLAIN = 'Prima Visual Shoot'
  const OTHER = '2026-11-19T16:00:00.000Z'

  function booked(type: string, start = START, kind: IngestEvent['event'] = 'new') {
    return event({
      event: kind,
      appointment_type: type,
      start,
      acuity_appointment_id: undefined,
      raw_subject: `Appointment: ${type}`,
    })
  }

  it('cancels a Shoot Day row when the email says Shoot Plus', async () => {
    const store = await roster()
    const created = await applyIngestEvent(booked(DAY), store)
    const cancelled = await applyIngestEvent(booked(PLUS, START, 'cancelled'), store)
    const replay = await applyIngestEvent(booked('prima visual shoot plus', START, 'cancelled'), store)
    assert.equal(cancelled.action, 'updated')
    assert.equal(cancelled.needs_review, false)
    assert.equal(cancelled.appointment_id, created.appointment_id)
    assert.equal(replay.action, 'unchanged')
    assert.equal(store.data.appointments.length, 1)
    assert.equal(store.data.appointments[0].status, 'cancelled')
    assert.equal(store.data.appointments[0].appointmentType, DAY)
  })

  it('ignores a trailing calendar suffix on cancel and reschedule', async () => {
    const store = await roster()
    await applyIngestEvent(booked(`${DAY} (Prima Visual)`), store)
    const cancelled = await applyIngestEvent(booked(`${PLUS} (Prima Visual)`, OTHER, 'cancelled'), store)
    assert.equal(cancelled.action, 'updated')
    assert.equal(cancelled.needs_review, false)
    assert.equal(store.data.appointments.length, 1)
    assert.equal(store.data.appointments[0].status, 'cancelled')

    const listing = await roster()
    await applyIngestEvent(booked('Listing Shoot'), listing)
    const listingCancel = await applyIngestEvent(booked('Listing Shoot (Prima Visual)', OTHER, 'cancelled'), listing)
    assert.equal(listingCancel.action, 'updated')
    assert.equal(listing.data.appointments.length, 1)
    assert.equal(listing.data.appointments[0].status, 'cancelled')
    assert.equal(listing.data.appointments[0].appointmentType, 'Listing Shoot')
  })

  it('moves a Shoot Day row when the reschedule email says Shoot Plus', async () => {
    const store = await roster()
    const created = await applyIngestEvent(booked(DAY), store)
    const moved = await applyIngestEvent(booked(`${PLUS} (Prima Visual)`, LATER, 'rescheduled'), store)
    const replay = await applyIngestEvent(booked(PLUS, LATER, 'rescheduled'), store)
    assert.equal(moved.action, 'updated')
    assert.equal(moved.appointment_id, created.appointment_id)
    assert.equal(replay.action, 'unchanged')
    assert.equal(store.data.appointments.length, 1)
    assert.equal(store.data.appointments[0].status, 'rescheduled')
    assert.equal(store.data.appointments[0].startAt, LATER)
    assert.equal(store.data.appointments[0].appointmentType, `${PLUS} (Prima Visual)`)
  })

  it('does not treat Prima Visual Shoot as Shoot Day or Shoot Plus', async () => {
    const store = await roster()
    await applyIngestEvent(booked(DAY), store)
    await applyIngestEvent(booked(PLUS, OTHER), store)
    const cancelled = await applyIngestEvent(booked(`${PLAIN} (Prima Visual)`, LATER, 'cancelled'), store)
    const rescheduled = await applyIngestEvent(booked(PLAIN, LATER, 'rescheduled'), store)
    assert.equal(cancelled.needs_review, true)
    assert.equal(cancelled.review_reason, 'unknown_appointment')
    assert.equal(rescheduled.action, 'created')
    assert.equal(rescheduled.needs_review, false)
    const stillOpen = store.data.appointments.filter((row) => row.status !== 'cancelled' && !row.needsReview)
    assert.equal(stillOpen.length, 3)
    assert.ok(stillOpen.some((row) => row.appointmentType === DAY && row.startAt === START))
    assert.ok(stillOpen.some((row) => row.appointmentType === PLUS && row.startAt === OTHER))
    assert.ok(stillOpen.some((row) => row.appointmentType === PLAIN && row.startAt === LATER))
  })

  it('keeps a new Shoot Plus booking distinct from an existing Shoot Day', async () => {
    const store = await roster()
    await applyIngestEvent(booked(DAY), store)
    const plus = await applyIngestEvent(booked(`${PLUS} (Prima Visual)`), store)
    const plain = await applyIngestEvent(booked(PLAIN), store)
    assert.equal(plus.action, 'created')
    assert.equal(plain.action, 'created')
    assert.equal(store.data.appointments.length, 3)
    assert.equal(store.data.appointments[0].status, 'scheduled')
  })

  it('treats a suffixed replay of the same new booking as unchanged', async () => {
    const store = await roster()
    const created = await applyIngestEvent(booked('Listing Shoot'), store)
    const again = await applyIngestEvent(booked('Listing Shoot (Prima Visual)'), store)
    assert.equal(again.action, 'unchanged')
    assert.equal(again.appointment_id, created.appointment_id)
    assert.equal(store.data.appointments.length, 1)
  })

  it('does not guess when both the old and new shoot names are still open', async () => {
    const store = await roster()
    await applyIngestEvent(booked(DAY, START), store)
    await applyIngestEvent(booked(PLUS, OTHER), store)
    const cancelled = await applyIngestEvent(booked(PLUS, LATER, 'cancelled'), store)
    assert.equal(cancelled.needs_review, true)
    assert.equal(cancelled.review_reason, 'ambiguous_cancel')
    const open = store.data.appointments.filter((row) => row.status === 'scheduled')
    assert.equal(open.length, 2)

    const reschedule = await roster()
    await applyIngestEvent(booked(DAY, START), reschedule)
    await applyIngestEvent(booked(PLUS, OTHER), reschedule)
    const moved = await applyIngestEvent(booked(PLUS, LATER, 'rescheduled'), reschedule)
    assert.equal(moved.needs_review, true)
    assert.equal(moved.review_reason, 'ambiguous_reschedule')
    assert.ok(reschedule.data.appointments.filter((row) => !row.needsReview).every((row) => row.startAt !== LATER))
  })

  it('cancels the exact renamed row when it shares a time with the old name', async () => {
    const store = await roster()
    await applyIngestEvent(booked(DAY, START), store)
    const plus = await applyIngestEvent(booked(PLUS, START), store)
    const cancelled = await applyIngestEvent(booked(PLUS, START, 'cancelled'), store)
    assert.equal(cancelled.action, 'updated')
    assert.equal(cancelled.appointment_id, plus.appointment_id)
    assert.equal(store.data.appointments.find((row) => row.appointmentType === DAY)?.status, 'scheduled')
    assert.equal(store.data.appointments.find((row) => row.appointmentType === PLUS)?.status, 'cancelled')
  })
})

describe('POST /api/ingest/acuity', () => {
  const token = 'test-ingest-token'

  async function post(body: unknown, authorization?: string, store: IngestStore = new MemoryStore()) {
    const response = await handleAcuityIngest(
      new Request('https://brief.primavisual.io/api/ingest/acuity', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(authorization ? { authorization } : {}),
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      store,
      token,
    )
    return { status: response.status, json: await response.json() }
  }

  it('rejects a missing or wrong bearer token', async () => {
    const missing = await post(event(), undefined)
    const wrong = await post(event(), 'Bearer nope')
    assert.equal(missing.status, 401)
    assert.equal(wrong.status, 401)
  })

  it('rejects malformed JSON and incomplete events', async () => {
    const badJson = await post('{', `Bearer ${token}`)
    const missingStart = await post({ event: 'new', client_email: 'a@example.com', client_name: 'A', appointment_type: 'Listing Shoot' }, `Bearer ${token}`)
    assert.equal(badJson.status, 400)
    assert.equal(missingStart.status, 400)
  })

  it('stores property_address from the POST body', async () => {
    const store = await roster()
    const response = await post({ ...event(), property_address: '12 Oak St' }, `Bearer ${token}`, store)
    assert.equal(response.status, 200)
    assert.equal(response.json.action, 'created')
    assert.equal(store.data.appointments[0].location, '12 Oak St')
    const rejected = await post({ ...event(), location: 12 }, `Bearer ${token}`, store)
    assert.equal(rejected.status, 400)
    assert.equal(store.data.appointments.length, 1)
  })

  it('accepts a valid event and returns the upsert result', async () => {
    const store = await roster()
    const response = await post(event(), `Bearer ${token}`, store)
    assert.equal(response.status, 200)
    assert.equal(response.json.ok, true)
    assert.equal(response.json.action, 'created')
    assert.equal(response.json.needs_review, false)
    const replay = await post(event(), `Bearer ${token}`, store)
    assert.equal(replay.status, 200)
    assert.equal(replay.json.action, 'unchanged')
    assert.equal(replay.json.appointment_id, response.json.appointment_id)
  })
})
