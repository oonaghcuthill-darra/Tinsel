/**
 * Which Christmas this is. Every event lives at /e/<code>/..., and the code is the
 * only key to it, so it stays out of analytics, logs and anywhere else it might leak.
 */
const m = location.pathname.match(/^\/e\/([A-Za-z0-9_-]{16,64})(?=\/|$)/)

export const eventCode: string | null = m ? m[1] : null

/** The start of every address in this event, e.g. "/e/abc123…". Empty without one. */
export const base = eventCode ? `/e/${eventCode}` : ''

/** A localStorage key for this event, so two Christmases on one phone keep their own name and PIN. */
export const localKey = (k: string) => (eventCode ? `tinsel.${eventCode}.${k}` : `tinsel.${k}`)

/** Hides the event code in an address, for analytics. */
export const redact = (url: string) => url.replace(/\/e\/[A-Za-z0-9_-]+/, '/e/event')

// Before events, a phone kept one name, one "seen" flag and one host PIN. Move them into
// the first event opened on this phone, which for the family is their own Christmas.
const LEGACY = ['name', 'seen', 'host']
if (eventCode) {
  try {
    for (const k of LEGACY) {
      const old = localStorage.getItem(`tinsel.${k}`)
      if (old === null) continue
      if (localStorage.getItem(localKey(k)) === null) localStorage.setItem(localKey(k), old)
      localStorage.removeItem(`tinsel.${k}`)
    }
  } catch {
    /* private mode */
  }
}
