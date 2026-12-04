import { chicagoDate, formatLongDate, isCountedType, type ShootAppointment } from './cycle'
import { INSTAGRAM_COVER_ERROR, isUnresolvedInstagramImage } from './instagram-url'
import { parseNotionPageId } from './notion-id'
import type { NotionEditSnapshot } from './video-progress'

/** The recap year this build knows how to edit. The table stores `year` so a later season can be added. */
export const WRAPPED_YEAR = 2026

export const WRAPPED_ANNOUNCEMENT = '🎉 Your 2026 Prima Wrapped is here'

/** One line under the pop-up headline. */
export const WRAPPED_MODAL_COPY = 'A look back at the year we filmed together.'

/**
 * Off unless this is exactly `true`. Production stays off until the variable is set there.
 * Staff preview does not consult this.
 */
export function primaWrappedEnabled(
  env: { PRIMA_WRAPPED_ENABLED?: string } | NodeJS.ProcessEnv = process.env,
): boolean {
  return env.PRIMA_WRAPPED_ENABLED === 'true'
}

/** Set after this client dismisses the pop-up or opens Wrapped from it. Then the bar stays. */
export function wrappedModalSeenKey(clientId: number, year: number = WRAPPED_YEAR): string {
  return `prima-wrapped-modal-seen-${clientId}-${year}`
}

/** The pop-up is once per client. After that, the announcement bar is the way back. */
export function wrappedPromptChoice(seen: string | null): 'modal' | 'bar' {
  return seen === '1' ? 'bar' : 'modal'
}

export function wrappedModalHeadline(firstName: string, year: number = WRAPPED_YEAR): string {
  const name = firstName.trim()
  return name ? `${name}, your ${year} Wrapped is here` : `Your ${year} Wrapped is here`
}

export function clientMayOpenWrapped(args: { enabled: boolean; published: boolean; active: boolean }): boolean {
  return args.enabled && args.published && args.active
}

/** A share link is a client-facing surface, so it follows the same flag and publish rules. */
export function publicShareVisible(args: { enabled: boolean; published: boolean; active: boolean }): boolean {
  return clientMayOpenWrapped(args)
}

/**
 * Whose name the share card and the story image use.
 * Missing and unknown values stay on the person, so older rows do not change.
 */
export type WrappedShareCardName = 'person' | 'business'

/** One card in the optional Top 5 pack. Views is display text, such as "48.2K". */
export interface WrappedTopListing {
  title: string
  views: string
  /** https image, a YouTube/Vimeo link, a same-site path, or a stored cover. Empty means no photo. */
  thumbnail: string
}

export interface WrappedStats {
  shoots: number | null
  shootsDetail: string
  shootsOverridden: boolean
  videosDelivered: number | null
  videosDeliveredOverridden: boolean
  reels: number | null
  reelsOverridden: boolean
  walkthroughs: number | null
  walkthroughsOverridden: boolean
  neighborhoods: string[]
  topVideoTitle: string
  topVideoDetail: string
  /** https image, a YouTube/Vimeo link, a same-site path, or a stored cover. */
  topVideoThumbnail: string
  topVideoOverridden: boolean
  listingsFilmed: number | null
  /** Missing on older rows. Empty hides the Top 5 slide. */
  topListings: WrappedTopListing[]
  /** Missing on older rows. Those stay on the person’s name. */
  shareCardName: WrappedShareCardName
}

export interface WrappedRecord {
  clientId: number
  year: number
  published: boolean
  headline: string
  awardText: string
  videoMessageUrl: string | null
  stats: WrappedStats
  shareTokenHash: string | null
  shareTokenCipher: string | null
  updatedAt: string
}

export interface WrappedDraft {
  published: boolean
  headline: string
  awardText: string
  videoMessageUrl: string | null
  stats: WrappedStats
}

export interface WrappedLocks {
  shoots: boolean
  videosDelivered: boolean
  reels: boolean
  walkthroughs: boolean
  topVideo: boolean
}

export interface WrappedEditorFields {
  published: boolean
  headline: string
  awardText: string
  videoMessageUrl: string
  shoots: string
  shootsDetail: string
  videosDelivered: string
  reels: string
  walkthroughs: string
  neighborhoods: string
  topVideoTitle: string
  topVideoDetail: string
  topVideoThumbnail: string
  listingsFilmed: string
  topListings: WrappedTopListing[]
  shareCardName: WrappedShareCardName
  locks: WrappedLocks
}

export interface WrappedSuggestion {
  shoots: number
  videosDelivered: number | null
  reels: number | null
  walkthroughs: number | null
  typeFieldFound: boolean
}

