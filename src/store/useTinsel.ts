import { useCallback, useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../types'
import { api } from './index'
import { NotFound } from './supabase'

/**
 * Holds the shared plan. Refetches the whole thing (it is small) whenever anyone
 * changes anything, and when the phone wakes up. Local edits show straight away.
 */
export function useTinsel() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lost, setLost] = useState(false)
  const pending = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  const refresh = useCallback(async () => {
    try {
      const s = await api.load()
      // A write is still in flight, so this read may be stale. Try again shortly.
      if (pending.current > 0) return void (timer.current = window.setTimeout(refresh, 150))
      setSnap(s)
      setError(null)
      setLost(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setLost(e instanceof NotFound)
    }
  }, [])

  const soon = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(refresh, 120)
  }, [refresh])

  useEffect(() => {
    refresh()
    const off = api.subscribe(soon)
    const wake = () => document.visibilityState === 'visible' && soon()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', soon)
    return () => {
      off()
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', soon)
    }
  }, [refresh, soon])

  /** Run a write. Optionally patch local state first so the screen updates instantly. */
  const write = useCallback(
    async <T,>(fn: () => Promise<T>, optimistic?: (s: Snapshot) => Snapshot): Promise<T> => {
      if (optimistic) setSnap((s) => (s ? optimistic(structuredClone(s)) : s))
      pending.current++
      try {
        return await fn()
      } finally {
        pending.current--
        soon()
      }
    },
    [soon],
  )

  return { snap, error, lost, refresh, write, mode: api.mode }
}
