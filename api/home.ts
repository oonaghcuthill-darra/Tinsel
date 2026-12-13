// GET /  and  /gigs, /plan, /person, /playlist, /host  on the family's own address.
// Sends the old link to the family's Christmas at /e/<code>/..., keeping any ?host= in it.
// The code lives only in the HOME_EVENT setting on Vercel, never in the public repo or the app.
import type { IncomingMessage, ServerResponse } from 'node:http'

const ROUTES = ['gigs', 'plan', 'person', 'playlist', 'host']

export function homeLocation(reqUrl: string, code: string | undefined): string | null {
  if (!code || !/^[A-Za-z0-9_-]{16,64}$/.test(code)) return null
  const q = new URL(reqUrl, 'http://x').searchParams
  const to = q.get('to') ?? ''
  q.delete('to')
  const rest = q.toString()
  return `/e/${code}${ROUTES.includes(to) ? '/' + to : ''}${rest ? '?' + rest : ''}`
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const to = homeLocation(req.url ?? '/', process.env.HOME_EVENT)
  res.setHeader('cache-control', 'no-store')
  res.setHeader('referrer-policy', 'no-referrer')
  res.setHeader('x-robots-tag', 'noindex')
  if (!to) {
    res.statusCode = 503
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    return res.end('Tinsel isn’t set up here yet.')
  }
  res.statusCode = 307
  res.setHeader('location', to)
  res.end()
}
