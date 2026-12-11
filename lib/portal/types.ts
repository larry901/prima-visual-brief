import type { BriefRow, BriefUpdate, NewBriefRecord } from '../db'
import type { AppointmentMatchOptions } from './appointment-types'
import type { ClientStage } from './video-progress'
import type { WrappedDraft, WrappedRecord } from './wrapped'

export type PlanSize = 1 | 2 | 4
export type ClientKind = 'subscription' | 'project'
export type AppointmentStatus = 'scheduled' | 'rescheduled' | 'cancelled'
export type IngestEventName = 'new' | 'rescheduled' | 'cancelled'

export interface ClientRecord {
  id: number
  name: string
  /** Primary address. Sign-in, ingest, and the scheduler prefill all accept this. */
  email: string
  /** Other people on the same account. Same portal, same shoot count. */
  additionalEmails: string[]
  company: string
  kind: ClientKind
  planSize: PlanSize | null
  renewalDate: string | null
  billingAnchorDay: number | null
  schedulingLink: string | null
  frameioUrl: string | null
  /** Notion Clients page this portal is allowed to see videos for. Null when unlinked. */
  notionClientId: string | null
  active: boolean
}

export interface ClientInput {
  name: string
  email: string
  /** Omitted means none. Stored lowercase, never including the primary. */
  additionalEmails?: string[]
  company: string
  kind: ClientKind
  planSize: PlanSize | null
  renewalDate: string | null
  schedulingLink: string | null
  frameioUrl: string | null
  /**
   * Omitted on update leaves the stored page alone. Null clears it.
   * A page URL is accepted and stored as the id.
   */
  notionClientId?: string | null
  active: boolean
}

/** Lookup row for a client's stable portal link. The raw token is never stored. */
export interface PersonalLinkRow {
  clientId: number
  tokenHash: string
  tokenCipher: string
}

export interface AppointmentRecord {
  id: number
  clientId: number | null
  acuityAppointmentId: string | null
  appointmentType: string
  startAt: string
  status: AppointmentStatus
  source: string
  clientEmail: string
  clientName: string
  rawSubject: string | null
  /**
   * Property address from the booking, when the ingest payload included one.
   * Null on older rows and when the booking had no address.
   */
  location: string | null
  needsReview: boolean
  reviewReason: string | null
  /** When the row was stored. Older in-memory rows may omit it. */
  createdAt?: string
}

export interface NewAppointment {
  clientId: number | null
  acuityAppointmentId: string | null
  appointmentType: string
  startAt: string
  status: AppointmentStatus
  source: string
  clientEmail: string
  clientName: string
  rawSubject: string | null
  /**
   * Property address from the booking. Omit it to store null on insert.
   * On update, omit it to leave the stored address unchanged.
   */
  location?: string | null
  needsReview: boolean
  reviewReason: string | null
}

export interface AppointmentPatch {
  clientId?: number | null
  appointmentType?: string
  startAt?: string
  status?: AppointmentStatus
  clientEmail?: string
  clientName?: string
  rawSubject?: string | null
  /** Set to replace the stored address. Omit to leave it unchanged. Null clears it. */
  location?: string | null
  needsReview?: boolean
  reviewReason?: string | null
}

export interface IngestStore {
  findClientByEmail(email: string): Promise<ClientRecord | null>
  findAppointmentByAcuityId(acuityId: string): Promise<AppointmentRecord | null>
  findAppointmentByNaturalKey(
    email: string,
    appointmentType: string,
    startAt: string,
    options?: AppointmentMatchOptions,
  ): Promise<AppointmentRecord | null>
  listOpenAppointments(
    email: string,
    appointmentType: string,
    options?: AppointmentMatchOptions,
  ): Promise<AppointmentRecord[]>
  insertAppointment(row: NewAppointment): Promise<AppointmentRecord>
  updateAppointment(id: number, patch: AppointmentPatch): Promise<AppointmentRecord>
}