export function emptyWrappedStats(): WrappedStats {
  return {
    shoots: null,
    shootsDetail: '',
    shootsOverridden: false,
    videosDelivered: null,
    videosDeliveredOverridden: false,
    reels: null,
    reelsOverridden: false,
    walkthroughs: null,
    walkthroughsOverridden: false,
    neighborhoods: [],
    topVideoTitle: '',
    topVideoDetail: '',
    topVideoThumbnail: '',
    topVideoOverridden: false,
    listingsFilmed: null,
    topListings: [],
    shareCardName: 'person',
  }
}

export function emptyLocks(): WrappedLocks {
  return {
    shoots: false,
    videosDelivered: false,
    reels: false,
    walkthroughs: false,
    topVideo: false,
  }
}

function countOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9999) return value
  if (typeof value === 'string' && /^\d{1,4}$/.test(value)) return Number(value)
  return null
}

function textList(value: unknown, max: number, lineMax: number): string[] {
  if (!Array.isArray(value)) return []
  const items: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const text = entry.trim().slice(0, lineMax)
    if (!text || items.includes(text)) continue
    items.push(text)
    if (items.length >= max) break
  }
  return items
}

const TOP_LISTING_LIMIT = 5

function listingImageOk(value: string): boolean {
  if (!value) return true
  if (value.startsWith('/') && !value.startsWith('//')) return true
  return httpsUrl(value) != null
}

function cleanLine(value: unknown, max: number): string {
  return clip(value, max).replace(/\s+/g, ' ')
}

/** Older rows have no list. A bad image is dropped; the card can still show the title. */
function topListingsFrom(value: unknown): WrappedTopListing[] {
  const parsed = readTopListings(value, false)
  return parsed.ok ? parsed.value : []
}

function readTopListings(
  value: unknown,
  strict: boolean,
): { ok: true; value: WrappedTopListing[] } | { ok: false; error: string } {
  if (value == null) return { ok: true, value: [] }
  if (!Array.isArray(value)) {
    if (strict) return { ok: false, error: 'Top listings must be a list.' }
    return { ok: true, value: [] }
  }
  const items: WrappedTopListing[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const title = cleanLine(record.title, 80)
    if (!title) continue
    const thumbnail = cleanLine(record.thumbnail, 500)
    if (thumbnail && isUnresolvedInstagramImage(thumbnail)) {
      if (strict) return { ok: false, error: INSTAGRAM_COVER_ERROR }
      items.push({ title, views: cleanLine(record.views, 24), thumbnail: '' })
      if (items.length >= TOP_LISTING_LIMIT) break
      continue
    }
    if (strict && thumbnail && !listingImageOk(thumbnail)) {
      return { ok: false, error: 'A top listing image must be an https link, or a YouTube or Vimeo link.' }
    }
    items.push({
      title,
      views: cleanLine(record.views, 24),
      thumbnail: listingImageOk(thumbnail) ? thumbnail : '',
    })
    if (items.length >= TOP_LISTING_LIMIT) break
  }
  return { ok: true, value: items }
}

/** Five editor rows. Blank rows are skipped when the story is built. */
export function listingDrafts(items: WrappedTopListing[] | undefined): WrappedTopListing[] {
  const slots = (items ?? []).slice(0, TOP_LISTING_LIMIT).map((item) => ({
    title: item.title,
    views: item.views,
    thumbnail: item.thumbnail,
  }))
  while (slots.length < TOP_LISTING_LIMIT) slots.push({ title: '', views: '', thumbnail: '' })
  return slots
}

/** Accepts stored JSON, a parsed object, or garbage from an older row. */
export function parseWrappedStats(value: unknown): WrappedStats {
  const empty = emptyWrappedStats()
  let record: Record<string, unknown> | null = null
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) record = parsed as Record<string, unknown>
    } catch {
      record = null
    }
  } else if (value && typeof value === 'object' && !Array.isArray(value)) {
    record = value as Record<string, unknown>
  }
  if (!record) return empty
  return {
    shoots: countOrNull(record.shoots),
    shootsDetail: clip(record.shootsDetail, 80),
    shootsOverridden: record.shootsOverridden === true,
    videosDelivered: countOrNull(record.videosDelivered),
    videosDeliveredOverridden: record.videosDeliveredOverridden === true,
    reels: countOrNull(record.reels),
    reelsOverridden: record.reelsOverridden === true,
    walkthroughs: countOrNull(record.walkthroughs),
    walkthroughsOverridden: record.walkthroughsOverridden === true,
    neighborhoods: textList(record.neighborhoods, 8, 60),
    topVideoTitle: typeof record.topVideoTitle === 'string' ? record.topVideoTitle.trim().slice(0, 120) : '',
    topVideoDetail: typeof record.topVideoDetail === 'string' ? record.topVideoDetail.trim().slice(0, 180) : '',
    topVideoThumbnail: storedThumbnail(record.topVideoThumbnail),
    topVideoOverridden: record.topVideoOverridden === true,
    listingsFilmed: countOrNull(record.listingsFilmed) ?? legacyFilmedCount(record),
    topListings: topListingsFrom(record.topListings),
    shareCardName: shareCardName(record.shareCardName),
  }
}

