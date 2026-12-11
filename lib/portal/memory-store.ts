import type { BriefRow, BriefUpdate, NewBriefRecord } from '../db'
import { attachClientEmails, clientEmailAddresses, normalizeClientEmails, readFrameioUrl, emailList } from './clients'
import {
  appointmentTypesMatch,
  firstMatchingAppointment,
  type AppointmentMatchOptions,
} from './appointment-types'
import { DEFAULT_COUNTED_TYPES } from './cycle'
import { clientOwnsBrief } from '../brief-logic'
import { normalizeEmail, normalizeStoredLocation } from './ingest'
import { parseNotionPageId, storedNotionClientId } from './notion-id'
import { PERSONAL_LINK_DAY_WINDOW_MS } from './personal-link'
import type { ClientStage } from './video-progress'
import { isClientStage } from './video-progress'
import type {
  AppointmentPatch,
  AppointmentRecord,
  ClientInput,
  ClientRatingRecord,
  ClientRatingState,
  ClientRecord,
  NewAppointment,
  NewClientRating,
  PersonalLinkRow,
  PortalStore,
} from './types'
import { emptyRatingState } from './rating'
import { emptyWrappedStats, parseWrappedStats, type WrappedDraft, type WrappedRecord } from './wrapped'

interface MagicLinkRow {
  id: number
  clientId: number
  tokenHash: string
  expiresAt: string
  usedAt: string | null
  createdAt: string
}

interface SessionRow {
  tokenHash: string
  clientId: number
  expiresAt: string
}

interface PersonalAttemptRow {
  tokenHash: string
  createdAt: string
}

interface RatingStateRow {
  clientId: number
  lastPromptedAt: string | null
  googleReviewClickedAt: string | null
}

export interface MemoryData {
  clients: ClientRecord[]
  appointments: AppointmentRecord[]
  magicLinks: MagicLinkRow[]
  sessions: SessionRow[]
  personalLinks: PersonalLinkRow[]
  personalAttempts: PersonalAttemptRow[]
  countedTypes: string[]
  briefShootDates: { name: string; email: string; shootDate: string }[]
  briefs: BriefRow[]
  videoStages: { pageId: string; stage: ClientStage }[]
  ratings: ClientRatingRecord[]
  ratingState: RatingStateRow[]
  wrapped: WrappedRecord[]
  seq: { client: number; appointment: number; magic: number; brief: number; rating: number }
}

export function emptyMemoryData(): MemoryData {
  return {
    clients: [],
    appointments: [],
    magicLinks: [],
    sessions: [],
    personalLinks: [],
    personalAttempts: [],
    countedTypes: [...DEFAULT_COUNTED_TYPES],
    briefShootDates: [],
    briefs: [],
    videoStages: [],
    ratings: [],
    ratingState: [],
    wrapped: [],
    seq: { client: 1, appointment: 1, magic: 1, brief: 1, rating: 1 },
  }
}

function planFields(input: ClientInput, existing: ClientRecord | null) {
  if (input.kind === 'project') {
    return { planSize: null, renewalDate: null, billingAnchorDay: null }
  }
  const renewalDate = input.renewalDate
  const anchor =
    existing && existing.renewalDate === renewalDate && existing.billingAnchorDay
      ? existing.billingAnchorDay
      : renewalDate
        ? Number(renewalDate.slice(8, 10))
        : null
  return { planSize: input.planSize, renewalDate, billingAnchorDay: anchor }
}

function sameInstant(a: string, b: string): boolean {
  return new Date(a).getTime() === new Date(b).getTime()
}

export class MemoryStore implements PortalStore {
  data: MemoryData

  constructor(data: MemoryData = emptyMemoryData()) {
    this.data = data
    for (const client of this.data.clients) {
      const legacy = client as ClientRecord & { frameioLinks?: unknown }
      if (!client.kind) client.kind = 'subscription'
      if (client.schedulingLink === undefined) client.schedulingLink = null
      if (!client.frameioUrl) client.frameioUrl = readFrameioUrl(legacy.frameioLinks)
      client.additionalEmails = emailList(client.additionalEmails).filter((email) => email !== normalizeEmail(client.email))
      client.notionClientId = parseNotionPageId(client.notionClientId)
    }
    if (!this.data.briefs) this.data.briefs = []
    for (const brief of this.data.briefs) {
      if (typeof brief.video_quantities !== 'string' || !brief.video_quantities.trim()) {
        brief.video_quantities = null
      }
    }
    if (!Array.isArray(this.data.videoStages)) this.data.videoStages = []
    if (!this.data.seq.brief) this.data.seq.brief = 1
    if (!Array.isArray(this.data.personalLinks)) this.data.personalLinks = []
    if (!Array.isArray(this.data.personalAttempts)) this.data.personalAttempts = []
    if (!Array.isArray(this.data.ratings)) this.data.ratings = []
    if (!Array.isArray(this.data.ratingState)) this.data.ratingState = []
    if (!this.data.seq.rating) this.data.seq.rating = 1
    if (!Array.isArray(this.data.wrapped)) this.data.wrapped = []
  }

