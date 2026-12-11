import Countdown from './Countdown'
import RatingPrompt from './RatingPrompt'
import SignOutButton from './SignOutButton'
import VideoProgress from './VideoProgress'
import WrappedPrompt from './wrapped/WrappedPrompt'
import type { PortalBriefCard } from '@/lib/brief-service'
import type { VideoProgressItem } from '@/lib/portal/video-progress'
import { shootsPerMonthLabel, type PortalAppointmentView, type PortalView } from '@/lib/portal/view'

function ShootBriefLinks({ appointment }: { appointment: PortalAppointmentView }) {
  if (appointment.needsBrief) {
    return (
      <a className="portal-btn portal-btn-link" href={appointment.briefHref}>
        Fill out brief
      </a>
    )
  }
  if (!appointment.existingBrief) return null
  return (
    <div className="portal-shoot-actions">
      <a className="portal-btn portal-btn-link" href={`/portal/briefs/${appointment.existingBrief.id}`}>
        View brief
      </a>
      {appointment.existingBrief.editable ? (
        <a className="portal-text-link" href={`/portal/briefs/${appointment.existingBrief.id}/edit`}>
          Edit brief
        </a>
      ) : (
        <p className="portal-muted portal-shoot-locked">Locked</p>
      )}
    </div>
  )
}