/** An early draft stored one free-text result. Keep it only when that text was a filmed count. */
function legacyFilmedCount(record: Record<string, unknown>): number | null {
  const label = typeof record.resultLabel === 'string' ? record.resultLabel : ''
  if (!/film/i.test(label) || /sold/i.test(label)) return null
  return countOrNull(record.resultValue)
}

export function serializeWrappedStats(stats: WrappedStats): string {
  return JSON.stringify(parseWrappedStats(stats))
}

/**
 * Counted shoots whose Chicago calendar day falls in `year`.
 * Cancelled, discovery, needs-review, and uncounted types are left out.
 * One rescheduled row counts once.
 */
export function countYearShoots(appointments: readonly ShootAppointment[], countedTypes: readonly string[], year: number): number {
  return appointments.filter((appointment) => {
    if (appointment.needsReview) return false
    if (appointment.status === 'cancelled') return false
    if (!isCountedType(appointment.appointmentType, [...countedTypes])) return false
    const day = chicagoDate(new Date(appointment.startAt))
    return day.startsWith(`${year}-`)
  }).length
}

const DELIVERED_STATUSES = new Set(['completed', 'sent for approval', 'client revision', 'approved'])

export function isDeliveredEditStatus(status: string | null | undefined): boolean {
  return DELIVERED_STATUSES.has((status ?? '').trim().toLowerCase().replace(/\s+/g, ' '))
}

export type VideoTypeKind = 'reel' | 'walkthrough' | 'other'

export function classifyVideoType(value: string | null | undefined): VideoTypeKind | null {
  const key = (value ?? '').trim().toLowerCase()
  if (!key) return null
  if (/\breels?\b/.test(key)) return 'reel'
  if (/walk[\s-]?throughs?/.test(key)) return 'walkthrough'
  return 'other'
}

export interface WrappedVideoCandidate {
  id: string
  title: string
  date: string | null
  dateLabel: string | null
  status: string | null
  videoType: string | null
  url: string | null
  detail: string
}

export interface WrappedEditRow {
  id: string
  title: string
  status: string
  videoType: string | null
  shotOn: string | null
  completedOn: string | null
  url: string | null
  counted: boolean
  reason: string
}

export interface WrappedNotionSummary {
  linked: boolean
  available: boolean
  typeFieldFound: boolean
  videosDelivered: number | null
  reels: number | null
  walkthroughs: number | null
  candidates: WrappedVideoCandidate[]
  edits: WrappedEditRow[]
  note: string
}

function yearOf(iso: string | null): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  return Number(iso.slice(0, 4))
}

/** Date Shot picks the year. Completed Date is the fallback when Date Shot is empty. */
export function editRecapYear(page: { shotOn?: string | null; completedOn?: string | null }): number | null {
  return yearOf(page.shotOn ?? null) ?? yearOf(page.completedOn ?? null)
}

function belongsToClient(page: NotionEditSnapshot, clientPageId: string): boolean {
  const wanted = parseNotionPageId(clientPageId)
  if (!wanted) return false
  return page.clientIds.some((id) => parseNotionPageId(id) === wanted)
}

function candidateDetail(page: NotionEditSnapshot): string {
  const date = page.shotOn ?? page.completedOn
  const parts = [date ? formatLongDate(date) : '', page.videoType?.trim() ?? ''].filter(Boolean)
  return parts.join(' · ')
}

/**
 * Turn Edit rows into prefill numbers and a picker list.
 * Pure: the caller has already read Notion. Nothing here writes.
 */
