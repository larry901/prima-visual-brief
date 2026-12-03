'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { videoEmbed, type WrappedSlide } from '@/lib/portal/wrapped'

const SLIDE_MS = 5600

export default function WrappedStory({
  slides,
  layout = 'screen',
  autoAdvance = true,
  initialSlide = 0,
  exitHref = null,
  label = 'Prima Wrapped',
}: {
  slides: WrappedSlide[]
  layout?: 'screen' | 'frame'
  autoAdvance?: boolean
  initialSlide?: number
  exitHref?: string | null
  label?: string
}) {
  const count = slides.length
  const [index, setIndex] = useState(() => clampIndex(initialSlide, count))
  const pausedRef = useRef(false)
  const ignoreClickRef = useRef(false)
  const downAtRef = useRef(0)
  const barRef = useRef<HTMLSpanElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const slide = slides[index] ?? slides[0]

  const go = useCallback(
    (nextIndex: number) => {
      setIndex(clampIndex(nextIndex, count))
    },
    [count],
  )

  useEffect(() => {
    if (index > count - 1) setIndex(Math.max(0, count - 1))
  }, [count, index])

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!autoAdvance || reduced || slide?.kind === 'video') {
      bar.style.width = slide?.kind === 'video' ? '0%' : '45%'
      return
    }
    if (index >= count - 1) {
      bar.style.width = '100%'
      return
    }
    let frame = 0
    let last = performance.now()
    let elapsed = 0
    const tick = (now: number) => {
      const delta = now - last
      last = now
      if (!pausedRef.current && document.visibilityState === 'visible') elapsed += delta
      const progress = Math.min(1, elapsed / SLIDE_MS)
      bar.style.width = `${progress * 100}%`
      if (progress >= 1) {
        setIndex((current) => (current < count - 1 ? current + 1 : current))
        return
      }
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [autoAdvance, count, index, slide?.kind])

  useEffect(() => {
    if (layout !== 'screen') return
    frameRef.current?.focus()
  }, [layout])

  if (!slide) return null

  const pointerDown = () => {
    pausedRef.current = true
    downAtRef.current = Date.now()
  }
  const pointerUp = () => {
    pausedRef.current = false
    if (Date.now() - downAtRef.current > 280) ignoreClickRef.current = true
  }
  const tap = (direction: -1 | 1) => {
    if (ignoreClickRef.current) {
      ignoreClickRef.current = false
      return
    }
    go(index + direction)
  }

  return (
    <div
      ref={frameRef}
      className={`wrapped-frame ${layout === 'frame' ? 'is-frame' : 'is-screen'}`}
      role="region"
      aria-roledescription="story"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          go(index + 1)
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault()
          go(index - 1)
        }
      }}
    >
      <div className="wrapped-progress">
        {slides.map((item, itemIndex) => (
          <button
            key={item.id}
            type="button"
            aria-label={`Go to slide ${itemIndex + 1} of ${count}`}
            aria-current={itemIndex === index ? 'step' : undefined}
            onClick={() => go(itemIndex)}
          >
            <i>
              <span
                ref={itemIndex === index ? barRef : undefined}
                className="wrapped-progress-fill"
                style={{ width: itemIndex < index ? '100%' : '0%' }}
              />
            </i>
          </button>
        ))}
      </div>
      <p className="sr-only">{`Slide ${index + 1} of ${count}. ${slideText(slide)}`}</p>
      <div className={`wrapped-slide wrapped-slide-${slide.kind}`} key={slide.id}>
        <SlideView slide={slide} />
      </div>
      <button
        type="button"
        className="wrapped-zone wrapped-zone-prev"
        aria-label="Previous slide"
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={() => {
          pausedRef.current = false
        }}
        onClick={() => tap(-1)}
      />
      <button
        type="button"
        className="wrapped-zone wrapped-zone-next"
        aria-label="Next slide"
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={() => {
          pausedRef.current = false
        }}
        onClick={() => tap(1)}
      />
      {exitHref && (
        <a className="wrapped-exit" href={exitHref}>
          Close
        </a>
      )}
    </div>
  )
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0
  if (!Number.isFinite(index)) return 0
  return Math.min(count - 1, Math.max(0, Math.floor(index)))
}

function slideText(slide: WrappedSlide): string {
  if (slide.kind === 'intro') return `${slide.clientName}. ${slide.headline}`
  if (slide.kind === 'stat') {
    return `${slide.kicker}. ${slide.value}. ${slide.label}${slide.detail ? `. ${slide.detail}` : ''}`
  }
  if (slide.kind === 'neighborhoods') return `${slide.title}. ${slide.items.join(', ')}`
  if (slide.kind === 'video') return slide.title
  if (slide.kind === 'result') return slide.line
  return `${slide.clientName}. ${slide.stats.map((stat) => `${stat.value} ${stat.label}`).join('. ')}`
}

