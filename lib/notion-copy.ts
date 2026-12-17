import { markdownAlt, scriptPhotosFromDetail } from './script-photos'
import { videoSectionsForBrief, videoSectionsForType, type VideoSectionView } from './video-details'
import { type VideoQuantityMap } from './video-quantities'

interface TrackRef {
  name?: string
  artist?: string
  spotifyUrl?: string
}

export interface NotionVideoDetail {
  highlights?: string
  avoid?: string
  selectedTracks?: TrackRef[]
  referenceArtist?: string
  inspirationLinks?: string[]
  inspirationThoughts?: string
  script?: string
  scriptPhotos?: unknown
}

export interface NotionCopyInput {
  agentName: string
  propertyAddress: string
  shootDate: string
  submittedAt: string
  videoTypes: string[]
  /** Omitted on older briefs. Missing types read as quantity 1. */
  videoQuantities?: VideoQuantityMap | null
  /** One detail per type, or an array of details when each video was filled in on its own. */
  videoDetails: Record<string, NotionVideoDetail | NotionVideoDetail[]>
  driveLink: string | null
  assetNotes: string | null
  /** When set, copy only this video type plus shoot context. */
  videoType?: string
  /** Which video of `videoType` to copy when that type has its own details per video. */
  videoIndex?: number
}

function fmtDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function appendVideoBlock(out: string[], type: string, detail: Record<string, unknown>, asHeading: boolean) {
  const d = detail as NotionVideoDetail
  if (asHeading) {
    out.push(`## ${type}`)
    out.push('')
  }
  if (d.script) {
    out.push(`**Vision:**`)
    out.push(d.script)
    out.push('')
  }
  const photos = scriptPhotosFromDetail(d)
  if (photos.length > 0) {
    out.push(`**Reference photos:**`)
    out.push('')
    for (const photo of photos) {
      out.push(`![${markdownAlt(photo.name)}](${photo.url})`)
      out.push('')
    }
  }
  if (d.highlights) out.push(`**Highlights:** ${d.highlights}`)
  if (d.avoid) out.push(`**Avoid:** ${d.avoid}`)
  // Non-bullet fields go before any bullet list so Notion doesn't nest them
  // under the last bullet when the markdown is pasted.
  if (d.referenceArtist) {
    out.push(`**Reference artist (typed):** ${d.referenceArtist}`)
  }
  if (d.inspirationThoughts) {
    out.push(`**What they love about the examples:** ${d.inspirationThoughts}`)
  }
  if (d.selectedTracks && d.selectedTracks.length > 0) {
    out.push(`**Reference tracks:**`)
    for (const t of d.selectedTracks) {
      out.push(`- [${t.name}](${t.spotifyUrl}) — ${t.artist}`)
    }
    out.push('')
  }
  if (d.inspirationLinks && d.inspirationLinks.length > 0) {
    out.push(`**Inspiration links:**`)
    for (const link of d.inspirationLinks) {
      out.push(`- ${link}`)
    }
    out.push('')
  }
}

function appendFilesBlock(out: string[], driveLink: string | null, assetNotes: string | null) {
  if (!driveLink && !assetNotes) return
  out.push(`## Files & Assets`)
  out.push('')
  if (driveLink) out.push(`- **Drive:** ${driveLink}`)
  if (assetNotes) out.push(`- **Notes:** ${assetNotes}`)
  out.push('')
}

function sectionsForCopy(
  type: string,
  stored: unknown,
  quantities: VideoQuantityMap | null | undefined,
  videoIndex: number | undefined,
): VideoSectionView[] {
  const sections = videoSectionsForType(type, stored, quantities)
  if (videoIndex == null) return sections
  const picked = sections.filter((section) => section.index === videoIndex)
  return picked.length > 0 ? picked : sections
}

/** Markdown ops pastes onto a Notion edit page. Image lines are public Blob URLs. */
export function buildNotionMarkdown(props: NotionCopyInput): string {
  const out: string[] = []

  if (props.videoType) {
    const blocks = sectionsForCopy(props.videoType, props.videoDetails[props.videoType], props.videoQuantities, props.videoIndex)
    const label = blocks.length === 1 ? blocks[0].label : props.videoType
    out.push(`# ${label} — ${props.propertyAddress}`)
    out.push('')
    out.push(`**Agent:** ${props.agentName}`)
    out.push(`**Property:** ${props.propertyAddress}`)
    out.push(`**Shoot date:** ${fmtDate(props.shootDate)}`)
    out.push('')
    if (blocks.length === 1) appendVideoBlock(out, label, blocks[0].detail, false)
    else for (const block of blocks) appendVideoBlock(out, block.label, block.detail, true)
    appendFilesBlock(out, props.driveLink, props.assetNotes)
  } else {
    out.push(`# ${props.agentName} — ${props.propertyAddress}`)
    out.push('')
    out.push(`**Agent:** ${props.agentName}`)
    out.push(`**Shoot date:** ${fmtDate(props.shootDate)}`)
    out.push(`**Submitted:** ${fmtDate(props.submittedAt)}`)
    out.push('')
    for (const section of videoSectionsForBrief(props.videoTypes, props.videoDetails, props.videoQuantities)) {
      appendVideoBlock(out, section.label, section.detail, true)
    }
    appendFilesBlock(out, props.driveLink, props.assetNotes)
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