export function summarizeWrappedEdits(
  pages: readonly NotionEditSnapshot[],
  year: number,
  clientPageId: string | null,
): WrappedNotionSummary {
  const note =
    'A few videos may be missing from Notion. Check these counts before you publish. The year is Date Shot, or Completed Date when Date Shot is empty. Delivered means Completed, Sent for Approval, or Client Revision.'
  if (!parseNotionPageId(clientPageId)) {
    return {
      linked: false,
      available: false,
      typeFieldFound: false,
      videosDelivered: null,
      reels: null,
      walkthroughs: null,
      candidates: [],
      edits: [],
      note: 'This client is not linked to a Notion page, so video counts are not prefilled. Shoot counts still come from portal bookings.',
    }
  }
  const mine = pages.filter((page) => belongsToClient(page, clientPageId ?? ''))
  const typeFieldFound = mine.some((page) => page.hasVideoType === true)
  let videosDelivered = 0
  let reels = 0
  let walkthroughs = 0
  const candidates: WrappedVideoCandidate[] = []
  const edits: WrappedEditRow[] = []

  for (const page of mine) {
    const recapYear = editRecapYear(page)
    const inYear = recapYear === year
    const undated = recapYear == null
    if (!inYear && !undated) continue
    const delivered = inYear && isDeliveredEditStatus(page.status)
    if (delivered) {
      videosDelivered += 1
      const kind = typeFieldFound ? classifyVideoType(page.videoType) : null
      if (kind === 'reel') reels += 1
      if (kind === 'walkthrough') walkthroughs += 1
      candidates.push({
        id: page.id,
        title: page.name.trim() || 'Untitled video',
        date: page.shotOn ?? page.completedOn,
        dateLabel: page.shotOn || page.completedOn ? formatLongDate((page.shotOn ?? page.completedOn) as string) : null,
        status: page.status,
        videoType: page.videoType ?? null,
        url: page.videoUrl ?? null,
        detail: candidateDetail(page),
      })
    }
    edits.push({
      id: page.id,
      title: page.name.trim() || 'Untitled video',
      status: page.status?.trim() || 'No status',
      videoType: page.videoType ?? null,
      shotOn: page.shotOn,
      completedOn: page.completedOn,
      url: page.videoUrl ?? null,
      counted: delivered,
      reason: delivered ? 'Counted' : undated ? 'No date, not counted' : 'Not delivered yet',
    })
  }

  candidates.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title))
  edits.sort((a, b) => (b.shotOn ?? b.completedOn ?? '').localeCompare(a.shotOn ?? a.completedOn ?? '') || a.title.localeCompare(b.title))

  return {
    linked: true,
    available: true,
    typeFieldFound,
    videosDelivered,
    reels: typeFieldFound ? reels : null,
    walkthroughs: typeFieldFound ? walkthroughs : null,
    candidates: candidates.slice(0, 20),
    edits: edits.slice(0, 50),
    note,
  }
}

export function suggestionFromSources(shoots: number, notion: WrappedNotionSummary): WrappedSuggestion {
  return {
    shoots,
    videosDelivered: notion.available ? notion.videosDelivered : null,
    reels: notion.available ? notion.reels : null,
    walkthroughs: notion.available ? notion.walkthroughs : null,
    typeFieldFound: notion.typeFieldFound,
  }
}

function countText(value: number | null): string {
  return value == null ? '' : String(value)
}

export function fieldsFromRecord(record: WrappedRecord | null, suggestion: WrappedSuggestion): WrappedEditorFields {
  const stats = record?.stats ?? emptyWrappedStats()
  const locks: WrappedLocks = {
    shoots: stats.shootsOverridden,
    videosDelivered: stats.videosDeliveredOverridden,
    reels: stats.reelsOverridden,
    walkthroughs: stats.walkthroughsOverridden,
    topVideo: stats.topVideoOverridden,
  }
  return {
    published: record?.published === true,
    headline: record?.headline ?? '',
    awardText: record?.awardText ?? '',
    videoMessageUrl: record?.videoMessageUrl ?? '',
    shoots: locks.shoots ? countText(stats.shoots) : countText(suggestion.shoots),
    shootsDetail: stats.shootsDetail,
    videosDelivered: locks.videosDelivered ? countText(stats.videosDelivered) : countText(suggestion.videosDelivered),
    reels: locks.reels ? countText(stats.reels) : countText(suggestion.reels),
    walkthroughs: locks.walkthroughs ? countText(stats.walkthroughs) : countText(suggestion.walkthroughs),
    neighborhoods: stats.neighborhoods.join('\n'),
    topVideoTitle: stats.topVideoTitle,
    topVideoDetail: stats.topVideoDetail,
    topVideoThumbnail: stats.topVideoThumbnail,
    listingsFilmed: countText(stats.listingsFilmed),
    topListings: listingDrafts(stats.topListings),
    shareCardName: stats.shareCardName,
    locks,
  }
}