function SlideView({ slide }: { slide: WrappedSlide }) {
  if (slide.kind === 'intro') {
    return (
      <div className="wrapped-copy wrapped-copy-intro">
        <p className="wrapped-brand">Prima Visual</p>
        <p className="wrapped-kicker">{slide.year}</p>
        <h1>{slide.clientName}</h1>
        {slide.company && <p className="wrapped-company">{slide.company}</p>}
        <p className="wrapped-headline">{slide.headline}</p>
        {slide.stats.length > 0 && (
          <ul className="wrapped-intro-stats">
            {slide.stats.map((stat) => (
              <li key={`${stat.label}-${stat.value}`}>
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }
  if (slide.kind === 'neighborhoods') {
    return (
      <div className="wrapped-copy">
        <p className="wrapped-kicker">{slide.kicker}</p>
        <h2>{slide.title}</h2>
        <ul className="wrapped-places">
          {slide.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    )
  }
  if (slide.kind === 'video') {
    return (
      <div className="wrapped-copy wrapped-copy-video">
        <p className="wrapped-kicker">{slide.kicker}</p>
        <h2>{slide.title}</h2>
        <VideoMessage url={slide.videoUrl} />
      </div>
    )
  }
  if (slide.kind === 'result') {
    return (
      <div className="wrapped-copy wrapped-copy-result">
        <p className="wrapped-kicker">The result</p>
        <p className="wrapped-result-line">{slide.line}</p>
      </div>
    )
  }
  if (slide.kind === 'share') {
    return <ShareCard slide={slide} />
  }
  const long = slide.value.length > 8 || /\s/.test(slide.value)
  return (
    <div className="wrapped-copy">
      <p className="wrapped-kicker">{slide.kicker}</p>
      <p className={long ? 'wrapped-value is-long' : 'wrapped-value'}>{slide.value}</p>
      <p className="wrapped-label">{slide.label}</p>
      {slide.detail ? <p className="wrapped-detail">{slide.detail}</p> : null}
    </div>
  )
}

function VideoMessage({ url }: { url: string }) {
  const embed = videoEmbed(url)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [sound, setSound] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!embed || failed) {
    return <p className="wrapped-body">Larry&apos;s message isn&apos;t available on this slide.</p>
  }
  const unmute = () => {
    const video = videoRef.current
    if (video) {
      video.muted = false
      video.volume = 1
      void video.play().catch(() => setFailed(true))
    }
    setSound(true)
  }
  return (
    <div className="wrapped-video">
      {embed.kind === 'file' ? (
        <video
          ref={videoRef}
          src={embed.src}
          muted
          autoPlay
          playsInline
          loop
          onError={() => setFailed(true)}
        />
      ) : (
        <iframe
          key={sound ? 'sound' : 'muted'}
          src={sound ? embed.soundSrc : embed.src}
          title="A note from Larry"
          allow="autoplay; encrypted-media; picture-in-picture"
          onError={() => setFailed(true)}
        />
      )}
      <button type="button" className="wrapped-sound" onClick={unmute}>
        {sound ? 'Sound on' : 'Tap for sound'}
      </button>
    </div>
  )
}

function ShareCard({ slide }: { slide: Extract<WrappedSlide, { kind: 'share' }> }) {
  const [thumbFailed, setThumbFailed] = useState(false)
  const showThumb = Boolean(slide.thumbnailUrl) && !thumbFailed
  return (
    <div className="wrapped-copy wrapped-copy-share">
      <div>
        <p className="wrapped-brand">Prima Visual</p>
        <p className="wrapped-kicker">{slide.year}</p>
        <h2>{slide.clientName}</h2>
        {slide.company && <p className="wrapped-company">{slide.company}</p>}
        {slide.award && <p className="wrapped-award">{slide.award}</p>}
      </div>
      {showThumb ? (
        <figure className="wrapped-thumb">
          {/* Arbitrary staff image hosts. next/image would need each one listed in advance. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={slide.thumbnailUrl ?? ''} alt="" onError={() => setThumbFailed(true)} />
          {slide.topVideoTitle && <figcaption>{slide.topVideoTitle}</figcaption>}
        </figure>
      ) : (
        slide.topVideoTitle && <p className="wrapped-award">{slide.topVideoTitle}</p>
      )}
      {slide.stats.length > 0 && (
        <ul className="wrapped-share-stats">
          {slide.stats.map((stat) => (
            <li key={`${stat.label}-${stat.value}`}>
              <strong>{stat.value}</strong>
              <span>{stat.label}</span>
            </li>
          ))}
        </ul>
      )}
      {slide.neighborhoods.length > 0 && <p className="wrapped-share-places">{slide.neighborhoods.join(' · ')}</p>}
      {slide.shareUrl ? <ShareButton url={slide.shareUrl} /> : <p className="wrapped-body">Your share link is not ready yet.</p>}
    </div>
  )
}

function ShareButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  const share = async () => {
    const payload = { title: 'My 2026 Prima Wrapped', text: 'My year with Prima Visual', url }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(payload)
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <button type="button" className="wrapped-action" onClick={() => { void share() }}>
      {copied ? 'Link copied' : 'Share'}
    </button>
  )
}
