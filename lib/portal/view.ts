import type { BriefRow } from '../db'
import { briefEditClosesAt, briefIsEditable } from '../brief-logic'
import { bookingUrl, briefFormHref } from './links'
import { isDiscoveryAppointmentType } from './appointment-types'
import {
  chicagoDate,
  chicagoToday,
  formatLongDate,
  formatShootInstant,
  isCountedType,
  isIsoDate,
  nextShoot,
  resolveCycle,
  shootsRemaining,
} from './cycle'
import { clientEmailAddresses } from './clients'
import { normalizeStoredLocation } from './ingest'
import type { AppointmentRecord, ClientRecord, PlanSize, PortalStore } from './types'

/** Unit under the plan-size number. A 1-shoot plan uses the singular. */
export function shootsPerMonthLabel(planSize: number | null): string {
  return planSize === 1 ? 'shoot / month' : 'shoots / month'
}

export interface PortalBriefLink {
  id: number
  editable: boolean
}

export interface PortalAppointmentView {
  id: number
  type: string
  startAt: string
  label: string
  /** Property address from the booking. Null when the appointment has none. */
  location: string | null
  countsTowardPlan: boolean
  /**
   * True when this upcoming appointment still needs a creative brief.
   * Discovery calls never do. Other upcoming appointments do, including types
   * that do not count toward the monthly plan.
   */
  needsBrief: boolean
  briefHref: string
  /** Brief already on file for this shoot date, when this appointment is a shoot. */
  existingBrief: PortalBriefLink | null
  status: string
}

export interface PortalView {
  name: string
  email: string
  company: string
  showPlan: boolean
  planSize: PlanSize | null
  renewalDate: string
  renewalLabel: string
  cycleStartLabel: string
  used: number
  remaining: number
  nextShoot: PortalAppointmentView | null
  upcoming: PortalAppointmentView[]
  frameioUrl: string | null
  /** Merged scheduler URL for this client only. Null when a subscription client has no private link. */
  bookingUrl: string | null
  /**
   * General brief link. Uses the next counted shoot's date and property address
   * when one is on the calendar, including when that shoot already has a brief.
   */
  briefHref: string
  /**
   * Earliest upcoming appointment that still needs a brief. Discovery calls are
   * skipped. Any other upcoming appointment qualifies, including types that do
   * not count toward the plan. Null when each of those already has a brief.
   */
  briefNeeded: PortalAppointmentView | null
}

function shootDate(startAt: string): string {
  return chicagoDate(new Date(startAt))
}

export async function loadPortalView(
  store: PortalStore,
  client: ClientRecord,
  now: Date = new Date(),
): Promise<PortalView> {
  const today = chicagoToday(now)
  const showPlan = client.kind === 'subscription'
  let renewalDate = client.renewalDate ?? ''
  let cycleStart = ''
  if (showPlan && client.renewalDate && client.billingAnchorDay) {
    const cycle = resolveCycle(client.renewalDate, today, client.billingAnchorDay)
    if (cycle.renewalDate !== client.renewalDate) {
      await store.updateRenewal(client.id, cycle.renewalDate)
    }
    renewalDate = cycle.renewalDate
    cycleStart = cycle.cycleStart
  }
  const emails = clientEmailAddresses(client)
  const [appointments, countedTypes, briefDates, clientBriefs] = await Promise.all([
    store.listAppointmentsForClient(client.id),
    store.getCountedTypes(),
    store.findBriefShootDates(client.name, emails),
    store.listBriefsForClient(client.id, emails),
  ])
  const visible = appointments.filter((appointment) => !appointment.needsReview)
  const tally =
    showPlan && client.planSize != null && cycleStart && renewalDate
      ? shootsRemaining({
          planSize: client.planSize,
          cycleStart,
          renewalDate,
          countedTypes,
          appointments: visible,
        })
      : { used: 0, remaining: client.planSize ?? 0 }
  const briefSet = new Set(briefDates)
  const briefByDate = latestBriefByShootDate(clientBriefs)
  const appointmentStarts = visible.map((appointment) => appointment.startAt)
  const toView = (appointment: AppointmentRecord): PortalAppointmentView => {
    const date = shootDate(appointment.startAt)
    const counts = isCountedType(appointment.appointmentType, countedTypes) && appointment.status !== 'cancelled'
    const asksForBrief = !isDiscoveryAppointmentType(appointment.appointmentType)
    const matched = asksForBrief ? briefByDate.get(date) : undefined
    const existingBrief = matched
      ? {
          id: matched.id,
          editable: briefIsEditable(now, briefEditClosesAt(matched.shoot_date, appointmentStarts)),
        }
      : null
    const needsBrief =
      asksForBrief &&
      appointment.status !== 'cancelled' &&
      new Date(appointment.startAt).getTime() > now.getTime() &&
      !briefSet.has(date) &&
      !existingBrief
    const location = normalizeStoredLocation(appointment.location)
    return {
      id: appointment.id,
      type: appointment.appointmentType,
      startAt: appointment.startAt,
      label: formatShootInstant(appointment.startAt),
      location,
      countsTowardPlan: counts,
      needsBrief,
      briefHref: briefFormHref({
        name: client.name,
        email: client.email,
        shootDate: date,
        propertyAddress: location,
      }),
      existingBrief,
      status: appointment.status,
    }
  }
  const upcoming = visible
    .filter((appointment) => appointment.status !== 'cancelled' && new Date(appointment.startAt).getTime() > now.getTime())
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
    .map(toView)
  const next = nextShoot(visible, countedTypes, now)
  const briefNeeded = upcoming.find((appointment) => appointment.needsBrief) ?? null
  return {
    name: client.name,
    email: client.email,
    company: client.company,
    showPlan,
    planSize: client.planSize,
    renewalDate,
    renewalLabel: renewalDate ? formatLongDate(renewalDate) : '',
    cycleStartLabel: cycleStart ? formatLongDate(cycleStart) : '',
    used: tally.used,
    remaining: tally.remaining,
    nextShoot: next ? toView(next) : null,
    upcoming,
    frameioUrl: client.frameioUrl,
    bookingUrl: bookingUrl({
      kind: client.kind,
      schedulingLink: client.schedulingLink,
      name: client.name,
      email: client.email,
    }),
    briefHref: briefFormHref({
      name: client.name,
      email: client.email,
      shootDate: next ? shootDate(next.startAt) : null,
      propertyAddress: next ? normalizeStoredLocation(next.location) : null,
    }),
    briefNeeded,
  }
}

function latestBriefByShootDate(briefs: BriefRow[]): Map<string, BriefRow> {
  const byDate = new Map<string, BriefRow>()
  for (const brief of briefs) {
    const day = brief.shoot_date.slice(0, 10)
    if (!isIsoDate(day)) continue
    const current = byDate.get(day)
    if (!current || isNewerBrief(brief, current)) byDate.set(day, brief)
  }
  return byDate
}

function isNewerBrief(next: BriefRow, current: BriefRow): boolean {
  const nextAt = new Date(next.submitted_at).getTime()
  const currentAt = new Date(current.submitted_at).getTime()
  if (nextAt !== currentAt) return nextAt > currentAt
  return next.id > current.id
}
