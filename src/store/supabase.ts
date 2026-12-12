import { createClient } from '@supabase/supabase-js'
import type { Api, Snapshot } from '../types'

type Row = Record<string, any>

/** Live mode: Postgres for data, Realtime for live updates. Every write is a checked database function. */
export function supabaseApi(url: string, key: string): Api {
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

  async function rpc<T>(fn: string, args: Row): Promise<T> {
    const { data, error } = await db.rpc(fn, args)
    if (error) throw new Error(error.message)
    return data as T
  }
  async function all(table: string, order: string): Promise<Row[]> {
    const { data, error } = await db.from(table).select('*').order(order)
    if (error) throw new Error(error.message)
    return data ?? []
  }
  const num = (id: string) => Number(id)

  return {
    mode: 'live',
    async load(): Promise<Snapshot> {
      const [blocks, gigs, items, extras, ideas, votes, people, settings] = await Promise.all([
        all('blocks', 'position'),
        all('gigs', 'position'),
        all('shopping_items', 'position'),
        all('extras', 'created_at'),
        all('swap_ideas', 'created_at'),
        all('swap_votes', 'idea_id'),
        all('people', 'position'),
        // Settings arrived in a later migration. Until it's run, carry on without them.
        all('settings', 'key').catch(() => [] as Row[]),
      ])
      return {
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
        .channel('tinsel')
        .on('postgres_changes', { event: '*', schema: 'public' }, () => onChange())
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
    // The recipe goes only when there is one, so ideas still work before the recipes migration runs.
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
    hostSetSetting: (pin, key, value) => rpc('host_set_setting', { p_pin: pin, p_key: key, p_value: value }),
  }
}
