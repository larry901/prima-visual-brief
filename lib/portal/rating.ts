import { isDiscoveryAppointmentType } from './appointment-types'
import type {
  ClientRatingRecord,
  ClientRatingState,
  PortalStore,
} from './types'

/** Private ratings are asked at most this often, counted in calendar months. */
export const RATING_COOLDOWN_MONTHS = 3
export const RATING_NOTE_MAX = 1000

export interface RatingPromptAppointment {
  createdAt?: string | null
  startAt: string
  status: string
  needsReview: boolean
  appointmentType: string
}

/**
 * A prompt is due when the client has an upcoming shoot they have not been
 * asked about, and the last ask (including a dismiss) was at least three
 * calendar months ago, or they have never been asked.
 *
 * Discovery calls are not shoots. Cancelled rows and rows waiting for staff
 * review are not shown on the portal, so they do not ask for a rating.
 * A missing createdAt counts only when the client has never been asked, so
 * older rows still qualify once and do not qualify again after a dismiss.
 */
export function ratingPromptDue(args: {
  appointments: RatingPromptAppointment[]
  lastPromptedAt: string | null
  now: Date
}): boolean {
  if (!ratingCooldownElapsed(args.lastPromptedAt, args.now)) return false
  const promptedAt = args.lastPromptedAt ? new Date(args.lastPromptedAt).getTime() : null
  const nowMs = args.now.getTime()
  for (const appointment of args.appointments) {
    if (appointment.needsReview || appointment.status === 'cancelled') continue
    if (isDiscoveryAppointmentType(appointment.appointmentType)) continue
    const start = new Date(appointment.startAt).getTime()
    if (Number.isNaN(start) || start <= nowMs) continue
    if (promptedAt != null) {
      if (!appointment.createdAt) continue
      const created = new Date(appointment.createdAt).getTime()
      if (Number.isNaN(created) || created <= promptedAt) continue
    }
    return true
  }
  return false
}

export function ratingCooldownElapsed(lastPromptedAt: string | null, now: Date): boolean {
  if (!lastPromptedAt) return true
  const prompted = new Date(lastPromptedAt)
  if (Number.isNaN(prompted.getTime())) return true
  return now.getTime() >= addCalendarMonths(prompted, RATING_COOLDOWN_MONTHS).getTime()
}

/** Month arithmetic that clamps the day, so Jan 31 plus one month is Feb 28 or 29. */
export function addCalendarMonths(from: Date, months: number): Date {
  const year = from.getUTCFullYear()
  const monthIndex = from.getUTCMonth()
  const day = from.getUTCDate()
  const target = new Date(Date.UTC(
    year,
    monthIndex + months,
    1,
    from.getUTCHours(),
    from.getUTCMinutes(),
    from.getUTCSeconds(),
    from.getUTCMilliseconds(),
  ))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return target
}

/**
 * Public Google review link. Empty, invalid, and non-http(s) values are treated
 * as unset so the portal still collects a private rating and skips the button.
 */
export function readGoogleReviewUrl(value: string | undefined | null): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url.toString()
}

/**
 * Google allows one review per account and forbids gating that review on the score.
 * The button is offered for every star rating until the client has opened it once,
 * and it is omitted entirely when the link is unset.
 */
export function offerGoogleReview(args: {
  stars: number
  googleReviewUrl: string | null
  googleReviewClickedAt: string | null
}): boolean {
  if (!args.googleReviewUrl || args.googleReviewClickedAt) return false
  return args.stars >= 1 && args.stars <= 5
}

export function parseRatingSubmission(
  body: unknown,
): { ok: true; stars: number; note: string } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Expected a JSON object' }
  const record = body as Record<string, unknown>
  const stars = record.stars
  if (typeof stars !== 'number' || !Number.isInteger(stars) || stars < 1 || stars > 5) {
    return { ok: false, error: 'Choose a rating from 1 to 5 stars' }
  }
  if (record.note != null && typeof record.note !== 'string') {
    return { ok: false, error: 'Note must be text' }
  }
  const note = typeof record.note === 'string' ? record.note.trim() : ''
  if (note.length > RATING_NOTE_MAX) {
    return { ok: false, error: `Note must be ${RATING_NOTE_MAX} characters or fewer` }
  }
  return { ok: true, stars, note }
}

