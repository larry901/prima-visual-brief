import { isIsoDate } from './cycle'

/** Public scheduler for per-project clients. Subscription clients never use this. */
export const GENERIC_SCHEDULER = 'https://primavisual.as.me/'

/** Matches the address stored on an appointment and the `/brief` query. */
export const BRIEF_ADDRESS_MAX = 300
const BRIEF_NAME_MAX = 120
const BRIEF_EMAIL_MAX = 200

const PREFILL_KEYS = ['firstName', 'lastName', 'email'] as const

export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { firstName: '', lastName: '' }
  if (parts.length === 1) return { firstName: parts[0], lastName: '' }
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] }
}

/**
 * Add the signed-in client's name and email to a scheduling URL.
 * Package codes and every other existing query parameter stay as they are.
 * Works whether or not the URL already has a `?`.
 */
export function withClientPrefill(schedulingLink: string, name: string, email: string): string {
  const url = new URL(schedulingLink)
  const { firstName, lastName } = splitName(name)
  const prefill: Record<(typeof PREFILL_KEYS)[number], string> = { firstName, lastName, email: email.trim() }
  for (const key of PREFILL_KEYS) {
    const value = prefill[key]
    if (value) url.searchParams.set(key, value)
    else url.searchParams.delete(key)
  }
  return url.toString()
}

/**
 * Subscription clients book only through their own coded link.
 * A missing link does not fall back to the paid public scheduler.
 * Per-project clients always use the public scheduler.
 */
export function bookingUrl(args: {
  kind: 'subscription' | 'project'
  schedulingLink: string | null
  name: string
  email: string
}): string | null {
  if (args.kind === 'project') {
    return withClientPrefill(GENERIC_SCHEDULER, args.name, args.email)
  }
  const link = args.schedulingLink?.trim()
  if (!link) return null
  try {
    return withClientPrefill(link, args.name, args.email)
  } catch {
    return null
  }
}

function clipQuery(value: string | null | undefined, max: number): string {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

function firstQuery(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw : ''
}

/**
 * Link to `/brief` with whatever we already know.
 * The form's matching fields are agent name, email, shoot date, and property address.
 * There is no company field on the form, so the roster company is not sent.
 */
export function briefFormHref(args: {
  name?: string | null
  email?: string | null
  shootDate?: string | null
  propertyAddress?: string | null
}): string {
  const params = new URLSearchParams()
  const name = clipQuery(args.name, BRIEF_NAME_MAX)
  const email = clipQuery(args.email, BRIEF_EMAIL_MAX)
  const shoot = typeof args.shootDate === 'string' ? args.shootDate.trim() : ''
  const address = clipQuery(args.propertyAddress, BRIEF_ADDRESS_MAX)
  if (name) params.set('name', name)
  if (email) params.set('email', email)
  if (shoot) params.set('shoot', shoot)
  if (address) params.set('address', address)
  const query = params.toString()
  return query ? `/brief?${query}` : '/brief'
}

/** Values `/brief` should drop into the form. Invalid shoot dates are left blank. */
export function readBriefSearchParams(searchParams: {
  name?: string | string[]
  email?: string | string[]
  shoot?: string | string[]
  address?: string | string[]
  location?: string | string[]
  property?: string | string[]
  property_address?: string | string[]
}): { name: string; email: string; shoot: string; propertyAddress: string } {
  const shoot = firstQuery(searchParams.shoot).trim()
  const propertyAddress = clipQuery(
    firstQuery(searchParams.address) ||
      firstQuery(searchParams.location) ||
      firstQuery(searchParams.property) ||
      firstQuery(searchParams.property_address),
    BRIEF_ADDRESS_MAX,
  )
  return {
    name: clipQuery(firstQuery(searchParams.name), BRIEF_NAME_MAX),
    email: clipQuery(firstQuery(searchParams.email), BRIEF_EMAIL_MAX),
    shoot: isIsoDate(shoot) ? shoot : '',
    propertyAddress,
  }
}
