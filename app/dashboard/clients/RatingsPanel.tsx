import { formatRatingAverage, formatRatingDate } from '@/lib/portal/rating'

export interface StaffRating {
  id: number
  clientName: string
  stars: number
  note: string
  googleReviewClicked: boolean
  createdAt: string
}

export default function RatingsPanel({
  average,
  count,
  ratings,
}: {
  average: number | null
  count: number
  ratings: StaffRating[]
}) {
  const summary = count === 0 || average == null
    ? 'No ratings yet.'
    : `Average ${formatRatingAverage(average)} from ${count} ${count === 1 ? 'rating' : 'ratings'}.`

  return (
    <section className="space-y-3 mb-10">
      <h2 className="font-display text-2xl font-semibold">Ratings</h2>
      <p className="text-sm text-brand-muted">
        Private stars and notes from the client portal. Newest first. The portal does not email clients about these.
      </p>
      <p className="text-sm">{summary}</p>
      {ratings.length === 0 ? (
        <div className="card p-8 text-sm text-brand-muted">Nothing submitted yet.</div>
      ) : (
        <ul className="space-y-3">
          {ratings.map((rating) => (
            <li key={rating.id} className="card p-5 text-sm space-y-1">
              <p className="font-medium">{rating.clientName}</p>
              <p>
                {rating.stars}/5
                <span className="text-brand-muted"> · {formatRatingDate(rating.createdAt)}</span>
              </p>
              <p className="whitespace-pre-wrap">{rating.note ? rating.note : 'No note'}</p>
              <p className="text-brand-muted">
                {rating.googleReviewClicked ? 'Opened the Google review link' : 'Google review link not opened'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