/** Replace unlocked counts with a fresh suggestion. Locked fields stay as Larry left them. */
export function fillUnlocked(fields: WrappedEditorFields, suggestion: WrappedSuggestion): WrappedEditorFields {
  return {
    ...fields,
    shoots: fields.locks.shoots ? fields.shoots : countText(suggestion.shoots),
    videosDelivered: fields.locks.videosDelivered ? fields.videosDelivered : countText(suggestion.videosDelivered),
    reels: fields.locks.reels ? fields.reels : countText(suggestion.reels),
    walkthroughs: fields.locks.walkthroughs ? fields.walkthroughs : countText(suggestion.walkthroughs),
  }
}

function clip(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

/** Drop an Instagram page or CDN address so a stored row cannot hotlink it. */
function storedThumbnail(value: unknown): string {
  const text = clip(value, 500)
  if (isUnresolvedInstagramImage(text)) return ''
  return text
}

function parseCountField(raw: unknown, label: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) return { ok: true, value: null }
  if (!/^\d{1,4}$/.test(text)) return { ok: false, error: `${label} must be a whole number from 0 to 9999.` }
  return { ok: true, value: Number(text) }
}

function readLocks(value: unknown): WrappedLocks | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  return {
    shoots: record.shoots === true,
    videosDelivered: record.videosDelivered === true,
    reels: record.reels === true,
    walkthroughs: record.walkthroughs === true,
    topVideo: record.topVideo === true,
  }
}

export function parseWrappedSave(body: unknown): { ok: true; value: WrappedDraft } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Missing Wrapped details.' }
  const record = body as Record<string, unknown>
  const locks = readLocks(record.locks)
  if (!locks) return { ok: false, error: 'Missing lock flags.' }
  if (typeof record.published !== 'boolean') return { ok: false, error: 'Published must be on or off.' }
  const shoots = parseCountField(record.shoots, 'Shoots')
  if (!shoots.ok) return shoots
  const videos = parseCountField(record.videosDelivered, 'Videos delivered')
  if (!videos.ok) return videos
  const reels = parseCountField(record.reels, 'Reels')
  if (!reels.ok) return reels
  const walkthroughs = parseCountField(record.walkthroughs, 'Walkthroughs')
  if (!walkthroughs.ok) return walkthroughs
  const videoMessageUrl = clip(record.videoMessageUrl, 500)
  if (videoMessageUrl) {
    const parsed = httpsUrl(videoMessageUrl)
    if (!parsed) return { ok: false, error: 'The video message must be an https link.' }
  }
  const filmed = parseCountField(record.listingsFilmed, 'Listings filmed')
  if (!filmed.ok) return filmed
  const listings = readTopListings(record.topListings, true)
  if (!listings.ok) return listings
  const thumbnail = clip(record.topVideoThumbnail, 500)
  if (thumbnail && isUnresolvedInstagramImage(thumbnail)) {
    return { ok: false, error: INSTAGRAM_COVER_ERROR }
  }
  if (thumbnail && !httpsUrl(thumbnail) && !(thumbnail.startsWith('/') && !thumbnail.startsWith('//'))) {
    return { ok: false, error: 'The top-video thumbnail must be an https link, or a YouTube or Vimeo link.' }
  }
  const neighborhoods = clip(record.neighborhoods, 800)
    .split(/\r?\n/)
    .map((line) => line.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 8)
  return {
    ok: true,
    value: {
      published: record.published,
      headline: clip(record.headline, 140),
      awardText: clip(record.awardText, 180),
      videoMessageUrl: videoMessageUrl ? httpsUrl(videoMessageUrl) : null,
      stats: {
        shoots: shoots.value,
        shootsDetail: clip(record.shootsDetail, 80),
        shootsOverridden: locks.shoots,
        videosDelivered: videos.value,
        videosDeliveredOverridden: locks.videosDelivered,
        reels: reels.value,
        reelsOverridden: locks.reels,
        walkthroughs: walkthroughs.value,
        walkthroughsOverridden: locks.walkthroughs,
        neighborhoods,
        topVideoTitle: clip(record.topVideoTitle, 120),
        topVideoDetail: clip(record.topVideoDetail, 180),
        topVideoThumbnail: thumbnail,
        topVideoOverridden: locks.topVideo,
        listingsFilmed: filmed.value,
        topListings: listings.value,
        shareCardName: shareCardName(record.shareCardName),
      },
    },
  }
}

/** Exact `business` opts in. Anything else, including a missing field, stays on the person. */
function shareCardName(value: unknown): WrappedShareCardName {
  return typeof value === 'string' && value.trim() === 'business' ? 'business' : 'person'
}

function httpsUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