export async function clientShouldSeeRatingPrompt(
  store: PortalStore,
  clientId: number,
  now: Date = new Date(),
): Promise<boolean> {
  const [appointments, state] = await Promise.all([
    store.listAppointmentsForClient(clientId),
    store.getRatingState(clientId),
  ])
  return ratingPromptDue({
    appointments,
    lastPromptedAt: state.lastPromptedAt,
    now,
  })
}

export async function dismissRatingPrompt(
  store: PortalStore,
  clientId: number,
  now: Date = new Date(),
): Promise<void> {
  await store.markRatingPrompted(clientId, now.toISOString())
}

export async function submitClientRating(
  store: PortalStore,
  clientId: number,
  body: unknown,
  now: Date,
  googleReviewUrl: string | null,
): Promise<
  | { ok: true; rating: ClientRatingRecord; googleReviewUrl: string | null }
  | { ok: false; status: number; error: string }
> {
  const parsed = parseRatingSubmission(body)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const [appointments, state] = await Promise.all([
    store.listAppointmentsForClient(clientId),
    store.getRatingState(clientId),
  ])
  if (!ratingPromptDue({ appointments, lastPromptedAt: state.lastPromptedAt, now })) {
    return { ok: false, status: 409, error: 'A rating was already requested recently.' }
  }
  const rating = await store.insertClientRating({
    clientId,
    stars: parsed.stars,
    note: parsed.note,
    createdAt: now.toISOString(),
  })
  return {
    ok: true,
    rating,
    googleReviewUrl: offerGoogleReview({
      stars: parsed.stars,
      googleReviewUrl,
      googleReviewClickedAt: state.googleReviewClickedAt,
    })
      ? googleReviewUrl
      : null,
  }
}

export async function recordGoogleReviewClick(
  store: PortalStore,
  clientId: number,
  ratingId: number,
  now: Date,
  googleReviewUrl: string | null,
): Promise<{ ok: true; url: string } | { ok: false; status: number; error: string }> {
  if (!googleReviewUrl) {
    return { ok: false, status: 404, error: 'Google reviews are not configured.' }
  }
  if (!Number.isInteger(ratingId) || ratingId <= 0) {
    return { ok: false, status: 400, error: 'Rating not found.' }
  }
  const saved = await store.markGoogleReviewClicked(clientId, ratingId, now.toISOString())
  if (!saved) return { ok: false, status: 404, error: 'Rating not found.' }
  return { ok: true, url: googleReviewUrl }
}

export interface ClientRatingSummary {
  latestStars: number
  average: number
  count: number
}

export function summarizeRatings(
  ratings: Pick<ClientRatingRecord, 'id' | 'clientId' | 'stars' | 'createdAt'>[],
): { count: number; average: number | null; byClient: Map<number, ClientRatingSummary> } {
  if (ratings.length === 0) return { count: 0, average: null, byClient: new Map() }
  let sum = 0
  const groups = new Map<number, { sum: number; count: number; latestStars: number; latestKey: string }>()
  for (const rating of ratings) {
    sum += rating.stars
    const key = `${rating.createdAt}\u0000${String(rating.id).padStart(12, '0')}`
    const group = groups.get(rating.clientId)
    if (!group) {
      groups.set(rating.clientId, {
        sum: rating.stars,
        count: 1,
        latestStars: rating.stars,
        latestKey: key,
      })
      continue
    }
    group.sum += rating.stars
    group.count += 1
    if (key > group.latestKey) {
      group.latestKey = key
      group.latestStars = rating.stars
    }
  }
  const byClient = new Map<number, ClientRatingSummary>()
  groups.forEach((group, clientId) => {
    byClient.set(clientId, {
      latestStars: group.latestStars,
      average: roundRatingAverage(group.sum / group.count),
      count: group.count,
    })
  })
  return { count: ratings.length, average: roundRatingAverage(sum / ratings.length), byClient }
}

export function roundRatingAverage(value: number): number {
  return Math.round(value * 10) / 10
}

export function formatRatingAverage(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export function formatRatingDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso))
}

export function emptyRatingState(clientId: number): ClientRatingState {
  return { clientId, lastPromptedAt: null, googleReviewClickedAt: null }
}
