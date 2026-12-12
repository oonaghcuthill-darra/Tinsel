import { useEffect, useRef, useState } from 'react'
import { findRecipe, isWebLink, linkOnly, lookupRecipe, searchable, servesLabel } from '../lib/recipe'
import type { Recipe } from '../types'

/** Ingredients, method and a link back to where the recipe came from. */
export function RecipeView({ r }: { r: Recipe }) {
  const empty = !r.ingredients.length && !r.steps.length
  return (
    <div className="rv">
      {r.serves && <p className="rv-serves">{servesLabel(r.serves)}</p>}
      {r.ingredients.length > 0 && (
        <>
          <h3 className="grp">Ingredients</h3>
          <ul className="rv-ing">
            {r.ingredients.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </>
      )}
      {r.steps.length > 0 && (
        <>
          <h3 className="grp">Method</h3>
          <ol className="rv-steps">
            {r.steps.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ol>
        </>
      )}
      {empty && <p className="note">Tinsel couldn’t read this one, but the recipe is on the website.</p>}
      <a className="rv-src" href={r.url} target="_blank" rel="noopener noreferrer">
        Full recipe on {r.site || 'the website'} ↗
      </a>
    </div>
  )
}

/** Find a recipe from the dish name, or paste a link, and Tinsel reads it. Shows what it found, or lets you keep just the link. */
/** How long typing has to pause before Tinsel looks for a recipe by itself. */
const AUTO_WAIT = 1500
const letters = (s: string) => s.replace(/[^\p{L}]/gu, '').length

/**
 * Finds a recipe for the dish name by itself once typing pauses, and opens it.
 * A recipe link can be pasted instead. Shows what it found, or lets you keep just the link.
 */
export function RecipeField(props: {
  value: Recipe | null
  onChange: (r: Recipe | null) => void
  onFound?: (r: Recipe) => void
  /** The dish, from the idea or gig title. */
  name?: string
  /** True while a search is running, so the form can wait for it. */
  onBusy?: (busy: boolean) => void
}) {
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [searching, setSearching] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  // Search can be off for the day (limit reached, or not switched on). Then stop trying by itself.
  const [stopped, setStopped] = useState(false)
  const r = props.value
  const name = (props.name ?? '').trim()
  const key = name.toLowerCase()
  // A name that was already there when the form opened, such as an existing gig, isn't searched by itself.
  const first = useRef(key)
  const tried = useRef(new Set<string>())
  const runs = useRef(0)
  const onBusy = useRef(props.onBusy)
  onBusy.current = props.onBusy

  const finish = (id: number) => {
    if (id !== runs.current) return false
    setSearching('')
    onBusy.current?.(false)
    return true
  }
  const search = async () => {
    if (!searchable(name)) return
    tried.current.add(key)
    const id = ++runs.current
    setSearching(name)
    setError('')
    onBusy.current?.(true)
    try {
      const found = await findRecipe(name)
      if (!finish(id)) return
      props.onChange(found)
      props.onFound?.(found)
      setOpen(true)
    } catch (e) {
      if (!finish(id)) return
      const msg = e instanceof Error ? e.message : 'Recipe search didn’t work. Try again, or paste a link.'
      setError(msg)
      if (/recipe searches for today|switched on|set up/.test(msg)) setStopped(true)
    }
  }
  /** Stop waiting. A late answer is ignored. */
  const skip = () => finish(++runs.current)

  useEffect(() => {
    // Still typing: an answer for the old name would be wrong, so drop it.
    if (searching && searching.toLowerCase() !== key) skip()
    if (r || stopped || link.trim() || key === first.current || letters(name) < 4 || tried.current.has(key)) return
    const t = setTimeout(search, AUTO_WAIT)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, r, stopped, link])
  useEffect(() => () => void (searching && onBusy.current?.(false)), [searching])

  const get = async () => {
    const l = link.trim()
    if (!l) return
    if (!isWebLink(l)) return setError('Paste the whole link, starting with https://')
    setBusy(true)
    setError('')
    try {
      const found = await lookupRecipe(l)
      props.onChange(found)
      props.onFound?.(found)
      setOpen(true)
      setLink('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t read that recipe.')
    } finally {
      setBusy(false)
    }
  }

  if (r)
    return (
      <div className="rf-got">
        <span className="sr-only" role="status">
          Recipe added: {r.title || 'recipe link'}
        </span>
        <details className="rf-peek" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>
            <span aria-hidden="true">📖</span>
            <span className="ad">
              <b>{r.title || 'Recipe link'}</b>
              <small>
                {r.site}
                {r.ingredients.length ? ` · ${r.ingredients.length} ingredients` : ' · link only'}
                {r.steps.length ? ` · ${r.steps.length} steps` : ''}
              </small>
            </span>
          </summary>
          <RecipeView r={r} />
        </details>
        <button type="button" className="mini" onClick={() => (props.onChange(null), setOpen(false))}>
          Remove
        </button>
      </div>
    )

  return (
    <div className="rf">
      {searching ? (
        <div className="rf-finding">
          <span className="rf-spin" aria-hidden="true" />
          <span className="ad">
            <b>Finding a recipe for “{searching}”</b>
            <small>Ingredients and method, from a recipe site</small>
          </span>
          <button type="button" className="mini" onClick={skip}>
            Skip
          </button>
        </div>
      ) : (
        searchable(name) && (
          <button type="button" className="rf-find" onClick={search} disabled={busy} aria-describedby="rf-msg">
            <span aria-hidden="true">🔎</span> {error && tried.current.has(key) ? 'Try again' : `Find a recipe for “${name}”`}
          </button>
        )
      )}
      <label className="field">
        <span>{searchable(name) ? 'Or paste a recipe link' : 'Recipe link (optional)'}</span>
        <div className="addrow" style={{ marginTop: 0 }}>
          <input
            type="url"
            inputMode="url"
            value={link}
            onChange={(e) => (setLink(e.target.value), setError(''))}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), get())}
            placeholder="Paste a link from any recipe site"
            aria-describedby="rf-msg"
            aria-invalid={!!error}
          />
          <button type="button" className={'mini' + (link.trim() ? ' on' : '')} onClick={get} disabled={busy || !!searching || !link.trim()}>
            {busy ? 'Reading…' : 'Get recipe'}
          </button>
        </div>
      </label>
      <p id="rf-msg" className="note" role={error ? 'alert' : 'status'}>
        {error ? (
          <>
            {error}{' '}
            {isWebLink(link) && (
              <button type="button" className="mini" onClick={() => (props.onChange(linkOnly(link)), setLink(''), setError(''))}>
                Save just the link
              </button>
            )}
          </>
        ) : searching ? (
          'This can take up to half a minute.'
        ) : (
          'Type a dish and Tinsel finds the recipe and ingredients, so everyone can see them on the card.'
        )}
      </p>
    </div>
  )
}
