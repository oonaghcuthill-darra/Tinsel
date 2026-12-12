import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { burst } from '../components/confetti'
import { Slider } from '../components/Slider'
import { isMe, joinNames, lc, orderGigs, suggestedForMe } from '../lib/names'
import { reducedMotion } from '../lib/local'
import { RecipeView } from '../components/Recipe'
import type { Gig } from '../types'

export function Gigs(props: { idx: number; setIdx: (i: number) => void; jump: number }) {
  const { snap, me } = useTinselCtx()
  const gigs = orderGigs(snap.blocks, snap.gigs)
  const blocks = [...snap.blocks].sort((a, b) => a.position - b.position)
  const deck = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLElement>(null)
  const idx = Math.min(props.idx, Math.max(0, gigs.length - 1))
  const gig = gigs[idx]
  const firstJump = useRef(true)

  // Land on the current card without animating when the page opens or resizes.
  const idxRef = useRef(idx)
  idxRef.current = idx
  useLayoutEffect(() => {
    const d = deck.current
    if (!d) return
    let width = 0
    const snapTo = () => {
      if (d.clientWidth === width) return
      width = d.clientWidth
      d.scrollTo({ left: idxRef.current * width, behavior: 'instant' as ScrollBehavior })
    }
    snapTo()
    const ro = new ResizeObserver(snapTo)
    ro.observe(d)
    return () => ro.disconnect()
  }, [gigs.length])

  // A tab, the crew sheet or sign-in asked to go to a card.
  useEffect(() => {
    if (firstJump.current) return void (firstJump.current = false)
    if (deck.current) slideTo(deck.current, idx)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.jump])

  // Keep the active time tab in view.
  const activeBlock = gig?.blockId
  useEffect(() => {
    const t = tabs.current?.querySelector<HTMLElement>('.on')
    const strip = tabs.current
    if (t && strip) strip.scrollTo({ left: t.offsetLeft - strip.clientWidth / 2 + t.offsetWidth / 2, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [activeBlock])

  const onScroll = () => {
    const d = deck.current
    if (!d) return
    const i = Math.round(d.scrollLeft / d.clientWidth)
    if (i !== idx && i >= 0 && i < gigs.length) props.setIdx(i)
  }

  const go = (i: number) => {
    props.setIdx(i)
    if (deck.current) slideTo(deck.current, i)
  }

  // Arrow keys move between cards when the carousel has focus.
  const onKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'ArrowRight' && idx < gigs.length - 1) (e.preventDefault(), go(idx + 1))
    if (e.key === 'ArrowLeft' && idx > 0) (e.preventDefault(), go(idx - 1))
  }

  if (!gigs.length)
    return (
      <main className="gigs" aria-label="Gigs">
        <div className="empty">
          <div className="emo">🎁</div>No gigs yet. The host can add some.
        </div>
      </main>
    )

  return (
    <main className="gigs" aria-label="Gigs">
      <nav id="tabs" aria-label="Run sheet" ref={tabs}>
        {blocks.map((b) => {
          const first = gigs.findIndex((g) => g.blockId === b.id)
          if (first < 0) return null
          return (
            <button key={b.id} className={b.id === activeBlock ? 'on' : ''} aria-current={b.id === activeBlock ? 'true' : undefined} onClick={() => go(first)}>
              <b>{b.name}</b>
              <small>{b.startsAt || 'Time TBC'}</small>
            </button>
          )
        })}
      </nav>
      <div id="deck" ref={deck} onScroll={onScroll} onKeyDown={onKey} tabIndex={0} aria-label="Christmas Day gigs. Use the arrow keys to move between gigs." aria-roledescription="carousel">
        {gigs.map((g, i) => (
          <section className="slide" key={g.id} aria-roledescription="slide" aria-label={`${i + 1} of ${gigs.length}`} aria-hidden={i !== idx} inert={i !== idx}>
            <GigCard gig={g} me={me} active={i === idx} />
          </section>
        ))}
      </div>
      <div id="dots" aria-live="polite">
        {idx + 1} of {gigs.length}
      </div>
      <div id="dock">{gig && <Dock key={gig.id + ':' + (gig.takenBy ?? '')} gig={gig} />}</div>
    </main>
  )
}

function GigCard({ gig: g, me, active }: { gig: Gig; me: string; active: boolean }) {
  const { snap, openSwap, hostPin, openEditor } = useTinselCtx()
  const b = snap.blocks.find((x) => x.id === g.blockId)
  const mine = suggestedForMe(me, g)
  const ideas = snap.ideas.filter((x) => x.gigId === g.id).length
  const r = g.recipe
  // The back of the card holds the recipe. Swiping away turns it face up again.
  const [flipped, setFlipped] = useState(false)
  const toBack = useRef<HTMLButtonElement>(null)
  const toFront = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!active) setFlipped(false)
  }, [active])
  const flip = (on: boolean) => {
    setFlipped(on)
    requestAnimationFrame(() => (on ? toFront : toBack).current?.focus({ preventScroll: true }))
  }
  const front = (
    <article className={'card' + (g.takenBy ? ' taken' : '')} inert={flipped}>
      <span className="when">{b ? (b.startsAt ? `${b.startsAt} · ${b.name}` : `${b.name} · time TBC`) : 'Time TBC'}</span>
      <span className="sec">{g.group}</span>
      <div className="emo" aria-hidden="true">
        {g.emoji}
      </div>
      <h2>{g.title}</h2>
      {g.detail && <p className="line">{g.detail}</p>}
      <div className="chiprow">
        <span className={'chip' + (mine ? ' you' : '')}>{mine ? 'Picked for you' : g.suggested.length ? 'Suggested: ' + joinNames(g.suggested) : 'Up for grabs'}</span>
        {r && (
          <button className="recipe-btn" ref={toBack} onClick={() => flip(true)} aria-label={`See the recipe for ${g.title}`}>
            📖 Recipe
          </button>
        )}
      </div>
      {g.takenBy && <div className="stamp">{isMe(me, g.takenBy) ? 'You’re on it' : 'Locked in: ' + g.takenBy}</div>}
      <button className="swap" onClick={() => openSwap(g.id)}>
        {ideas ? `💡 ${ideas} swap idea${ideas > 1 ? 's' : ''}` : '💡 Suggest a swap'}
      </button>
      {hostPin && (
        <div className="card-host">
          <button className="mini" onClick={() => openEditor(g.id)}>
            ✏️ Edit gig
          </button>
        </div>
      )}
    </article>
  )
  if (!r) return front
  return (
    <div className={'flipper' + (flipped ? ' on' : '')}>
      {front}
      <article className="card back" inert={!flipped} aria-label={'Recipe for ' + g.title}>
        <div className="back-in">
          <button className="mini" ref={toFront} onClick={() => flip(false)}>
            ↩ Back to the gig
          </button>
          <h2>{r.title || g.title}</h2>
          <RecipeView r={r} />
        </div>
      </article>
    </div>
  )
}

