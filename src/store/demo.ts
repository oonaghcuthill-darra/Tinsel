import type { Api, Item, Recipe, Snapshot } from '../types'
import { lc } from '../lib/names'
import { parsePlace } from '../lib/weather'
import { seedSnapshot } from './seed'

/**
 * Demo mode: runs on seed.json with no backend. State is kept in localStorage,
 * and other tabs on the same device stay in sync. The host PIN is "tinsel".
 */
const KEY = 'tinsel.demo.v1'
const DEMO_PIN = 'tinsel'

export function demoApi(): Api {
  let state: Snapshot = read()
  const listeners = new Set<() => void>()
  let n = Date.now()
  const id = () => String(n++)

  function read(): Snapshot {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) {
        const saved = JSON.parse(raw)
        // Demo state saved before events: fill in what it's missing.
        const seed = seedSnapshot()
        return { ...seed, ...saved, event: saved.event ?? seed.event, settings: saved.settings ?? seed.settings }
      }
    } catch {
      /* fall through */
    }
    return seedSnapshot()
  }
  function write(fn: (s: Snapshot) => void) {
    fn(state)
    localStorage.setItem(KEY, JSON.stringify(state))
    listeners.forEach((l) => l())
  }
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    state = read()
    listeners.forEach((l) => l())
  })
  const host = (pin: string) => pin === DEMO_PIN
  /** A swap's shopping list comes from its recipe, like the database does. */
  const listFrom = (gigId: string, r: Recipe | null | undefined): Item[] =>
    (r?.ingredients ?? [])
      .map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 60)
      .map((text, position) => ({ id: id(), gigId, text, position, done: false }))
  const gig = (gid: string) => state.gigs.find((g) => g.id === gid)

  return {
    mode: 'demo',
    load: async () => structuredClone(state),
    subscribe(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    async claim(gigId, name) {
      const g = gig(gigId)
      if (!g) return null
      if (!g.takenBy) write(() => (g.takenBy = name))
      return g.takenBy
    },
    async unclaim(gigId, name) {
      const g = gig(gigId)
      if (!g?.takenBy || !lc(g.takenBy, name)) return false
      write(() => (g.takenBy = null))
      return true
    },
    async setItemDone(iid, done) {
      write((s) => s.items.forEach((i) => i.id === iid && (i.done = done)))
    },
    async addExtra(person, text) {
      write((s) => s.extras.push({ id: id(), person, text, done: false }))
    },
    async setExtraDone(eid, done) {
      write((s) => s.extras.forEach((x) => x.id === eid && (x.done = done)))
    },
    async removeExtra(eid) {
      write((s) => (s.extras = s.extras.filter((x) => x.id !== eid)))
    },
    async addIdea(gigId, text, emoji, by, recipe) {
      write((s) => s.ideas.push({ id: id(), gigId, text, emoji, by, createdAt: new Date().toISOString(), votes: [by], recipe: recipe ?? null }))
    },
    async toggleVote(ideaId, voter) {
      write((s) => {
        const x = s.ideas.find((i) => i.id === ideaId)
        if (!x) return
        x.votes = x.votes.some((v) => lc(v, voter)) ? x.votes.filter((v) => !lc(v, voter)) : [...x.votes, voter]
      })
    },
    hostCheck: async (pin) => host(pin),
    async removeIdea(ideaId, by, pin) {
      const x = state.ideas.find((i) => i.id === ideaId)
      if (!x) return true
      if (!lc(x.by, by) && !(pin && host(pin))) return false
      write((s) => (s.ideas = s.ideas.filter((i) => i.id !== ideaId)))
      return true
    },
    async swapNow(gigId, text, emoji, by, recipe, pin) {
      const g = gig(gigId)
      if (!g) throw new Error('No such gig')
      const mode = state.settings.swap_mode ?? 'host'
      if (!(mode === 'everyone' || (mode === 'owners' && g.takenBy && lc(g.takenBy, by)) || (pin && host(pin)))) return false
      write((s) => {
        const x = s.gigs.find((i) => i.id === gigId)!
        x.wasTitle = x.wasTitle || x.title
        x.title = text
        if (emoji) x.emoji = emoji
        x.recipe = recipe
        s.ideas = s.ideas.filter((i) => i.gigId !== gigId)
        s.items = [...s.items.filter((i) => i.gigId !== gigId), ...listFrom(gigId, recipe)]
      })
      return true
    },
    async hostSwapIn(pin, ideaId) {
      if (!host(pin)) return false
      write((s) => {
        const x = s.ideas.find((i) => i.id === ideaId)
        const g = x && gig(x.gigId)
        if (!x || !g) return
        g.wasTitle = g.wasTitle || g.title
        g.title = x.text
        if (x.emoji) g.emoji = x.emoji
        g.recipe = x.recipe ?? null
        s.ideas = s.ideas.filter((i) => i.gigId !== g.id)
        s.items = [...s.items.filter((i) => i.gigId !== g.id), ...listFrom(g.id, g.recipe)]
      })
      return true
    },
    async hostSetTaker(pin, gigId, name) {
      if (!host(pin)) return false
      write(() => {
        const g = gig(gigId)
        if (g) g.takenBy = name
      })
      return true
    },
    async hostSaveGig(pin, d) {
      if (!host(pin)) return false
      write((s) => {
        const ex = d.id ? gig(d.id) : undefined
        const position = d.position ?? Math.max(-1, ...s.gigs.filter((g) => g.blockId === d.blockId).map((g) => g.position)) + 1
        if (ex) Object.assign(ex, { ...d, id: ex.id, position, takenBy: ex.takenBy })
        else s.gigs.push({ ...d, id: 'gig-' + id(), position, takenBy: null })
      })
      return true
    },
    async hostDeleteGig(pin, gigId) {
      if (!host(pin)) return false
      write((s) => {
        s.gigs = s.gigs.filter((g) => g.id !== gigId)
        s.items = s.items.filter((i) => i.gigId !== gigId)
        s.ideas = s.ideas.filter((i) => i.gigId !== gigId)
      })
      return true
    },
    async hostSaveBlock(pin, b) {
      if (!host(pin)) return false
      write((s) => {
        const ex = s.blocks.find((x) => x.id === b.id)
        if (ex) Object.assign(ex, b)
      })
      return true
    },
    async hostAddItem(pin, gigId, text) {
      if (!host(pin)) return false
      write((s) => {
        const pos = Math.max(-1, ...s.items.filter((i) => i.gigId === gigId).map((i) => i.position)) + 1
        s.items.push({ id: id(), gigId, text, position: pos, done: false })
      })
      return true
    },
    async hostRemoveItem(pin, itemId) {
      if (!host(pin)) return false
      write((s) => (s.items = s.items.filter((i) => i.id !== itemId)))
      return true
    },
    async hostSetSetting(pin, key, value) {
      if (!host(pin)) return false
      const v = value.trim()
      if (key === 'spotify_playlist' && v && !/^https:\/\/(open\.spotify\.com|spotify\.link)\/\S*$/.test(v)) throw new Error('That doesn’t look like a Spotify link')
      if (key === 'swap_mode' && v && !['host', 'owners', 'everyone'].includes(v)) throw new Error('Unknown swap setting')
      if (key === 'weather_place' && v && !parsePlace(v)) throw new Error('That place doesn’t look right')
      write((s) => {
        if (v) s.settings[key] = key === 'secret_santa' ? v.slice(0, 30) : v
        else delete s.settings[key]
      })
      return true
    },
    async hostSetHostName(pin, name) {
      if (!host(pin)) return false
      write((s) => (s.event.hostName = name.replace(/\s+/g, ' ').trim().slice(0, 20) || null))
      return true
    },
    async hostSetCrew(pin, names) {
      if (!host(pin)) return false
      write((s) => (s.crew = names))
      return true
    },
  }
}
