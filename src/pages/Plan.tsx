import { useTinselCtx } from '../context'
import { joinNames, kind, orderGigs } from '../lib/names'
import { Weather } from '../components/Weather'
import { parsePlace } from '../lib/weather'

export function Plan() {
  const { snap, openGig } = useTinselCtx()
  const gigs = orderGigs(snap.blocks, snap.gigs)
  const blocks = [...snap.blocks].sort((a, b) => a.position - b.position)
  const done = gigs.filter((g) => g.takenBy).length
  const place = parsePlace(snap.settings.weather_place)
  return (
    <main className="page" aria-label="Plan">
      {place && <Weather place={place} />}
      <p className="sum">
        {done} of {gigs.length} locked in. Italic names are suggestions. Tap a gig to see its card, take it or suggest a swap.
      </p>
      {blocks.map((b) => {
        const mine = gigs.filter((g) => g.blockId === b.id)
        if (!mine.length) return null
        return (
          <section key={b.id} aria-label={b.name}>
            <h2 className="grp">{b.name}</h2>
            {mine.map((g, i) => {
              const ideas = snap.ideas.filter((x) => x.gigId === g.id).sort((x, y) => y.votes.length - x.votes.length)
              const top = ideas[0]
              const who = g.takenBy ? '✓ ' + g.takenBy : g.suggested.length ? joinNames(g.suggested) : 'Open'
              return (
                <button key={g.id} className="pr" onClick={() => openGig(g.id)}>
                  <div className="pt">{i === 0 ? b.startsAt || 'TBC' : ''}</div>
                  <div className="pm">
                    <span className="pk">{kind(g)}</span>
                    <b>
                      {g.emoji} {g.title}
                    </b>
                    {g.wasTitle && <small>was {g.wasTitle}</small>}
                    {g.recipe && <small>📖 Has a recipe</small>}
                    {top && (
                      <small>
                        💡 {top.emoji ? top.emoji + ' ' : ''}
                        {top.text}
                        {ideas.length > 1 ? ` and ${ideas.length - 1} more` : ''}
                      </small>
                    )}
                  </div>
                  <div className={'pw ' + (g.takenBy ? 'by' : g.suggested.length ? 'sg' : 'op')}>
                    {!g.takenBy && g.suggested.length > 0 && <span className="sr">Suggested: </span>}
                    {who}
                  </div>
                </button>
              )
            })}
          </section>
        )
      })}
    </main>
  )
}
