import { timingSafeEqual } from 'crypto'
import { applyDiscoveryLead } from '../hub/leads'
import type { HubStore } from '../hub/types'
import { isDiscoveryAppointmentType, normalizeAppointmentType } from './appointment-types'
import { normalizeEmail as normalizeEmailAddress } from './email'
import { BRIEF_ADDRESS_MAX } from './links'

export { normalizeEmail } from './email'
import type {
  AppointmentPatch,
  AppointmentRecord,
  IngestEventName,
  IngestStore,
  NewAppointment,
} from './types'

export interface IngestEvent {
  event: IngestEventName
  client_email: string
  client_name: string
  appointment_type: string
  start: string
  acuity_appointment_id?: string
  raw_subject?: string
  /** Optional. Used when the appointment is a discovery call. */
  phone?: string
  /** Optional. Used when the appointment is a discovery call. */
  company?: string
  /**
   * Property address on the booking. Omitted or blank leaves a stored address
   * in place. Null clears it. The JSON key `property_address` is an alias.
   */
  location?: string | null
}

export interface IngestResult {
  ok: true
  action: 'created' | 'updated' | 'unchanged'
  appointment_id: number
  needs_review: boolean
  review_reason: string | null
}

export function authorizeBearer(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false
  const match = header.match(/^Bearer\s+(\S+)\s*$/i)
  if (!match) return false
  const provided = Buffer.from(match[1])
  const expected = Buffer.from(secret)
  if (provided.length !== expected.length) return false
  return timingSafeEqual(provided, expected)
}

export function parseIngestBody(body: unknown): { ok: true; value: IngestEvent } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Expected a JSON object' }
  const record = body as Record<string, unknown>
  const event = record.event
  if (event !== 'new' && event !== 'rescheduled' && event !== 'cancelled') {
    return { ok: false, error: 'event must be new, rescheduled, or cancelled' }
  }
  if (typeof record.client_email !== 'string' || !isEmail(record.client_email)) {
    return { ok: false, error: 'client_email must be an email address' }
  }
  if (typeof record.client_name !== 'string' || !record.client_name.trim()) {
    return { ok: false, error: 'client_name is required' }
  }
  if (typeof record.appointment_type !== 'string' || !record.appointment_type.trim()) {
    return { ok: false, error: 'appointment_type is required' }
  }
  if (typeof record.start !== 'string' || Number.isNaN(new Date(record.start).getTime())) {
    return { ok: false, error: 'start must be an ISO datetime' }
  }
  if (
    record.acuity_appointment_id !== undefined &&
    record.acuity_appointment_id !== null &&
    typeof record.acuity_appointment_id !== 'string'
  ) {
    return { ok: false, error: 'acuity_appointment_id must be a string' }
  }
  if (record.raw_subject !== undefined && record.raw_subject !== null && typeof record.raw_subject !== 'string') {
    return { ok: false, error: 'raw_subject must be a string' }
  }
  if (record.phone !== undefined && record.phone !== null && typeof record.phone !== 'string') {
    return { ok: false, error: 'phone must be a string' }
  }
  if (record.company !== undefined && record.company !== null && typeof record.company !== 'string') {
    return { ok: false, error: 'company must be a string' }
  }
  const locationInput = readLocationInput(record.location, 'location')
  if (!locationInput.ok) return locationInput
  const addressInput = readLocationInput(record.property_address, 'property_address')
  if (!addressInput.ok) return addressInput
  const location = chooseLocation(locationInput, addressInput)
  return {
    ok: true,
    value: {
      event,
      client_email: record.client_email,
      client_name: record.client_name,
      appointment_type: record.appointment_type,
      start: record.start,
      acuity_appointment_id:
        typeof record.acuity_appointment_id === 'string' ? record.acuity_appointment_id : undefined,
      raw_subject: typeof record.raw_subject === 'string' ? record.raw_subject : undefined,
      phone: typeof record.phone === 'string' ? record.phone : undefined,
      company: typeof record.company === 'string' ? record.company : undefined,
      ...(location !== undefined ? { location } : {}),
    },
  }
}

interface LocationInput {
  included: boolean
  value: string | null
}

/**
 * A blank string is treated as omitted so a bot that always sends the key
 * does not wipe an address it does not have. Null is an explicit clear.
 */
function readLocationInput(
  value: unknown,
  label: string,
): { ok: true } & LocationInput | { ok: false; error: string } {
  if (value === undefined) return { ok: true, included: false, value: null }
  if (value === null) return { ok: true, included: true, value: null }
  if (typeof value !== 'string') return { ok: false, error: `${label} must be a string` }
  const trimmed = value.trim()
  if (!trimmed) return { ok: true, included: false, value: null }
  return { ok: true, included: true, value: trimmed.slice(0, BRIEF_ADDRESS_MAX) }
}

function chooseLocation(location: LocationInput, propertyAddress: LocationInput): string | null | undefined {
  if (location.included && location.value) return location.value
  if (propertyAddress.included && propertyAddress.value) return propertyAddress.value
  if (location.included || propertyAddress.included) return null
  return undefined
}

