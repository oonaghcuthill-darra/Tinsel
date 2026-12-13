import { useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { cleanName, joinNames, orderGigs, splitNames } from '../lib/names'
import { isSpotifyLink, playlistId } from '../lib/spotify'
import { parsePlace, placeSetting, searchPlaces, type Place } from '../lib/weather'
import type { Block, SwapMode } from '../types'

export function Host(props: { unlock: (pin: string) => Promise<boolean>; lock: () => void }) {
  const { snap, hostPin, mode } = useTinselCtx()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)

  if (!hostPin)
    return (
      <main className="page" aria-label="Host">
        <h2 className="pt2">Host tools</h2>
        <p className="sum">For {snap.event.hostName || 'the host'}. Unlock with the host PIN to edit gigs, times and owners, and to swap ideas in.</p>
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

      <h3 className="grp">Your name</h3>
      <HostNameField key={snap.event.hostName ?? ""} saved={snap.event.hostName ?? ''} onSave={(v) => run(() => api.hostSetHostName(hostPin, v), v ? 'Name saved.' : 'Name cleared.')} />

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

      <h3 className="grp">Weather</h3>
      <PlaceField
        saved={parsePlace(snap.settings.weather_place)}
        onSave={(p) => run(() => api.hostSetSetting(hostPin, 'weather_place', p ? placeSetting(p) : ''), p ? `Forecast set to ${p.name}.` : 'Forecast removed.')}
        say={say}
      />

      <h3 className="grp" id="santa-h">Secret Santa</h3>
      <SantaField key={snap.settings.secret_santa ?? ""} saved={snap.settings.secret_santa ?? ''} onSave={(v, done) => run(() => api.hostSetSetting(hostPin, 'secret_santa', v), done)} />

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

function HostNameField({ saved, onSave }: { saved: string; onSave: (v: string) => void }) {
  const [name, setName] = useState(saved)
  const dirty = name.trim() !== saved
  return (
    <>
      <form
        className="addrow"
        style={{ marginTop: 0 }}
        onSubmit={(e) => {
          e.preventDefault()
          onSave(name.trim())
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="Your name" aria-label="Your name, as guests see it" autoComplete="given-name" />
        <button className={'mini' + (dirty ? ' on' : '')} type="submit" disabled={!dirty}>
          Save
        </button>
      </form>
      <p className="note">Guests see this where it says who picks the swaps and adds the playlist. Leave it blank to say “the host”.</p>
    </>
  )
}

function PlaceField({ saved, onSave, say }: { saved: Place | null; onSave: (p: Place | null) => void; say: (m: string) => void }) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [hits, setHits] = useState<(Place & { area: string })[] | null>(null)
  return (
    <>
      <p className="note" style={{ marginTop: 0 }}>
        {saved ? `The Plan shows the Christmas Day forecast for ${saved.name}.` : 'No town yet, so the Plan has no forecast.'}{' '}
        {saved && (
          <button className="mini" onClick={() => onSave(null)}>
            Remove
          </button>
        )}
      </p>
      <form
        className="addrow"
        onSubmit={async (e) => {
          e.preventDefault()
          if (q.trim().length < 2) return
          setBusy(true)
          try {
            setHits(await searchPlaces(q))
          } catch (err) {
            say(oops(err))
          }
          setBusy(false)
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={60} placeholder="Town or suburb" aria-label="Town for the forecast" />
        <button className="mini" type="submit" disabled={busy || q.trim().length < 2}>
          {busy ? 'Finding…' : 'Find'}
        </button>
      </form>
      {hits && (
        <div role="group" aria-label="Pick the town" style={{ marginTop: 10 }}>
          {!hits.length && <p className="note">No towns found by that name. Check the spelling.</p>}
          {hits.map((h, i) => (
            <button
              key={i}
              className="row"
              onClick={() => {
                onSave(h)
                setHits(null)
                setQ('')
              }}
            >
              <span aria-hidden="true">📍</span>
              <span className="ad">
                <b>{h.name}</b>
                <small>{h.area}</small>
              </span>
              <small>Pick</small>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function SantaField({ saved, onSave }: { saved: string; onSave: (v: string, done: string) => void }) {
  const [budget, setBudget] = useState(saved)
  const on = !!saved
  const dirty = budget.trim() !== saved
  return (
    <>
      <div className="chips wrap" role="radiogroup" aria-labelledby="santa-h">
        {[true, false].map((v) => (
          <button key={String(v)} role="radio" aria-checked={on === v} className={on === v ? 'on' : ''} onClick={() => on !== v && onSave(v ? budget.trim() || 'TBC' : '', v ? 'Secret Santa reminder on.' : 'Secret Santa reminder off.')}>
            {v ? 'On' : 'Off'}
          </button>
        ))}
      </div>
      {on && (
        <form
          className="addrow"
          onSubmit={(e) => {
            e.preventDefault()
            onSave(budget.trim() || 'TBC', 'Budget saved.')
          }}
        >
          <input value={budget} onChange={(e) => setBudget(e.target.value)} maxLength={30} placeholder="TBC" aria-label="Secret Santa budget" />
          <button className={'mini' + (dirty ? ' on' : '')} type="submit" disabled={!dirty}>
            Save
          </button>
        </form>
      )}
      <p className="note">{on ? 'Everyone sees a reminder and the budget on their own page.' : 'No Secret Santa reminder.'}</p>
    </>
  )
}
