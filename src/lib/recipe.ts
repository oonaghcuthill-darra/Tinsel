import type { Recipe } from '../types'
import { eventCode } from './event'

/** Recipe searches are counted per event, so the server needs to know which one. */
const headers = (): Record<string, string> => (eventCode ? { 'x-tinsel-event': eventCode } : {})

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

/** The same tidy-up the server does, so one dish is one cached search. Keep in step with cleanDish in api/recipe.ts. */
const cleanDish = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s'’&,.()-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 60)

/** Worth searching for: at least two letters. */
export const searchable = (name: string) => cleanDish(name).replace(/[^\p{L}]/gu, '').length >= 2

/** Ask /api/recipe to search the web for a recipe for this dish and read it. */
export async function findRecipe(name: string): Promise<Recipe> {
  let r: Response
  try {
    r = await fetch('/api/recipe?name=' + encodeURIComponent(cleanDish(name)), { headers: headers() })
  } catch {
    throw new Error('Couldn’t reach Tinsel. Check your connection and try again.')
  }
  const body = await r.json().catch(() => null)
  if (!r.ok || !body?.recipe) throw new Error(body?.error || 'Recipe search didn’t work. Try again, or paste a link.')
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
