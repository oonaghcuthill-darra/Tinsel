import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TinselContext, type Ctx } from './context'
import { CrewSheet } from './components/CrewSheet'
import { GigEditor } from './components/GigEditor'
import { NameDialog } from './components/NameDialog'
import { Nav } from './components/Nav'
import { SwapSheet } from './components/SwapSheet'
import { localKey } from './lib/event'
import { useLocal } from './lib/local'
import { orderGigs } from './lib/names'
import { navigate, useRoute } from './lib/router'
import { sleepsToGo } from './lib/sleeps'
import { Gigs, firstGigFor } from './pages/Gigs'
import { Host } from './pages/Host'
import { Person } from './pages/Person'
import { Plan } from './pages/Plan'
import { Playlist } from './pages/Playlist'
import { api } from './store'
import { useTinsel } from './store/useTinsel'

export function App() {
  const { snap, error, lost, refresh, write, mode } = useTinsel()
  const route = useRoute()
  const [me, setMe] = useLocal(localKey('name'))
  const [seen, setSeen] = useLocal(localKey('seen'))
  const [hostPin, setHostPin] = useLocal(localKey('host'))
  const [idx, setIdx] = useState(0)
  const [jump, setJump] = useState(0)
  const [crewOpen, setCrewOpen] = useState(false)
  const [naming, setNaming] = useState(false)
  const [swapFor, setSwapFor] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ gigId: string | null; blockId?: string } | null>(null)
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number | undefined>(undefined)

  const say = useCallback((m: string) => {
    setToast(m)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3500)
  }, [])

  const goTo = useCallback((i: number) => {
    setIdx(i)
    setJump((n) => n + 1)
  }, [])

  // On the first load, open on the first open gig suggested for this person.
  const landed = useRef(false)
  useEffect(() => {
    if (!snap || landed.current || !seen) return
    landed.current = true
    goTo(firstGigFor(me, orderGigs(snap.blocks, snap.gigs)))
  }, [snap, seen, me, goTo])

  // Secret host link: /?host=PIN unlocks this device, then the PIN leaves the address bar.
  // A stored PIN is checked once per visit, in case it has been changed.
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    const fromLink = q.get('host')
    if (fromLink !== null) {
      q.delete('host')
      history.replaceState(null, '', location.pathname + (q.size ? '?' + q : ''))
    }
    const pin = fromLink || hostPin
    if (!pin) return
    api
      .hostCheck(pin)
      .then((ok) => {
        setHostPin(ok ? pin : '')
        if (fromLink) say(ok ? 'Unlocked as host. 🎄' : 'That host link didn’t work.')
      })
      .catch(() => fromLink && say('Couldn’t check the host link. Try again.'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const unlock = async (pin: string) => {
    try {
      const ok = await api.hostCheck(pin)
      if (ok) {
        setHostPin(pin)
        say('Unlocked as host. 🎄')
      }
      return ok
    } catch (e) {
      say('Couldn’t check the PIN. Try again.')
      return false
    }
  }

  const ctx = useMemo<Ctx | null>(
    () =>
      snap && {
        snap,
        api,
        me,
        actor: me || 'Guest',
        hostPin,
        write,
        say,
        mode,
        openSwap: setSwapFor,
        openGig: (gigId) => {
          const i = orderGigs(snap.blocks, snap.gigs).findIndex((g) => g.id === gigId)
          if (i < 0) return
          navigate('gigs')
          goTo(i)
        },
        openEditor: (gigId, blockId) => setEditing({ gigId, blockId }),
      },
    [snap, me, hostPin, write, say, mode, goTo],
  )

  const total = snap?.gigs.length ?? 0
  const taken = snap ? snap.gigs.filter((g) => g.takenBy).length : 0
  const open = total - taken
  const sleeps = sleepsToGo(new Date())

  // On the Gigs page the header scrolls away with the cards, so it goes inside the page there.
  const header = (
      <header>
        <div className="hd">
          <h1>
            <span className="tn">
              Tin<span>sel</span>
            </span>
            <small>Pick a Chrissy gig, slide to lock it in.</small>
          </h1>
          {sleeps && <span className="sleeps">{sleeps}</span>}
        </div>
        <button className="prog" aria-haspopup="dialog" onClick={() => setCrewOpen(true)} disabled={!snap}>
          <span className="prog-top">
            <b>Christmas gigs</b>
            <b>
              {snap ? `${taken}/${total}` : '…'}
              <span className="sr-only"> taken</span>
            </b>
          </span>
          <span className="bar" aria-hidden="true">
            <i style={{ width: total ? `${(taken / total) * 100}%` : 0 }} />
          </span>
          <small>{!snap ? 'Loading the plan' : open === 0 ? 'Every gig has someone 🎉' : open === 1 ? '1 gig still needs someone' : `${open} gigs still need someone`}</small>
        </button>
      </header>
  )

  return (
    <div id="app">
      <div className="garland" aria-hidden="true" />
      {!(ctx && route === 'gigs') && header}

      {!ctx ? (
        <div className="empty" role={error ? 'alert' : 'status'}>
          <div className="emo" aria-hidden="true">
            {error ? '🧊' : '🎄'}
          </div>
          {lost ? (
            <>
              We couldn’t find that Christmas.
              <br />
              Check the link with your host.
            </>
          ) : error ? (
            <>
              Couldn’t load the plan.
              <br />
              <button className="mini" onClick={refresh} style={{ marginTop: 12 }}>
                Try again
              </button>
            </>
          ) : (
            'Loading the plan…'
          )}
        </div>
      ) : (
        <TinselContext.Provider value={ctx}>
          {route === 'gigs' && <Gigs idx={idx} setIdx={setIdx} jump={jump} hint={!!seen && !naming} header={header} />}
          {route === 'plan' && <Plan />}
          {route === 'person' && <Person />}
          {route === 'playlist' && <Playlist />}
          {route === 'host' && <Host unlock={unlock} lock={() => (setHostPin(''), say('Locked.'))} />}

          {crewOpen && (
            <CrewSheet
              onClose={() => setCrewOpen(false)}
              onPick={(i) => {
                setCrewOpen(false)
                navigate('gigs')
                goTo(i)
              }}
              onRename={() => {
                setCrewOpen(false)
                setNaming(true)
              }}
            />
          )}
          {swapFor && <SwapSheet gigId={swapFor} onClose={() => setSwapFor(null)} />}
          {editing && hostPin && <GigEditor gigId={editing.gigId} blockId={editing.blockId} onClose={() => setEditing(null)} />}
          {(!seen || naming) && (
            <NameDialog
              crew={ctx.snap.crew}
              current={me}
              onClose={seen ? () => setNaming(false) : undefined}
              onDone={(n) => {
                setMe(n)
                setSeen('1')
                setNaming(false)
                if (!naming) navigate('gigs')
                landed.current = true
                goTo(firstGigFor(n, orderGigs(ctx.snap.blocks, ctx.snap.gigs)))
              }}
            />
          )}
        </TinselContext.Provider>
      )}

      {ctx && <Nav route={route} host={!!hostPin} />}
      <div className="toast-live" aria-live="polite">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  )
}
