import { useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { cleanName, joinNames, orderGigs, splitNames } from '../lib/names'
import { isSpotifyLink, playlistId } from '../lib/spotify'
import type { Block, SwapMode } from '../types'

export function Host(props: { unlock: (pin: string) => Promise<boolean>; lock: () => void }) {
  const { hostPin, mode } = useTinselCtx()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)

  if (!hostPin)
    return (
      <main className="page" aria-label="Host">
        <h2 className="pt2">Host tools</h2>
        <p className="sum">For Oonst. Unlock with the host PIN to edit gigs, times and owners, and to swap ideas in.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setBad(!(await props.unlock(pin)))
            setBusy(false)
          }}
        >
          <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Host PIN" aria-label="Host PIN" autoComplete="current-password" aria-invalid={bad} aria-describedby="pin-msg" />
          <p id="pin-msg" className="note" role="alert">
            {bad ? 'That PIN didn’t work. After lots of wrong tries it pauses for 10 minutes.' : mode === 'demo' ? 'Demo mode PIN: tinsel' : ''}
          </p>
          <button className="go green" type="submit" disabled={busy || !pin}>
            {busy ? 'Checking…' : 'Unlock'}
          </button>
        </form>
      </main>
    )

  return <HostTools lock={props.lock} />
}

function HostTools({ lock }: { lock: () => void }) {
  const { snap, api, hostPin, write, say, openEditor } = useTinselCtx()
  const blocks = [...snap.blocks].sort((a, b) => a.position - b.position)
  const gigs = orderGigs(snap.blocks, snap.gigs)
  const [crew, setCrew] = useState(joinNames(snap.crew))

  const swapMode = (snap.settings.swap_mode ?? 'host') as SwapMode

  async function run(fn: () => Promise<boolean>, done: string) {
    try {
      say((await write(fn)) ? done : 'Host PIN no longer works. Unlock again.')
    } catch (e) {
      say(oops(e))
    }
  }

  return (
    <main className="page" aria-label="Host">
      <h2 className="pt2">Host tools</h2>
      <p className="sum">
        Everyone sees changes straight away. Guests can take gigs, tick lists and suggest swaps, but only you can change these.{' '}
        <button className="mini" onClick={lock}>
          Lock
        </button>
      </p>

      <h3 className="grp">Times</h3>
      {blocks.map((b) => (
        <BlockRow key={b.id + b.name + b.startsAt} block={b} onSave={(nb) => run(() => api.hostSaveBlock(hostPin, nb), `${nb.name} saved.`)} />
      ))}

      <h3 className="grp">Crew</h3>
      <form
        className="addrow"
        style={{ marginTop: 0 }}
        onSubmit={(e) => {
          e.preventDefault()
          run(() => api.hostSetCrew(hostPin, splitNames(crew).map(cleanName)), 'Crew saved.')
        }}
      >
        <input value={crew} onChange={(e) => setCrew(e.target.value)} aria-label="Crew names, separated by slashes or commas" />
        <button className="mini" type="submit">
          Save
        </button>
      </form>
      <p className="note">Separate names with commas or slashes. These show on the welcome screen and the Food list.</p>

      <h3 className="grp" id="swap-h">Swaps</h3>
      <div className="chips wrap" role="radiogroup" aria-labelledby="swap-h">
        {SWAP_MODES.map(([m, label]) => (
          <button key={m} role="radio" aria-checked={swapMode === m} className={swapMode === m ? 'on' : ''} onClick={() => swapMode !== m && run(() => api.hostSetSetting(hostPin, 'swap_mode', m === 'host' ? '' : m), 'Swaps saved.')}>
            {label}
          </button>
        ))}
      </div>
      <p className="note">{SWAP_NOTES[swapMode]}</p>

      <h3 className="grp">Spotify playlist</h3>
      <PlaylistField saved={snap.settings.spotify_playlist ?? ''} onSave={(v, done) => run(() => api.hostSetSetting(hostPin, 'spotify_playlist', v), done)} say={say} />

      {blocks.map((b) => (
        <section key={b.id} aria-label={'Gigs at ' + b.name}>
          <h3 className="grp">{b.name}</h3>
          {gigs
            .filter((g) => g.blockId === b.id)
            .map((g) => (
              <button key={g.id} className="row" onClick={() => openEditor(g.id)}>
                <span aria-hidden="true">{g.emoji}</span>
                <span className="ad">
                  <b>{g.title}</b>
                  <small>{g.takenBy ? '✓ ' + g.takenBy : g.suggested.length ? 'Suggested: ' + joinNames(g.suggested) : 'Open'}</small>
                </span>
                <small>Edit</small>
              </button>
            ))}
          <button className="mini" onClick={() => openEditor(null, b.id)}>
            + Add a gig to {b.name}
          </button>
        </section>
      ))}
    </main>
  )
}

function BlockRow({ block, onSave }: { block: Block; onSave: (b: Block) => void }) {
  const [name, setName] = useState(block.name)
  const [time, setTime] = useState(block.startsAt ?? '')
  const dirty = name !== block.name || time !== (block.startsAt ?? '')
  return (
    <form
      className="blk"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onSave({ ...block, name: name.trim(), startsAt: time.trim() || null })
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Block name" />
      <input value={time} onChange={(e) => setTime(e.target.value)} maxLength={20} placeholder="TBC" aria-label={`${block.name} start time`} />
      <button className={'mini' + (dirty ? ' on' : '')} type="submit" disabled={!dirty}>
        Save
      </button>
    </form>
  )
}

function PlaylistField({ saved, onSave, say }: { saved: string; onSave: (v: string, done: string) => void; say: (m: string) => void }) {
  const [link, setLink] = useState(saved)
  const dirty = link.trim() !== saved
  return (
    <>
      <form
        className="addrow"
        style={{ marginTop: 0 }}
        onSubmit={(e) => {
          e.preventDefault()
          const v = link.trim()
          if (v && !isSpotifyLink(v)) return say('That doesn’t look like a Spotify link.')
          onSave(v, v ? 'Playlist saved.' : 'Playlist removed.')
        }}
      >
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://open.spotify.com/playlist/…" aria-label="Spotify playlist invite link" inputMode="url" maxLength={300} />
        <button className={'mini' + (dirty ? ' on' : '')} type="submit" disabled={!dirty}>
          Save
        </button>
      </form>
      <p className="note">
        {saved
          ? playlistId(saved)
            ? '✓ Playlist found. Everyone can play it on the Playlist tab.'
            : '✓ Saved. The add button works, but to show the player too, paste the full open.spotify.com link.'
          : 'Nothing saved yet.'}{' '}
        In Spotify, open the playlist, tap the add-person icon (Invite collaborators) and copy the link. If people say it stops working, make a fresh invite link and save it here. Clear the box and save to remove it.
      </p>
    </>
  )
}

const SWAP_MODES: [SwapMode, string][] = [
  ['host', 'Only me'],
  ['owners', 'Me and the gig’s owner'],
  ['everyone', 'Everyone'],
]
const SWAP_NOTES: Record<SwapMode, string> = {
  host: 'Guests suggest swaps and vote. Only you swap them in.',
  owners: 'Whoever has taken a gig can swap it straight away. Everyone else suggests and votes.',
  everyone: 'Anyone can swap a gig straight away, with its recipe. They can still suggest an idea instead.',
}