export type WrappedSlide =
  | {
      id: string
      kind: 'intro'
      year: number
      clientName: string
      company: string
      headline: string
      stats: { value: string; label: string }[]
    }
  | { id: string; kind: 'stat'; kicker: string; value: string; label: string; detail?: string; imageUrl?: string | null }
  | {
      id: string
      kind: 'pack'
      year: number
      clientName: string
      company: string
      title: string
      subtitle: string
      items: { rank: string; title: string; views: string; imageUrl: string | null }[]
    }
  | { id: string; kind: 'neighborhoods'; kicker: string; title: string; items: string[] }
  | { id: string; kind: 'video'; kicker: string; title: string; videoUrl: string }
  | { id: string; kind: 'result'; filmed: number; line: string }
  | {
      id: string
      kind: 'share'
      year: number
      clientName: string
      company: string
      award: string
      stats: { value: string; label: string }[]
      neighborhoods: string[]
      topVideoTitle: string
      thumbnailUrl: string | null
      shareUrl: string | null
    }

export interface WrappedSlideInput {
  year: number
  clientName: string
  company: string
  headline: string
  awardText: string
  videoMessageUrl: string | null
  shoots: number | null
  shootsDetail?: string
  videosDelivered: number | null
  reels: number | null
  walkthroughs: number | null
  neighborhoods: string[]
  topVideoTitle: string
  topVideoDetail: string
  topVideoThumbnail: string
  listingsFilmed: number | null
  topListings?: WrappedTopListing[]
  /** Missing means the person. Only the share slide reads this. */
  shareCardName?: WrappedShareCardName
  shareUrl: string | null
}

function positive(value: number | null | undefined): number | null {
  if (value == null || !Number.isInteger(value) || value <= 0) return null
  return value
}

function unit(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim() || 'there'
}

/** Slides for the story player. Empty stats are omitted so a later design can map the same list. */
export function buildWrappedSlides(input: WrappedSlideInput): WrappedSlide[] {
  const slides: WrappedSlide[] = []
  const shoots = positive(input.shoots)
  const videos = positive(input.videosDelivered)
  const reels = positive(input.reels)
  const walkthroughs = positive(input.walkthroughs)
  const neighborhoods = input.neighborhoods.map((item) => item.trim()).filter(Boolean).slice(0, 8)
  const headline = input.headline.trim() || 'Your year on film.'
  const filmed = wholeCount(input.listingsFilmed)
  const introStats: { value: string; label: string }[] = []
  if (shoots != null) introStats.push({ value: String(shoots), label: unit(shoots, 'shoot', 'shoots') })
  if (videos != null) introStats.push({ value: String(videos), label: unit(videos, 'video', 'videos') })
  if (introStats.length < 3 && filmed != null) introStats.push({ value: String(filmed), label: 'filmed' })
  slides.push({
    id: 'intro',
    kind: 'intro',
    year: input.year,
    clientName: input.clientName.trim() || 'Client',
    company: input.company.trim(),
    headline,
    stats: introStats.slice(0, 3),
  })
  if (shoots != null) {
    const shootsDetail = clip(input.shootsDetail, 80)
    slides.push({
      id: 'shoots',
      kind: 'stat',
      kicker: 'This year',
      value: String(shoots),
      label: unit(shoots, 'shoot together', 'shoots together'),
      ...(shootsDetail ? { detail: shootsDetail } : {}),
    })
  }
  if (videos != null) {
    slides.push({
      id: 'videos',
      kind: 'stat',
      kicker: 'Delivered',
      value: String(videos),
      label: unit(videos, 'video delivered', 'videos delivered'),
    })
  }
  if (reels != null) {
    slides.push({
      id: 'reels',
      kind: 'stat',
      kicker: 'The cut',
      value: String(reels),
      label: unit(reels, 'reel', 'reels'),
    })
  }
  if (walkthroughs != null) {
    slides.push({
      id: 'walkthroughs',
      kind: 'stat',
      kicker: 'The walk',
      value: String(walkthroughs),
      label: unit(walkthroughs, 'walkthrough', 'walkthroughs'),
    })
  }
  if (neighborhoods.length > 0) {
    slides.push({
      id: 'neighborhoods',
      kind: 'neighborhoods',
      kicker: 'On the map',
      title: neighborhoods.length === 1 ? 'Where you filmed' : 'Where you filmed',
      items: neighborhoods,
    })
  }
  const pack = packCards(input.topListings)
  if (pack.length > 0) {
    slides.push({
      id: 'top-listings',
      kind: 'pack',
      year: input.year,
      clientName: input.clientName.trim() || 'Client',
      company: input.company.trim(),
      title: pack.length === 1 ? 'Top listing' : `Top ${pack.length} Listings`,
      subtitle: 'Rip open your pack',
      items: pack,
    })
  }
  if (input.topVideoTitle.trim()) {
    slides.push({
      id: 'top-video',
      kind: 'stat',
      kicker: 'Top video',
      value: input.topVideoTitle.trim(),
      label: input.topVideoDetail.trim() || 'The one to remember',
      imageUrl: thumbnailFromLink(input.topVideoThumbnail),
    })
  }
  if (input.awardText.trim()) {
    slides.push({
      id: 'award',
      kind: 'stat',
      kicker: 'Superlative',
      value: input.awardText.trim(),
      label: 'Your 2026 award',
    })
  }
  if (filmed != null) {
    slides.push({ id: 'result', kind: 'result', filmed, line: `${filmed} Filmed` })
  }
  const videoUrl = input.videoMessageUrl ? httpsUrl(input.videoMessageUrl) : null
  if (videoUrl) {
    slides.push({
      id: 'message',
      kind: 'video',
      kicker: 'A note from Larry',
      title: `For ${firstName(input.clientName)}`,
      videoUrl,
    })
  }
  const shareStats: { value: string; label: string }[] = []
  if (shoots != null) shareStats.push({ value: String(shoots), label: unit(shoots, 'shoot', 'shoots') })
  if (videos != null) shareStats.push({ value: String(videos), label: unit(videos, 'video', 'videos') })
  if (filmed != null) shareStats.push({ value: String(filmed), label: 'filmed' })
  const shareNames = shareCardIdentity(input.clientName, input.company, input.shareCardName)
  slides.push({
    id: 'share',
    kind: 'share',
    year: input.year,
    clientName: shareNames.clientName,
    company: shareNames.company,
    award: input.awardText.trim(),
    stats: shareStats,
    neighborhoods: neighborhoods.slice(0, 3),
    topVideoTitle: input.topVideoTitle.trim(),
    thumbnailUrl: thumbnailFromLink(input.topVideoThumbnail),
    shareUrl: input.shareUrl,
  })
  return slides
}

