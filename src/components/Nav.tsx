import type { JSX } from 'react'
import { base } from '../lib/event'
import { navigate, type Route } from '../lib/router'

const ICONS: Record<Route, JSX.Element> = {
  gigs: (
    <>
      <rect x="3.5" y="8" width="17" height="4.5" rx="1.2" />
      <path d="M5 12.5V20h14v-7.5M12 8v12M12 8C9.5 8 8 7 8 5.8a1.9 1.9 0 0 1 3.4-1.1C11.9 5.3 12 8 12 8Zm0 0c2.5 0 4-1 4-2.2a1.9 1.9 0 0 0-3.4-1.1C12.1 5.3 12 8 12 8Z" />
    </>
  ),
  plan: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c.6-3.4 3.2-5.5 7-5.5s6.4 2.1 7 5.5Z" />
    </>
  ),
  playlist: (
    <>
      <path d="M9 18V5.5l11-2V16" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </>
  ),
  host: <path d="M12 3.5l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.4l-5.1 2.7 1-5.6-4.1-4 5.7-.8Z" />,
}
const LABELS: Record<Route, string> = { gigs: 'Gigs', plan: 'Plan', person: 'By person', playlist: 'Playlist', host: 'Host' }

export function Nav({ route, host }: { route: Route; host: boolean }) {
  const tabs: Route[] = host || route === 'host' ? ['gigs', 'plan', 'person', 'playlist', 'host'] : ['gigs', 'plan', 'person', 'playlist']
  return (
    <nav id="views" aria-label="Pages">
      {tabs.map((t) => (
        <a
          key={t}
          href={base + '/' + t}
          className={route === t ? 'on' : ''}
          aria-current={route === t ? 'page' : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return
            e.preventDefault()
            navigate(t)
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {ICONS[t]}
          </svg>
          {LABELS[t]}
        </a>
      ))}
    </nav>
  )
}
