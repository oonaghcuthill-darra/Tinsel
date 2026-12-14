import { useEffect } from 'react'
import { Masthead } from '../components/Masthead'

/** /bought: where Kit sends someone after they buy Tinsel. Kit emails their setup link. */
export function Bought() {
  useEffect(() => {
    // Ask the server to check Kit for the sale now, rather than waiting for the daily check.
    // Kit can take a moment to list a new sale, so ask again a little later. Nothing to show
    // either way: the link arrives by email.
    const tries = [0, 20_000, 60_000].map((ms) =>
      setTimeout(() => void fetch('/api/kit', { method: 'POST' }).catch(() => {}), ms),
    )
    return () => tries.forEach(clearTimeout)
  }, [])

  return (
    <div id="app">
      <Masthead />
      <main className="page" aria-label="Thanks for buying Tinsel">
        <h2 className="pt2">Thanks for buying Tinsel 🎄</h2>
        <p className="sum">
          Your setup link is on its way to the email you paid with. It can take a few minutes.
        </p>
        <p className="sum">Open it to name your Christmas, pick your host PIN and get your links to share.</p>
        <p className="note">Can’t see it? Check your spam or promotions folder.</p>
      </main>
    </div>
  )
}