/**
 * The share card’s headline and the line under it.
 * Business name replaces the person only when the company is non-empty.
 * The company line is then cleared so the person is not left in the subtitle or the footer.
 */
function shareCardIdentity(
  clientName: string,
  company: string,
  mode: WrappedShareCardName | undefined,
): { clientName: string; company: string } {
  const person = clientName.trim() || 'Client'
  const business = company.trim()
  if (mode === 'business' && business) return { clientName: business, company: '' }
  return { clientName: person, company: business }
}

function packCards(listings: WrappedTopListing[] | undefined) {
  return (listings ?? [])
    .filter((item) => item.title.trim())
    .slice(0, TOP_LISTING_LIMIT)
    .map((item, index) => ({
      rank: String(index + 1).padStart(2, '0'),
      title: item.title.trim(),
      views: item.views.trim(),
      imageUrl: thumbnailFromLink(item.thumbnail),
    }))
}

function wholeCount(value: number | null | undefined): number | null {
  if (value == null || !Number.isInteger(value) || value < 0 || value > 9999) return null
  return value
}


export function slidesFromStats(args: {
  year: number
  clientName: string
  company: string
  headline: string
  awardText: string
  videoMessageUrl: string | null
  stats: WrappedStats
  shareUrl: string | null
}): WrappedSlide[] {
  return buildWrappedSlides({
    year: args.year,
    clientName: args.clientName,
    company: args.company,
    headline: args.headline,
    awardText: args.awardText,
    videoMessageUrl: args.videoMessageUrl,
    shoots: args.stats.shoots,
    shootsDetail: args.stats.shootsDetail,
    videosDelivered: args.stats.videosDelivered,
    reels: args.stats.reels,
    walkthroughs: args.stats.walkthroughs,
    neighborhoods: args.stats.neighborhoods,
    topVideoTitle: args.stats.topVideoTitle,
    topVideoDetail: args.stats.topVideoDetail,
    topVideoThumbnail: args.stats.topVideoThumbnail,
    listingsFilmed: args.stats.listingsFilmed,
    topListings: args.stats.topListings,
    shareCardName: args.stats.shareCardName,
    shareUrl: args.shareUrl,
  })
}

export function previewCount(raw: string): number | null {
  const text = raw.trim()
  if (!/^\d{1,4}$/.test(text)) return null
  const value = Number(text)
  return value > 0 ? value : null
}

