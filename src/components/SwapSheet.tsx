import { useEffect, useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { glyph, lc } from '../lib/names'
import { canHaveRecipe, dishName } from '../lib/recipe'
import type { Recipe } from '../types'
import { RecipeField, RecipeView } from './Recipe'
import { Sheet } from './Sheet'

const PICKS = ['🍷', '🍹', '🥃', '🍸', '🍾', '🍺', '🥗', '🍰', '🎲', '🎁']

export function SwapSheet({ gigId, onClose }: { gigId: string; onClose: () => void }) {
  const { snap, api, actor, hostPin, write, say } = useTinselCtx()
  const gig = snap.gigs.find((g) => g.id === gigId)
  const ideas = snap.ideas.filter((x) => x.gigId === gigId).sort((a, b) => b.votes.length - a.votes.length || a.createdAt.localeCompare(b.createdAt))
  const [emoji, setEmoji] = useState('')
  const [text, setText] = useState('')
  const [recipe, setRecipe] = useState<Recipe | null>(null)
  const [finding, setFinding] = useState(false)
  // Deleting takes two taps: the first asks, the second deletes.
  const [asking, setAsking] = useState<string | null>(null)
  useEffect(() => {
    if (!asking) return
    const t = setTimeout(() => setAsking(null), 4000)
    return () => clearTimeout(t)
  }, [asking])

  if (!gig) return null
  // The host decides who can swap straight away. Everyone else suggests and votes.
  const mode = snap.settings.swap_mode ?? 'host'
  const canSwap = !!hostPin || mode === 'everyone' || (mode === 'owners' && !!gig.takenBy && lc(gig.takenBy, actor))

  const send = async (e: React.FormEvent | React.MouseEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    const em = glyph(emoji.trim()) || null
    const rc = recipe
    setText('')
    setEmoji('')
    setRecipe(null)
    try {
      await write(
        () => api.addIdea(gigId, t, em, actor, rc),
        (s) => (s.ideas.push({ id: 'tmp' + Date.now(), gigId, text: t, emoji: em, by: actor, createdAt: new Date().toISOString(), votes: [actor], recipe: rc }), s),
      )
    } catch (err) {
      say(oops(err))
    }
  }
  const swapNow = async () => {
    const t = text.trim()
    if (!t) return
    try {
      const ok = await write(() => api.swapNow(gigId, t, glyph(emoji.trim()) || null, actor, recipe, hostPin || undefined))
      if (!ok) return say('Only the host can swap this one now. Tap “Suggest it instead”.')
      say('Swapped in. 🎉')
      onClose()
    } catch (err) {
      say(oops(err))
    }
  }
  const remove = async (id: string) => {
    if (asking !== id) return setAsking(id)
    setAsking(null)
    try {
      const ok = await write(
        () => api.removeIdea(id, actor, hostPin || undefined),
        (s) => ((s.ideas = s.ideas.filter((i) => i.id !== id)), s),
      )
      say(ok ? 'Idea deleted.' : 'Only whoever suggested it, or the host, can delete it.')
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
      <p>{canSwap ? 'Not feeling it? Swap it for something else, or suggest it and let friends vote.' : 'Not feeling it? Pitch something else and friends can back it with a thumbs up.'}</p>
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
              {x.recipe && (
                <details className="rv-idea">
                  <summary>📖 {x.recipe.ingredients.length ? `Recipe · ${x.recipe.ingredients.length} ingredients` : 'Recipe link'}</summary>
                  <RecipeView r={x.recipe} />
                </details>
              )}
            </div>
            <button className={'mini' + (backed ? ' on' : '')} aria-pressed={backed} aria-label={`Back this idea. ${x.votes.length} so far.`} onClick={() => vote(x.id)}>
              👍 {x.votes.length}
            </button>
            {hostPin && (
              <button className="mini" onClick={() => swapIn(x.id)}>
                Swap it in
              </button>
            )}
            {(hostPin || lc(x.by, actor)) && (
              <button
                className={'mini del' + (asking === x.id ? ' red' : '')}
                aria-label={asking === x.id ? `Tap again to delete “${x.text}”` : `Delete “${x.text}”`}
                onClick={() => remove(x.id)}
                onBlur={() => asking === x.id && setAsking(null)}
              >
                {asking === x.id ? 'Delete?' : <span aria-hidden="true">✕</span>}
              </button>
            )}
          </div>
        )
      })}
      {!ideas.length && <p className="sum">No swap ideas yet. Be the first.</p>}
      {ideas.length > 0 && !canSwap && <p className="note">{snap.event.hostName ? `${snap.event.hostName}, the host,` : 'The host'} picks which ideas get swapped in.</p>}
      <form onSubmit={canSwap ? (e) => (e.preventDefault(), swapNow()) : send}>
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
        {canHaveRecipe(gig) && <RecipeField name={text} onBusy={setFinding} value={recipe} onChange={setRecipe} onFound={(r) => !text.trim() && r.title && setText(dishName(r.title, 40))} />}
        <button className="go" type="submit" disabled={!text.trim() || finding}>
          {finding ? 'Finding the recipe…' : canSwap ? 'Swap it in now' : 'Send idea'}
        </button>
        {canSwap && (
          <button className="x" type="button" onClick={send} disabled={!text.trim() || finding}>
            Suggest it instead
          </button>
        )}
      </form>
      <button className="x" onClick={onClose}>
        Close
      </button>
    </Sheet>
  )
}
