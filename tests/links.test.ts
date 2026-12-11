import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MemoryStore } from '../lib/portal/memory-store'
import { BRIEF_ADDRESS_MAX, GENERIC_SCHEDULER, bookingUrl, briefFormHref, readBriefSearchParams, withClientPrefill } from '../lib/portal/links'
import { loadPortalView } from '../lib/portal/view'

describe('scheduling URL merge', () => {
  it('appends name and email when the link has no question mark', () => {
    const url = new URL(withClientPrefill('https://example.com/schedule/maya', 'Maya Chen', 'maya.chen@example.com'))
    assert.equal(`${url.origin}${url.pathname}`, 'https://example.com/schedule/maya')
    assert.equal(url.searchParams.get('firstName'), 'Maya')
    assert.equal(url.searchParams.get('lastName'), 'Chen')
    assert.equal(url.searchParams.get('email'), 'maya.chen@example.com')
  })

  it('keeps the package code when the link already has a query string', () => {
    const url = new URL(
      withClientPrefill(
        'https://example.com/schedule/maya?certificate=EXAMPLE-CODE&owner=42',
        'Maya Chen',
        'maya.chen@example.com',
      ),
    )
    assert.equal(url.searchParams.get('certificate'), 'EXAMPLE-CODE')
    assert.equal(url.searchParams.get('owner'), '42')
    assert.equal(url.searchParams.get('firstName'), 'Maya')
    assert.equal(url.searchParams.get('email'), 'maya.chen@example.com')
  })

  it('keeps a hash and an encoded code', () => {
    const url = new URL(
      withClientPrefill('https://example.com/book?certificate=PKG%2F1#details', 'Ada Lovelace', 'ada@example.com'),
    )
    assert.equal(url.searchParams.get('certificate'), 'PKG/1')
    assert.equal(url.hash, '#details')
    assert.equal(url.searchParams.get('firstName'), 'Ada')
    assert.equal(url.searchParams.get('lastName'), 'Lovelace')
  })

  it('refreshes name and email without removing the code or repeated params', () => {
    const url = new URL(
      withClientPrefill(
        'https://example.com/schedule?certificate=EXAMPLE-CODE&firstName=Old&email=old@example.com&appointmentType[]=1&appointmentType[]=2',
        'Maya Chen',
        'maya.chen@example.com',
      ),
    )
    assert.equal(url.searchParams.get('certificate'), 'EXAMPLE-CODE')
    assert.deepEqual(url.searchParams.getAll('appointmentType[]'), ['1', '2'])
    assert.equal(url.searchParams.get('firstName'), 'Maya')
    assert.equal(url.searchParams.get('email'), 'maya.chen@example.com')
  })

  it('sends per-project clients to the public scheduler', () => {
    const url = bookingUrl({
      kind: 'project',
      schedulingLink: 'https://example.com/private?certificate=SHOULD-NOT-USE',
      name: 'Andre Walsh',
      email: 'andre.walsh@example.com',
    })
    assert.ok(url)
    const parsed = new URL(url)
    const generic = new URL(GENERIC_SCHEDULER)
    assert.equal(`${parsed.origin}${parsed.pathname}`, `${generic.origin}${generic.pathname}`)
    assert.equal(parsed.searchParams.get('certificate'), null)
    assert.equal(parsed.searchParams.get('firstName'), 'Andre')
    assert.equal(parsed.searchParams.get('email'), 'andre.walsh@example.com')
  })

  it('does not fall back to the paid scheduler when a subscription link is missing or invalid', () => {
    const base = { kind: 'subscription' as const, name: 'Priya Nair', email: 'priya.nair@example.com' }
    assert.equal(bookingUrl({ ...base, schedulingLink: null }), null)
    assert.equal(bookingUrl({ ...base, schedulingLink: '   ' }), null)
    assert.equal(bookingUrl({ ...base, schedulingLink: 'not a url' }), null)
  })

  it('uses only the subscription link, with the code still attached', () => {
    const url = bookingUrl({
      kind: 'subscription',
      schedulingLink: 'https://example.com/schedule/private?certificate=EXAMPLE-CODE',
      name: 'Maya Chen',
      email: 'maya.chen@example.com',
    })
    assert.ok(url)
    const parsed = new URL(url)
    assert.equal(parsed.hostname, 'example.com')
    assert.notEqual(parsed.hostname, 'primavisual.as.me')
    assert.equal(parsed.searchParams.get('certificate'), 'EXAMPLE-CODE')
    assert.equal(parsed.searchParams.get('firstName'), 'Maya')
  })
})

