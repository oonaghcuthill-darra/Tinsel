import { useEffect, useRef, useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { lc, orderGigs, owners } from '../lib/names'

export function Person() {
  const { snap, api, me, write, say } = useTinselCtx()
  const gigs = orderGigs(snap.blocks, snap.gigs)

  // The crew, then anyone else suggested or holding a gig, then you.
  const people: string[] = []
  const add = (n: string) => n && !people.some((p) => lc(p, n)) && people.push(n)
  snap.crew.forEach(add)
  gigs.forEach((g) => [...g.suggested, ...(g.takenBy ? [g.takenBy] : [])].forEach(add))
  if (me) add(me)

  const [picked, setPicked] = useState('')
  const who = people.find((p) => lc(p, picked)) || people.find((p) => me && lc(p, me)) || people[0] || ''
  const chips = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = chips.current
    const on = strip?.querySelector<HTMLElement>('.on')
    if (strip && on) strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2
    // Only on first show. After that, tapping a name leaves the strip where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const theirs = gigs.filter((g) => owners(g).some((o) => lc(o, who)))
  const extras = snap.extras.filter((x) => lc(x.person, who))
  const [draft, setDraft] = useState('')
  const isYou = !!me && lc(who, me)

  const tickItem = (id: string, done: boolean) =>
    write(() => api.setItemDone(id, done), (s) => (s.items.forEach((i) => i.id === id && (i.done = done)), s)).catch((e) => say(oops(e)))
  const tickExtra = (id: string, done: boolean) =>
    write(() => api.setExtraDone(id, done), (s) => (s.extras.forEach((x) => x.id === id && (x.done = done)), s)).catch((e) => say(oops(e)))
  const removeExtra = (id: string) =>
    write(() => api.removeExtra(id, who), (s) => ((s.extras = s.extras.filter((x) => x.id !== id)), s)).catch((e) => say(oops(e)))
  const addExtra = (e: React.FormEvent) => {
    e.preventDefault()
    const t = draft.trim()
    if (!t) return
    setDraft('')
    write(() => api.addExtra(who, t), (s) => (s.extras.push({ id: 'tmp' + Date.now(), person: who, text: t, done: false }), s)).catch((err) => say(oops(err)))
  }

  return (
    <main className="page" aria-label="Food list">
      <p className="sum">Pick a person to see their gigs.</p>
      <div className="chips" ref={chips} role="group" aria-label="People">
        {people.map((p) => (
          <button key={p} className={lc(p, who) ? 'on' : ''} aria-pressed={lc(p, who)} onClick={() => setPicked(p)}>
            {p}
          </button>
        ))}
      </div>
      <h2 className="pt2">{who} is on:</h2>
      {!theirs.length && <p className="sum">Nothing yet. Take a gig on the Gigs page.</p>}
      {theirs.map((g) => {
        const b = snap.blocks.find((x) => x.id === g.blockId)
        return (
          <div className="row" key={g.id}>
            <span aria-hidden="true">{g.emoji}</span>
            <div className="ad">
              <b>{g.title}</b>
              <small>
                {b?.startsAt || 'Time TBC'} · {b?.name}
              </small>
            </div>
            <small>{g.takenBy ? 'Confirmed' : 'Suggested'}</small>
          </div>
        )
      })}

      {theirs.length > 0 && (
        <>
          <h2 className="pt2">Shopping list</h2>
          <p className="sum">A starter list for each gig. Tick things off and add your own.</p>
          {theirs.map((g) => {
            const items = snap.items.filter((i) => i.gigId === g.id).sort((a, b) => a.position - b.position)
            return (
              <section key={g.id} aria-label={'Shopping for ' + g.title}>
                <h3 className="pk shh">
                  {g.emoji} {g.title}
                </h3>
                {!items.length && <p className="sum">{g.wasTitle ? 'Swapped gig, so add your own items below.' : 'Nothing listed yet. Add your own below.'}</p>}
                {items.map((i) => (
                  <label key={i.id} className={'sl' + (i.done ? ' got' : '')}>
                    <input type="checkbox" checked={i.done} onChange={(e) => tickItem(i.id, e.target.checked)} />
                    <span>{i.text}</span>
                  </label>
                ))}
              </section>
            )
          })}
        </>
      )}

      {(theirs.length > 0 || extras.length > 0) && (
        <section aria-label="Extras">
          <h3 className="pk shh">{isYou ? 'Your extras' : `${who}’s extras`}</h3>
          {extras.map((x) => (
            <label key={x.id} className={'sl' + (x.done ? ' got' : '')}>
              <input type="checkbox" checked={x.done} onChange={(e) => tickExtra(x.id, e.target.checked)} />
              <span>{x.text}</span>
              <button
                className="mini"
                aria-label={'Remove ' + x.text}
                onClick={(e) => {
                  e.preventDefault()
                  removeExtra(x.id)
                }}
              >
                ✕
              </button>
            </label>
          ))}
          <form className="addrow" onSubmit={addExtra}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add an item" maxLength={40} aria-label={`Add an item for ${who}`} enterKeyHint="done" />
            <button className="mini" type="submit">
              Add
            </button>
          </form>
        </section>
      )}

      {snap.settings.secret_santa && (
        <aside className="reminder" aria-label="Secret Santa reminder">
          <span aria-hidden="true">🎅</span>
          <div>
            <b>Don’t forget to buy your Secret Santa prezzie!</b>
            <small>Budget: {snap.settings.secret_santa}</small>
          </div>
        </aside>
      )}
    </main>
  )
}
