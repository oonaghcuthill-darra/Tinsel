import { useTinselCtx } from '../context'
import { isMe, joinNames, orderGigs } from '../lib/names'
import { Sheet } from './Sheet'

export function CrewSheet(props: { onClose: () => void; onPick: (index: number) => void; onRename: () => void }) {
  const { snap, me, mode, hostPin } = useTinselCtx()
  const gigs = orderGigs(snap.blocks, snap.gigs)
  const done = gigs.filter((g) => g.takenBy).length
  let last = ''
  return (
    <Sheet label="The crew" onClose={props.onClose}>
      <h2>The crew</h2>
      <p>
        {done} of {gigs.length} gigs are sorted.
      </p>
      <div className="row">
        <div className="ad">
          <b>{me ? `You’re ${me}` : 'You haven’t said who you are'}</b>
          {hostPin && <small>Unlocked as host on this device</small>}
        </div>
        <button className="mini" onClick={props.onRename}>
          {me ? 'Change name' : 'Add name'}
        </button>
      </div>
      {gigs.map((g, i) => {
        const b = snap.blocks.find((x) => x.id === g.blockId)
        const head = g.blockId !== last ? ((last = g.blockId), <h3 className="grp">{b ? `${b.startsAt || 'Time TBC'} · ${b.name}` : 'Time TBC'}</h3>) : null
        return (
          <div key={g.id}>
            {head}
            <button className="row" onClick={() => props.onPick(i)}>
              <span aria-hidden="true">{g.emoji}</span>
              <b>{g.title}</b>
              <small>{g.takenBy ? (isMe(me, g.takenBy) ? 'You' : g.takenBy) : g.suggested.length ? 'Suggested: ' + joinNames(g.suggested) : 'Up for grabs'}</small>
            </button>
          </div>
        )
      })}
      {mode === 'demo' && <p className="note">Demo mode: changes stay on this device until Supabase is connected.</p>}
      <button className="x" onClick={props.onClose}>
        Close
      </button>
    </Sheet>
  )
}
