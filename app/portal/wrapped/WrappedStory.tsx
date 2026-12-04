'use client'

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import { videoEmbed, type WrappedSlide } from '@/lib/portal/wrapped'
import { isIosSafari, storySharePlan, STORY_IMAGE_FILENAME } from '@/lib/portal/wrapped-story-card'
import { wrappedDisplay, wrappedSans, wrappedScript } from './fonts'
import './wrapped.css'

const SLIDE_MS = 5600
const HANDLE = '@prima.visual'

const FAN = [
  { tx: '0cqi', ty: '-12cqh', rot: '0deg', scale: '1', z: 5 },
  { tx: '-22cqi', ty: '-2cqh', rot: '-8deg', scale: '0.84', z: 4 },
  { tx: '22cqi', ty: '-2cqh', rot: '8deg', scale: '0.84', z: 4 },
  { tx: '-36cqi', ty: '6cqh', rot: '-12deg', scale: '0.74', z: 3 },
  { tx: '36cqi', ty: '6cqh', rot: '12deg', scale: '0.74', z: 2 },
]

export default function WrappedStory({
  slides,
  layout = 'screen',
  autoAdvance = true,
  initialSlide = 0,
  exitHref = null,
  label = 'Prima Wrapped',
  example = false,
  storyImageUrl = null,
}: {
  slides: WrappedSlide[]
  layout?: 'screen' | 'frame'
  autoAdvance?: boolean
  initialSlide?: number
  exitHref?: string | null
  label?: string
  /** Staff example only. Real client stories leave this off. */
  example?: boolean
  /** PNG of the share card. Null on surfaces that cannot serve one. */
  storyImageUrl?: string | null
}) {
  const count = slides.length
  const [index, setIndex] = useState(() => clampIndex(initialSlide, count))
  const pausedRef = useRef(false)
  const ignoreClickRef = useRef(false)
  const downAtRef = useRef(0)
  const barRef = useRef<HTMLSpanElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const mediaRef = useRef<HTMLVideoElement | null>(null)
  const slide = slides[index] ?? slides[0]
  const activeVideoUrl = slide?.kind === 'video' ? slide.videoUrl : ''

  const go = useCallback(
    (nextIndex: number) => {
      setIndex(clampIndex(nextIndex, count))
    },
    [count],
  )

  useEffect(() => {
    if (index > count - 1) setIndex(Math.max(0, count - 1))
  }, [count, index])

  const finishVideo = useCallback(() => {
    const bar = barRef.current
    if (bar) bar.style.width = '100%'
    if (!autoAdvance) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (document.visibilityState === 'hidden') return
    setIndex((current) => (current < count - 1 ? current + 1 : current))
  }, [autoAdvance, count])

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const fileVideo = activeVideoUrl !== '' && videoEmbed(activeVideoUrl)?.kind === 'file'
    if (fileVideo) {
      bar.style.width = '0%'
      let frame = 0
      const tick = () => {
        const video = mediaRef.current
        const duration = video?.duration ?? 0
        if (video && Number.isFinite(duration) && duration > 0) {
          const ratio = video.ended ? 1 : Math.min(1, Math.max(0, video.currentTime / duration))
          bar.style.width = `${ratio * 100}%`
        }
        frame = window.requestAnimationFrame(tick)
      }
      frame = window.requestAnimationFrame(tick)
      return () => window.cancelAnimationFrame(frame)
    }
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
  }, [activeVideoUrl, autoAdvance, count, index, slide?.kind])

  useEffect(() => {
    if (layout !== 'screen') return
    frameRef.current?.focus()
  }, [layout])

  if (!slide) return null

  const releaseHold = () => {
    pausedRef.current = false
    const video = mediaRef.current
    if (video && video.paused && !video.ended && document.visibilityState === 'visible') {
      void video.play().catch(() => {})
    }
  }
  const pointerDown = () => {
    pausedRef.current = true
    downAtRef.current = Date.now()
    mediaRef.current?.pause()
  }
  const pointerUp = () => {
    releaseHold()
    if (Date.now() - downAtRef.current > 280) ignoreClickRef.current = true
  }
  const tap = (direction: -1 | 1) => {
    if (ignoreClickRef.current) {
      ignoreClickRef.current = false
      return
    }
    go(index + direction)
  }

  const theme = themeFor(slide)

  return (
    <div
      ref={frameRef}
      className={`wrapped-frame ${wrappedDisplay.variable} ${wrappedSans.variable} ${wrappedScript.variable} ${layout === 'frame' ? 'is-frame' : 'is-screen'}${example ? ' is-example' : ''}`}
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
      <div className={`wrapped-slide theme-${theme}`} key={slide.id} data-slide={slide.id}>
        <div className="wrapped-bg" aria-hidden="true">
          <span className="orb orb-a" />
          <span className="orb orb-b" />
          <span className="streak" />
        </div>
        <SlideView
          slide={slide}
          example={example}
          storyImageUrl={storyImageUrl}
          mediaRef={mediaRef}
          holdRef={pausedRef}
          onVideoEnded={finishVideo}
        />
      </div>
      <button
        type="button"
        className="wrapped-zone wrapped-zone-prev"
        aria-label="Previous slide"
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={releaseHold}
        onClick={() => tap(-1)}
      />
      <button
        type="button"
        className="wrapped-zone wrapped-zone-next"
        aria-label="Next slide"
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={releaseHold}
        onClick={() => tap(1)}
      />
      {exitHref && (
        <a className="wrapped-exit" href={exitHref}>
          Close
        </a>
      )}
      {example && <span className="wrapped-example-pill">Example data</span>}
    </div>
  )
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0
  if (!Number.isFinite(index)) return 0
  return Math.min(count - 1, Math.max(0, Math.floor(index)))
}

