import type { Block, Gig } from '../types'

export const lc = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Split free text like "Dee / Paul" or "Dee & Paul, Jo" into names. */
export function splitNames(s: string): string[] {
  return s
    .split(/[\/&,]/)
    .map((x) => x.trim())
    .filter(Boolean)
}

export const joinNames = (names: string[]) => names.join(' / ')

export function isMe(me: string, name: string | null | undefined): boolean {
  if (!me || !name) return false
  return splitNames(name).some((p) => lc(p, me))
}

export const suggestedForMe = (me: string, g: Gig) => g.suggested.some((s) => isMe(me, s))

/** Who a gig belongs to: the taker once taken, otherwise the suggested people. */
export const owners = (g: Gig) => (g.takenBy ? [g.takenBy] : g.suggested)

export function kind(g: Gig): 'Drinks' | 'Dessert' | 'Kids' | 'Food' {
  if (/drinks/i.test(g.group)) return 'Drinks'
  if (/^dessert/i.test(g.group)) return 'Dessert'
  if (/^kids/i.test(g.group)) return 'Kids'
  return 'Food'
}

export const timeLabel = (b: Block) => b.startsAt || 'Time TBC'

/** Gigs in run sheet order: by block position, then gig position. */
export function orderGigs(blocks: Block[], gigs: Gig[]): Gig[] {
  const bp = new Map(blocks.map((b) => [b.id, b.position]))
  return [...gigs].sort((a, b) => (bp.get(a.blockId) ?? 999) - (bp.get(b.blockId) ?? 999) || a.position - b.position || a.title.localeCompare(b.title))
}

/** First grapheme of a string, so an emoji field only keeps one emoji. */
export function glyph(s: string): string {
  if (!s) return ''
  try {
    const seg = new Intl.Segmenter()
    for (const x of seg.segment(s)) return x.segment
  } catch {
    /* older browsers */
  }
  return Array.from(s)[0] ?? ''
}

export const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 20)
