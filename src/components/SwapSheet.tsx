import { useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { glyph, lc } from '../lib/names'
import { Sheet } from './Sheet'

const PICKS = ['🍷', '🍹', '🥃', '🍸', '🍾', '🍺', '🥗', '🍰', '🎲', '🎁']

export function SwapSheet({ gigId, onClose }: { gigId: string; onClose: () => void }) {
  const { snap, api, actor, hostPin, write, say } = useTinselCtx()
  const gig = snap.gigs.find((g) => g.id === gigId)
  const ideas = snap.ideas.filter((x) => x.gigId === gigId).sort((a, b) => b.votes.length - a.votes.length || a.createdAt.localeCompare(b.createdAt))
  const [emoji, setEmoji] = useState('')
  const [text, setText] = useState('')

  if (!gig) return null

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    const em = glyph(emoji.trim()) || null
    setText('')
    setEmoji('')
    try {
      await write(
        () => api.addIdea(gigId, t, em, actor),
        (s) => (s.ideas.push({ id: 'tmp' + Date.now(), gigId, text: t, emoji: em, by: actor, createdAt: new Date().toISOString(), votes: [actor] }), s),
      )
    } catch (err) {
      say(oops(err))
    }
  }
  const vote = (id: string) =>
    write(
      () => api.toggleVote(id, actor),
      (s) => {
        const x = s.ideas.find((i) => i.id === id)
        if (x) x.votes = x.votes.some((v) => lc(v, actor)) ? x.votes.filter((v) => !lc(v, actor)) : [...x.votes, actor]
        return s
      },
    ).catch((err) => say(oops(err)))
  const swapIn = async (id: string) => {
    try {
      const ok = await write(() => api.hostSwapIn(hostPin, id))
      if (!ok) return say('Host PIN no longer works. Unlock again on the Host page.')
      say('Swapped in. 🎉')
      onClose()
    } catch (err) {
      say(oops(err))
    }
  }

  return (
    <Sheet label={'Swap idea for ' + gig.title} onClose={onClose}>
      <h2>Swap idea for: {gig.title}</h2>
      <p>Not feeling it? Pitch something else and friends can back it with a thumbs up.</p>
      {ideas.map((x) => {
        const backed = x.votes.some((v) => lc(v, actor))
        return (
          <div className="row" key={x.id}>
            <div className="ad">
              <b>
                {x.emoji ? x.emoji + ' ' : ''}
                {x.text}
              </b>
              <small>from {x.by}</small>
            </div>
            <button className={'mini' + (backed ? ' on' : '')} aria-pressed={backed} aria-label={`Back this idea. ${x.votes.length} so far.`} onClick={() => vote(x.id)}>
              👍 {x.votes.length}
            </button>
            {hostPin && (
              <button className="mini" onClick={() => swapIn(x.id)}>
                Swap it in
              </button>
            )}
          </div>
        )
      })}
      {!ideas.length && <p className="sum">No swap ideas yet. Be the first.</p>}
      {ideas.length > 0 && !hostPin && <p className="note">Oonst, the host, picks which ideas get swapped in.</p>}
      <form onSubmit={send}>
        <div className="emrow">
          <input value={emoji} onChange={(e) => setEmoji(glyph(e.target.value.trim()))} maxLength={12} placeholder="🙂" aria-label="Emoji, optional" />
          <div className="picks" role="group" aria-label="Quick emoji">
            {PICKS.map((p) => (
              <button type="button" key={p} aria-pressed={emoji === p} aria-label={'Use ' + p} onClick={() => setEmoji(emoji === p ? '' : p)}>
                {p}
              </button>
            ))}
          </div>
        </div>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={40} placeholder="e.g. Bloody Marys" aria-label="Your idea" enterKeyHint="send" />
        <button className="go" type="submit" disabled={!text.trim()}>
          Send idea
        </button>
      </form>
      <button className="x" onClick={onClose}>
        Close
      </button>
    </Sheet>
  )
}