function themeFor(slide: WrappedSlide): string {
  if (slide.kind === 'intro') return 'intro'
  if (slide.kind === 'pack') return 'pack'
  if (slide.kind === 'share') return 'share'
  if (slide.kind === 'neighborhoods') return 'places'
  if (slide.kind === 'video') return 'message'
  if (slide.kind === 'result') return 'result'
  return slide.id
}

function slideText(slide: WrappedSlide): string {
  if (slide.kind === 'intro') return `${slide.clientName}. ${slide.headline}`
  if (slide.kind === 'stat') {
    return `${slide.kicker}. ${slide.value}. ${slide.label}${slide.detail ? `. ${slide.detail}` : ''}`
  }
  if (slide.kind === 'neighborhoods') return `${slide.title}. ${slide.items.join(', ')}`
  if (slide.kind === 'video') return slide.title
  if (slide.kind === 'result') return slide.line
  if (slide.kind === 'pack') {
    return `${slide.title}. ${slide.items.map((item) => `${item.rank} ${item.title} ${item.views}`).join('. ')}`
  }
  return `${slide.clientName}. ${slide.stats.map((stat) => `${stat.value} ${stat.label}`).join('. ')}`
}

function SlideView({
  slide,
  example,
  storyImageUrl,
  mediaRef,
  holdRef,
  onVideoEnded,
}: {
  slide: WrappedSlide
  example: boolean
  storyImageUrl: string | null
  mediaRef: MutableRefObject<HTMLVideoElement | null>
  holdRef: MutableRefObject<boolean>
  onVideoEnded: () => void
}) {
  if (slide.kind === 'intro') {
    return (
      <div className="wrapped-copy wrapped-copy-intro">
        <p className="wrapped-kicker wrapped-rise">
          <span>Prima</span>
          <span className="wrapped-script-inline">Wrapped</span>
          <span>{slide.year}</span>
        </p>
        <h1 className="wrapped-name wrapped-gradient wrapped-rise">{slide.clientName}</h1>
        {slide.company && <p className="wrapped-company wrapped-rise">{slide.company}</p>}
        <p className="wrapped-headline wrapped-rise">{slide.headline}</p>
        {slide.stats.length > 0 && <StatsRow stats={slide.stats} className="wrapped-intro-stats wrapped-rise" />}
      </div>
    )
  }
  if (slide.kind === 'neighborhoods') {
    return (
      <div className="wrapped-copy">
        <p className="wrapped-kicker wrapped-rise">{slide.kicker}</p>
        <h2 className="wrapped-gradient wrapped-rise">{slide.title}</h2>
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
      <VideoMessage
        url={slide.videoUrl}
        kicker={slide.kicker}
        title={slide.title}
        mediaRef={mediaRef}
        holdRef={holdRef}
        onEnded={onVideoEnded}
      />
    )
  }
  if (slide.kind === 'result') {
    return (
      <div className="wrapped-copy">
        <p className="wrapped-kicker wrapped-rise">The result</p>
        <p className="wrapped-value wrapped-rise" aria-hidden="true">
          <CountUp value={String(slide.filmed)} />
        </p>
        <p className="wrapped-label wrapped-rise">Filmed</p>
      </div>
    )
  }
  if (slide.kind === 'pack') return <PackSlide slide={slide} example={example} />
  if (slide.kind === 'share') return <ShareCard slide={slide} example={example} storyImageUrl={storyImageUrl} />
  const size = slide.value.length > 28 ? 'is-long' : slide.value.length > 8 || /\s/.test(slide.value) ? 'is-title' : ''
  const numeric = /^\d+$/.test(slide.value)
  return (
    <div className="wrapped-copy">
      <p className="wrapped-kicker wrapped-rise">{slide.kicker}</p>
      {slide.imageUrl && <Still src={slide.imageUrl} className="stat-still wrapped-rise" />}
      <p className={`wrapped-value wrapped-rise ${size}`.trim()} aria-hidden="true">
        {numeric ? <CountUp value={slide.value} /> : slide.value}
      </p>
      <p className="wrapped-label wrapped-rise">{slide.label}</p>
      {slide.detail ? <p className="wrapped-detail wrapped-rise">{slide.detail}</p> : null}
    </div>
  )
}

