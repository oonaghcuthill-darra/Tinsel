import { createContext, useContext } from 'react'
import type { Api, Snapshot } from './types'

export type Ctx = {
  snap: Snapshot
  api: Api
  /** The person using this device, or '' if they skipped. */
  me: string
  /** Name to write with, so anonymous guests still show as someone. */
  actor: string
  /** The host PIN when this device is unlocked as host, else ''. */
  hostPin: string
  write: <T>(fn: () => Promise<T>, optimistic?: (s: Snapshot) => Snapshot) => Promise<T>
  say: (msg: string) => void
  openSwap: (gigId: string) => void
  /** Go to this gig's card on the Gigs page. */
  openGig: (gigId: string) => void
  openEditor: (gigId: string | null, blockId?: string) => void
  mode: Api['mode']
}

export const TinselContext = createContext<Ctx | null>(null)

export function useTinselCtx(): Ctx {
  const c = useContext(TinselContext)
  if (!c) throw new Error('No Tinsel context')
  return c
}

/** Turn an error into something a guest can act on. */
export function oops(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/fetch|network|load failed/i.test(m)) return 'Couldn’t reach the plan. Check your connection and try again.'
  return m.length < 80 ? m : 'Something went wrong. Try again.'
}

/** Who's hosting, for sentences: "Jill" or, with no name set, "the host". */
export const hostName = (snap: { event: { hostName: string | null } }) => snap.event.hostName || 'the host'
