import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-700.css'
import '@fontsource/stack-sans-headline/latin-700.css'
import './styles.css'
import { App } from './App'
import { eventCode, redact } from './lib/event'
import { live } from './store'

/** Live, but the address has no event in it: there's nothing to show without the host's link. */
function NoLink() {
  return (
    <div id="app">
      <header>
        <h1>
          <span className="tn">Tinsel</span>
          <small>Pick a Chrissy gig, slide to lock it in.</small>
        </h1>
      </header>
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {live && !eventCode ? <NoLink /> : <App />}
    {/* Vercel Web Analytics: page views only, no cookies. The address is sent without its
        query string (so the secret host link, ?host=PIN, is never recorded) and with the
        event's code hidden. */}
    <Analytics beforeSend={(e) => ({ ...e, url: redact(e.url.split(/[?#]/)[0]) })} />
  </StrictMode>,
)
