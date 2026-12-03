import { NextResponse } from 'next/server'
import { hubDenied, requireHubStaff } from '@/lib/hub/guard'
import { requestOrigin } from '@/lib/portal/origin'
import { getPortalStore } from '@/lib/portal/store'
import { WRAPPED_YEAR, wrappedSharePath } from '@/lib/portal/wrapped'
import { issueWrappedShare, revokeWrappedShare } from '@/lib/portal/wrapped-share'

export const dynamic = 'force-dynamic'

function clientIdFrom(params: { id: string }): number | null {
  const id = Number(params.id)
  return Number.isInteger(id) ? id : null
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const staff = await requireHubStaff()
  if (hubDenied(staff)) return staff
  const id = clientIdFrom(params)
  if (id == null) return NextResponse.json({ error: 'Invalid client' }, { status: 400 })
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await store.getClient(id)
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    const token = await issueWrappedShare(store, client.id, WRAPPED_YEAR)
    return NextResponse.json({ url: `${requestOrigin(request)}${wrappedSharePath(token)}` })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/DASHBOARD_PASSWORD/.test(message)) {
      return NextResponse.json({ error: 'DASHBOARD_PASSWORD is not set, so a share link cannot be created.' }, { status: 500 })
    }
    console.error(error)
    return NextResponse.json({ error: 'Could not create a share link' }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const staff = await requireHubStaff()
  if (hubDenied(staff)) return staff
  const id = clientIdFrom(params)
  if (id == null) return NextResponse.json({ error: 'Invalid client' }, { status: 400 })
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await store.getClient(id)
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    await revokeWrappedShare(store, client.id, WRAPPED_YEAR)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Could not revoke the share link' }, { status: 500 })
  }
}
