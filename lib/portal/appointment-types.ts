/**
 * Acuity appointment types that feed the lead pipeline.
 * These never count as monthly shoots, even if someone lists them under
 * "Shoots that count". Strategy calls are not discovery calls.
 */
export function isDiscoveryAppointmentType(type: string): boolean {
  const norm = type.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
  return norm === 'discovery' || norm.startsWith('discovery ')
}

/**
 * Acuity emails sometimes append the calendar name, as in
 * "Prima Visual Shoot Plus (Prima Visual)". That suffix is not part of the type.
 * One trailing parenthetical is removed. The comparison is case-insensitive.
 */
export function normalizeAppointmentType(type: string): string {
  return type.trim().toLowerCase().replace(/\s+\([^)]*\)\s*$/, '').trim()
}

/**
 * Temporary aliases for cancel and reschedule matching.
 *
 * Delete the entries in this array after January 2027. An empty array turns
 * the alias off. By then Acuity no longer uses the old name, and no open
 * appointment should still be stored as "Prima Visual Shoot Day".
 *
 * Acuity renamed "Prima Visual Shoot Day" to "Prima Visual Shoot Plus".
 * Shoots booked before the rename are stored under the old name, but
 * cancellation and reschedule emails now say the new one. Those two names
 * are the same type until the old rows age out.
 *
 * "Prima Visual Shoot" (no Day or Plus) is a separate type starting January
 * 2027. Do not add it here. Values are already normalized: lowercase, with
 * a trailing calendar suffix removed.
 */
const LEGACY_APPOINTMENT_TYPE_ALIASES: readonly (readonly [string, string])[] = [
  ['prima visual shoot day', 'prima visual shoot plus'],
]

export interface AppointmentMatchOptions {
  /** Also treat LEGACY_APPOINTMENT_TYPE_ALIASES as the same type. */
  legacyAlias?: boolean
}

/**
 * Type equality for finding an existing appointment.
 * The calendar suffix is always ignored. The temporary rename is used only
 * when `legacyAlias` is set (cancel and reschedule, not a new booking).
 */
export function appointmentTypesMatch(
  stored: string,
  incoming: string,
  options?: AppointmentMatchOptions,
): boolean {
  const left = normalizeAppointmentType(stored)
  const right = normalizeAppointmentType(incoming)
  if (left === right) return true
  if (!options?.legacyAlias) return false
  return LEGACY_APPOINTMENT_TYPE_ALIASES.some(
    ([oldName, newName]) =>
      (left === oldName && right === newName) || (left === newName && right === oldName),
  )
}

/**
 * Pick the stored row an email refers to.
 * An exact name wins, including when the only difference is the calendar suffix.
 * The temporary rename applies only when it identifies one row. Several renamed
 * rows at the same moment are left unmatched so the caller can ask for review
 * instead of cancelling an arbitrary shoot.
 */
export function firstMatchingAppointment<T>(
  rows: readonly T[],
  appointmentType: (row: T) => string,
  incoming: string,
  options?: AppointmentMatchOptions,
): T | null {
  const exact = rows.filter((row) => appointmentTypesMatch(appointmentType(row), incoming))
  if (exact.length > 0) return exact[0]
  if (!options?.legacyAlias) return null
  const aliased = rows.filter((row) =>
    appointmentTypesMatch(appointmentType(row), incoming, { legacyAlias: true }),
  )
  return aliased.length === 1 ? aliased[0] : null
}