function Dock({ gig }: { gig: Gig }) {
  const { api, me, actor, hostPin, write, say } = useTinselCtx()
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)

  if (gig.takenBy) {
    const yours = isMe(me, gig.takenBy) || (!me && lc(gig.takenBy, actor))
    const release = async () => {
      try {
        const ok = yours
          ? await write(() => api.unclaim(gig.id, gig.takenBy!), (s) => (s.gigs.forEach((g) => g.id === gig.id && (g.takenBy = null)), s))
          : await write(() => api.hostSetTaker(hostPin, gig.id, null))
        if (!ok) say(yours ? 'Couldn’t undo that one.' : 'Host PIN no longer works. Unlock again on the Host page.')
      } catch (e) {
        say(oops(e))
      }
    }
    return (
      <div className="msg" role="status">
        {yours ? 'You’re on it. Merry Christmas! 🎅' : `Taken by ${gig.takenBy} ✓`}
        {yours && <button onClick={release}>Changed your mind? Undo</button>}
        {!yours && hostPin && <button onClick={release}>Host: free this gig up</button>}
      </div>
    )
  }

  const accept = async (thumb: DOMRect) => {
    setBusy(true)
    try {
      const winner = await write(() => api.claim(gig.id, actor))
      if (winner && lc(winner, actor)) burst(thumb)
      else say(winner ? `Just taken by ${winner}. Pick another!` : 'That gig has gone. Pick another!')
    } catch (e) {
      say(oops(e))
      setAttempt((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }
  return <Slider key={attempt} emoji={gig.emoji} title={gig.title} busy={busy} onAccept={accept} />
}

export function firstGigFor(me: string, gigs: Gig[]): number {
  const i = gigs.findIndex((g) => !g.takenBy && suggestedForMe(me, g))
  return i < 0 ? 0 : i
}

/** Glide to a nearby card. Further than two cards away, jump straight there. */
function slideTo(d: HTMLElement, i: number) {
  const from = Math.round(d.scrollLeft / d.clientWidth)
  const smooth = !reducedMotion() && Math.abs(i - from) <= 2
  d.scrollTo({ left: i * d.clientWidth, behavior: smooth ? 'smooth' : ('instant' as ScrollBehavior) })
}
