import { useState } from 'react'
import { oops, useTinselCtx } from '../context'
import { cleanName, glyph, joinNames, splitNames } from '../lib/names'
import type { GigDraft } from '../types'
import { canHaveRecipe, dishName } from '../lib/recipe'
import { RecipeField } from './Recipe'
import { Sheet } from './Sheet'

/** Host only: edit or add a gig, its owners and its starter shopping list. */
export function GigEditor(props: { gigId: string | null; blockId?: string; onClose: () => void }) {
  const { snap, api, hostPin, write, say } = useTinselCtx()
  const blocks = [...snap.blocks].sort((a, b) => a.position - b.position)
  const g = props.gigId ? snap.gigs.find((x) => x.id === props.gigId) : undefined
  const [d, setD] = useState<GigDraft>(() => ({
    id: g?.id ?? null,
    blockId: g?.blockId ?? props.blockId ?? blocks[0]?.id ?? '',
    group: g?.group ?? blocks.find((b) => b.id === props.blockId)?.name ?? '',
    emoji: g?.emoji ?? '🎁',
    title: g?.title ?? '',
    detail: g?.detail ?? '',
    position: g?.position ?? null,
    suggested: g?.suggested ?? [],
    wasTitle: g?.wasTitle ?? null,
    recipe: g?.recipe ?? null,
  }))
  const [owners, setOwners] = useState(joinNames(d.suggested))
  const [finding, setFinding] = useState(false)
  const [taker, setTaker] = useState(g?.takenBy ?? '')
  const [item, setItem] = useState('')
  const [saving, setSaving] = useState(false)
  const items = g ? snap.items.filter((i) => i.gigId === g.id).sort((a, b) => a.position - b.position) : []
  const set = (k: keyof GigDraft, v: unknown) => setD((x) => ({ ...x, [k]: v }))

  async function run(fn: () => Promise<boolean>, done?: string) {
    try {
      const ok = await write(fn)
      if (!ok) say('Host PIN no longer works. Unlock again on the Host page.')
      else if (done) say(done)
      return ok
    } catch (e) {
      say(oops(e))
      return false
    }
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!d.title.trim()) return say('Give the gig a title.')
    setSaving(true)
    const draft = { ...d, emoji: glyph(d.emoji.trim()) || '🎁', suggested: splitNames(owners).map(cleanName) }
    let ok = await run(() => api.hostSaveGig(hostPin, draft))
    const t = cleanName(taker)
    if (ok && g && (t || null) !== (g.takenBy || null)) ok = await run(() => api.hostSetTaker(hostPin, g.id, t || null))
    setSaving(false)
    if (ok) {
      say(g ? 'Gig saved.' : 'Gig added.')
      props.onClose()
    }
  }

  const del = async () => {
    if (!g || !confirm(`Delete “${g.title}”? Its shopping list and swap ideas go too.`)) return
    if (await run(() => api.hostDeleteGig(hostPin, g.id), 'Gig deleted.')) props.onClose()
  }

  return (
    <Sheet label={g ? 'Edit gig' : 'Add a gig'} onClose={props.onClose}>
      <h2>{g ? 'Edit gig' : 'Add a gig'}</h2>
      <form onSubmit={save}>
        <div className="emrow">
          <label className="field" style={{ flex: '0 0 auto' }}>
            <span>Emoji</span>
            <input value={d.emoji} onChange={(e) => set('emoji', glyph(e.target.value.trim()))} maxLength={12} style={{ width: 72, textAlign: 'center', fontSize: 24, padding: '6px 0' }} />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>Title</span>
            <input value={d.title} onChange={(e) => set('title', e.target.value)} maxLength={60} required data-autofocus />
          </label>
        </div>
        <label className="field">
          <span>One-liner</span>
          <textarea value={d.detail} onChange={(e) => set('detail', e.target.value)} maxLength={200} rows={2} />
        </label>
        {(canHaveRecipe(d) || d.recipe) && (
          <RecipeField name={d.title} onBusy={setFinding} value={d.recipe ?? null} onChange={(r) => set('recipe', r)} onFound={(r) => !d.title.trim() && r.title && set('title', dishName(r.title, 60))} />
        )}
        <div className="two">
          <label className="field">
            <span>Time block</span>
            <select value={d.blockId} onChange={(e) => set('blockId', e.target.value)}>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Group label</span>
            <input value={d.group} onChange={(e) => set('group', e.target.value)} maxLength={40} placeholder="e.g. Main drinks" />
          </label>
        </div>
        <label className="field">
          <span>Suggested for</span>
          <input value={owners} onChange={(e) => setOwners(e.target.value)} placeholder={snap.crew.length > 1 ? `e.g. ${snap.crew[0]} / ${snap.crew[1]}` : 'Names, split with /'} list="crew-names" />
        </label>
        {g && (
          <label className="field">
            <span>Taken by</span>
            <input value={taker} onChange={(e) => setTaker(e.target.value)} maxLength={20} placeholder="Nobody yet" list="crew-names" />
          </label>
        )}
        <datalist id="crew-names">
          {snap.crew.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {g?.wasTitle && (
          <p className="note">
            Swapped in. Was “{g.wasTitle}”.{' '}
            <button type="button" className="mini" onClick={() => set('wasTitle', null)} disabled={!d.wasTitle}>
              {d.wasTitle ? 'Forget the old title' : 'Forgotten on save'}
            </button>
          </p>
        )}
        <button className="go green" type="submit" disabled={saving || finding}>
          {saving ? 'Saving…' : finding ? 'Finding the recipe…' : g ? 'Save gig' : 'Add gig'}
        </button>
      </form>

      {g && (
        <section aria-label="Starter shopping list" style={{ marginTop: 18, textAlign: 'left' }}>
          <h3 className="grp">Starter shopping list</h3>
          {!items.length && <p className="sum">Empty.</p>}
          {items.map((i) => (
            <div className="sl" key={i.id}>
              <span>{i.text}</span>
              <button className="mini" aria-label={'Remove ' + i.text} onClick={() => run(() => api.hostRemoveItem(hostPin, i.id))}>
                ✕
              </button>
            </div>
          ))}
          <form
            className="addrow"
            onSubmit={async (e) => {
              e.preventDefault()
              const t = item.trim()
              if (!t) return
              if (await run(() => api.hostAddItem(hostPin, g.id, t))) setItem('')
            }}
          >
            <input value={item} onChange={(e) => setItem(e.target.value)} maxLength={60} placeholder="Add an item" aria-label="Add a shopping item" />
            <button className="mini" type="submit">
              Add
            </button>
          </form>
          <button className="x danger" onClick={del} style={{ marginTop: 14 }}>
            Delete this gig
          </button>
        </section>
      )}
      <button className="x" onClick={props.onClose}>
        Close
      </button>
    </Sheet>
  )
}
