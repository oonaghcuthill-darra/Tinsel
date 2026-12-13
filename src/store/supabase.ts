import { createClient } from '@supabase/supabase-js'
import type { Api, Snapshot } from '../types'

type Row = Record<string, any>

/** Thrown by load() when the link's code matches no event. */
export class NotFound extends Error {}

/**
 * Live mode for one event. Reads and writes are checked database functions that take the
 * event's code; the tables themselves are closed. Live updates come as a ping on the
 * event's own Realtime channel.
 */
export function supabaseApi(url: string, key: string, code: string): Api {
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

  async function rpc<T>(fn: string, args: Row): Promise<T> {
    const { data, error } = await db.rpc(fn, { p_event: code, ...args })
    if (error) throw new Error(error.message)
    return data as T
  }
  const num = (id: string) => Number(id)

  return {
    mode: 'live',
    async load(): Promise<Snapshot> {
      const snap = await rpc<Record<string, Row[]> | null>('event_snapshot', {})
      if (!snap) throw new NotFound('No event with that link')
      const { blocks, gigs, items, extras, ideas, votes, people, settings } = snap
      const event = snap.event as unknown as Row
      return {
        event: { name: event.name, hostName: event.hostName ?? null },
        blocks: blocks.map((b) => ({ id: b.id, name: b.name, startsAt: b.starts_at, position: b.position })),
        gigs: gigs.map((g) => ({
          id: g.id,
          blockId: g.block_id,
          group: g.group_label,
          emoji: g.emoji,
          title: g.title,
          detail: g.detail,
          position: g.position,
          suggested: g.suggested ?? [],
          takenBy: g.taken_by,
          wasTitle: g.was_title,
          recipe: g.recipe ?? null,
        })),
        items: items.map((i) => ({ id: String(i.id), gigId: i.gig_id, text: i.text, position: i.position, done: i.done })),
        extras: extras.map((x) => ({ id: String(x.id), person: x.person, text: x.text, done: x.done })),
        ideas: ideas.map((x) => ({
          id: String(x.id),
          gigId: x.gig_id,
          text: x.text,
          emoji: x.emoji,
          by: x.by,
          createdAt: x.created_at,
          votes: votes.filter((v) => v.idea_id === x.id).map((v) => v.voter),
          recipe: x.recipe ?? null,
        })),
        crew: people.filter((p) => p.kind === 'crew').map((p) => p.name),
        settings: Object.fromEntries(settings.map((x) => [x.key, x.value])),
      }
    },
    subscribe(onChange) {
      const ch = db
        .channel('tinsel:' + code)
        .on('broadcast', { event: 'changed' }, () => onChange())
        // Catch up on anything missed while the socket was down (phones sleep a lot).
        .subscribe((status) => status === 'SUBSCRIBED' && onChange())
      return () => {
        db.removeChannel(ch)
      }
    },
    claim: (gigId, name) => rpc('claim_gig', { p_gig: gigId, p_name: name }),
    unclaim: (gigId, name) => rpc('unclaim_gig', { p_gig: gigId, p_name: name }),
    setItemDone: (id, done) => rpc('set_item_done', { p_id: num(id), p_done: done }),
    addExtra: (person, text) => rpc('add_extra', { p_person: person, p_text: text }),
    setExtraDone: (id, done) => rpc('set_extra_done', { p_id: num(id), p_done: done }),
    removeExtra: (id, person) => rpc('remove_extra', { p_id: num(id), p_person: person }),
    addIdea: (gigId, text, emoji, by, recipe) => rpc('add_idea', { p_gig: gigId, p_text: text, p_emoji: emoji, p_by: by, ...(recipe ? { p_recipe: recipe } : {}) }),
    toggleVote: (ideaId, voter) => rpc('toggle_vote', { p_idea: num(ideaId), p_voter: voter }),

    hostCheck: (pin) => rpc('host_check', { p_pin: pin }),
    removeIdea: (ideaId, by, pin) => rpc('remove_idea', { p_idea: num(ideaId), p_by: by, ...(pin ? { p_pin: pin } : {}) }),
    swapNow: (gigId, text, emoji, by, recipe, pin) =>
      rpc('swap_now', { p_gig: gigId, p_text: text, p_emoji: emoji, p_by: by, p_recipe: recipe, ...(pin ? { p_pin: pin } : {}) }),
    hostSwapIn: (pin, ideaId) => rpc('host_swap_in', { p_pin: pin, p_idea: num(ideaId) }),
    hostSetTaker: (pin, gigId, name) => rpc('host_set_taker', { p_pin: pin, p_gig: gigId, p_name: name }),
    hostSaveGig: (pin, gig) => rpc('host_save_gig', { p_pin: pin, p_gig: gig }),
    hostDeleteGig: (pin, gigId) => rpc('host_delete_gig', { p_pin: pin, p_gig: gigId }),
    hostSaveBlock: (pin, b) => rpc('host_save_block', { p_pin: pin, p_id: b.id, p_name: b.name, p_starts_at: b.startsAt, p_position: b.position }),
    hostAddItem: (pin, gigId, text) => rpc('host_add_item', { p_pin: pin, p_gig: gigId, p_text: text }),
    hostRemoveItem: (pin, itemId) => rpc('host_remove_item', { p_pin: pin, p_id: num(itemId) }),
    hostSetCrew: (pin, names) => rpc('host_set_crew', { p_pin: pin, p_names: names }),
    hostSetHostName: (pin, name) => rpc('host_set_host_name', { p_pin: pin, p_name: name }),
    hostSetSetting: (pin, key, value) => rpc('host_set_setting', { p_pin: pin, p_key: key, p_value: value }),
  }
}