export interface PortalStore extends IngestStore {
  ensureReady(): Promise<void>
  listClients(): Promise<ClientRecord[]>
  getClient(id: number): Promise<ClientRecord | null>
  createClient(input: ClientInput): Promise<ClientRecord>
  updateClient(id: number, input: ClientInput): Promise<ClientRecord>
  /**
   * Remove the roster row. Appointments stay and lose client_id (shoot history and
   * needs-review rows remain). Briefs stay and lose client_id. Sessions, extra
   * emails, and portal links go with the client.
   */
  deleteClient(id: number): Promise<void>
  updateRenewal(id: number, renewalDate: string): Promise<void>
  listAppointmentsForClient(clientId: number): Promise<AppointmentRecord[]>
  /** Every stored appointment, including unmatched and discovery calls. */
  listAppointments(): Promise<AppointmentRecord[]>
  listNeedsReview(): Promise<AppointmentRecord[]>
  dismissReview(id: number): Promise<boolean>
  attachUnmatched(email: string, clientId: number): Promise<void>
  getCountedTypes(): Promise<string[]>
  setCountedTypes(types: string[]): Promise<void>
  countRecentMagicLinks(clientId: number, sinceIso: string): Promise<number>
  createMagicLink(clientId: number, tokenHash: string, expiresAt: string): Promise<void>
  consumeMagicLink(tokenHash: string, nowIso: string): Promise<ClientRecord | null>
  createSession(clientId: number, tokenHash: string, expiresAt: string): Promise<void>
  getClientBySession(tokenHash: string, nowIso: string): Promise<ClientRecord | null>
  deleteSession(tokenHash: string): Promise<void>
  getPersonalLink(clientId: number): Promise<PersonalLinkRow | null>
  listPersonalLinks(): Promise<PersonalLinkRow[]>
  findClientByPersonalLink(tokenHash: string): Promise<ClientRecord | null>
  /** Insert only when this client has no link yet. False means one already exists. */
  insertPersonalLink(clientId: number, tokenHash: string, tokenCipher: string): Promise<boolean>
  replacePersonalLink(clientId: number, tokenHash: string, tokenCipher: string): Promise<void>
  countPersonalLinkAttempts(tokenHash: string, sinceIso: string): Promise<number>
  recordPersonalLinkAttempt(tokenHash: string, nowIso: string): Promise<void>
  clearPersonalLinkAttempts(tokenHash: string): Promise<void>
  /** Last client-facing stage for these Notion pages. Unknown ids are omitted. */
  listVideoStages(pageIds: string[]): Promise<Map<string, ClientStage>>
  /** Remember a client-facing stage. Internal Notion statuses are not stored. */
  saveVideoStages(rows: { pageId: string; stage: ClientStage }[]): Promise<void>
  findBriefShootDates(name: string, email: string | string[]): Promise<string[]>
  listAllBriefs(): Promise<BriefRow[]>
  getBriefById(id: number): Promise<BriefRow | null>
  listBriefsForClient(clientId: number, email: string | string[]): Promise<BriefRow[]>
  getBriefByEditTokenHash(tokenHash: string): Promise<BriefRow | null>
  createBriefRecord(row: NewBriefRecord): Promise<BriefRow>
  updateBriefRecord(id: number, patch: BriefUpdate): Promise<BriefRow>
  /**
   * Store the Edit page for a brief. `auto` fills an empty link only.
   * `manual` sets or clears it and is kept on later automatic passes.
   */
  setBriefNotionLink(id: number, pageId: string | null, source: 'auto' | 'manual'): Promise<BriefRow>
  getRatingState(clientId: number): Promise<ClientRatingState>
  /** Remember that this client was asked, including when they dismiss the prompt. */
  markRatingPrompted(clientId: number, atIso: string): Promise<void>
  /**
   * Store one private rating and mark the client as asked at `createdAt`.
   * Does not send email.
   */
  insertClientRating(input: NewClientRating): Promise<ClientRatingRecord>
  /**
   * Record that this client opened the Google review link from this rating.
   * False when the rating is missing or belongs to someone else.
   * The first tap keeps its timestamp.
   */
  markGoogleReviewClicked(clientId: number, ratingId: number, atIso: string): Promise<boolean>
  /** Newest first. */
  listClientRatings(): Promise<ClientRatingRecord[]>
  getWrapped(clientId: number, year: number): Promise<WrappedRecord | null>
  /** Saves content and publish state. Does not change the share token. */
  saveWrapped(clientId: number, year: number, draft: WrappedDraft): Promise<WrappedRecord>
  /**
   * Sets or clears the public share token. Creates an empty unpublished row when
   * this client has no Wrapped row yet. Null hash and cipher revoke the link.
   */
  setWrappedShareToken(
    clientId: number,
    year: number,
    tokenHash: string | null,
    tokenCipher: string | null,
  ): Promise<WrappedRecord>
  findClientWrappedByShareHash(tokenHash: string): Promise<{ client: ClientRecord; wrapped: WrappedRecord } | null>
}

export interface ClientRatingState {
  clientId: number
  lastPromptedAt: string | null
  googleReviewClickedAt: string | null
}

export interface ClientRatingRecord {
  id: number
  clientId: number
  stars: number
  note: string
  googleReviewClicked: boolean
  createdAt: string
}

export interface NewClientRating {
  clientId: number
  stars: number
  note: string
  createdAt: string
}
