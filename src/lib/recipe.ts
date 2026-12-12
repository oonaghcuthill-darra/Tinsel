import type { Recipe } from '../types'

/** Food and drinks get recipes. Games don't. */
export const canHaveRecipe = (g: { group: string }) => !/game/i.test(g.group)

const site = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export const isWebLink = (s: string) => /^https?:\/\/[^\s<>"']+\.[^\s<>"']+$/i.test(s.trim())

/** Ask /api/recipe to read the recipe on a page. */
export async function lookupRecipe(link: string): Promise<Recipe> {
  let r: Response
  try {
    r = await fetch('/api/recipe?url=' + encodeURIComponent(link.trim()))
  } catch {
    throw new Error('Couldn’t reach Tinsel. Check your connection and try again.')
  }
  const body = await r.json().catch(() => null)
  if (!r.ok || !body?.recipe) throw new Error(body?.error || 'Couldn’t read that recipe.')
  return body.recipe as Recipe
}

/** When a site can't be read, keep the link so people can still open it. */
export const linkOnly = (link: string): Recipe => ({ url: link.trim(), title: '', site: site(link.trim()), serves: null, ingredients: [], steps: [] })

/** A recipe title short enough to be an idea or gig name: "Chimichurri (Argentinian Sauce) Recipe" becomes "Chimichurri". */
export function dishName(title: string, max: number): string {
  let t = title.replace(/\s*[([].*$/, '').replace(/\s+recipe$/i, '').replace(/^(the\s+)?(best|easy|easiest|perfect|classic|simple|quick)\s+/i, '').trim()
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '')
  return t
}

export const servesLabel = (s: string) => (/^\d/.test(s) ? 'Serves ' + s : s)