function StatsRow({ stats, className }: { stats: { value: string; label: string }[]; className: string }) {
  return (
    <ul className={className}>
      {stats.map((stat) => (
        <li key={`${stat.label}-${stat.value}`}>
          <strong>
            <CountUp value={stat.value} />
          </strong>
          <span>{stat.label}</span>
        </li>
      ))}
    </ul>
  )
}

function CountUp({ value }: { value: string }) {
  const numeric = /^\d{1,4}$/.test(value)
  const target = numeric ? Number(value) : 0
  const [shown, setShown] = useState(numeric ? '0' : value)

  useEffect(() => {
    if (!numeric) {
      setShown(value)
      return
    }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (media.matches) {
      setShown(String(target))
      return
    }
    let frame = 0
    const start = performance.now()
    const duration = 1100
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setShown(String(Math.round(target * eased)))
      if (t < 1) frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [numeric, target, value])

  return <>{shown}</>
}

function PackSlide({ slide, example }: { slide: Extract<WrappedSlide, { kind: 'pack' }>; example: boolean }) {
  return (
    <div className="wrapped-copy wrapped-copy-pack">
      <p className="wrapped-kicker wrapped-rise">
        <span>Prima Wrapped</span>
        <span>{slide.year}</span>
      </p>
      <h2 className="wrapped-gradient wrapped-rise">{slide.title}</h2>
      <p className="wrapped-headline wrapped-rise">{slide.subtitle}</p>
      <div className="pack-stage">
        {slide.items.map((item, index) => {
          const slot = FAN[index] ?? FAN[0]
          const center = index === 0
          const edge = index === 3 ? 'is-edge-left' : index === 4 ? 'is-edge-right' : ''
          return (
            <article
              key={`${item.rank}-${item.title}`}
              className={`pack-card ${edge}`.trim()}
              style={{
                ['--tx' as string]: slot.tx,
                ['--ty' as string]: slot.ty,
                ['--rot' as string]: slot.rot,
                ['--scale' as string]: slot.scale,
                ['--z' as string]: String(slot.z),
                animationDelay: `${0.22 + index * 0.08}s`,
              }}
            >
              <p className={`pack-rank tone-${index % 3}`}>{item.rank}</p>
              <p className="pack-title">{item.title}</p>
              <Photo src={item.imageUrl} />
              {center && <ViewsLine views={item.views} prominent />}
            </article>
          )
        })}
        <div className="foil" aria-hidden="true">
          <span className="foil-flap is-left" />
          <span className="foil-flap is-right" />
          <div className="foil-body">
            <div className="foil-mark">
              <p className="foil-prima">Prima</p>
              <p className="foil-script">Wrapped</p>
              <p className="foil-year">{slide.year}</p>
            </div>
          </div>
        </div>
      </div>
      <StoryFooter company={slide.company} clientName={slide.clientName} example={example} />
    </div>
  )
}

function ViewsLine({ views, prominent }: { views: string; prominent: boolean }) {
  const text = views.trim()
  if (!text) return null
  const figure = text.replace(/\s*views?$/i, '').trim() || text
  if (!prominent) return <p className="pack-views-mini">{figure}</p>
  return (
    <p className="pack-views">
      <strong>{figure}</strong>
      <span>views</span>
    </p>
  )
}

function Photo({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <div className="pack-photo is-fallback" aria-hidden="true" />
  return (
    <div className="pack-photo">
      {/* Staff and example images can come from any https host. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" onError={() => setFailed(true)} />
    </div>
  )
}

function Still({ src, className, caption }: { src: string; className: string; caption?: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return caption ? <p className="wrapped-award">{caption}</p> : null
  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" onError={() => setFailed(true)} />
  )
  if (caption) {
    return (
      <figure className={className}>
        {image}
        <figcaption>{caption}</figcaption>
      </figure>
    )
  }
  return <div className={className}>{image}</div>
}

/** Direct https files, including iPhone .mov, play edge to edge. H.264 plays in Safari and Chrome; HEVC often does not. */
function VideoMessage({
  url,
  kicker,
  title,
  mediaRef,
  holdRef,
  onEnded,
}: {
  url: string
  kicker: string
  title: string
  mediaRef: MutableRefObject<HTMLVideoElement | null>
  holdRef: MutableRefObject<boolean>
  onEnded: () => void
}) {
  const embed = videoEmbed(url)
  const videoRef = useRef<HTMLVideoElement>(null)
  const soundRef = useRef(false)
  const [sound, setSound] = useState(false)
  const [failed, setFailed] = useState(false)
  soundRef.current = sound
  const direct = embed?.kind === 'file'

  useEffect(() => {
    const video = videoRef.current
    if (!video || !direct) return
    mediaRef.current = video
    let stopped = false
    let primed = false
    const start = () => {
      if (stopped || holdRef.current) return
      if (!primed && !soundRef.current) {
        video.muted = true
        try {
          video.currentTime = 0
          primed = true
        } catch {
          /* metadata may not be seekable on the first tick */
        }
      }
      if (document.visibilityState === 'visible' && video.paused && !video.ended) void video.play().catch(() => {})
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        video.pause()
        return
      }
      if (!holdRef.current && !video.ended) void video.play().catch(() => {})
    }
    start()
    video.addEventListener('loadedmetadata', start)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      video.removeEventListener('loadedmetadata', start)
      document.removeEventListener('visibilitychange', onVisibility)
      video.pause()
      if (mediaRef.current === video) mediaRef.current = null
    }
  }, [direct, holdRef, mediaRef, url])

  if (!embed || failed) {
    return <p className="wrapped-body">Larry&apos;s message isn&apos;t available on this slide.</p>
  }
  const unmute = () => {
    const video = videoRef.current
    if (video) {
      video.muted = false
      video.volume = 1
      try {
        video.currentTime = 0
      } catch {
        /* play from the start once the file can seek */
      }
      void video.play().catch(() => setFailed(true))
    }
    setSound(true)
  }
  const caption = (
    <div className="wrapped-video-caption">
      <p className="wrapped-kicker">{kicker}</p>
      <h2 className="wrapped-video-title">{title}</h2>
    </div>
  )
  return (
    <div className={direct ? 'wrapped-video is-file' : 'wrapped-video is-embed'}>
      {!direct && caption}
      {direct ? (
        <video
          ref={videoRef}
          className="absolute inset-0 h-full w-full object-cover"
          src={embed.src}
          muted={!sound}
          autoPlay
          playsInline
          preload="auto"
          aria-label={title}
          onEnded={onEnded}
          onError={() => {
            if (mediaRef.current === videoRef.current) mediaRef.current = null
            setFailed(true)
          }}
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
      {direct && <div className="wrapped-video-shade" aria-hidden="true" />}
      {direct && caption}
      <button
        type="button"
        className="wrapped-sound"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          unmute()
        }}
      >
        {sound ? 'Sound on' : 'Tap for sound'}
      </button>
    </div>
  )
}

function ShareCard({
  slide,
  example,
  storyImageUrl,
}: {
  slide: Extract<WrappedSlide, { kind: 'share' }>
  example: boolean
  storyImageUrl: string | null
}) {
  return (
    <div className="wrapped-copy wrapped-copy-share">
      <p className="wrapped-kicker wrapped-rise">
        <span>Prima</span>
        <span className="wrapped-script-inline">Wrapped</span>
        <span>{slide.year}</span>
      </p>
      {slide.thumbnailUrl && <Still src={slide.thumbnailUrl} className="share-hero wrapped-rise" caption={slide.topVideoTitle || undefined} />}
      {!slide.thumbnailUrl && slide.topVideoTitle && <p className="wrapped-award wrapped-rise">{slide.topVideoTitle}</p>}
      <h2 className="wrapped-name wrapped-gradient wrapped-rise">{slide.clientName}</h2>
      {slide.company && <p className="wrapped-company wrapped-rise">{slide.company}</p>}
      {slide.award && <p className="wrapped-award wrapped-rise">{slide.award}</p>}
      {slide.stats.length > 0 && <StatsRow stats={slide.stats} className="wrapped-share-stats wrapped-rise" />}
      {slide.neighborhoods.length > 0 && <p className="wrapped-share-places wrapped-rise">{slide.neighborhoods.join('  ·  ')}</p>}
      {storyImageUrl || slide.shareUrl ? (
        <ShareActions imageUrl={storyImageUrl} linkUrl={slide.shareUrl} year={slide.year} />
      ) : (
        <p className="wrapped-body">Your share link is not ready yet.</p>
      )}
      <StoryFooter company={slide.company} clientName={slide.clientName} example={example} />
    </div>
  )
}

function StoryFooter({ company, clientName, example }: { company: string; clientName: string; example: boolean }) {
  const line = [company, clientName, HANDLE].filter(Boolean).join('   ·   ')
  return (
    <div className="wrapped-footer-block wrapped-rise">
      <p className="wrapped-footer">{line}</p>
      {example && <p className="wrapped-example-note">Example data, not a real client</p>}
    </div>
  )
}

function ShareActions({ imageUrl, linkUrl, year }: { imageUrl: string | null; linkUrl: string | null; year: number }) {
  const fileRef = useRef<File | null>(null)
  const [shareLabel, setShareLabel] = useState('Share')
  const [linkLabel, setLinkLabel] = useState('Copy link')
  const [note, setNote] = useState('')

  useEffect(() => {
    fileRef.current = null
    if (!imageUrl) return
    const controller = new AbortController()
    let cancelled = false
    const url = imageUrl
    // The blob is ready before the tap. iOS Safari ignores navigator.share if it waits on a fetch.
    ;(async () => {
      try {
        const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
        if (!response.ok) return
        const blob = await response.blob()
        const type = (blob.type || 'image/png').split(';')[0]?.trim().toLowerCase() || 'image/png'
        if (!type.startsWith('image/')) return
        if (cancelled) return
        fileRef.current = new File([blob], STORY_IMAGE_FILENAME, { type })
      } catch {
        /* the tap falls back to a download or a new tab */
      }
    })()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [imageUrl])

  const onShare = () => {
    const file = fileRef.current
    let canShareFiles = false
    if (file && typeof navigator.canShare === 'function' && typeof navigator.share === 'function') {
      try {
        canShareFiles = navigator.canShare({ files: [file] })
      } catch {
        canShareFiles = false
      }
    }
    const iosSafari = isIosSafari(navigator.userAgent || '', navigator.platform || '', navigator.maxTouchPoints || 0)
    const plan = storySharePlan({ canShareFiles, iosSafari })
    if (plan === 'files' && file) {
      void navigator.share({ files: [file], title: `My ${year} Prima Wrapped` }).then(
        () => {
          setNote('')
          setShareLabel('Share')
        },
        (error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return
          const saved = deliverStoryImage(file, imageUrl, iosSafari)
          setShareLabel(saved === 'tab' ? 'Opened' : 'Saved')
          setNote(saved === 'tab' ? 'Press and hold the image to save it.' : '')
        },
      )
      return
    }
    const saved = deliverStoryImage(file, imageUrl, plan === 'tab')
    setShareLabel(saved === 'tab' ? 'Opened' : saved === 'download' ? 'Saved' : 'Try again')
    setNote(saved === 'tab' ? 'Press and hold the image to save it.' : '')
  }

  const onCopy = () => {
    if (!linkUrl) return
    void navigator.clipboard.writeText(linkUrl).then(
      () => {
        setLinkLabel('Link copied')
        window.setTimeout(() => setLinkLabel('Copy link'), 2000)
      },
      () => setLinkLabel('Copy link'),
    )
  }

  return (
    <div className="wrapped-share-actions">
      {imageUrl && (
        <button
          type="button"
          className="wrapped-action"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onShare()
          }}
        >
          {shareLabel}
        </button>
      )}
      {linkUrl && (
        <button
          type="button"
          className="wrapped-action is-quiet"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onCopy()
          }}
        >
          {linkLabel}
        </button>
      )}
      {note ? <p className="wrapped-share-note">{note}</p> : null}
    </div>
  )
}

/** Download, or open the PNG on iOS Safari so it can be saved with a long-press. */
function deliverStoryImage(file: File | null, imageUrl: string | null, asTab: boolean): 'tab' | 'download' | 'none' {
  if (asTab) {
    if (!imageUrl) return 'none'
    const opened = window.open(imageUrl, '_blank')
    if (!opened) {
      const anchor = document.createElement('a')
      anchor.href = imageUrl
      anchor.target = '_blank'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
    }
    return 'tab'
  }
  const href = file ? URL.createObjectURL(file) : imageUrl
  if (!href) return 'none'
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = STORY_IMAGE_FILENAME
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  if (file) window.setTimeout(() => URL.revokeObjectURL(href), 2500)
  return 'download'
}
