import { redirect, notFound } from 'next/navigation'
import { isAuthenticated } from '@/lib/auth'
import { changedBriefFields } from '@/lib/brief-logic'
import type { VideoDetail } from '@/lib/db'
import { ensureDemoSeed } from '@/lib/portal/seed'
import { getPortalStore } from '@/lib/portal/store'
import Link from 'next/link'
import Image from 'next/image'
import TrackList from '@/app/dashboard/TrackList'
import LogoutButton from '@/app/dashboard/LogoutButton'
import DashboardNav from '@/app/dashboard/DashboardNav'
import CopyForNotion from '@/app/dashboard/CopyForNotion'
import ScriptPhotoGallery from '@/components/ScriptPhotoGallery'
import { scriptPhotosFromDetail } from '@/lib/script-photos'
import { videoSectionsForBrief } from '@/lib/video-details'
import { readVideoQuantities } from '@/lib/video-quantities'

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function changedFromSnapshot(snapshot: string, brief: { [key: string]: unknown }) {
  try {
    return changedBriefFields(JSON.parse(snapshot) as Record<string, unknown>, brief)
  } catch {
    return []
  }
}

function isImagePath(p: string) {
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(p)
}

export default async function BriefDetailPage({ params }: { params: { id: string } }) {
  if (!(await isAuthenticated())) redirect('/dashboard')

  const store = getPortalStore()
  await store.ensureReady()
  await ensureDemoSeed(store)
  const brief = await store.getBriefById(Number(params.id))
  if (!brief) notFound()

  const videoTypes: string[] = JSON.parse(brief.video_types || '[]')
  const videoQuantities = readVideoQuantities(brief.video_quantities)
  const videoDetails = JSON.parse(brief.video_details || '{}') as Record<string, VideoDetail | VideoDetail[]>
  const videoSections = videoSectionsForBrief(videoTypes, videoDetails, videoQuantities)
  const filePaths: string[] = JSON.parse(brief.file_paths || '[]')

  return (
    <div className="min-h-screen bg-brand-bg">
      <header className="bg-white border-b border-brand-border">
        <div className="max-w-3xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="font-display text-xl font-semibold">Prima Visual</div>
          <div className="flex items-center gap-4">
            <DashboardNav current="briefs" />
            <LogoutButton />
          </div>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-8 pb-20 space-y-8">
        <div>
          <Link
            href="/dashboard/briefs"
            className="text-sm text-brand-muted hover:text-brand-dark inline-flex items-center gap-1 mb-4"
          >
            &larr; Back to all briefs
          </Link>
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <h1 className="font-display text-3xl font-semibold">{brief.agent_name}</h1>
              <p className="text-brand-muted mt-1">{brief.property_address}</p>
              <p className="text-xs text-brand-muted mt-1">
                Submitted {formatDate(brief.submitted_at)}
              </p>
              {brief.edited_by_client && (
                <p className="text-sm mt-2">
                  <span className="inline-block bg-amber-100 text-amber-950 px-2 py-0.5 rounded-full text-xs font-medium">
                    Edited by client
                  </span>
                  {brief.updated_at && (
                    <span className="text-brand-muted text-xs ml-2">Updated {formatDate(brief.updated_at)}</span>
                  )}
                </p>
              )}
              {brief.previous_snapshot && (
                <p className="text-xs text-brand-muted mt-2">
                  Changed: {changedFromSnapshot(brief.previous_snapshot, brief as unknown as Record<string, unknown>).join(', ') || 'details'}
                </p>
              )}
            </div>
            <CopyForNotion
              agentName={brief.agent_name}
              propertyAddress={brief.property_address}
              shootDate={brief.shoot_date}
              submittedAt={brief.submitted_at}
              videoTypes={videoTypes}
              videoQuantities={videoQuantities}
              videoDetails={videoDetails}
              driveLink={brief.drive_link}
              assetNotes={brief.asset_notes}
            />
          </div>
        </div>

        {/* Shoot Info */}
        <section className="card p-6">
          <div className="section-label">Shoot Info</div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div>
              <dt className="text-brand-muted">Agent</dt>
              <dd className="font-medium mt-0.5">{brief.agent_name}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-brand-muted">Property</dt>
              <dd className="font-medium mt-0.5">{brief.property_address}</dd>
            </div>
            <div>
              <dt className="text-brand-muted">Shoot Date</dt>
              <dd className="font-medium mt-0.5">{formatDate(brief.shoot_date)}</dd>
            </div>
          </dl>
        </section>

        {/* Access Info */}
        <section className="card p-6">
          <div className="section-label">Access Info</div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div className="col-span-2">
              <dt className="text-brand-muted">Agent on site?</dt>
              <dd className="font-medium mt-0.5">{brief.agent_on_site}</dd>
            </div>
            {brief.gate_code && (
              <div>
                <dt className="text-brand-muted">Gate Code</dt>
                <dd className="font-medium mt-0.5 font-mono">{brief.gate_code}</dd>
              </div>
            )}
            {brief.lockbox_code && (
              <div>
                <dt className="text-brand-muted">Lockbox Code</dt>
                <dd className="font-medium mt-0.5 font-mono">{brief.lockbox_code}</dd>
              </div>
            )}
            {brief.access_notes && (
              <div className="col-span-2">
                <dt className="text-brand-muted">Access Notes</dt>
                <dd className="font-medium mt-0.5">{brief.access_notes}</dd>
              </div>
            )}
          </dl>
        </section>

        {/* Video Sections */}
        {videoTypes.length > 0 && (
          <section className="space-y-6">
            <div className="section-label px-0">Video Sections</div>
            {videoSections.map((section) => {
              const detail = section.detail as Partial<VideoDetail>
              const tracks = detail.selectedTracks || []
              const photos = scriptPhotosFromDetail(detail)
              return (
                <div key={section.key} className="card overflow-hidden">
                  <div className="px-6 py-4 border-b border-brand-border bg-gray-50 flex items-center justify-between gap-3">
                    <h3 className="font-display text-lg font-medium">{section.label}</h3>
                    <CopyForNotion
                      agentName={brief.agent_name}
                      propertyAddress={brief.property_address}
                      shootDate={brief.shoot_date}
                      submittedAt={brief.submitted_at}
                      videoTypes={videoTypes}
                      videoQuantities={videoQuantities}
                      videoDetails={videoDetails}
                      driveLink={brief.drive_link}
                      assetNotes={brief.asset_notes}
                      videoType={section.type}
                      videoIndex={section.index ?? undefined}
                      variant="compact"
                    />
                  </div>
                  <div className="p-6 space-y-6">
                    <dl className="space-y-4 text-sm">
                      {detail.highlights && (
                        <div>
                          <dt className="text-brand-muted mb-1">Features to highlight</dt>
                          <dd className="font-medium whitespace-pre-wrap">{detail.highlights}</dd>
                        </div>
                      )}
                      {detail.avoid && (
                        <div>
                          <dt className="text-brand-muted mb-1">Avoid / downplay</dt>
                          <dd className="font-medium">{detail.avoid}</dd>
                        </div>
                      )}
                      {detail.referenceArtist && (
                        <div>
                          <dt className="text-brand-muted mb-1">Reference artist / song (client-typed)</dt>
                          <dd className="font-medium">{detail.referenceArtist}</dd>
                        </div>
                      )}
                      {detail.inspirationLinks && detail.inspirationLinks.length > 0 && (
                        <div>
                          <dt className="text-brand-muted mb-1">Inspiration links</dt>
                          <dd className="space-y-1">
                            {detail.inspirationLinks.map((link, i) => (
                              <a
                                key={i}
                                href={link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block text-brand-dark underline text-sm truncate hover:text-brand-muted"
                              >
                                {link}
                              </a>
                            ))}
                          </dd>
                        </div>
                      )}
                      {detail.inspirationThoughts && (
                        <div>
                          <dt className="text-brand-muted mb-1">What they love about examples</dt>
                          <dd className="font-medium whitespace-pre-wrap">
                            {detail.inspirationThoughts}
                          </dd>
                        </div>
                      )}
                      {(detail.script || photos.length > 0) && (
                        <div>
                          <dt className="text-brand-muted mb-1">Script / talking points</dt>
                          {detail.script ? (
                            <dd className="font-medium whitespace-pre-wrap bg-gray-50 rounded-lg p-3 text-sm">
                              {detail.script}
                            </dd>
                          ) : null}
                          {photos.length > 0 ? <ScriptPhotoGallery photos={photos} /> : null}
                        </div>
                      )}
                    </dl>

                    {/* Client's selected reference tracks */}
                    {tracks.length > 0 && (
                      <div className="pt-4 border-t border-brand-border">
                        <div className="text-sm font-medium mb-3">
                          Reference tracks <span className="text-brand-muted font-normal text-xs">— selected by client</span>
                        </div>
                        <TrackList tracks={tracks} />
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </section>
        )}

        {/* Files & Assets */}
        <section className="card p-6">
          <div className="section-label">Files & Assets</div>

          {filePaths.length > 0 ? (
            <div className="mb-4">
              <p className="text-sm font-medium mb-3">Uploaded Files</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {filePaths.map((filePath, i) => {
                  if (isImagePath(filePath)) {
                    return (
                      <a
                        key={i}
                        href={filePath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block rounded-lg overflow-hidden border border-brand-border hover:shadow-md transition-shadow"
                      >
                        {/* Use next/image for local images, fallback for external */}
                        {filePath.startsWith('/') ? (
                          <Image
                            src={filePath}
                            alt={`Upload ${i + 1}`}
                            width={300}
                            height={128}
                            className="w-full h-32 object-cover"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={filePath}
                            alt={`Upload ${i + 1}`}
                            className="w-full h-32 object-cover"
                          />
                        )}
                      </a>
                    )
                  }
                  const filename = filePath.split('/').pop() || filePath
                  return (
                    <a
                      key={i}
                      href={filePath}
                      download
                      className="flex items-center gap-2 bg-gray-50 rounded-lg p-3 text-sm hover:bg-gray-100 transition-colors border border-brand-border"
                    >
                      <span className="text-lg">&#128196;</span>
                      <span className="truncate text-xs">{filename}</span>
                    </a>
                  )
                })}
              </div>
            </div>
          ) : (
            <p className="text-sm text-brand-muted mb-4">No files uploaded.</p>
          )}

          {brief.drive_link && (
            <div className="mb-4">
              <p className="text-sm font-medium mb-2">Drive Link</p>
              <a
                href={brief.drive_link}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex items-center gap-2 text-sm"
              >
                Open in Drive &nearr;
              </a>
            </div>
          )}

          {brief.asset_notes && (
            <div>
              <p className="text-sm font-medium mb-1">Asset Notes</p>
              <p className="text-sm text-brand-muted whitespace-pre-wrap">{brief.asset_notes}</p>
            </div>
          )}

          {!filePaths.length && !brief.drive_link && !brief.asset_notes && (
            <p className="text-sm text-brand-muted">No assets provided.</p>
          )}
        </section>
      </div>
    </div>
  )
}
