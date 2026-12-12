import seed from '../../reference/seed.json'
import type { Snapshot } from '../types'

type SeedGig = { id: string; position: number; block: string; group: string; emoji: string; title: string; detail: string; suggested: string[]; shopping: string[] }
type Seed = { blocks: { id: string; name: string; startsAt: string | null }[]; crew: string[]; kids: string[]; gigs: SeedGig[] }

export function seedSnapshot(): Snapshot {
  const s = seed as Seed
  return {
    blocks: s.blocks.map((b, i) => ({ id: b.id, name: b.name, startsAt: b.startsAt, position: i })),
    gigs: s.gigs.map((g) => ({
      id: g.id,
      blockId: g.block,
      group: g.group,
      emoji: g.emoji,
      title: g.title,
      detail: g.detail,
      position: g.position,
      suggested: g.suggested,
      takenBy: null,
      wasTitle: null,
    })),
    items: s.gigs.flatMap((g) => g.shopping.map((text, i) => ({ id: `${g.id}:${i}`, gigId: g.id, text, position: i, done: false }))),
    extras: [],
    ideas: [],
    crew: [...s.crew],
    settings: {},
  }
}