export default function PortalHome({
  view,
  briefs,
  videos,
  askForRating,
  wrapped,
}: {
  view: PortalView
  briefs: PortalBriefCard[]
  videos: VideoProgressItem[] | null
  askForRating: boolean
  wrapped?: { year: number; href: string; clientId: number } | null
}) {
  const firstName = view.name.split(/\s+/)[0] || view.name

  return (
    <main className="portal-shell">
      <RatingPrompt initiallyOpen={askForRating} />
      {wrapped && (
        <WrappedPrompt
          year={wrapped.year}
          href={wrapped.href}
          clientId={wrapped.clientId}
          firstName={firstName}
        />
      )}
      <header className="portal-top">
        <p className="portal-wordmark">Prima Visual</p>
        <SignOutButton />
      </header>

      <div className="portal-layout">
        <section className="portal-column">
          <p className="portal-kicker">Client portal</p>
          <h1>{firstName}</h1>
          {view.company && <p className="portal-company">{view.company}</p>}

          {view.briefNeeded && (
            <a className="portal-banner" href={view.briefNeeded.briefHref}>
              <span className="portal-kicker">Before the shoot</span>
              <strong>Fill out your creative brief</strong>
              <span>The crew needs it at least 24 hours ahead.</span>
            </a>
          )}

          {view.showPlan && (
            <>
              <div className="portal-stats">
                <article>
                  <p className="portal-kicker">Plan</p>
                  <p className="portal-stat">{view.planSize}</p>
                  <p className="portal-stat-label">{shootsPerMonthLabel(view.planSize)}</p>
                </article>
                <article>
                  <p className="portal-kicker">This cycle</p>
                  <p className="portal-stat">{view.remaining}</p>
                  <p className="portal-stat-label">
                    {view.remaining === 1 ? 'shoot left' : 'shoots left'}
                    {view.used > 0 ? ` · ${view.used} booked` : ''}
                  </p>
                </article>
              </div>
              <p className="portal-renewal">
                Next renewal <strong>{view.renewalLabel}</strong>
                <span> Cycle opened {view.cycleStartLabel}. Unused shoots don&apos;t roll over.</span>
              </p>
            </>
          )}

          <section className="portal-block" aria-labelledby="next-shoot-heading">
            <h2 id="next-shoot-heading">Next shoot</h2>
            {view.nextShoot ? (
              <>
                <p className="portal-shoot-type">{view.nextShoot.type}</p>
                {view.nextShoot.location && <p className="portal-shoot-where">{view.nextShoot.location}</p>}
                <p className="portal-shoot-when">{view.nextShoot.label}</p>
                <Countdown targetIso={view.nextShoot.startAt} />
                <ShootBriefLinks appointment={view.nextShoot} />
              </>
            ) : (
              <div className="portal-empty">
                <p>Nothing on the calendar.</p>
                <p>When your next shoot is booked, the countdown shows up here.</p>
              </div>
            )}
          </section>

          {videos && <VideoProgress videos={videos} />}

          <section id="videos" tabIndex={-1} className="portal-block portal-films" aria-labelledby="videos-heading">
            {view.frameioUrl ? (
              <a
                id="videos-heading"
                className="portal-film portal-film-solo"
                href={view.frameioUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="portal-film-play" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5.5v13l11-6.5-11-6.5z" />
                  </svg>
                </span>
                <span className="portal-film-copy">
                  <span className="portal-film-label">View your Videos</span>
                </span>
                <span className="portal-film-watch">Watch</span>
              </a>
            ) : (
              <div className="portal-film portal-film-soon">
                <span className="portal-film-copy">
                  <span className="portal-film-kicker" id="videos-heading">Your videos</span>
                  <span className="portal-film-label">Videos coming soon</span>
                </span>
              </div>
            )}
          </section>

          <section className="portal-block" aria-labelledby="briefs-heading">
            <p className="portal-kicker">On file</p>
            <h2 id="briefs-heading">Your briefs</h2>
            {briefs.length === 0 ? (
              <div className="portal-empty">
                <p>No briefs from the last two months.</p>
                <p>When you send a new one, it will show up here.</p>
                <a className="portal-text-link" href={view.briefHref}>Fill out your brief</a>
              </div>
            ) : (
              <ul className="portal-brief-list">
                {briefs.map((brief) => (
                  <li key={brief.id} className="portal-brief-card">
                    <p className="portal-film-label">{brief.property}</p>
                    <p>Shoot {brief.shootLabel}</p>
                    <p className="portal-muted">Submitted {brief.submittedLabel}</p>
                    <div className="portal-brief-actions">
                      <a href={`/portal/briefs/${brief.id}`}>View</a>
                      {brief.editable ? (
                        <a className="portal-brief-edit" href={`/portal/briefs/${brief.id}/edit`}>Edit brief</a>
                      ) : (
                        <span>Locked</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {view.upcoming.length > 0 && (
            <section className="portal-block" aria-labelledby="upcoming-heading">
              <h2 id="upcoming-heading">Upcoming</h2>
              <ul className="portal-list">
                {view.upcoming.map((appointment) => (
                  <li key={appointment.id}>
                    <div>
                      <p className="portal-shoot-type">{appointment.type}</p>
                      {appointment.location && <p className="portal-shoot-where">{appointment.location}</p>}
                      <p>{appointment.label}</p>
                      {view.showPlan && !appointment.countsTowardPlan && (
                        <p className="portal-muted">Doesn&apos;t count toward the monthly shoots.</p>
                      )}
                    </div>
                    <ShootBriefLinks appointment={appointment} />
                  </li>
                ))}
              </ul>
            </section>
          )}

        </section>

        <section className="portal-column" aria-labelledby="book-heading">
          <div className="portal-block portal-book">
            <h2 id="book-heading">Book a shoot</h2>
            {view.bookingUrl ? (
              <>
                <p className="portal-lede">
                  Your name and email are already filled in. Pick a time, then send the brief so production has it before the crew arrives.
                </p>
                <iframe
                  className="portal-frame"
                  src={view.bookingUrl}
                  title="Book a Prima Visual shoot"
                />
                <div className="portal-actions">
                  <a className="portal-text-link" href={view.bookingUrl} target="_blank" rel="noopener noreferrer">
                    Open the scheduler in a new tab
                  </a>
                  <a className="portal-btn" href={view.briefHref}>
                    Fill out your brief
                  </a>
                </div>
                <p className="portal-muted">
                  Booking and the brief are separate. After you choose a time, use the button above — it carries your name, email, and the next shoot date and property address when those are already on the calendar.
                </p>
              </>
            ) : (
              <>
                <div className="portal-empty">
                  <p>Contact us to schedule</p>
                  <p>Your private booking link isn&apos;t on file yet. Email clients@primavisual.io and we&apos;ll set it up.</p>
                </div>
                <a className="portal-btn portal-btn-link" href={view.briefHref}>
                  Fill out your brief
                </a>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
