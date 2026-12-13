import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const db = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null

export const canSetUp = !!db

export type LinkStatus = 'ready' | 'used' | 'unknown'

/** Whether a setup link can still make a Christmas. */
export async function setupStatus(token: string): Promise<LinkStatus> {
  if (!db) throw new Error('Setup needs the live database.')
  const { data, error } = await db.rpc('setup_status', { p_token: token })
  if (error) throw new Error('Couldn’t check the link. Try again.')
  return data as LinkStatus
}

/**
 * Makes the Christmas and resolves with its code. For a link that's already been used, the PIN
 * it was set up with gives the same code back.
 */
export async function setUp(token: string, f: { name: string; hostName: string; pin: string; starter: boolean }): Promise<string> {
  if (!db) throw new Error('Setup needs the live database.')
  const { data, error } = await db.rpc('setup_event', { p_token: token, p_name: f.name, p_host_name: f.hostName, p_pin: f.pin, p_starter: f.starter })
  if (error) throw new Error(error.message || 'Couldn’t set it up. Try again.')
  return data as string
}
