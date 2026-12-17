import { Resend } from 'resend'
import { VideoDetail } from './db'
import { scriptPhotosFromDetail } from './script-photos'
import { videoSectionsForType } from './video-details'
import { type VideoQuantityMap } from './video-quantities'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function referencePhotosHtml(detail: Partial<VideoDetail> | unknown): string {
  const photos = scriptPhotosFromDetail(detail)
  if (photos.length === 0) return ''
  const links = photos
    .map((photo) => `<a href="${escapeHtml(photo.url)}">${escapeHtml(photo.name)}</a>`)
    .join('<br>')
  return `<p><strong>Reference photos:</strong><br>${links}</p>`
}

function resendClient() {
  const key = process.env.EMAIL_API_KEY
  if (!key) throw new Error('EMAIL_API_KEY is not set')
  return new Resend(key)
}

interface BriefEmailData {
  clientName: string
  agentName: string
  propertyAddress: string
  shootDate: string
  agentOnSite: string
  gateCode?: string
  lockboxCode?: string
  accessNotes?: string
  videoTypes: string[]
  /** Omitted on older sends. Missing types read as quantity 1. */
  videoQuantities?: VideoQuantityMap | null
  /** One detail per type, or an array of details when each video was filled in on its own. */
  videoDetails: Record<string, Partial<VideoDetail> | Partial<VideoDetail>[]>
  driveLink?: string
  assetNotes?: string
  fileNames: string[]
  updated?: boolean
  changedFields?: string[]
}

export function buildBriefEmailHtml(data: BriefEmailData): string {
  const videoSections = data.videoTypes.flatMap((type) => {
    const sections = videoSectionsForType(type, data.videoDetails[type], data.videoQuantities)
    return sections.map((section) => {
      const detail = section.detail as Partial<VideoDetail>
      const title = escapeHtml(section.label)
      return `
      <div style="margin-bottom: 24px; padding: 16px; background: #f9f9f9; border-radius: 8px;">
        <h3 style="margin: 0 0 12px; color: #1A1A1A; font-size: 16px;">${title}</h3>
        ${detail.highlights ? `<p><strong>Highlights:</strong> ${detail.highlights}</p>` : ''}
        ${detail.avoid ? `<p><strong>Avoid:</strong> ${detail.avoid}</p>` : ''}
        ${detail.selectedTracks?.length ? `
          <p style="margin-bottom: 4px;"><strong>Reference tracks (from playlist):</strong></p>
          <ul style="margin-top: 0;">
            ${detail.selectedTracks.map((t) => `<li><a href="${t.spotifyUrl}" style="color: #1A1A1A;">${t.name}</a> &mdash; ${t.artist}</li>`).join('')}
          </ul>
        ` : ''}
        ${detail.referenceArtist ? `<p><strong>Reference artist/song (client-typed):</strong> ${detail.referenceArtist}</p>` : ''}
        ${detail.inspirationLinks?.length ? `<p><strong>Inspiration Links:</strong><br>${detail.inspirationLinks.map((l) => `<a href="${l}">${l}</a>`).join('<br>')}</p>` : ''}
        ${detail.inspirationThoughts ? `<p><strong>What they love about examples:</strong> ${detail.inspirationThoughts}</p>` : ''}
        ${detail.script ? `<p><strong>Script / Talking Points:</strong> ${detail.script}</p>` : ''}
        ${referencePhotosHtml(detail)}
      </div>
    `
    })
  }).join('')

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="font-family: Inter, Arial, sans-serif; max-width: 680px; margin: 0 auto; color: #1A1A1A; padding: 32px 16px;">
      <h1 style="font-size: 28px; font-weight: 700; margin-bottom: 4px;">${data.updated ? 'Brief updated' : 'New Creative Brief'}</h1>
      <p style="color: #6B7280; margin-top: 0; margin-bottom: 32px;">${data.updated ? 'Edited by client' : 'Submitted via Prima Visual Brief Form'}</p>
      ${data.updated && data.changedFields?.length ? `<p><strong>Changed:</strong> ${data.changedFields.join(', ')}</p>` : ''}

      <h2 style="font-size: 18px; border-bottom: 1px solid #E5E7EB; padding-bottom: 8px;">Shoot Info</h2>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
        <tr><td style="padding: 6px 0; color: #6B7280; width: 160px;">Client</td><td style="padding: 6px 0;"><strong>${data.clientName}</strong></td></tr>
        <tr><td style="padding: 6px 0; color: #6B7280;">Agent</td><td style="padding: 6px 0;">${data.agentName}</td></tr>
        <tr><td style="padding: 6px 0; color: #6B7280;">Property</td><td style="padding: 6px 0;">${data.propertyAddress}</td></tr>
        <tr><td style="padding: 6px 0; color: #6B7280;">Shoot Date</td><td style="padding: 6px 0;">${data.shootDate}</td></tr>
      </table>

      <h2 style="font-size: 18px; border-bottom: 1px solid #E5E7EB; padding-bottom: 8px;">Access Info</h2>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
        <tr><td style="padding: 6px 0; color: #6B7280; width: 160px;">Agent on site?</td><td style="padding: 6px 0;">${data.agentOnSite}</td></tr>
        ${data.gateCode ? `<tr><td style="padding: 6px 0; color: #6B7280;">Gate Code</td><td style="padding: 6px 0;">${data.gateCode}</td></tr>` : ''}
        ${data.lockboxCode ? `<tr><td style="padding: 6px 0; color: #6B7280;">Lockbox Code</td><td style="padding: 6px 0;">${data.lockboxCode}</td></tr>` : ''}
        ${data.accessNotes ? `<tr><td style="padding: 6px 0; color: #6B7280;">Access Notes</td><td style="padding: 6px 0;">${data.accessNotes}</td></tr>` : ''}
      </table>

      ${data.videoTypes.length > 0 ? `
        <h2 style="font-size: 18px; border-bottom: 1px solid #E5E7EB; padding-bottom: 8px;">Video Sections</h2>
        ${videoSections}
      ` : ''}

      <h2 style="font-size: 18px; border-bottom: 1px solid #E5E7EB; padding-bottom: 8px;">Files & Assets</h2>
      ${data.fileNames.length > 0 ? `
        <p><strong>Uploaded Files:</strong></p>
        <ul>${data.fileNames.map((f) => `<li>${f}</li>`).join('')}</ul>
      ` : '<p style="color: #6B7280;">No files uploaded.</p>'}
      ${data.driveLink ? `<p><strong>Drive Link:</strong> <a href="${data.driveLink}">${data.driveLink}</a></p>` : ''}
      ${data.assetNotes ? `<p><strong>Asset Notes:</strong> ${data.assetNotes}</p>` : ''}

      <hr style="border: none; border-top: 1px solid #E5E7EB; margin: 32px 0;">
      <p style="color: #6B7280; font-size: 12px;">Prima Visual — clients@primavisual.io</p>
    </body>
    </html>
  `

  return html
}

export async function sendBriefEmail(data: BriefEmailData) {
  return resendClient().emails.send({
    from: 'Prima Visual <clients@primavisual.io>',
    to: ['clients@primavisual.io', 'editing@primavisual.io'],
    subject: `${data.updated ? 'Brief updated' : 'New Brief'}: ${data.clientName || data.agentName} — ${data.propertyAddress}`,
    html: buildBriefEmailHtml(data),
  })
}