  async ensureReady(): Promise<void> {}

  async listClients(): Promise<ClientRecord[]> {
    return [...this.data.clients].sort((a, b) => a.name.localeCompare(b.name))
  }

  async getClient(id: number): Promise<ClientRecord | null> {
    return this.data.clients.find((client) => client.id === id) ?? null
  }

  async findClientByEmail(email: string): Promise<ClientRecord | null> {
    const norm = normalizeEmail(email)
    return this.data.clients.find((client) => clientEmailAddresses(client).includes(norm)) ?? null
  }

  async createClient(input: ClientInput): Promise<ClientRecord> {
    const emails = normalizeClientEmails(input)
    this.assertEmailsAvailable(clientEmailAddresses(emails))
    const plan = planFields(input, null)
    const client: ClientRecord = {
      id: this.data.seq.client++,
      name: input.name,
      email: emails.email,
      additionalEmails: emails.additionalEmails,
      company: input.company,
      kind: input.kind,
      planSize: plan.planSize,
      renewalDate: plan.renewalDate,
      billingAnchorDay: plan.billingAnchorDay,
      schedulingLink: input.schedulingLink,
      frameioUrl: input.frameioUrl,
      notionClientId: storedNotionClientId(input.notionClientId),
      active: input.active,
    }
    this.data.clients.push(client)
    await attachClientEmails(this, client)
    return client
  }

  async updateClient(id: number, input: ClientInput): Promise<ClientRecord> {
    const client = await this.getClient(id)
    if (!client) throw new Error('Client not found')
    const emails = normalizeClientEmails(input)
    this.assertEmailsAvailable(clientEmailAddresses(emails), id)
    const plan = planFields(input, client)
    client.name = input.name
    client.email = emails.email
    client.additionalEmails = emails.additionalEmails
    client.company = input.company
    client.kind = input.kind
    client.planSize = plan.planSize
    client.renewalDate = plan.renewalDate
    client.billingAnchorDay = plan.billingAnchorDay
    client.schedulingLink = input.schedulingLink
    client.frameioUrl = input.frameioUrl
    if (input.notionClientId !== undefined) {
      client.notionClientId = storedNotionClientId(input.notionClientId)
    }
    client.active = input.active
    await attachClientEmails(this, client)
    return client
  }

  async deleteClient(id: number): Promise<void> {
    const client = await this.getClient(id)
    if (!client) throw new Error('Client not found')
    for (const appointment of this.data.appointments) {
      if (appointment.clientId === id) appointment.clientId = null
    }
    for (const brief of this.data.briefs) {
      if (brief.client_id === id) brief.client_id = null
    }
    this.data.magicLinks = this.data.magicLinks.filter((link) => link.clientId !== id)
    this.data.sessions = this.data.sessions.filter((session) => session.clientId !== id)
    this.data.personalLinks = this.data.personalLinks.filter((link) => link.clientId !== id)
    this.data.ratings = this.data.ratings.filter((rating) => rating.clientId !== id)
    this.data.ratingState = this.data.ratingState.filter((state) => state.clientId !== id)
    this.data.wrapped = this.data.wrapped.filter((row) => row.clientId !== id)
    this.data.clients = this.data.clients.filter((row) => row.id !== id)
  }

  private assertEmailsAvailable(emails: string[], exceptId?: number) {
    const wanted = new Set(emails)
    for (const other of this.data.clients) {
      if (other.id === exceptId) continue
      for (const email of clientEmailAddresses(other)) {
        if (wanted.has(email)) throw new Error('A client with that email already exists')
      }
    }
  }

  async updateRenewal(id: number, renewalDate: string): Promise<void> {
    const client = await this.getClient(id)
    if (!client) throw new Error('Client not found')
    client.renewalDate = renewalDate
  }