describe('brief form link', () => {
  it('carries name, email, shoot date, and property address', () => {
    const href = briefFormHref({
      name: 'Maya Chen',
      email: 'maya.chen@example.com',
      shootDate: '2026-11-18',
      propertyAddress: '1426 Cortlandt St, Houston, TX 77008',
    })
    const url = new URL(href, 'https://brief.primavisual.io')
    assert.equal(url.pathname, '/brief')
    assert.equal(url.searchParams.get('name'), 'Maya Chen')
    assert.equal(url.searchParams.get('email'), 'maya.chen@example.com')
    assert.equal(url.searchParams.get('shoot'), '2026-11-18')
    assert.equal(url.searchParams.get('address'), '1426 Cortlandt St, Houston, TX 77008')
    assert.equal(url.searchParams.get('company'), null)
  })

  it('omits a blank address and still links name and email', () => {
    const href = briefFormHref({
      name: '  Ada Lovelace  ',
      email: ' ada@example.com ',
      shootDate: '  ',
      propertyAddress: '   ',
    })
    const url = new URL(href, 'https://brief.primavisual.io')
    assert.equal(url.searchParams.get('name'), 'Ada Lovelace')
    assert.equal(url.searchParams.get('email'), 'ada@example.com')
    assert.equal(url.searchParams.get('shoot'), null)
    assert.equal(url.searchParams.get('address'), null)
  })

  it('clips an overlong address to the same limit the form reads', () => {
    const address = `${'a'.repeat(BRIEF_ADDRESS_MAX)}EXTRA`
    const href = briefFormHref({ name: 'Ada', email: 'ada@example.com', propertyAddress: address })
    const url = new URL(href, 'https://brief.primavisual.io')
    assert.equal(url.searchParams.get('address'), 'a'.repeat(BRIEF_ADDRESS_MAX))
  })
})

describe('brief page prefill', () => {
  it('reads the query the portal link writes', () => {
    const href = briefFormHref({
      name: 'Maya Chen',
      email: 'maya.chen@example.com',
      shootDate: '2026-11-18',
      propertyAddress: '1426 Cortlandt St, Houston, TX 77008',
    })
    const url = new URL(href, 'https://brief.primavisual.io')
    const prefill = readBriefSearchParams({
      name: url.searchParams.get('name') ?? undefined,
      email: url.searchParams.get('email') ?? undefined,
      shoot: url.searchParams.get('shoot') ?? undefined,
      address: url.searchParams.get('address') ?? undefined,
    })
    assert.deepEqual(prefill, {
      name: 'Maya Chen',
      email: 'maya.chen@example.com',
      shoot: '2026-11-18',
      propertyAddress: '1426 Cortlandt St, Houston, TX 77008',
    })
  })

  it('accepts location, property, and property_address, and drops an invalid shoot date', () => {
    assert.equal(
      readBriefSearchParams({ location: '12 Oak St', shoot: 'next-week' }).propertyAddress,
      '12 Oak St',
    )
    assert.equal(readBriefSearchParams({ location: '12 Oak St', shoot: 'next-week' }).shoot, '')
    assert.equal(readBriefSearchParams({ property: '88 Yale St' }).propertyAddress, '88 Yale St')
    assert.equal(readBriefSearchParams({ property_address: '9 Winter St' }).propertyAddress, '9 Winter St')
  })

  it('prefers address, uses the first repeated value, and clips long text', () => {
    const prefill = readBriefSearchParams({
      name: `${'N'.repeat(150)}`,
      email: ['maya.chen@example.com', 'other@example.com'],
      shoot: ['2026-11-18', '2026-12-01'],
      address: ['1426 Cortlandt St', '88 Yale St'],
      location: 'should-not-win',
    })
    assert.equal(prefill.name, 'N'.repeat(120))
    assert.equal(prefill.email, 'maya.chen@example.com')
    assert.equal(prefill.shoot, '2026-11-18')
    assert.equal(prefill.propertyAddress, '1426 Cortlandt St')
  })
})

describe('portal booking by client type', () => {
  it('hides the plan for a per-project client and does not expose a private link', async () => {
    const store = new MemoryStore()
    const client = await store.createClient({
      name: 'Andre Walsh',
      email: 'andre.walsh@example.com',
      company: 'Walsh Group',
      kind: 'project',
      planSize: null,
      renewalDate: null,
      schedulingLink: 'https://example.com/private?certificate=EXAMPLE-CODE',
      active: true,
      frameioUrl: null,
    })
    const view = await loadPortalView(store, client, new Date('2026-11-11T18:00:00.000Z'))
    assert.equal(view.showPlan, false)
    assert.equal(view.planSize, null)
    assert.ok(view.bookingUrl)
    assert.equal(new URL(view.bookingUrl).hostname, 'primavisual.as.me')
    assert.equal(view.bookingUrl.includes('EXAMPLE-CODE'), false)
  })

  it('keeps the plan and withholds the scheduler when a subscription link is missing', async () => {
    const store = new MemoryStore()
    const client = await store.createClient({
      name: 'Priya Nair',
      email: 'priya.nair@example.com',
      company: 'Nair Homes',
      kind: 'subscription',
      planSize: 2,
      renewalDate: '2026-12-21',
      schedulingLink: null,
      active: true,
      frameioUrl: null,
    })
    const view = await loadPortalView(store, client, new Date('2026-11-11T18:00:00.000Z'))
    assert.equal(view.showPlan, true)
    assert.equal(view.planSize, 2)
    assert.equal(view.bookingUrl, null)
    assert.ok(view.renewalLabel)
  })
})
