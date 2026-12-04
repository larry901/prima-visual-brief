import { readFile } from 'node:fs/promises'
import path from 'node:path'
import React from 'react'
import { ImageResponse } from 'next/og'
import { loadStoryStill } from './wrapped-story-still'
import {
  STORY_GOLD,
  STORY_GREEN,
  STORY_IMAGE_HEIGHT,
  STORY_IMAGE_WIDTH,
  STORY_SAFE_BOTTOM,
  STORY_SAFE_TOP,
  STORY_WORDMARK,
  type StoryCardContent,
} from './wrapped-story-card'

type StoryFont = {
  name: string
  data: ArrayBuffer
  weight: 400 | 600 | 800
  style: 'normal'
}

let fontsPromise: Promise<StoryFont[]> | null = null

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

async function loadStoryFonts(): Promise<StoryFont[]> {
  const dir = path.join(process.cwd(), 'lib/portal/story-fonts')
  const [barlow, outfit, pacifico] = await Promise.all([
    readFile(path.join(dir, 'BarlowCondensed-ExtraBold.ttf')),
    readFile(path.join(dir, 'Outfit-SemiBold.ttf')),
    readFile(path.join(dir, 'Pacifico-Regular.ttf')),
  ])
  return [
    { name: 'Barlow Condensed', data: asArrayBuffer(barlow), weight: 800, style: 'normal' },
    { name: 'Outfit', data: asArrayBuffer(outfit), weight: 600, style: 'normal' },
    { name: 'Pacifico', data: asArrayBuffer(pacifico), weight: 400, style: 'normal' },
  ]
}

function storyFonts(): Promise<StoryFont[]> {
  if (!fontsPromise) {
    fontsPromise = loadStoryFonts().catch((error: unknown) => {
      fontsPromise = null
      throw error
    })
  }
  return fontsPromise
}

/** 1080×1920 PNG of the share card. A still that cannot be drawn is left off. */
export async function renderStoryCardResponse(content: StoryCardContent): Promise<Response> {
  try {
    const fonts = await storyFonts()
    const still = await loadStoryStill(content.thumbnailUrl)
    const painted = await paintStoryCard(content, still, fonts)
    if (painted) return painted
    if (still) {
      const plain = await paintStoryCard(content, null, fonts)
      if (plain) return plain
    }
    console.error('Wrapped story image failed')
    return new Response(null, { status: 500, headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    console.error('Wrapped story image failed')
    return new Response(null, { status: 500, headers: { 'Cache-Control': 'private, no-store' } })
  }
}

async function paintStoryCard(content: StoryCardContent, still: string | null, fonts: StoryFont[]): Promise<Response | null> {
  try {
    const image = new ImageResponse(<StoryCardView content={content} still={still} />, {
      width: STORY_IMAGE_WIDTH,
      height: STORY_IMAGE_HEIGHT,
      fonts,
    })
    const bytes = await image.arrayBuffer()
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'Content-Disposition': 'inline; filename="prima-wrapped.png"',
      },
    })
  } catch {
    return null
  }
}

