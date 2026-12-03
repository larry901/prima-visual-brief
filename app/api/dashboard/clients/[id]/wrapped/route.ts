import { NextResponse } from 'next/server'
import { hubDenied, requireHubStaff } from '@/lib/hub/guard'
import { getPortalStore } from '@/lib/portal/store'
import { parseWrappedSave, WRAPPED_YEAR } from '@/lib/portal/wrapped'
import { replaceInstagramCovers } from '@/lib/portal/wrapped-image'

export const dynamic = 'force-dynamic'
export const maxDuration = 25

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const staff = await requireHubStaff()
  if (hubDenied(staff)) return staff
  const id = Number(params.id)
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid client' }, { status: 400 })
  const prepared = await replaceInstagramCovers(await request.json().catch(() => null))
  if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: prepared.status })
  const parsed = parseWrappedSave(prepared.value)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  try {
    const store = getPortalStore()
    await store.ensureReady()
    const client = await store.getClient(id)
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })
    const wrapped = await store.saveWrapped(id, WRAPPED_YEAR, parsed.value)
    return NextResponse.json({ ok: true, published: wrapped.published })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Could not save Wrapped' }, { status: 500 })
  }
}