  async findAppointmentByAcuityId(acuityId: string): Promise<AppointmentRecord | null> {
    return this.data.appointments.find((row) => row.acuityAppointmentId === acuityId) ?? null
  }

  async findAppointmentByNaturalKey(
    email: string,
    appointmentType: string,
    startAt: string,
    options?: AppointmentMatchOptions,
  ): Promise<AppointmentRecord | null> {
    const norm = normalizeEmail(email)
    const atTime = this.data.appointments.filter(
      (row) => row.clientEmail === norm && sameInstant(row.startAt, startAt),
    )
    return firstMatchingAppointment(atTime, (row) => row.appointmentType, appointmentType, options)
  }

  async listOpenAppointments(
    email: string,
    appointmentType: string,
    options?: AppointmentMatchOptions,
  ): Promise<AppointmentRecord[]> {
    const norm = normalizeEmail(email)
    return this.data.appointments.filter(
      (row) =>
        row.clientEmail === norm &&
        appointmentTypesMatch(row.appointmentType, appointmentType, options) &&
        !row.needsReview &&
        (row.status === 'scheduled' || row.status === 'rescheduled'),
    )
  }

  async insertAppointment(row: NewAppointment): Promise<AppointmentRecord> {
    const appointment: AppointmentRecord = {
      id: this.data.seq.appointment++,
      ...row,
      location: normalizeStoredLocation(row.location),
      createdAt: new Date().toISOString(),
    }
    this.data.appointments.push(appointment)
    return appointment
  }

  async updateAppointment(id: number, patch: AppointmentPatch): Promise<AppointmentRecord> {
    const row = this.data.appointments.find((appointment) => appointment.id === id)
    if (!row) throw new Error('Appointment not found')
    Object.assign(row, patch)
    if (patch.location !== undefined) row.location = normalizeStoredLocation(patch.location)
    return row
  }

  async listAppointmentsForClient(clientId: number): Promise<AppointmentRecord[]> {
    return this.data.appointments
      .filter((row) => row.clientId === clientId)
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  }

  async listAppointments(): Promise<AppointmentRecord[]> {
    return [...this.data.appointments].sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  }

  async listNeedsReview(): Promise<AppointmentRecord[]> {
    return this.data.appointments
      .filter((row) => row.needsReview)
      .sort((a, b) => b.id - a.id)
  }

  async dismissReview(id: number): Promise<boolean> {
    const index = this.data.appointments.findIndex((row) => row.id === id && row.needsReview)
    if (index === -1) return false
    this.data.appointments.splice(index, 1)
    return true
  }

  async attachUnmatched(email: string, clientId: number): Promise<void> {
    const norm = normalizeEmail(email)
    for (const row of this.data.appointments) {
      if (row.clientEmail !== norm) continue
      if (row.clientId != null && row.clientId !== clientId) continue
      row.clientId = clientId
      if (row.reviewReason === 'unmatched_client') {
        row.needsReview = false
        row.reviewReason = null
      }
    }
  }

  async getCountedTypes(): Promise<string[]> {
    return [...this.data.countedTypes]
  }

  async setCountedTypes(types: string[]): Promise<void> {
    this.data.countedTypes = [...types]
  }

  async countRecentMagicLinks(clientId: number, sinceIso: string): Promise<number> {
    const since = new Date(sinceIso).getTime()
    return this.data.magicLinks.filter(
      (link) => link.clientId === clientId && new Date(link.createdAt).getTime() >= since,
    ).length
  }

  async createMagicLink(clientId: number, tokenHash: string, expiresAt: string): Promise<void> {
    this.data.magicLinks.push({
      id: this.data.seq.magic++,
      clientId,
      tokenHash,
      expiresAt,
      usedAt: null,
      createdAt: new Date().toISOString(),
    })
  }

  async consumeMagicLink(tokenHash: string, nowIso: string): Promise<ClientRecord | null> {
    const link = this.data.magicLinks.find((row) => row.tokenHash === tokenHash)
    if (!link || link.usedAt) return null
    if (new Date(link.expiresAt).getTime() <= new Date(nowIso).getTime()) return null
    link.usedAt = nowIso
    const client = await this.getClient(link.clientId)
    if (!client?.active) return null
    return client
  }

  async createSession(clientId: number, tokenHash: string, expiresAt: string): Promise<void> {
    this.data.sessions = this.data.sessions.filter((session) => session.tokenHash !== tokenHash)
    this.data.sessions.push({ tokenHash, clientId, expiresAt })
  }

