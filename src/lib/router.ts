import { useEffect, useState } from 'react'
import { base } from './event'

export type Route = 'gigs' | 'plan' | 'person' | 'playlist' | 'host'
const ROUTES: Route[] = ['gigs', 'plan', 'person', 'playlist', 'host']

function current(): Route {
  const p = location.pathname.slice(base.length).replace(/^\/+|\/+$/g, '') as Route
  return ROUTES.includes(p) ? p : 'gigs'
}

export function navigate(to: Route) {
  const path = base + '/' + to
  if (location.pathname === path) return
  history.pushState(null, '', path + location.search)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function useRoute(): Route {
  const [r, setR] = useState(current)
  useEffect(() => {
    const on = () => setR(current())
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  return r
}
