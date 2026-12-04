'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { prepareScriptPhoto } from '@/app/brief/prepare-script-photo'
import WrappedStory from '@/app/portal/wrapped/WrappedStory'
import { copyText } from '@/lib/copy-text'
import { formatLongDate } from '@/lib/portal/cycle'
import { INSTAGRAM_COVER_ERROR, isInstagramCdnUrl, isPortalBlobUrl, parseInstagramMediaUrl } from '@/lib/portal/instagram-url'
import {
  fieldsFromRecord,
  fillUnlocked,
  slidesFromFields,
  thumbnailFromLink,
  vimeoVideoId,
  type WrappedTopListing,
  type WrappedEditorFields,
  type WrappedNotionSummary,
  type WrappedRecord,
  type WrappedSuggestion,
} from '@/lib/portal/wrapped'
import {
  WRAPPED_VIDEO_COMPAT_HINT,
  WRAPPED_VIDEO_FAILED,
  WRAPPED_VIDEO_UNAUTHORIZED,
  assessWrappedVideoFile,
  directVideoFileUrl,
  isStoredWrappedVideoUrl,
  uploadFailureMessage,
  wrappedVideoUsesMultipart,
} from '@/lib/portal/wrapped-video'

const STILL_ACCEPT = 'image/*,image/heic,image/heif,.heic,.heif,.jpg,.jpeg,.png,.webp'
const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm'

type PreparedStill = { ok: true; value: string } | { ok: false; error: string }
type CoverResult = { url: string } | { error: string }

const coverFlights = new Map<string, Promise<CoverResult>>()
const coverStored = new Map<string, string>()

async function requestCover(clientId: number, canonicalUrl: string): Promise<CoverResult> {
  const cached = coverStored.get(canonicalUrl)
  if (cached) return { url: cached }
  const existing = coverFlights.get(canonicalUrl)
  if (existing) return existing
  const job = fetchCover(clientId, canonicalUrl)
    .then((result) => {
      if ('url' in result) {
        if (!isPortalBlobUrl(result.url)) return { error: INSTAGRAM_COVER_ERROR }
        coverStored.set(canonicalUrl, result.url)
      }
      return result
    })
    .finally(() => {
      coverFlights.delete(canonicalUrl)
    })
  coverFlights.set(canonicalUrl, job)
  return job
}