  async getClientBySession(tokenHash: string, nowIso: string): Promise<ClientRecord | null> {
    const session = this.data.sessions.find((row) => row.tokenHash === tokenHash)
    if (!session) return null
    if (new Date(session.expiresAt).getTime() <= new Date(nowIso).getTime()) return null
    const client = await this.getClient(session.clientId)
    if (!client?.active) return null
    return client
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.data.sessions = this.data.sessions.filter((session) => session.tokenHash !== tokenHash)
  }

  async getPersonalLink(clientId: number): Promise<PersonalLinkRow | null> {
    return this.data.personalLinks.find((row) => row.clientId === clientId) ?? null
  }

  async listPersonalLinks(): Promise<PersonalLinkRow[]> {
    return [...this.data.personalLinks]
  }

  async findClientByPersonalLink(tokenHash: string): Promise<ClientRecord | null> {
    const row = this.data.personalLinks.find((link) => link.tokenHash === tokenHash)
    if (!row) return null
    return this.getClient(row.clientId)
  }

  async insertPersonalLink(clientId: number, tokenHash: string, tokenCipher: string): Promise<boolean> {
    if (this.data.personalLinks.some((row) => row.clientId === clientId)) return false
    if (this.data.personalLinks.some((row) => row.tokenHash === tokenHash)) {
      throw new Error('Personal link already exists')
    }
    this.data.personalLinks.push({ clientId, tokenHash, tokenCipher })
    return true
  }

  async replacePersonalLink(clientId: number, tokenHash: string, tokenCipher: string): Promise<void> {
    if (this.data.personalLinks.some((row) => row.tokenHash === tokenHash && row.clientId !== clientId)) {
      throw new Error('Personal link already exists')
    }
    this.data.personalLinks = this.data.personalLinks.filter((row) => row.clientId !== clientId)
    this.data.personalLinks.push({ clientId, tokenHash, tokenCipher })
  }

  async countPersonalLinkAttempts(tokenHash: string, sinceIso: string): Promise<number> {
    const since = new Date(sinceIso).getTime()
    return this.data.personalAttempts.filter(
      (row) => row.tokenHash === tokenHash && new Date(row.createdAt).getTime() >= since,
    ).length
  }

  async recordPersonalLinkAttempt(tokenHash: string, nowIso: string): Promise<void> {
    const now = new Date(nowIso).getTime()
    if (Number.isNaN(now)) return
    const cutoff = now - PERSONAL_LINK_DAY_WINDOW_MS
    this.data.personalAttempts = this.data.personalAttempts.filter(
      (row) => new Date(row.createdAt).getTime() >= cutoff,
    )
    this.data.personalAttempts.push({ tokenHash, createdAt: nowIso })
  }

  async clearPersonalLinkAttempts(tokenHash: string): Promise<void> {
    this.data.personalAttempts = this.data.personalAttempts.filter((row) => row.tokenHash !== tokenHash)
  }

  async listVideoStages(pageIds: string[]): Promise<Map<string, ClientStage>> {
    const wanted = new Set(
      pageIds
        .map((id) => parseNotionPageId(id))
        .filter((id): id is string => Boolean(id)),
    )
    const stages = new Map<string, ClientStage>()
    for (const row of this.data.videoStages) {
      if (!wanted.has(row.pageId) || !isClientStage(row.stage)) continue
      stages.set(row.pageId, row.stage)
    }
    return stages
  }

  async saveVideoStages(rows: { pageId: string; stage: ClientStage }[]): Promise<void> {
    for (const row of rows) {
      if (!isClientStage(row.stage)) continue
      const pageId = parseNotionPageId(row.pageId)
      if (!pageId) continue
      const existing = this.data.videoStages.find((stage) => stage.pageId === pageId)
      if (existing) existing.stage = row.stage
      else this.data.videoStages.push({ pageId, stage: row.stage })
    }
  }

  async findBriefShootDates(name: string, email: string | string[]): Promise<string[]> {
    const nameKey = name.trim().toLowerCase()
    const emails = emailList(email)
    const emailSet = new Set(emails)
    const legacy = this.data.briefShootDates
      .filter((brief) => brief.name.trim().toLowerCase() === nameKey || emailSet.has(brief.email.trim().toLowerCase()))
      .map((brief) => brief.shootDate.slice(0, 10))
    const owned = this.data.briefs
      .filter((brief) => clientOwnsBrief(brief, { id: -1, email: emails[0] ?? '', emails }))
      .map((brief) => brief.shoot_date.slice(0, 10))
    return Array.from(new Set([...legacy, ...owned]))
  }

