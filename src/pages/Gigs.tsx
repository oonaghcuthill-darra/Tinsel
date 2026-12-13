import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { burst } from '../components/confetti'
import { Slider } from '../components/Slider'
import { isMe, joinNames, lc, orderGigs, suggestedForMe } from '../lib/names'
import { reducedMotion, useLocal } from '../lib/local'
import { RecipeView } from '../components/Recipe'
import type { Gig } from '../types'

export function Gigs(props: { idx: number; setIdx: (i: number) => void; jump: number; hint: boolean; header: React.ReactNode }) {
  const { snap, me } = useTinselCtx()
  const gigs = orderGigs(snap.blocks, snap.gigs)
  const blocks = [...snap.blocks].sort((a, b) => a.position - b.position)
  const deck = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLElement>(null)
  const page = useRef<HTMLElement>(null)
  const dots = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const idx = Math.min(props.idx, Math.max(0, gigs.length - 1))
  const gig = gigs[idx]
  const firstJump = useRef(true)
  // A card showing its recipe takes over the counter and slider's space.
  const [reading, setReading] = useState(false)
  useEffect(() => setReading(false), [idx])

  // First visit only: nudge the card to show it swipes, then tease the slider.
  // Any tap, key or swipe ends it, and it never comes back on this phone.
  const [hinted, setHinted] = useLocal('tinsel.hinted')
  const [hinting, setHinting] = useState(false)
  const canHint = props.hint && !hinted && !!gig && !gig.takenBy && !reading
  useEffect(() => {
    if (!canHint) return
    const t = window.setTimeout(() => setHinting(true), 800)
    return () => window.clearTimeout(t)
  }, [canHint])
  useEffect(() => {
    if (!hinting) return
    const t = window.setTimeout(() => stopHint(), reducedMotion() ? 6000 : 4200)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hinting])
  const stopHint = () => {
    if (!canHint && !hinting) return
    setHinting(false)
    setHinted('1')
  }
  // Moving to another card any other way (a tab, the crew sheet) also ends it.
  useEffect(() => {
    if (hinting) stopHint()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx])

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

  // The page scrolls, and only the course tabs stay put. The deck is as tall as the space left
  // on screen, so a short card sits where it always has, with the slider in view. A taller card
  // makes the deck taller instead of being cut off; scroll down to reach its slider. While a card
  // shows its recipe, the deck fills the screen and the recipe scrolls inside the card.
  const [deckH, setDeckH] = useState<number | null>(null)
  const below = useRef(0)
  useLayoutEffect(() => {
    const m = page.current
    const d = deck.current
    if (!m || !d) return
    const measure = () => {
      const head = m.querySelector('header')
      const above = (head?.offsetHeight ?? 0) + (tabs.current?.offsetHeight ?? 0)
      if (!reading) below.current = (dots.current?.offsetHeight ?? 0) + (dock.current?.offsetHeight ?? 0)
      const room = Math.floor(m.clientHeight - above - (reading ? 0 : below.current))
      const s = d.children[idx] as HTMLElement | undefined
      const c = s?.firstElementChild as HTMLElement | null | undefined
      let need = 0
      if (s && c && !reading) {
        const cs = getComputedStyle(s)
        need = Math.ceil(c.offsetHeight + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom))
      }
      setDeckH(Math.max(room, need, 160))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(m)
    const c = d.children[idx]?.firstElementChild
    if (c) ro.observe(c)
    if (dock.current) ro.observe(dock.current)
    return () => ro.disconnect()
  }, [idx, reading, gigs.length])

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
        {props.header}
        <div className="empty">
          <div className="emo">🎁</div>No gigs yet. The host can add some.
        </div>
      </main>
    )

  return (
    <main ref={page} className={'gigs' + (reading ? ' reading' : '') + (hinting ? ' hinting' : '')} aria-label="Gigs" onPointerDownCapture={stopHint} onKeyDownCapture={stopHint} onWheelCapture={stopHint}>
      {props.header}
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
      <div id="deck" ref={deck} style={deckH ? { height: deckH } : undefined} onScroll={onScroll} onKeyDown={onKey} tabIndex={0} aria-label="Christmas Day gigs. Use the arrow keys to move between gigs." aria-roledescription="carousel">
        {gigs.map((g, i) => (
          <section className="slide" key={g.id} aria-roledescription="slide" aria-label={`${i + 1} of ${gigs.length}`} aria-hidden={i !== idx} inert={i !== idx}>
            <GigCard gig={g} me={me} active={i === idx} onReading={setReading} />
          </section>
        ))}
      </div>
      <div id="dots" ref={dots} aria-live="polite" inert={reading}>
        {hinting ? 'Swipe for more gigs. Slide to take this one.' : `${idx + 1} of ${gigs.length}`}
      </div>
      <div id="dock" ref={dock} inert={reading}>{gig && <Dock key={gig.id + ':' + (gig.takenBy ?? '')} gig={gig} />}</div>
    </main>
  )
}

function GigCard({ gig: g, me, active, onReading }: { gig: Gig; me: string; active: boolean; onReading: (on: boolean) => void }) {
  const { snap, openSwap, hostPin, openEditor } = useTinselCtx()
  const b = snap.blocks.find((x) => x.id === g.blockId)
  const mine = suggestedForMe(me, g)
  const ideas = snap.ideas.filter((x) => x.gigId === g.id).length
  const r = g.recipe
  // The back of the card holds the recipe. Swiping away turns it face up again.
  const [flipped, setFlipped] = useState(false)
  // While it flips, the card grows down into the counter and slider's space so the
  // recipe is easier to read. null means its natural height.
  const [height, setHeight] = useState<number | string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const frontHeight = useRef(0)
  const flippedRef = useRef(false)
  flippedRef.current = flipped
  const toBack = useRef<HTMLButtonElement>(null)
  const toFront = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active) return
    setFlipped(false)
    setHeight(null)
  }, [active])
  const flip = (on: boolean) => {
    const el = box.current
    if (el) {
      if (on) {
        frontHeight.current = el.offsetHeight
        // Start from the current height so the change animates, then fill the slide.
        setHeight(frontHeight.current)
        requestAnimationFrame(() => requestAnimationFrame(() => setHeight('100%')))
      } else {
        setHeight(reducedMotion() ? null : frontHeight.current)
        // Back to natural height once it has shrunk, even if no transition ran.
        window.setTimeout(() => !flippedRef.current && setHeight(null), 650)
      }
    }
    onReading(on)
    flippedRef.current = on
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
    <div
      ref={box}
      className={'flipper' + (flipped ? ' on' : '') + (height !== null ? ' sized' : '')}
      style={height !== null ? { height } : undefined}
      onTransitionEnd={(e) => e.target === e.currentTarget && e.propertyName === 'height' && !flipped && setHeight(null)}
    >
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