export function slidesFromFields(args: {
  year: number
  clientName: string
  company: string
  fields: WrappedEditorFields
  shareUrl: string | null
}): WrappedSlide[] {
  const neighborhoods = args.fields.neighborhoods
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  return buildWrappedSlides({
    year: args.year,
    clientName: args.clientName,
    company: args.company,
    headline: args.fields.headline,
    awardText: args.fields.awardText,
    videoMessageUrl: args.fields.videoMessageUrl.trim() || null,
    shoots: previewCount(args.fields.shoots),
    shootsDetail: args.fields.shootsDetail,
    videosDelivered: previewCount(args.fields.videosDelivered),
    reels: previewCount(args.fields.reels),
    walkthroughs: previewCount(args.fields.walkthroughs),
    neighborhoods,
    topVideoTitle: args.fields.topVideoTitle,
    topVideoDetail: args.fields.topVideoDetail,
    topVideoThumbnail: args.fields.topVideoThumbnail,
    listingsFilmed: blankableCount(args.fields.listingsFilmed),
    topListings: args.fields.topListings,
    shareCardName: args.fields.shareCardName,
    shareUrl: args.shareUrl,
  })
}

function blankableCount(raw: string): number | null {
  const text = raw.trim()
  if (!/^\d{1,4}$/.test(text)) return null
  return Number(text)
}

export interface VideoEmbed {
  kind: 'file' | 'youtube' | 'vimeo'
  src: string
  soundSrc: string
}

export function videoEmbed(raw: string): VideoEmbed | null {
  const parsed = httpsUrl(raw.trim())
  if (!parsed) return null
  const url = new URL(parsed)
  const host = url.hostname.replace(/^www\./, '')
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0]
    return youtubeEmbed(id)
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'm.youtube.com') {
    const fromQuery = url.searchParams.get('v')
    const parts = url.pathname.split('/').filter(Boolean)
    const id = fromQuery || (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' ? parts[1] : null)
    return youtubeEmbed(id)
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean).find((part) => /^\d+$/.test(part))
    if (!id) return { kind: 'file', src: parsed, soundSrc: parsed }
    const muted = `https://player.vimeo.com/video/${id}?autoplay=1&muted=1&playsinline=1`
    return { kind: 'vimeo', src: muted, soundSrc: `https://player.vimeo.com/video/${id}?autoplay=1&muted=0&playsinline=1` }
  }
  return { kind: 'file', src: parsed, soundSrc: parsed }
}

function youtubeEmbed(id: string | null | undefined): VideoEmbed | null {
  if (!id || !/^[\w-]{6,32}$/.test(id)) return null
  const base = `https://www.youtube-nocookie.com/embed/${id}`
  return {
    kind: 'youtube',
    src: `${base}?autoplay=1&mute=1&playsinline=1&rel=0`,
    soundSrc: `${base}?autoplay=1&mute=0&playsinline=1&rel=0`,
  }
}

/** YouTube and Vimeo links become a still. A direct https image is used as itself. Instagram pages and CDN addresses are not. */
export function thumbnailFromLink(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (isUnresolvedInstagramImage(trimmed)) return null
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed
  const parsed = httpsUrl(trimmed)
  if (!parsed) return null
  const url = new URL(parsed)
  const host = url.hostname.replace(/^www\./, '')
  const youtube = youtubeVideoId(url, host)
  if (youtube) return `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`
  if (host === 'vimeo.com' || host === 'player.vimeo.com') return null
  if (host === 'i.ytimg.com' || host.endsWith('.public.blob.vercel-storage.com') || /\.(png|jpe?g|webp|gif|avif|svg)(\?|$)/i.test(url.pathname)) {
    return parsed
  }
  return null
}

export function vimeoVideoId(raw: string): string | null {
  const parsed = httpsUrl(raw.trim())
  if (!parsed) return null
  const url = new URL(parsed)
  const host = url.hostname.replace(/^www\./, '')
  if (host !== 'vimeo.com' && host !== 'player.vimeo.com') return null
  return url.pathname.split('/').filter(Boolean).find((part) => /^\d+$/.test(part)) ?? null
}

function youtubeVideoId(url: URL, host: string): string | null {
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0]
    return id && /^[\w-]{6,32}$/.test(id) ? id : null
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'm.youtube.com') {
    const fromQuery = url.searchParams.get('v')
    const parts = url.pathname.split('/').filter(Boolean)
    const id = fromQuery || (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' ? parts[1] : null)
    return id && /^[\w-]{6,32}$/.test(id) ? id : null
  }
  return null
}

export function wrappedSharePath(token: string): string {
  return `/wrapped/${encodeURIComponent(token)}`
}

export function clientWrappedPath(): string {
  return '/portal/wrapped'
}

