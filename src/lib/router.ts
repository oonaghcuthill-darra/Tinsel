import { useEffect, useState } from 'react'

export type Route = 'gigs' | 'plan' | 'person' | 'playlist' | 'host'
const ROUTES: Route[] = ['gigs', 'plan', 'person', 'playlist', 'host']

function current(): Route {
  const p = location.pathname.replace(/^\/+|\/+$/g, '') as Route
  return ROUTES.includes(p) ? p : 'gigs'
}

export function navigate(to: Route) {
  if (current() === to && location.pathname !== '/') return
  history.pushState(null, '', '/' + to + location.search)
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
