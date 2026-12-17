import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as esbuild from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildBriefEmailHtml } from '../lib/email'
import { buildNotionMarkdown } from '../lib/notion-copy'
import {
  initialDetailSlots,
  persistVideoDetails,
  videoDetailsForSave,
  videoSectionsForBrief,
  videoSectionsForType,
} from '../lib/video-details'
import { videoInstanceLabel } from '../lib/video-quantities'

const legacy = {
  highlights: 'Oak floors',
  avoid: 'Fence',
  selectedTracks: [],
  referenceArtist: 'Norah Jones',
  inspirationLinks: ['https://example.com/tour'],
  inspirationThoughts: 'The pacing',
  script: 'Slow pan',
}

describe('per-video brief details', () => {
  it('numbers cards only when a type has more than one video', () => {
    assert.equal(videoInstanceLabel('Listing Tour', 0, 1), 'Listing Tour')
    assert.equal(videoInstanceLabel('Listing Tour', 0, 2), 'Listing Tour #1')
    assert.equal(videoInstanceLabel('Listing Tour', 1, 2), 'Listing Tour #2')
  })

  it('keeps a legacy shared detail as one section, even when the count is above 1', () => {
    const sections = videoSectionsForType('Listing Tour', legacy, { 'Listing Tour': 2 })
    assert.equal(sections.length, 1)
    assert.equal(sections[0].label, 'Listing Tour x2')
    assert.equal(sections[0].index, null)
    assert.equal(sections[0].detail.script, 'Slow pan')

    const missing = videoSectionsForBrief(['Agent Intro'], {}, null)
    assert.equal(missing.length, 1)
    assert.equal(missing[0].label, 'Agent Intro')
  })

  it('reads an array as one section per video and does not hide a saved script', () => {
    const sections = videoSectionsForBrief(
      ['Listing Tour', 'Agent Intro'],
      {
        'Listing Tour': [{ script: 'First' }, { script: 'Second' }],
        'Agent Intro': { script: 'Hello' },
      },
      { 'Listing Tour': 2, 'Agent Intro': 1 },
    )
    assert.deepEqual(
      sections.map((section) => [section.label, section.detail.script]),
      [
        ['Listing Tour #1', 'First'],
        ['Listing Tour #2', 'Second'],
        ['Agent Intro', 'Hello'],
      ],
    )
  })

  it('opens a legacy brief into separate slots and keeps typed notes when the count moves', () => {
    const opened = initialDetailSlots({ 'Listing Tour': legacy }, ['Listing Tour'], { 'Listing Tour': 2 })
    assert.equal(opened['Listing Tour'].length, 2)
    assert.equal((opened['Listing Tour'][0] as { script: string }).script, 'Slow pan')
    assert.deepEqual(opened['Listing Tour'][1], {})

    const edited = {
      'Listing Tour': [legacy, { script: 'Second cut', highlights: 'Pool' }],
    }
    assert.equal(
      (videoDetailsForSave(edited, ['Listing Tour'], { 'Listing Tour': 1 })['Listing Tour'] as { script: string }).script,
      'Slow pan',
    )
    assert.deepEqual(videoDetailsForSave(edited, ['Listing Tour'], { 'Listing Tour': 2 })['Listing Tour'], edited['Listing Tour'])

    const reopened = initialDetailSlots(
      videoDetailsForSave(edited, ['Listing Tour'], { 'Listing Tour': 1 }),
      ['Listing Tour'],
      { 'Listing Tour': 1 },
    )
    reopened['Listing Tour'].push({ script: 'Second cut' })
    assert.equal((reopened['Listing Tour'][1] as { script: string }).script, 'Second cut')
  })

  it('stores one object at quantity 1 and leaves an older shared object untouched', () => {
    const collapsed = persistVideoDetails(
      { 'Listing Tour': [{ script: 'First' }, { script: 'Second' }] },
      ['Listing Tour'],
      { 'Listing Tour': 1 },
    )
    assert.deepEqual(collapsed['Listing Tour'], { script: 'First' })

    const legacySaved = persistVideoDetails(
      { 'Listing Tour': { script: 'Slow pan' } },
      ['Listing Tour'],
      { 'Listing Tour': 2 },
    )
    assert.deepEqual(legacySaved['Listing Tour'], { script: 'Slow pan' })

    const separate = persistVideoDetails(
      { 'Listing Tour': [{ script: 'First' }] },
      ['Listing Tour'],
      { 'Listing Tour': 2 },
    )
    assert.deepEqual(separate['Listing Tour'], [{ script: 'First' }, {}])
  })

  it('shows each video on its own in the email and the Notion copy', () => {
    const details = {
      'Listing Tour': [
        { script: 'Slow pan', highlights: 'Oak floors' },
        { script: 'Kitchen first', avoid: 'Fence' },
      ],
      'Agent Intro': { script: 'Hello' },
    }
    const quantities = { 'Listing Tour': 2, 'Agent Intro': 1 }
    const notion = buildNotionMarkdown({
      agentName: 'Maya Chen',
      propertyAddress: '12 Oak St',
      shootDate: '2026-11-14T18:00:00.000Z',
      submittedAt: '2026-11-01T18:00:00.000Z',
      videoTypes: ['Listing Tour', 'Agent Intro'],
      videoQuantities: quantities,
      videoDetails: details,
      driveLink: null,
      assetNotes: null,
    })
    assert.match(notion, /## Listing Tour #1/)
    assert.match(notion, /## Listing Tour #2/)
    assert.match(notion, /Slow pan/)
    assert.match(notion, /Kitchen first/)
    assert.match(notion, /## Agent Intro/)
    assert.equal(notion.includes('x2'), false)
    assert.equal(notion.includes('Listing Tour #1 #'), false)

    const one = buildNotionMarkdown({
      agentName: 'Maya Chen',
      propertyAddress: '12 Oak St',
      shootDate: '2026-11-14T18:00:00.000Z',
      submittedAt: '2026-11-01T18:00:00.000Z',
      videoTypes: ['Listing Tour'],
      videoType: 'Listing Tour',
      videoIndex: 1,
      videoQuantities: quantities,
      videoDetails: details,
      driveLink: null,
      assetNotes: null,
    })
    assert.match(one, /^# Listing Tour #2 — 12 Oak St/)
    assert.match(one, /Kitchen first/)
    assert.equal(one.includes('Slow pan'), false)

    const html = buildBriefEmailHtml({
      clientName: 'maya.chen@example.com',
      agentName: 'Maya Chen',
      propertyAddress: '12 Oak St',
      shootDate: '2026-11-14',
      agentOnSite: 'Yes',
      videoTypes: ['Listing Tour', 'Agent Intro'],
      videoQuantities: quantities,
      videoDetails: details,
      fileNames: [],
    })
    assert.match(html, /Listing Tour #1/)
    assert.match(html, /Listing Tour #2/)
    assert.match(html, /Slow pan/)
    assert.match(html, /Kitchen first/)
    assert.match(html, />Agent Intro</)
    assert.equal(html.includes('x2'), false)
    assert.equal(html.includes('x1'), false)
  })
})

async function renderBrief(prefill: Record<string, unknown>): Promise<string> {
  const root = join(tmpdir(), 'prima-brief-render')
  mkdirSync(root, { recursive: true })
  const dir = mkdtempSync(join(root, 'case-'))
  const entry = join(dir, 'entry.tsx')
  const outfile = join(process.cwd(), '.data', `brief-render-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`)
  mkdirSync(join(process.cwd(), '.data'), { recursive: true })
  writeFileSync(
    entry,
    `import { renderToStaticMarkup } from 'react-dom/server'
import BriefForm from ${JSON.stringify(join(process.cwd(), 'app/brief/BriefForm.tsx'))}
const prefill = ${JSON.stringify(prefill)}
export function html() {
  return renderToStaticMarkup(<BriefForm prefill={prefill} />)
}
`,
  )
  try {
    await esbuild.build({
      absWorkingDir: process.cwd(),
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      jsx: 'automatic',
      platform: 'node',
      outfile,
      alias: { '@': process.cwd() },
      external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'react/jsx-dev-runtime', '@vercel/blob', '@vercel/blob/client'],
    })
    const mod = (await import(pathToFileURL(outfile).href)) as { html: () => string }
    return mod.html()
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outfile, { force: true })
  }
}

describe('brief form cards', () => {
  it('renders a legacy count of 2 as two cards and a count of 1 as one unnamed card', async () => {
    const two = await renderBrief({
      agentName: 'Maya Chen',
      email: 'maya@example.com',
      shootDate: '2026-12-20',
      propertyAddress: '12 Oak St',
      agentOnSite: "Yes, I'll be there",
      videoTypes: ['Listing Tour'],
      videoQuantities: { 'Listing Tour': 2 },
      videoDetails: { 'Listing Tour': legacy },
    })
    assert.match(two, /Listing Tour #1/)
    assert.match(two, /Listing Tour #2/)
    assert.equal(two.includes('Listing Tour x2'), false)
    assert.equal(two.split('Slow pan').length - 1, 1)
    assert.equal(two.split('data-video-type="Listing Tour #').length - 1, 2)

    const one = await renderBrief({
      videoTypes: ['Listing Tour'],
      videoQuantities: { 'Listing Tour': 1 },
      videoDetails: {
        'Listing Tour': [{ script: 'Keep this' }, { script: 'Hidden until the count goes back up' }],
      },
    })
    assert.match(one, /data-video-card="Listing Tour"/)
    assert.equal(one.includes('Listing Tour #'), false)
    assert.match(one, /Keep this/)
    assert.equal(one.includes('Hidden until the count goes back up'), false)
  })
})

