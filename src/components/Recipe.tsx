import { useState } from 'react'
import { isWebLink, linkOnly, lookupRecipe, servesLabel } from '../lib/recipe'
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

/** Paste a recipe link and Tinsel reads it. Shows what it found, or lets you keep just the link. */
export function RecipeField(props: { value: Recipe | null; onChange: (r: Recipe | null) => void; onFound?: (r: Recipe) => void }) {
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const r = props.value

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
      setLink('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t read that recipe.')
    } finally {
      setBusy(false)
    }
  }

  if (r)
    return (
      <div className="rf-got" role="status">
        <span aria-hidden="true">📖</span>
        <span className="ad">
          <b>{r.title || 'Recipe link'}</b>
          <small>
            {r.site}
            {r.ingredients.length ? ` · ${r.ingredients.length} ingredients` : ' · link only'}
            {r.steps.length ? ` · ${r.steps.length} steps` : ''}
          </small>
        </span>
        <button type="button" className="mini" onClick={() => props.onChange(null)}>
          Remove
        </button>
      </div>
    )

  return (
    <div className="rf">
      <label className="field">
        <span>Recipe link (optional)</span>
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
          <button type="button" className={'mini' + (link.trim() ? ' on' : '')} onClick={get} disabled={busy || !link.trim()}>
            {busy ? 'Reading…' : 'Get recipe'}
          </button>
        </div>
      </label>
      <p id="rf-msg" className="note" role={error ? 'alert' : undefined}>
        {error ? (
          <>
            {error}{' '}
            {isWebLink(link) && (
              <button type="button" className="mini" onClick={() => (props.onChange(linkOnly(link)), setLink(''), setError(''))}>
                Save just the link
              </button>
            )}
          </>
        ) : (
          'Tinsel reads the ingredients and method, so everyone can see them on the card.'
        )}
      </p>
    </div>
  )
}
