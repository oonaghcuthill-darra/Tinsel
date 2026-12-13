/** Read from a pasted recipe link. Ingredients and steps are empty when only the link was saved. */
export type Recipe = { url: string; title: string; site: string; serves: string | null; ingredients: string[]; steps: string[] }

export type Block = { id: string; name: string; startsAt: string | null; position: number }

export type Gig = {
  id: string
  blockId: string
  group: string
  emoji: string
  title: string
  detail: string
  position: number
  suggested: string[]
  takenBy: string | null
  wasTitle: string | null
  recipe?: Recipe | null
}

export type Item = { id: string; gigId: string; text: string; position: number; done: boolean }
export type Extra = { id: string; person: string; text: string; done: boolean }
export type Idea = { id: string; gigId: string; text: string; emoji: string | null; by: string; createdAt: string; votes: string[]; recipe?: Recipe | null }

export type EventInfo = { name: string; hostName: string | null }

export type Snapshot = {
  /** The event itself: its name and who's hosting. */
  event: EventInfo
  blocks: Block[]
  gigs: Gig[]
  items: Item[]
  extras: Extra[]
  ideas: Idea[]
  crew: string[]
  /** Plan-wide settings: spotify_playlist, swap_mode, weather_place ("Name|lat|lon|Time/Zone"), secret_santa (the budget). */
  settings: Record<string, string>
}

export type GigDraft = Omit<Gig, 'id' | 'takenBy' | 'wasTitle' | 'position'> & {
  id: string | null
  position: number | null
  wasTitle: string | null
}

/** What the app needs from a backend. Supabase in production, an in-memory store in demo mode. */
export interface Api {
  mode: 'live' | 'demo'
  load(): Promise<Snapshot>
  /** Calls back whenever anyone changes anything. Returns an unsubscribe function. */
  subscribe(onChange: () => void): () => void

  /** First come, first served. Resolves with whoever holds the gig afterwards. */
  claim(gigId: string, name: string): Promise<string | null>
  unclaim(gigId: string, name: string): Promise<boolean>
  setItemDone(id: string, done: boolean): Promise<void>
  addExtra(person: string, text: string): Promise<void>
  setExtraDone(id: string, done: boolean): Promise<void>
  removeExtra(id: string, person: string): Promise<void>
  addIdea(gigId: string, text: string, emoji: string | null, by: string, recipe?: Recipe | null): Promise<void>
  toggleVote(ideaId: string, voter: string): Promise<void>
  /** Whoever suggested an idea can delete it, and the host can delete any. Resolves false otherwise. */
  removeIdea(ideaId: string, by: string, pin?: string): Promise<boolean>
  /** Swap the gig straight away, if the host's swap setting allows this person. Resolves false when it doesn't. */
  swapNow(gigId: string, text: string, emoji: string | null, by: string, recipe: Recipe | null, pin?: string): Promise<boolean>

  /** Host-only calls. Each resolves false when the PIN is wrong. */
  hostCheck(pin: string): Promise<boolean>
  hostSwapIn(pin: string, ideaId: string): Promise<boolean>
  hostSetTaker(pin: string, gigId: string, name: string | null): Promise<boolean>
  hostSaveGig(pin: string, gig: GigDraft): Promise<boolean>
  hostDeleteGig(pin: string, gigId: string): Promise<boolean>
  hostSaveBlock(pin: string, block: Block): Promise<boolean>
  hostAddItem(pin: string, gigId: string, text: string): Promise<boolean>
  hostRemoveItem(pin: string, itemId: string): Promise<boolean>
  hostSetCrew(pin: string, names: string[]): Promise<boolean>
  /** Empty value clears the setting. */
  /** Blank clears it, and guests see "the host". */
  hostSetHostName(pin: string, name: string): Promise<boolean>
  hostSetSetting(pin: string, key: 'spotify_playlist' | 'swap_mode' | 'weather_place' | 'secret_santa', value: string): Promise<boolean>
}

/** Who can swap a gig straight away. Everyone else suggests and votes. */
export type SwapMode = 'host' | 'owners' | 'everyone'
