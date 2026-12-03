import { headers } from 'next/headers'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import WrappedStory from '@/app/portal/wrapped/WrappedStory'
import { isAuthenticated } from '@/lib/auth'
import { bookingUrl } from '@/lib/portal/links'
import { originFromHeaders } from '@/lib/portal/origin'
import { getPortalStore } from '@/lib/portal/store'
import {
  clientCallToAction,
  countYearShoots,
  emptyWrappedStats,
  primaWrappedEnabled,
  slidesFromStats,
  suggestionFromSources,
  WRAPPED_YEAR,
  wrappedSharePath,
} from '@/lib/portal/wrapped'
import { loadWrappedNotionPrefill } from '@/lib/portal/wrapped-notion'
import { readWrappedShareToken } from '@/lib/portal/wrapped-share'
import WrappedEditor from '../../WrappedEditor'

export const dynamic = 'force-dynamic'

export default async function ClientWrappedEditorPage({
  params,
  searchParams,
}: {
  params: { id: string }
  searchParams: { fresh?: string; preview?: string; slide?: string; still?: string }
}) {
  if (!(await isAuthenticated())) redirect('/dashboard')
  const id = Number(params.id)
  if (!Number.isInteger(id)) notFound()

  const store = getPortalStore()
  await store.ensureReady()
  const client = await store.getClient(id)
  if (!client) notFound()

  const fresh = searchParams.fresh === '1'
  const [record, appointments, countedTypes, notion] = await Promise.all([
    store.getWrapped(client.id, WRAPPED_YEAR),
    store.listAppointmentsForClient(client.id),
    store.getCountedTypes(),
    loadWrappedNotionPrefill(client.notionClientId, WRAPPED_YEAR, { fresh }),
  ])
  const suggestion = suggestionFromSources(countYearShoots(appointments, countedTypes, WRAPPED_YEAR), notion)
  const cta = clientCallToAction(
    bookingUrl({
      kind: client.kind,
      schedulingLink: client.schedulingLink,
      name: client.name,
      email: client.email,
    }),
  )

  let shareUrl: string | null = null
  let shareError: string | null = null
  if (record?.shareTokenHash) {
    try {
      const token = readWrappedShareToken(record)
      if (token) shareUrl = `${originFromHeaders(headers())}${wrappedSharePath(token)}`
      else shareError = 'The share link is saved but cannot be opened. Create a new one.'
    } catch {
      shareError = 'DASHBOARD_PASSWORD is not set, so the share link cannot be shown.'
    }
  }

  if (searchParams.preview === '1') {
    const slides = slidesFromStats({
      year: WRAPPED_YEAR,
      clientName: client.name,
      company: client.company,
      headline: record?.headline ?? '',
      awardText: record?.awardText ?? '',
      videoMessageUrl: record?.videoMessageUrl ?? null,
      stats: record?.stats ?? emptyWrappedStats(),
      ...cta,
      shareUrl,
    })
    const slide = Number(searchParams.slide ?? '0')
    return (
      <div className="portal">
        <WrappedStory
          slides={slides}
          layout="screen"
          autoAdvance={searchParams.still !== '1'}
          initialSlide={Number.isFinite(slide) ? slide : 0}
          exitHref={`/dashboard/clients/${client.id}/wrapped`}
          label={`${client.name} Wrapped preview`}
        />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-brand-bg">
      <header className="border-b border-brand-border bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <Link href="/dashboard/clients" className="font-display text-xl font-semibold">
            Prima Visual
          </Link>
          <Link href="/dashboard/clients" className="text-sm text-brand-muted">
            Back to clients
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-4 py-8 pb-20">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-muted">2026 Wrapped</p>
        <h1 className="mt-2 font-display text-3xl font-semibold">{client.name}</h1>
        {client.company && <p className="mt-1 text-sm text-brand-muted">{client.company}</p>}
        <p className="mt-3 max-w-2xl text-sm text-brand-muted">
          Fill the recap, publish it for this client, and preview it here even while the feature flag is off.
          The slide design can be replaced later without changing these fields.
        </p>
        <p className="mt-2 text-sm">
          <Link className="underline" href="/dashboard/wrapped/example">
            See the example story
          </Link>
        </p>
        <div className="mt-8">
          <WrappedEditor
            clientId={client.id}
            clientName={client.name}
            company={client.company}
            enabled={primaWrappedEnabled()}
            suggestion={suggestion}
            notion={notion}
            saved={record}
            shareUrl={shareUrl}
            shareError={shareError}
            bookingHref={cta.actionHref}
            bookingLabel={cta.actionLabel}
            actionBody={cta.actionBody}
          />
        </div>
      </div>
    </div>
  )
}