function StoryCardView({ content, still }: { content: StoryCardContent; still: string | null }) {
  const name = content.clientName.trim() || 'Client'
  const company = content.company.trim()
  const award = clip(content.award, 140)
  const title = clip(content.topVideoTitle, 80)
  const places = content.neighborhoods.map((item) => item.trim()).filter(Boolean).slice(0, 3)
  const stats = content.stats.slice(0, 3)
  return (
    <div
      style={{
        width: STORY_IMAGE_WIDTH,
        height: STORY_IMAGE_HEIGHT,
        display: 'flex',
        position: 'relative',
        backgroundColor: '#000000',
        color: '#ffffff',
        fontFamily: 'Outfit',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          width: 820,
          height: 720,
          backgroundImage: `radial-gradient(circle at 82% 8%, rgba(67, 90, 87, 0.95) 0%, ${STORY_GREEN} 18%, rgba(67, 90, 87, 0) 62%)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          width: STORY_IMAGE_WIDTH,
          height: 860,
          backgroundImage: `radial-gradient(circle at 50% 108%, rgba(176, 137, 47, 0.72) 0%, ${STORY_GOLD} 16%, rgba(176, 137, 47, 0) 58%)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: -160,
          bottom: 220,
          width: 1500,
          height: 280,
          backgroundImage: 'linear-gradient(105deg, rgba(176,137,47,0) 18%, rgba(176,137,47,0.55) 40%, rgba(176,137,47,0) 54%)',
          transform: 'rotate(-8deg)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: -80,
          bottom: 80,
          width: 1400,
          height: 240,
          backgroundImage: 'linear-gradient(78deg, rgba(67,90,87,0) 36%, rgba(67,90,87,0.85) 58%, rgba(67,90,87,0) 74%)',
          transform: 'rotate(-8deg)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: STORY_SAFE_TOP + 28,
          bottom: STORY_SAFE_BOTTOM + 24,
          left: 76,
          right: 76,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontFamily: 'Outfit', fontSize: 28, fontWeight: 600, letterSpacing: 7, color: STORY_GOLD }}>
              PRIMA
            </div>
            <div style={{ fontFamily: 'Pacifico', fontSize: 40, color: STORY_GOLD, marginLeft: 16, marginRight: 16 }}>
              Wrapped
            </div>
            <div style={{ fontFamily: 'Outfit', fontSize: 28, fontWeight: 600, letterSpacing: 3, color: STORY_GOLD }}>
              {String(content.year)}
            </div>
          </div>
          <div style={{ width: 86, height: 3, backgroundColor: STORY_GOLD, marginTop: 22, borderRadius: 99 }} />
          {still ? <Still still={still} title={title} /> : title ? <TitleLine text={title} /> : null}
          <div
            style={{
              marginTop: still || title ? 28 : 48,
              display: 'flex',
              justifyContent: 'center',
              width: '100%',
              fontFamily: 'Barlow Condensed',
              fontWeight: 800,
              fontSize: nameSize(name),
              lineHeight: 0.88,
              letterSpacing: -2,
              textAlign: 'center',
              backgroundImage: 'linear-gradient(185deg, #ffffff 0%, #f6edd4 46%, #B0892F 100%)',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            {name}
          </div>
          {company ? (
            <div style={{ marginTop: 12, fontFamily: 'Outfit', fontSize: 30, fontWeight: 600, color: STORY_GOLD, textAlign: 'center' }}>
              {company}
            </div>
          ) : null}
          {award ? (
            <div
              style={{
                marginTop: 18,
                maxWidth: 860,
                fontFamily: 'Outfit',
                fontSize: award.length > 70 ? 28 : 34,
                fontWeight: 600,
                lineHeight: 1.25,
                color: STORY_GOLD,
                textAlign: 'center',
              }}
            >
              {award}
            </div>
          ) : null}
          {stats.length > 0 ? <StatsRow stats={stats} /> : null}
          {places.length > 0 ? (
            <div
              style={{
                marginTop: 26,
                maxWidth: 900,
                fontFamily: 'Outfit',
                fontSize: 26,
                fontWeight: 600,
                letterSpacing: 1,
                color: '#ffffff',
                textAlign: 'center',
              }}
            >
              {places.join('   ·   ')}
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          {content.example ? (
            <div
              style={{
                marginBottom: 12,
                fontFamily: 'Outfit',
                fontSize: 16,
                fontWeight: 600,
                letterSpacing: 3,
                color: STORY_GOLD,
              }}
            >
              EXAMPLE DATA
            </div>
          ) : null}
          <div style={{ width: 64, height: 2, backgroundColor: 'rgba(255,255,255,0.45)', marginBottom: 14 }} />
          <div style={{ fontFamily: 'Outfit', fontSize: 22, fontWeight: 600, letterSpacing: 3, color: '#ffffff' }}>
            {STORY_WORDMARK}
          </div>
        </div>
      </div>
    </div>
  )
}

function Still({ still, title }: { still: string; title: string }) {
  return (
    <div
      style={{
        display: 'flex',
        position: 'relative',
        width: 820,
        height: 460,
        marginTop: 32,
        borderRadius: 28,
        overflow: 'hidden',
        border: `3px solid ${STORY_GOLD}`,
        backgroundColor: '#0a0a0a',
      }}
    >
      {/* Satori draws the fetched still. next/image does not run inside ImageResponse. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={still} alt="" width={820} height={460} style={{ objectFit: 'cover', width: 820, height: 460 }} />
      {title ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 110,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            backgroundImage: 'linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.88) 100%)',
            paddingBottom: 18,
            paddingLeft: 24,
            paddingRight: 24,
          }}
        >
          <div style={{ fontFamily: 'Outfit', fontSize: 28, fontWeight: 600, color: '#ffffff', textAlign: 'center' }}>{title}</div>
        </div>
      ) : null}
    </div>
  )
}

function TitleLine({ text }: { text: string }) {
  return (
    <div style={{ marginTop: 36, maxWidth: 860, fontFamily: 'Outfit', fontSize: 32, fontWeight: 600, color: STORY_GOLD, textAlign: 'center' }}>
      {text}
    </div>
  )
}

function StatsRow({ stats }: { stats: { value: string; label: string }[] }) {
  return (
    <div style={{ display: 'flex', width: '100%', marginTop: 32, justifyContent: 'space-between' }}>
      {stats.map((stat) => (
        <div
          key={`${stat.label}-${stat.value}`}
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexGrow: 1, flexBasis: 0 }}
        >
          <div
            style={{
              fontFamily: 'Barlow Condensed',
              fontWeight: 800,
              fontSize: 86,
              lineHeight: 0.84,
              letterSpacing: -2,
              color: '#ffffff',
            }}
          >
            {stat.value}
          </div>
          <div
            style={{
              marginTop: 8,
              fontFamily: 'Outfit',
              fontSize: 20,
              fontWeight: 600,
              letterSpacing: 3,
              color: 'rgba(255,255,255,0.82)',
            }}
          >
            {stat.label.toUpperCase()}
          </div>
        </div>
      ))}
    </div>
  )
}

function nameSize(name: string): number {
  if (name.length > 26) return 68
  if (name.length > 18) return 84
  if (name.length > 13) return 104
  return 124
}

function clip(value: string, max: number): string {
  const text = value.trim().replace(/\s+/g, ' ')
  if (text.length <= max) return text
  return `${text.slice(0, max - 3).trimEnd()}...`
}