async function fetchCover(clientId: number, url: string): Promise<CoverResult> {
  try {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(25000) : undefined
    const response = await fetch(`/api/dashboard/clients/${clientId}/wrapped/image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    })
    const data = (await response.json().catch(() => null)) as { url?: unknown; error?: unknown } | null
    if (response.ok && data && typeof data.url === 'string') return { url: data.url }
    if (typeof data?.error === 'string' && data.error) return { error: data.error }
    return { error: INSTAGRAM_COVER_ERROR }
  } catch {
    return { error: INSTAGRAM_COVER_ERROR }
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

async function uploadWrappedVideo(
  clientId: number,
  file: File,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<{ url: string } | { error: string }> {
  const assessed = assessWrappedVideoFile(clientId, file)
  if (!assessed.ok) return { error: assessed.error }
  let response: Response
  try {
    response = await fetch(`/api/dashboard/clients/${clientId}/wrapped/video`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'blob.generate-client-token',
        payload: {
          pathname: assessed.pathname,
          multipart: wrappedVideoUsesMultipart(file.size),
          clientPayload: null,
        },
      }),
      signal,
    })
  } catch (error) {
    if (isAbortError(error)) throw error
    return { error: WRAPPED_VIDEO_FAILED }
  }
  const data = (await response.json().catch(() => null)) as { clientToken?: unknown; error?: unknown } | null
  if (response.status === 401) return { error: WRAPPED_VIDEO_UNAUTHORIZED }
  if (!response.ok || !data || typeof data.clientToken !== 'string' || !data.clientToken) {
    if (typeof data?.error === 'string' && data.error) return { error: data.error }
    return { error: WRAPPED_VIDEO_FAILED }
  }
  try {
    const { put } = await import('@vercel/blob/client')
    const blob = await put(assessed.pathname, file, {
      access: 'public',
      token: data.clientToken,
      contentType: assessed.contentType,
      multipart: wrappedVideoUsesMultipart(file.size),
      abortSignal: signal,
      onUploadProgress: ({ percentage }) => {
        if (Number.isFinite(percentage)) onProgress(Math.min(100, Math.max(0, Math.round(percentage))))
      },
    })
    if (!isStoredWrappedVideoUrl(clientId, blob.url)) return { error: WRAPPED_VIDEO_FAILED }
    return { url: blob.url }
  } catch (error) {
    if (isAbortError(error)) throw error
    return { error: uploadFailureMessage(error) }
  }
}

async function resolveExternalStill(raw: string): Promise<string | null> {
  const trimmed = raw.trim()
  const still = thumbnailFromLink(trimmed)
  if (still && still !== trimmed) return still
  const vimeoId = vimeoVideoId(trimmed)
  if (!vimeoId) return null
  try {
    const response = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(trimmed)}`)
    if (!response.ok) return null
    const data = (await response.json()) as { thumbnail_url?: unknown }
    if (typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')) return data.thumbnail_url
  } catch {
    // The card leaves the photo off when a still cannot be made.
  }
  return null
}

export default function WrappedEditor({
  clientId,
  clientName,
  company,
  enabled,
  suggestion,
  notion,
  saved,
  shareUrl,
  shareError,
}: {
  clientId: number
  clientName: string
  company: string
  enabled: boolean
  suggestion: WrappedSuggestion
  notion: WrappedNotionSummary
  saved: WrappedRecord | null
  shareUrl: string | null
  shareError: string | null
}) {
  const router = useRouter()
  const suggestionKey = JSON.stringify(suggestion)
  const [fields, setFields] = useState<WrappedEditorFields>(() => fieldsFromRecord(saved, suggestion))
  const fieldsRef = useRef(fields)
  const prepares = useRef<Record<string, () => Promise<PreparedStill>>>({})
  const prepareSetters = useRef(new Map<string, (prepare: (() => Promise<PreparedStill>) | null) => void>())
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [videoUploading, setVideoUploadingState] = useState(false)
  const videoUploadingRef = useRef(false)
  const setVideoUploading = (next: boolean) => {
    videoUploadingRef.current = next
    setVideoUploadingState(next)
  }

  useEffect(() => {
    setFields((current) => {
      const next = fillUnlocked(current, suggestion)
      fieldsRef.current = next
      return next
    })
    // suggestionKey is the stable snapshot of the prefill. The object identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestionKey])

  const slides = useMemo(
    () =>
      slidesFromFields({
        year: 2026,
        clientName,
        company,
        fields,
        shareUrl,
      }),
    [clientName, company, fields, shareUrl],
  )

  const update = (patch: Partial<WrappedEditorFields>) => {
    const next = { ...fieldsRef.current, ...patch }
    fieldsRef.current = next
    setFields(next)
  }
  const lock = (key: keyof WrappedEditorFields['locks'], value: boolean) => {
    update({ locks: { ...fieldsRef.current.locks, [key]: value } })
  }
  const setterFor = (key: string) => {
    const existing = prepareSetters.current.get(key)
    if (existing) return existing
    const setter = (prepare: (() => Promise<PreparedStill>) | null) => {
      if (prepare) prepares.current[key] = prepare
      else delete prepares.current[key]
    }
    prepareSetters.current.set(key, setter)
    return setter
  }

  const save = async () => {
    if (videoUploadingRef.current) {
      setError('Wait for the video upload to finish, then save.')
      return
    }
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const top = await (prepares.current.top?.() ??
        Promise.resolve(
          parseInstagramMediaUrl(fieldsRef.current.topVideoThumbnail) || isInstagramCdnUrl(fieldsRef.current.topVideoThumbnail)
            ? { ok: false as const, error: INSTAGRAM_COVER_ERROR }
            : { ok: true as const, value: fieldsRef.current.topVideoThumbnail },
        ))
      if (!top.ok) {
        setError(top.error)
        return
      }
      const listings: WrappedTopListing[] = []
      for (let index = 0; index < fieldsRef.current.topListings.length; index += 1) {
        const current = fieldsRef.current.topListings[index]
        const prepared = await (prepares.current[`listing-${index}`]?.() ??
          Promise.resolve(
            parseInstagramMediaUrl(current.thumbnail) || isInstagramCdnUrl(current.thumbnail)
              ? { ok: false as const, error: INSTAGRAM_COVER_ERROR }
              : { ok: true as const, value: current.thumbnail },
          ))
        if (!prepared.ok) {
          setError(prepared.error)
          return
        }
        listings.push({ ...fieldsRef.current.topListings[index], thumbnail: prepared.value })
      }
      const payload: WrappedEditorFields = {
        ...fieldsRef.current,
        topVideoThumbnail: top.value,
        topListings: listings,
      }
      fieldsRef.current = payload
      setFields(payload)
      const response = await fetch(`/api/dashboard/clients/${clientId}/wrapped`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Could not save Wrapped')
      setMessage(payload.published ? 'Published. Clients see it only while the feature flag is on.' : 'Saved. It stays hidden until you publish.')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save Wrapped')
    } finally {
      setBusy(false)
    }
  }

  const share = async (action: 'issue' | 'revoke') => {
    setBusy(true)
    setError(null)
    setCopied(false)
    try {
      const response = await fetch(`/api/dashboard/clients/${clientId}/wrapped/share`, {
        method: action === 'revoke' ? 'DELETE' : 'POST',
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Could not update the share link')
      setMessage(action === 'revoke' ? 'Share link revoked.' : 'Share link ready.')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the share link')
    } finally {
      setBusy(false)
    }
  }

  const pickCandidate = (id: string) => {
    const candidate = notion.candidates.find((item) => item.id === id)
    if (!candidate) return
    const current = fieldsRef.current
    const fromLink = thumbnailFromLink(candidate.url ?? '')
    const instagram = parseInstagramMediaUrl(candidate.url ?? '')
    update({
      topVideoTitle: candidate.title,
      topVideoDetail: candidate.detail,
      topVideoThumbnail: current.topVideoThumbnail.trim() || fromLink || instagram?.canonicalUrl || current.topVideoThumbnail,
      locks: { ...current.locks, topVideo: true },
    })
  }

  const setListing = (index: number, patch: Partial<WrappedTopListing>) => {
    update({
      topListings: fieldsRef.current.topListings.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    })
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div>
        <div className="card mb-6 p-5">
          <p className="text-sm font-medium">{enabled ? 'Feature flag is on' : 'Feature flag is off'}</p>
          <p className="mt-1 text-sm text-brand-muted">
            {enabled
              ? 'Published clients see a one-time pop-up, then the announcement bar, and can open Wrapped.'
              : 'Clients see no change. This page is the staff preview, and it works while the flag is off.'}
          </p>
          <p className="mt-3 text-sm">{notion.note}</p>
          {!notion.typeFieldFound && (
            <p className="mt-2 text-sm text-brand-muted">
              No video type field was found in Notion, so reels and walkthroughs stay blank unless you fill them in.
            </p>
          )}
          <p className="mt-3 text-sm">
            <a className="underline" href={`/dashboard/clients/${clientId}/wrapped?fresh=1`}>
              Refresh counts
            </a>
            <span className="text-brand-muted"> · Save first. This reloads the page. Locked numbers stay put.</span>
          </p>
        </div>

        <form
          className="card space-y-5 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={fields.published}
              onChange={(event) => update({ published: event.target.checked })}
            />
            Published for this client
          </label>

          <Field label="Custom headline" hint="Leave blank for “Your year on film.”">
            <input className="input" value={fields.headline} maxLength={140} onChange={(event) => update({ headline: event.target.value })} />
          </Field>
          <Field label="Award" hint="Optional superlative. The slide is hidden when this is empty.">
            <input className="input" value={fields.awardText} maxLength={180} onChange={(event) => update({ awardText: event.target.value })} />
          </Field>
          <Field
            label="Share card shows"
            hint={
              company.trim()
                ? `The last slide and the story image. Business name uses “${company.trim()}”. A blank company keeps the person’s name. Other slides stay the same.`
                : 'The last slide and the story image. Business name uses the company on the client. This client has no company, so the person’s name is used either way.'
            }
          >
            <select
              className="input"
              value={fields.shareCardName}
              onChange={(event) => update({ shareCardName: event.target.value === 'business' ? 'business' : 'person' })}
            >
              <option value="person">Person name</option>
              <option value="business">Business name</option>
            </select>
          </Field>
          <VideoMessageField
            clientId={clientId}
            value={fields.videoMessageUrl}
            onValue={(videoMessageUrl) => update({ videoMessageUrl })}
            onUploadingChange={setVideoUploading}
          />

          <CountField
            label="Shoots"
            hint={`Portal bookings in 2026: ${suggestion.shoots}. Cancelled, discovery, and needs-review visits are left out.`}
            value={fields.shoots}
            locked={fields.locks.shoots}
            saved={saved?.stats.shoots ?? null}
            published={saved?.published === true}
            onChange={(shoots) => {
              update({ shoots })
              lock('shoots', true)
            }}
            onReset={() => {
              update({ shoots: String(suggestion.shoots) })
              lock('shoots', false)
            }}
            resetLabel="Use booking count"
          />
          <Field label="Shoots breakdown (optional)" hint="Shown under the shoots number. Leave blank to hide it.">
            <input
              className="input"
              value={fields.shootsDetail}
              maxLength={80}
              placeholder="15 as a team, 10 solo"
              onChange={(event) => update({ shootsDetail: event.target.value })}
            />
          </Field>
          <CountField
            label="Videos delivered"
            hint={
              suggestion.videosDelivered == null
                ? 'Notion did not provide a count.'
                : `Notion counts ${suggestion.videosDelivered} delivered in 2026.`
            }
            value={fields.videosDelivered}
            locked={fields.locks.videosDelivered}
            saved={saved?.stats.videosDelivered ?? null}
            published={saved?.published === true}
            onChange={(videosDelivered) => {
              update({ videosDelivered })
              lock('videosDelivered', true)
            }}
            onReset={
              suggestion.videosDelivered == null
                ? null
                : () => {
                    update({ videosDelivered: String(suggestion.videosDelivered) })
                    lock('videosDelivered', false)
                  }
            }
            resetLabel="Use Notion count"
          />
          {(suggestion.typeFieldFound || fields.locks.reels || fields.reels.trim() !== '') && (
            <CountField
              label="Reels"
              hint={suggestion.reels == null ? 'No type field, so this is manual.' : `Notion counts ${suggestion.reels} reels.`}
              value={fields.reels}
              locked={fields.locks.reels}
              saved={saved?.stats.reels ?? null}
              published={saved?.published === true}
              onChange={(reels) => {
                update({ reels })
                lock('reels', true)
              }}
              onReset={
                suggestion.reels == null
                  ? null
                  : () => {
                      update({ reels: String(suggestion.reels) })
                      lock('reels', false)
                    }
              }
              resetLabel="Use Notion count"
            />
          )}
          {(suggestion.typeFieldFound || fields.locks.walkthroughs || fields.walkthroughs.trim() !== '') && (
            <CountField
              label="Walkthroughs"
              hint={
                suggestion.walkthroughs == null
                  ? 'No type field, so this is manual.'
                  : `Notion counts ${suggestion.walkthroughs} walkthroughs.`
              }
              value={fields.walkthroughs}
              locked={fields.locks.walkthroughs}
              saved={saved?.stats.walkthroughs ?? null}
              published={saved?.published === true}
              onChange={(walkthroughs) => {
                update({ walkthroughs })
                lock('walkthroughs', true)
              }}
              onReset={
                suggestion.walkthroughs == null
                  ? null
                  : () => {
                      update({ walkthroughs: String(suggestion.walkthroughs) })
                      lock('walkthroughs', false)
                    }
              }
              resetLabel="Use Notion count"
            />
          )}

          <Field label="Neighborhoods" hint="One per line. The slide is hidden when this is empty.">
            <textarea
              className="input min-h-[7rem]"
              value={fields.neighborhoods}
              onChange={(event) => update({ neighborhoods: event.target.value })}
            />
          </Field>

          <Field label="Top video" hint="Pick a Notion candidate or type one. Empty hides the slide. Notion links stay on this page.">
            {notion.candidates.length > 0 && (
              <select
                className="input mb-2"
                value=""
                onChange={(event) => {
                  pickCandidate(event.target.value)
                  event.target.value = ''
                }}
              >
                <option value="">Choose a delivered video…</option>
                {notion.candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.title}
                    {candidate.dateLabel ? ` · ${candidate.dateLabel}` : ''}
                    {candidate.videoType ? ` · ${candidate.videoType}` : ''}
                  </option>
                ))}
              </select>
            )}
            <input
              className="input"
              value={fields.topVideoTitle}
              maxLength={120}
              placeholder="Title"
              onChange={(event) => {
                update({ topVideoTitle: event.target.value })
                lock('topVideo', true)
              }}
            />
            <input
              className="input mt-2"
              value={fields.topVideoDetail}
              maxLength={180}
              placeholder="Detail, optional"
              onChange={(event) => {
                update({ topVideoDetail: event.target.value })
                lock('topVideo', true)
              }}
            />
          </Field>
          <StillField
            id="top-video-still"
            clientId={clientId}
            value={fields.topVideoThumbnail}
            placeholder="https image, YouTube, Vimeo, or Instagram"
            ariaLabel="Top video thumbnail"
            onValue={(topVideoThumbnail) => {
              update({ topVideoThumbnail })
              lock('topVideo', true)
            }}
            onReady={setterFor('top')}
          />
          {fields.locks.topVideo && (
            <button
              type="button"
              className="mt-2 text-sm underline"
              onClick={() => {
                update({ topVideoTitle: '', topVideoDetail: '', topVideoThumbnail: '' })
                lock('topVideo', false)
              }}
            >
              Clear top video
            </button>
          )}

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Top 5 listings</legend>
            <p className="text-sm text-brand-muted">
              Optional. Up to five cards: a title, a views line such as 48.2K, and an image. Blank rows are skipped.
              An empty list hides the slide. Cards show rank, title, photo, and views only.
            </p>
            {fields.topListings.map((listing, index) => (
              <div key={index} className="space-y-2 rounded-lg border border-brand-border p-3">
                <div className="grid gap-2 sm:grid-cols-[auto_1fr_7rem]">
                  <span className="self-center text-sm font-medium text-brand-muted">{String(index + 1).padStart(2, '0')}</span>
                  <input
                    className="input min-h-12"
                    value={listing.title}
                    maxLength={80}
                    placeholder="Listing title"
                    aria-label={`Listing ${index + 1} title`}
                    onChange={(event) => setListing(index, { title: event.target.value })}
                  />
                  <input
                    className="input min-h-12"
                    value={listing.views}
                    maxLength={24}
                    placeholder="48.2K"
                    aria-label={`Listing ${index + 1} views`}
                    onChange={(event) => setListing(index, { views: event.target.value })}
                  />
                </div>
                <StillField
                  id={`listing-${index + 1}-still`}
                  clientId={clientId}
                  value={listing.thumbnail}
                  placeholder="https image, YouTube, Vimeo, or Instagram"
                  ariaLabel={`Listing ${index + 1} image`}
                  onValue={(thumbnail) => setListing(index, { thumbnail })}
                  onReady={setterFor(`listing-${index}`)}
                />
              </div>
            ))}
          </fieldset>

          <Field label="Listings filmed" hint="The Result slide reads “14 Filmed”. Leave blank to hide it.">
            <input className="input" inputMode="numeric" value={fields.listingsFilmed} onChange={(event) => update({ listingsFilmed: event.target.value })} />
          </Field>

          {error && <p className="text-sm text-red-700">{error}</p>}
          {message && <p className="text-sm text-brand-muted">{message}</p>}
          <button type="submit" className="btn-primary disabled:opacity-50" disabled={busy || videoUploading}>
            {busy ? 'Saving…' : videoUploading ? 'Uploading video…' : 'Save Wrapped'}
          </button>
        </form>

        <div className="card mt-6 p-5">
          <p className="font-medium">Share link</p>
          <p className="mt-1 text-sm text-brand-muted">
            A public read-only page. It shows the slides, not the portal, the scheduling link, or Frame.io. It stays dark until this client is published and the feature flag is on. Revoking kills the old URL.
          </p>
          {shareError && <p className="mt-2 text-sm text-red-700">{shareError}</p>}
          {shareUrl ? (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <input className="input font-mono text-xs" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />
              <button
                type="button"
                className="btn-secondary shrink-0 px-3 py-2"
                onClick={() => {
                  void copyText(shareUrl).then((ok) => setCopied(ok))
                }}
              >
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
          ) : (
            <p className="mt-2 text-sm text-brand-muted">No share link yet.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="btn-secondary px-3 py-2" disabled={busy} onClick={() => { void share('issue') }}>
              {shareUrl ? 'New share link' : 'Create share link'}
            </button>
            {shareUrl && (
              <button type="button" className="btn-secondary px-3 py-2" disabled={busy} onClick={() => { void share('revoke') }}>
                Revoke
              </button>
            )}
          </div>
        </div>

        {notion.edits.length > 0 && (
          <div className="card mt-6 p-5">
            <p className="font-medium">Notion videos for 2026</p>
            <p className="mt-1 text-sm text-brand-muted">
              Read-only. Counted rows are delivered. The rest are listed so you can see what the number left out.
            </p>
            <ul className="mt-4 space-y-3 text-sm">
              {notion.edits.map((edit) => (
                <li key={edit.id} className="border-t border-brand-border pt-3">
                  <p className="font-medium">{edit.title}</p>
                  <p className="text-brand-muted">
                    {edit.status}
                    {edit.videoType ? ` · ${edit.videoType}` : ''}
                    {' · '}
                    {edit.counted ? 'Counted' : edit.reason}
                  </p>
                  <p className="text-brand-muted">
                    Shot {edit.shotOn ? formatLongDate(edit.shotOn) : '—'}
                    {' · '}
                    Completed {edit.completedOn ? formatLongDate(edit.completedOn) : '—'}
                  </p>
                  {edit.url && (
                    <a className="underline" href={edit.url} target="_blank" rel="noopener noreferrer">
                      Open link
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="lg:sticky lg:top-6">
        <p className="mb-2 text-sm text-brand-muted">Preview updates as you type. Save before the client can see it.</p>
        <div className="mx-auto aspect-[9/16] w-full max-w-[360px] overflow-hidden rounded-[28px] bg-black">
          <WrappedStory slides={slides} layout="frame" autoAdvance={false} label={`${clientName} Wrapped preview`} />
        </div>
        <p className="mt-3 text-center text-sm">
          <a className="underline" href={`/dashboard/clients/${clientId}/wrapped?preview=1`}>
            Full screen saved preview
          </a>
        </p>
      </div>
    </div>
  )
}

function StillField({
  id,
  clientId,
  value,
  placeholder,
  ariaLabel,
  onValue,
  onReady,
}: {
  id: string
  clientId: number
  value: string
  placeholder: string
  ariaLabel: string
  onValue: (value: string) => void
  onReady: (prepare: (() => Promise<PreparedStill>) | null) => void
}) {
  const [phase, setPhase] = useState<'idle' | 'fetch' | 'upload'>('idle')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [brokenPreview, setBrokenPreview] = useState(false)
  const valueRef = useRef(value)
  const onValueRef = useRef(onValue)
  const fileRef = useRef<HTMLInputElement>(null)
  const generation = useRef(0)
  const lastAttempt = useRef<string | null>(null)
  const pullRef = useRef<(raw: string) => Promise<PreparedStill>>(async () => ({ ok: true, value: '' }))
  const prepareRef = useRef<() => Promise<PreparedStill>>(async () => ({ ok: true, value: '' }))
  valueRef.current = value
  onValueRef.current = onValue
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const statusId = `${id}-status`
  const preview = brokenPreview ? null : thumbnailFromLink(value)

  pullRef.current = async (raw: string) => {
    const parsed = parseInstagramMediaUrl(raw)
    if (!parsed) return { ok: true, value: raw }
    const ticket = ++generation.current
    setPhase('fetch')
    setFieldError(null)
    const result = await requestCover(clientId, parsed.canonicalUrl)
    if (ticket !== generation.current) {
      return 'error' in result ? { ok: false, error: result.error } : { ok: true, value: result.url }
    }
    setPhase('idle')
    if ('error' in result || !isPortalBlobUrl(result.url)) {
      const error = 'error' in result ? result.error : INSTAGRAM_COVER_ERROR
      setFieldError(error)
      return { ok: false, error }
    }
    if (valueRef.current.trim() !== result.url) {
      valueRef.current = result.url
      onValueRef.current(result.url)
    }
    setBrokenPreview(false)
    return { ok: true, value: result.url }
  }

  prepareRef.current = async () => {
    const raw = valueRef.current.trim()
    if (!raw) return { ok: true, value: '' }
    if (isInstagramCdnUrl(raw)) {
      setFieldError(INSTAGRAM_COVER_ERROR)
      return { ok: false, error: INSTAGRAM_COVER_ERROR }
    }
    if (parseInstagramMediaUrl(raw)) return pullRef.current(raw)
    const still = await resolveExternalStill(raw)
    if (still && still !== raw) {
      valueRef.current = still
      onValueRef.current(still)
      return { ok: true, value: still }
    }
    return { ok: true, value: raw }
  }

  useEffect(() => {
    onReady(() => prepareRef.current())
    return () => onReady(null)
  }, [onReady])

  useEffect(() => {
    const parsed = parseInstagramMediaUrl(value)
    if (!parsed) {
      if (!value.trim()) lastAttempt.current = null
      return
    }
    if (lastAttempt.current === parsed.canonicalUrl) return
    const canonical = parsed.canonicalUrl
    const handle = window.setTimeout(() => {
      lastAttempt.current = canonical
      void pullRef.current(value)
    }, 200)
    return () => window.clearTimeout(handle)
  }, [value])

  const upload = async (list: FileList | null) => {
    const file = list?.[0]
    if (!file) return
    const ticket = ++generation.current
    setPhase('upload')
    setFieldError(null)
    try {
      const prepared = await prepareScriptPhoto(file)
      if ('error' in prepared) {
        setFieldError(prepared.error)
        return
      }
      const body = new FormData()
      body.set('file', prepared.file)
      const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(25000) : undefined
      const response = await fetch(`/api/dashboard/clients/${clientId}/wrapped/image`, { method: 'POST', body, signal })
      const data = (await response.json().catch(() => null)) as { url?: unknown; error?: unknown } | null
      if (ticket !== generation.current) return
      if (!response.ok || !data || typeof data.url !== 'string' || !isPortalBlobUrl(data.url)) {
        setFieldError(typeof data?.error === 'string' && data.error ? data.error : 'That photo could not be uploaded.')
        return
      }
      valueRef.current = data.url
      onValueRef.current(data.url)
      setBrokenPreview(false)
    } catch {
      if (ticket === generation.current) setFieldError('That photo could not be uploaded.')
    } finally {
      if (ticket === generation.current) setPhase('idle')
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const describedBy = [hintId, phase !== 'idle' ? statusId : null, fieldError ? errorId : null].filter(Boolean).join(' ')

  return (
    <div className="mt-2" data-wrapped-still={id} aria-busy={phase !== 'idle'}>
      <label className="block font-medium" htmlFor={id}>
        {ariaLabel}
      </label>
      <input
        id={id}
        className="input mt-2 min-h-12"
        style={{ fontSize: 16 }}
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoComplete="off"
        value={value}
        maxLength={500}
        placeholder={placeholder}
        aria-invalid={fieldError ? true : undefined}
        aria-describedby={describedBy}
        disabled={phase !== 'idle'}
        onChange={(event) => {
          setFieldError(isInstagramCdnUrl(event.target.value) ? INSTAGRAM_COVER_ERROR : null)
          setBrokenPreview(false)
          onValue(event.target.value)
        }}
        onBlur={() => {
          const raw = valueRef.current.trim()
          if (!raw || parseInstagramMediaUrl(raw) || isInstagramCdnUrl(raw)) return
          void resolveExternalStill(raw).then((still) => {
            if (still && still !== raw && valueRef.current.trim() === raw) onValueRef.current(still)
          })
        }}
      />
      <p id={hintId} className="mt-2 text-brand-muted">
        YouTube becomes a still. Vimeo is looked up when you leave the field. An Instagram reel or post pulls its cover. Upload a photo if that does not work. iPhone HEIC is converted when the browser can read it.
      </p>
      {phase !== 'idle' && (
        <p id={statusId} className="mt-2 text-brand-muted" aria-live="polite">
          {phase === 'upload' ? 'Uploading…' : 'Pulling the cover from Instagram…'}
        </p>
      )}
      {fieldError && (
        <p id={errorId} className="mt-2 text-red-700" role="alert">
          {fieldError}
        </p>
      )}
      {preview && phase === 'idle' && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview}
          alt=""
          className="mt-3 h-20 w-20 rounded-lg border border-brand-border object-cover"
          referrerPolicy="no-referrer"
          onError={() => setBrokenPreview(true)}
        />
      )}
      <button
        type="button"
        className="btn-secondary mt-3 min-h-12 w-full disabled:opacity-50 sm:w-auto"
        style={{ fontSize: 16 }}
        disabled={phase !== 'idle'}
        onClick={() => fileRef.current?.click()}
      >
        {phase === 'upload' ? 'Uploading…' : 'Upload image'}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept={STILL_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void upload(event.target.files)
        }}
      />
    </div>
  )
}

function VideoMessageField({
  clientId,
  value,
  onValue,
  onUploadingChange,
}: {
  clientId: number
  value: string
  onValue: (value: string) => void
  onUploadingChange: (uploading: boolean) => void
}) {
  const [progress, setProgress] = useState<number | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [uploaded, setUploaded] = useState(false)
  const [previewFailed, setPreviewFailed] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const generation = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const onValueRef = useRef(onValue)
  const onUploadingRef = useRef(onUploadingChange)
  onValueRef.current = onValue
  onUploadingRef.current = onUploadingChange
  const preview = previewFailed ? null : directVideoFileUrl(value)
  const hintId = 'video-message-hint'
  const compatId = 'video-message-compat'
  const errorId = 'video-message-error'
  const statusId = 'video-message-status'

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      onUploadingRef.current(false)
    }
  }, [])

  useEffect(() => {
    setPreviewFailed(false)
  }, [value])

  const stopUpload = () => {
    abortRef.current?.abort()
    generation.current += 1
    setProgress(null)
    setUploaded(false)
    onUploadingRef.current(false)
  }

  const upload = async (list: FileList | null) => {
    const file = list?.[0]
    if (!file) return
    const assessed = assessWrappedVideoFile(clientId, file)
    if (!assessed.ok) {
      setFieldError(assessed.error)
      setUploaded(false)
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const ticket = ++generation.current
    setFieldError(null)
    setUploaded(false)
    setProgress(0)
    onUploadingRef.current(true)
    try {
      const result = await uploadWrappedVideo(clientId, file, controller.signal, (percent) => {
        if (ticket === generation.current) setProgress(percent)
      })
      if (ticket !== generation.current) return
      if ('error' in result) {
        setFieldError(result.error)
        return
      }
      onValueRef.current(result.url)
      setUploaded(true)
      setPreviewFailed(false)
    } catch (error) {
      if (ticket === generation.current && !isAbortError(error)) setFieldError(WRAPPED_VIDEO_FAILED)
    } finally {
      if (ticket === generation.current) {
        setProgress(null)
        onUploadingRef.current(false)
      }
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const describedBy = [hintId, compatId, progress != null ? statusId : null, fieldError ? errorId : null].filter(Boolean).join(' ')

  return (
    <div className="text-sm" data-wrapped-video="message" aria-busy={progress != null}>
      <label className="block" htmlFor="video-message-url">
        <span className="font-medium">Larry&apos;s video message</span>
        <span id={hintId} className="mt-1 block text-brand-muted">
          https link to an mp4, YouTube, or Vimeo, or upload a video. Empty skips the slide.
        </span>
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          id="video-message-url"
          className="input min-h-12 min-w-0 flex-1"
          style={{ fontSize: 16 }}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          value={value}
          placeholder="https://"
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            if (progress != null) stopUpload()
            setFieldError(null)
            setUploaded(false)
            onValue(event.target.value)
          }}
        />
        <button
          type="button"
          className="btn-secondary min-h-12 w-full shrink-0 px-4 disabled:opacity-50 sm:w-auto"
          style={{ fontSize: 16 }}
          disabled={progress != null}
          onClick={() => fileRef.current?.click()}
        >
          {progress != null ? 'Uploading…' : 'Upload video'}
        </button>
      </div>
      <p id={compatId} className="mt-2 text-brand-muted">
        {WRAPPED_VIDEO_COMPAT_HINT}
      </p>
      {progress != null && (
        <div className="mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Video upload">
          <p id={statusId} className="text-brand-muted" aria-live="polite">
            Uploading… {progress}%
          </p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-brand-border">
            <div className="h-full bg-brand-dark" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {fieldError && (
        <p id={errorId} className="mt-2 text-red-700" role="alert">
          {fieldError}
        </p>
      )}
      {uploaded && progress == null && !fieldError && (
        <p className="mt-2 text-brand-muted">Uploaded. Save Wrapped to keep this link.</p>
      )}
      {preview && progress == null && (
        <video
          key={preview}
          src={preview}
          className="mt-3 block aspect-[9/16] w-[203px] max-h-[360px] max-w-full rounded-lg border border-brand-border bg-black object-cover"
          controls
          playsInline
          muted
          preload="metadata"
          aria-label="Video message preview"
          onError={() => setPreviewFailed(true)}
        />
      )}
      {directVideoFileUrl(value) && previewFailed && progress == null && (
        <p className="mt-2 text-brand-muted">This file could not be previewed in this browser. {WRAPPED_VIDEO_COMPAT_HINT}</p>
      )}
      <input
        ref={fileRef}
        type="file"
        accept={VIDEO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void upload(event.target.files)
        }}
      />
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <span className="mt-1 block text-brand-muted">{hint}</span>
      <span className="mt-2 block">{children}</span>
    </label>
  )
}

function CountField({
  label,
  hint,
  value,
  locked,
  saved,
  published,
  onChange,
  onReset,
  resetLabel,
}: {
  label: string
  hint: string
  value: string
  locked: boolean
  saved: number | null
  published: boolean
  onChange: (value: string) => void
  onReset: (() => void) | null
  resetLabel: string
}) {
  const savedText = saved == null ? 'blank' : String(saved)
  const showDrift = published && !locked && value.trim() !== savedText && !(saved == null && value.trim() === '')
  return (
    <div className="text-sm">
      <label className="block">
        <span className="font-medium">{label}</span>
        <span className="mt-1 block text-brand-muted">{hint}</span>
        <input
          className="input mt-2"
          inputMode="numeric"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <p className="mt-1 text-brand-muted">{locked ? 'Using your number. A refresh will not replace it.' : 'This still follows the suggestion.'}</p>
      {showDrift && <p className="mt-1 text-brand-muted">Clients still see {savedText} until you save.</p>}
      {onReset && locked && (
        <button type="button" className="mt-1 underline" onClick={onReset}>
          {resetLabel}
        </button>
      )}
    </div>
  )
}
