import type { Api } from '../types'
import { eventCode } from '../lib/event'
import { demoApi } from './demo'
import { supabaseApi } from './supabase'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Live needs a database and an event link. Without a database it runs the demo. */
export const live = !!(url && key)
export const api: Api = live && eventCode ? supabaseApi(url!, key!, eventCode) : demoApi()