  async listAllBriefs(): Promise<BriefRow[]> {
    return [...this.data.briefs].sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())
  }

  async getBriefById(id: number): Promise<BriefRow | null> {
    return this.data.briefs.find((brief) => brief.id === id) ?? null
  }

  async listBriefsForClient(clientId: number, email: string | string[]): Promise<BriefRow[]> {
    const emails = emailList(email)
    return (await this.listAllBriefs()).filter((brief) =>
      clientOwnsBrief(brief, { id: clientId, email: emails[0] ?? '', emails }),
    )
  }

  async getBriefByEditTokenHash(tokenHash: string): Promise<BriefRow | null> {
    return this.data.briefs.find((brief) => brief.edit_token_hash === tokenHash) ?? null
  }

  async createBriefRecord(row: NewBriefRecord): Promise<BriefRow> {
    const brief: BriefRow = {
      id: this.data.seq.brief++,
      client_name: row.client_name,
      client_email: row.client_email,
      client_id: row.client_id,
      agent_name: row.agent_name,
      property_address: row.property_address,
      shoot_date: row.shoot_date,
      agent_on_site: row.agent_on_site,
      gate_code: row.gate_code,
      lockbox_code: row.lockbox_code,
      access_notes: row.access_notes,
      video_types: row.video_types,
      video_quantities: row.video_quantities ?? null,
      video_details: row.video_details,
      drive_link: row.drive_link,
      asset_notes: row.asset_notes,
      file_paths: row.file_paths,
      submitted_at: new Date().toISOString(),
      updated_at: null,
      edited_by_client: false,
      previous_snapshot: null,
      edit_token_hash: row.edit_token_hash,
      notion_edit_page_id: null,
      notion_edit_link: null,
    }
    this.data.briefs.push(brief)
    return brief
  }

  async updateBriefRecord(id: number, patch: BriefUpdate): Promise<BriefRow> {
    const brief = await this.getBriefById(id)
    if (!brief) throw new Error('Brief not found')
    brief.agent_name = patch.agent_name
    brief.property_address = patch.property_address
    brief.shoot_date = patch.shoot_date
    brief.agent_on_site = patch.agent_on_site
    brief.gate_code = patch.gate_code
    brief.lockbox_code = patch.lockbox_code
    brief.access_notes = patch.access_notes
    brief.video_types = patch.video_types
    brief.video_quantities = patch.video_quantities
    brief.video_details = patch.video_details
    brief.drive_link = patch.drive_link
    brief.asset_notes = patch.asset_notes
    brief.previous_snapshot = patch.previous_snapshot
    brief.edited_by_client = true
    brief.updated_at = patch.updated_at
    return brief
  }

  async getRatingState(clientId: number): Promise<ClientRatingState> {
    const row = this.data.ratingState.find((state) => state.clientId === clientId)
    if (!row) return emptyRatingState(clientId)
    return {
      clientId,
      lastPromptedAt: row.lastPromptedAt,
      googleReviewClickedAt: row.googleReviewClickedAt,
    }
  }

  async markRatingPrompted(clientId: number, atIso: string): Promise<void> {
    const client = await this.getClient(clientId)
    if (!client) throw new Error('Client not found')
    const state = this.ratingStateFor(clientId)
    state.lastPromptedAt = atIso
  }

  async insertClientRating(input: NewClientRating): Promise<ClientRatingRecord> {
    const client = await this.getClient(input.clientId)
    if (!client) throw new Error('Client not found')
    const rating: ClientRatingRecord = {
      id: this.data.seq.rating++,
      clientId: input.clientId,
      stars: input.stars,
      note: input.note,
      googleReviewClicked: false,
      createdAt: input.createdAt,
    }
    this.data.ratings.push(rating)
    const state = this.ratingStateFor(input.clientId)
    state.lastPromptedAt = input.createdAt
    return rating
  }

  async markGoogleReviewClicked(clientId: number, ratingId: number, atIso: string): Promise<boolean> {
    const rating = this.data.ratings.find((row) => row.id === ratingId && row.clientId === clientId)
    if (!rating) return false
    rating.googleReviewClicked = true
    const state = this.ratingStateFor(clientId)
    if (!state.googleReviewClickedAt) state.googleReviewClickedAt = atIso
    return true
  }

  private wrappedRow(clientId: number, year: number): WrappedRecord | null {
    return this.data.wrapped.find((row) => row.clientId === clientId && row.year === year) ?? null
  }

  private cloneStats(draft: WrappedDraft): WrappedRecord['stats'] {
    return parseWrappedStats(draft.stats)
  }

  async getWrapped(clientId: number, year: number): Promise<WrappedRecord | null> {
    const row = this.wrappedRow(clientId, year)
    return row ? { ...row, stats: parseWrappedStats(row.stats) } : null
  }

  async saveWrapped(clientId: number, year: number, draft: WrappedDraft): Promise<WrappedRecord> {
    const client = await this.getClient(clientId)
    if (!client) throw new Error('Client not found')
    const existing = this.wrappedRow(clientId, year)
    const next: WrappedRecord = {
      clientId,
      year,
      published: draft.published,
      headline: draft.headline,
      awardText: draft.awardText,
      videoMessageUrl: draft.videoMessageUrl,
      stats: this.cloneStats(draft),
      shareTokenHash: existing?.shareTokenHash ?? null,
      shareTokenCipher: existing?.shareTokenCipher ?? null,
      updatedAt: new Date().toISOString(),
    }
    if (existing) {
      const index = this.data.wrapped.indexOf(existing)
      this.data.wrapped[index] = next
    } else {
      this.data.wrapped.push(next)
    }
    return { ...next, stats: parseWrappedStats(next.stats) }
  }

  async setWrappedShareToken(
    clientId: number,
    year: number,
    tokenHash: string | null,
    tokenCipher: string | null,
  ): Promise<WrappedRecord> {
    const client = await this.getClient(clientId)
    if (!client) throw new Error('Client not found')
    if (tokenHash) {
      const clash = this.data.wrapped.find((row) => row.shareTokenHash === tokenHash && !(row.clientId === clientId && row.year === year))
      if (clash) throw new Error('Share link already exists')
    }
    const existing = this.wrappedRow(clientId, year)
    const next: WrappedRecord = existing
      ? { ...existing, stats: parseWrappedStats(existing.stats), shareTokenHash: tokenHash, shareTokenCipher: tokenCipher, updatedAt: new Date().toISOString() }
      : {
          clientId,
          year,
          published: false,
          headline: '',
          awardText: '',
          videoMessageUrl: null,
          stats: emptyWrappedStats(),
          shareTokenHash: tokenHash,
          shareTokenCipher: tokenCipher,
          updatedAt: new Date().toISOString(),
        }
    if (existing) {
      const index = this.data.wrapped.indexOf(existing)
      this.data.wrapped[index] = next
    } else {
      this.data.wrapped.push(next)
    }
    return next
  }

  async findClientWrappedByShareHash(tokenHash: string): Promise<{ client: ClientRecord; wrapped: WrappedRecord } | null> {
    const row = this.data.wrapped.find((entry) => entry.shareTokenHash === tokenHash)
    if (!row) return null
    const client = await this.getClient(row.clientId)
    if (!client) return null
    return { client, wrapped: { ...row, stats: parseWrappedStats(row.stats) } }
  }

  async listClientRatings(): Promise<ClientRatingRecord[]> {
    return [...this.data.ratings].sort((a, b) => {
      const byTime = b.createdAt.localeCompare(a.createdAt)
      return byTime === 0 ? b.id - a.id : byTime
    })
  }

  private ratingStateFor(clientId: number): RatingStateRow {
    const existing = this.data.ratingState.find((state) => state.clientId === clientId)
    if (existing) return existing
    const created: RatingStateRow = { clientId, lastPromptedAt: null, googleReviewClickedAt: null }
    this.data.ratingState.push(created)
    return created
  }

  async setBriefNotionLink(id: number, pageId: string | null, source: 'auto' | 'manual'): Promise<BriefRow> {
    const brief = await this.getBriefById(id)
    if (!brief) throw new Error('Brief not found')
    const stored = pageId == null || pageId.trim() === '' ? null : parseNotionPageId(pageId)
    if (pageId && pageId.trim() && !stored) throw new Error('Notion edit must be a Notion page link or id')
    if (source === 'auto') {
      if (!stored || brief.notion_edit_page_id || brief.notion_edit_link === 'manual') return brief
      brief.notion_edit_page_id = stored
      brief.notion_edit_link = 'auto'
      return brief
    }
    brief.notion_edit_page_id = stored
    brief.notion_edit_link = 'manual'
    return brief
  }
}
