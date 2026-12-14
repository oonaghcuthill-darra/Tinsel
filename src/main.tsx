import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-700.css'
import '@fontsource/stack-sans-headline/latin-700.css'
import './styles.css'
import { App } from './App'
import { Masthead } from './components/Masthead'
import { Bought } from './pages/Bought'
import { Setup } from './pages/Setup'
import { eventCode, redact } from './lib/event'
import { live } from './store'

/** Live, but the address has no event in it: there's nothing to show without the host's link. */
function NoLink() {
  return (
    <div id="app">
      <Masthead />
      <div className="empty" role="status">
        <div className="emo" aria-hidden="true">
          🎄
        </div>
        This link is missing its Christmas.
        <br />
        Open the link your host sent you.
      </div>
    </div>
  )
}

// The family's own address. Vercel serves the page itself at "/" before any rewrite runs, so
// the server redirect in vercel.json never sees it. Without a code here, go through the same
// redirect (api/home.ts), which knows the family's code. Keep in step with vercel.json.
const HOME_HOST = 'tinsel-chrissy.vercel.app'
const path = location.pathname.replace(/\/+$/, '')
const setup = !eventCode && path === '/new'
const bought = !eventCode && path === '/bought'
const toHome = live && !eventCode && !setup && !bought && location.hostname === HOME_HOST

if (toHome) {
  const q = new URLSearchParams(location.search)
  const to = location.pathname.replace(/^\/+|\/+$/g, '')
  if (to) q.set('to', to)
  location.replace('/api/home' + (q.size ? '?' + q : ''))
} else createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {setup ? <Setup /> : bought ? <Bought /> : live && !eventCode ? <NoLink /> : <App />}
    {/* Vercel Web Analytics: page views only, no cookies. The address is sent without its
        query string (so the secret host link, ?host=PIN, is never recorded) and with the
        event's code hidden. */}
    <Analytics beforeSend={(e) => ({ ...e, url: redact(e.url.split(/[?#]/)[0]) })} />
  </StrictMode>,
)
