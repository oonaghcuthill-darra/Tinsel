import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import '@fontsource/baloo-2/latin-500.css'
import '@fontsource/baloo-2/latin-700.css'
import '@fontsource/baloo-2/latin-800.css'
import './styles.css'
import { App } from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {/* Vercel Web Analytics: page views only, no cookies. The address is sent without
        its query string, so the secret host link (?host=PIN) is never recorded. */}
    <Analytics beforeSend={(e) => ({ ...e, url: e.url.split(/[?#]/)[0] })} />
  </StrictMode>,
)
