'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { copyText } from '@/lib/copy-text'
import { formatLongDate } from '@/lib/portal/cycle'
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
import WrappedStory from '@/app/portal/wrapped/WrappedStory'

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
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setFields((current) => fillUnlocked(current, suggestion))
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
    setFields((current) => ({ ...current, ...patch }))
  }
  const lock = (key: keyof WrappedEditorFields['locks'], value: boolean) => {
    setFields((current) => ({ ...current, locks: { ...current.locks, [key]: value } }))
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const response = await fetch(`/api/dashboard/clients/${clientId}/wrapped`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Could not save Wrapped')
      setMessage(fields.published ? 'Published. Clients see it only while the feature flag is on.' : 'Saved. It stays hidden until you publish.')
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
    setFields((current) => ({
      ...current,
      topVideoTitle: candidate.title,
      topVideoDetail: candidate.detail,
      topVideoThumbnail: current.topVideoThumbnail.trim() || thumbnailFromLink(candidate.url ?? '') || current.topVideoThumbnail,
      locks: { ...current.locks, topVideo: true },
    }))
  }

  const resolveStill = async (raw: string): Promise<string | null> => {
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

  const applyThumbnail = async () => {
    const still = await resolveStill(fields.topVideoThumbnail)
    if (still) update({ topVideoThumbnail: still })
  }

  const setListing = (index: number, patch: Partial<WrappedTopListing>) => {
    setFields((current) => ({
      ...current,
      topListings: current.topListings.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    }))
  }

  const applyListingStill = async (index: number) => {
    const raw = fields.topListings[index]?.thumbnail ?? ''
    const still = await resolveStill(raw)
    if (still) setListing(index, { thumbnail: still })
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div>
        <div className="card mb-6 p-5">
          <p className="text-sm font-medium">{enabled ? 'Feature flag is on' : 'Feature flag is off'}</p>
          <p className="mt-1 text-sm text-brand-muted">
            {enabled
              ? 'Published clients see the announcement on their portal and can open Wrapped.'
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
          <Field label="Larry's video message" hint="https link to an mp4, YouTube, or Vimeo. Empty skips the slide.">
            <input
              className="input"
              inputMode="url"
              value={fields.videoMessageUrl}
              onChange={(event) => update({ videoMessageUrl: event.target.value })}
              placeholder="https://"
            />
          </Field>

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
            <input
              className="input mt-2"
              inputMode="url"
              value={fields.topVideoThumbnail}
              maxLength={500}
              placeholder="Thumbnail: https image, YouTube, or Vimeo"
              onChange={(event) => {
                update({ topVideoThumbnail: event.target.value })
                lock('topVideo', true)
              }}
              onBlur={() => { void applyThumbnail() }}
            />
            <span className="mt-1 block text-brand-muted">
              A YouTube link becomes its still. A Vimeo link is looked up when you leave the field. The card still works with no image.
            </span>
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
          </Field>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Top 5 listings</legend>
            <p className="text-sm text-brand-muted">
              Optional. Up to five cards: a title, a views line such as 48.2K, and an image. Blank rows are skipped.
              An empty list hides the slide. Cards show rank, title, photo, and views only.
            </p>
            {fields.topListings.map((listing, index) => (
              <div key={index} className="grid gap-2 sm:grid-cols-[auto_1fr_7rem]">
                <span className="pt-2 text-sm font-medium text-brand-muted">{String(index + 1).padStart(2, '0')}</span>
                <input
                  className="input"
                  value={listing.title}
                  maxLength={80}
                  placeholder="Listing title"
                  aria-label={`Listing ${index + 1} title`}
                  onChange={(event) => setListing(index, { title: event.target.value })}
                />
                <input
                  className="input"
                  value={listing.views}
                  maxLength={24}
                  placeholder="48.2K"
                  aria-label={`Listing ${index + 1} views`}
                  onChange={(event) => setListing(index, { views: event.target.value })}
                />
                <input
                  className="input sm:col-start-2 sm:col-span-2"
                  inputMode="url"
                  value={listing.thumbnail}
                  maxLength={500}
                  placeholder="Image: https, YouTube, or Vimeo"
                  aria-label={`Listing ${index + 1} image`}
                  onChange={(event) => setListing(index, { thumbnail: event.target.value })}
                  onBlur={() => { void applyListingStill(index) }}
                />
              </div>
            ))}
          </fieldset>

          <Field label="Listings filmed" hint="The Result slide reads “14 Filmed”. Leave blank to hide it.">
            <input className="input" inputMode="numeric" value={fields.listingsFilmed} onChange={(event) => update({ listingsFilmed: event.target.value })} />
          </Field>

          {error && <p className="text-sm text-red-700">{error}</p>}
          {message && <p className="text-sm text-brand-muted">{message}</p>}
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Wrapped'}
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