/** Trim a stored or patched address. Non-strings, including null, become null. */
export function normalizeStoredLocation(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().slice(0, BRIEF_ADDRESS_MAX)
  return trimmed || null
}

/**
 * Undefined and blank mean "not in this event". Null clears a stored address.
 * A non-empty string is trimmed to the brief address limit.
 */
function normalizeEventLocation(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const stored = normalizeStoredLocation(value)
  return stored === null ? undefined : stored
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

function statusFor(event: IngestEventName): 'scheduled' | 'rescheduled' | 'cancelled' {
  if (event === 'new') return 'scheduled'
  if (event === 'rescheduled') return 'rescheduled'
  return 'cancelled'
}

function result(action: IngestResult['action'], row: AppointmentRecord): IngestResult {
  return {
    ok: true,
    action,
    appointment_id: row.id,
    needs_review: row.needsReview,
    review_reason: row.reviewReason,
  }
}

function sameSnapshot(row: AppointmentRecord, next: NewAppointment): boolean {
  return (
    row.clientId === next.clientId &&
    row.appointmentType === next.appointmentType &&
    row.startAt === next.startAt &&
    row.status === next.status &&
    row.clientEmail === next.clientEmail &&
    row.clientName === next.clientName &&
    row.needsReview === next.needsReview &&
    row.reviewReason === next.reviewReason &&
    (row.rawSubject ?? null) === (next.rawSubject ?? null) &&
    (row.location ?? null) === (next.location ?? null)
  )
}

/**
 * Idempotent upsert for one parsed Acuity notification.
 * Unmatched roster emails are stored and flagged for admin review.
 * Reschedule/cancel without an Acuity id only edits a row when the match is unique.
 */
export async function applyIngestEvent(event: IngestEvent, store: IngestStore): Promise<IngestResult> {
  const email = normalizeEmailAddress(event.client_email)
  const appointmentType = event.appointment_type.trim()
  const startAt = new Date(event.start).toISOString()
  const acuityId = event.acuity_appointment_id?.trim() || null
  const location = normalizeEventLocation(event.location)
  const client = await store.findClientByEmail(email)
  const desired = statusFor(event.event)

  const draft: NewAppointment = {
    clientId: client?.id ?? null,
    acuityAppointmentId: acuityId,
    appointmentType,
    startAt,
    status: desired,
    source: 'acuity_email',
    clientEmail: email,
    clientName: event.client_name.trim(),
    rawSubject: event.raw_subject?.trim() || null,
    ...(location !== undefined ? { location } : {}),
    needsReview: !client,
    reviewReason: client ? null : 'unmatched_client',
  }

  if (acuityId) {
    const existing = await store.findAppointmentByAcuityId(acuityId)
    if (!existing) {
      return result('created', await store.insertAppointment(draft))
    }
    // A repeated "new" must not move a shoot that was already rescheduled or cancelled.
    if (event.event === 'new') {
      const attached = await attachClientIfKnown(store, existing, draft)
      return result(attached.action, attached.row)
    }
    const next = project(existing, draft, desired)
    if (sameSnapshot(existing, next)) return result('unchanged', existing)
    const updated = await store.updateAppointment(existing.id, patchOf(next))
    return result('updated', updated)
  }

  // Cancel and reschedule emails may use a renamed Acuity type. A new booking stays exact
  // so "Prima Visual Shoot" is not folded into an older Shoot Day or Shoot Plus row.
  const typeMatch = { legacyAlias: event.event !== 'new' }
  const atSlot = await store.findAppointmentByNaturalKey(email, appointmentType, startAt, typeMatch)

  if (event.event === 'new') {
    if (atSlot) {
      const attached = await attachClientIfKnown(store, atSlot, draft)
      return result(attached.action, attached.row)
    }
    return result('created', await store.insertAppointment(draft))
  }

  if (event.event === 'cancelled') {
    if (atSlot) {
      if (atSlot.status === 'cancelled') return result('unchanged', atSlot)
      return result('updated', await store.updateAppointment(atSlot.id, { status: 'cancelled', rawSubject: draft.rawSubject }))
    }
    const open = await store.listOpenAppointments(email, appointmentType, typeMatch)
    if (open.length === 1) {
      return result('updated', await store.updateAppointment(open[0].id, { status: 'cancelled', rawSubject: draft.rawSubject }))
    }
    const reason = client ? (open.length > 1 ? 'ambiguous_cancel' : 'unknown_appointment') : 'unmatched_client'
    return result(
      'created',
      await store.insertAppointment({
        ...draft,
        status: 'cancelled',
        needsReview: true,
        reviewReason: reason,
      }),
    )
  }

  if (atSlot && atSlot.status !== 'cancelled') {
    if (
      atSlot.status === 'rescheduled' &&
      atSlot.startAt === startAt &&
      normalizeAppointmentType(atSlot.appointmentType) === normalizeAppointmentType(appointmentType) &&
      locationUnchanged(atSlot, draft)
    ) {
      return result('unchanged', atSlot)
    }
    return result(
      'updated',
      await store.updateAppointment(atSlot.id, {
        status: 'rescheduled',
        startAt,
        appointmentType,
        clientName: draft.clientName,
        rawSubject: draft.rawSubject,
        needsReview: draft.needsReview,
        reviewReason: draft.reviewReason,
        clientId: draft.clientId,
        ...locationPatch(draft),
      }),
    )
  }

  const open = await store.listOpenAppointments(email, appointmentType, typeMatch)
  const movable = open.filter((row) => row.startAt !== startAt)
  if (movable.length === 1 && open.length === movable.length) {
    return result(
      'updated',
      await store.updateAppointment(movable[0].id, {
        status: 'rescheduled',
        startAt,
        appointmentType,
        clientName: draft.clientName,
        rawSubject: draft.rawSubject,
        clientId: draft.clientId ?? movable[0].clientId,
        needsReview: draft.needsReview,
        reviewReason: draft.reviewReason,
        ...locationPatch(draft),
      }),
    )
  }
  if (open.length === 0) {
    return result('created', await store.insertAppointment(draft))
  }
  return result(
    'created',
    await store.insertAppointment({
      ...draft,
      needsReview: true,
      reviewReason: client ? 'ambiguous_reschedule' : 'unmatched_client',
    }),
  )
}

function project(existing: AppointmentRecord, draft: NewAppointment, status: NewAppointment['status']): NewAppointment {
  return {
    ...draft,
    status,
    source: existing.source,
    acuityAppointmentId: existing.acuityAppointmentId,
    location: draft.location === undefined ? (existing.location ?? null) : draft.location,
  }
}

function locationUnchanged(existing: AppointmentRecord, draft: NewAppointment): boolean {
  if (draft.location === undefined) return true
  return (existing.location ?? null) === draft.location
}

function locationPatch(draft: NewAppointment): Pick<AppointmentPatch, 'location'> {
  if (draft.location === undefined) return {}
  return { location: draft.location }
}

async function attachClientIfKnown(
  store: IngestStore,
  existing: AppointmentRecord,
  draft: NewAppointment,
): Promise<{ action: 'updated' | 'unchanged'; row: AppointmentRecord }> {
  const patch: AppointmentPatch = {}
  if (existing.clientId == null && draft.clientId != null) {
    patch.clientId = draft.clientId
    patch.clientName = draft.clientName
    patch.needsReview = false
    patch.reviewReason = null
  }
  if (!locationUnchanged(existing, draft)) patch.location = draft.location
  if (Object.keys(patch).length === 0) return { action: 'unchanged', row: existing }
  const row = await store.updateAppointment(existing.id, patch)
  return { action: 'updated', row }
}

function patchOf(next: NewAppointment): AppointmentPatch {
  return {
    clientId: next.clientId,
    appointmentType: next.appointmentType,
    startAt: next.startAt,
    status: next.status,
    clientEmail: next.clientEmail,
    clientName: next.clientName,
    rawSubject: next.rawSubject,
    ...(next.location !== undefined ? { location: next.location } : {}),
    needsReview: next.needsReview,
    reviewReason: next.reviewReason,
  }
}

export interface AcuityIngestOptions {
  /** When set, discovery calls also create or update a lead. Shoots never do. */
  hub?: HubStore
  now?: Date
}

/**
 * Same contract as before, plus lead_id and lead_action.
 * Those are null for shoots and strategy calls.
 * Discovery calls are stored as appointments and excluded from shoot counts.
 * An unmatched discovery call is not left in the roster review queue.
 * If the lead write fails, the response is 500 so the bot can retry.
 * The appointment upsert is idempotent.
 */
export async function handleAcuityIngest(
  request: Request,
  store: IngestStore,
  token: string | undefined,
  options: AcuityIngestOptions = {},
): Promise<Response> {
  if (!authorizeBearer(request.headers.get('authorization'), token)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const parsed = parseIngestBody(body)
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 })
  let outcome = await applyIngestEvent(parsed.value, store)
  const discovery = isDiscoveryAppointmentType(parsed.value.appointment_type)
  if (discovery && outcome.needs_review && outcome.review_reason === 'unmatched_client') {
    const row = await store.updateAppointment(outcome.appointment_id, {
      needsReview: false,
      reviewReason: null,
    })
    outcome = { ...outcome, needs_review: row.needsReview, review_reason: row.reviewReason }
  }
  if (!discovery) {
    return Response.json({ ...outcome, lead_id: null, lead_action: null })
  }
  if (!options.hub) {
    return Response.json({ ...outcome, lead_id: null, lead_action: null })
  }
  try {
    const lead = await applyDiscoveryLead(parsed.value, options.hub, options.now ?? new Date())
    return Response.json({ ...outcome, lead_id: lead.leadId, lead_action: lead.action })
  } catch (error) {
    console.error('Discovery lead failed:', error instanceof Error ? error.message : 'error')
    return Response.json(
      { error: 'Discovery call was saved but the lead could not be updated. Retry the same POST.' },
      { status: 500 },
    )
  }
}
