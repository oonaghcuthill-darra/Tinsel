// GET /api/recipe?url=<recipe page>
// Reads a recipe page and returns its ingredients and method. Most recipe sites
// publish these as schema.org Recipe data (JSON-LD) for search engines, which is
// what this reads. It only ever returns the parsed recipe, never the page itself.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { isIP } from 'node:net'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import type { Readable } from 'node:stream'

export type Recipe = { url: string; title: string; site: string; serves: string | null; ingredients: string[]; steps: string[] }

const MAX_BYTES = 3_000_000
const TIMEOUT_MS = 9000
const UA = 'Mozilla/5.0 (compatible; TinselRecipeReader/1.0; reads recipe data for a private party plan)'

export class RecipeError extends Error {
  status: number
  constructor(message: string, status = 422) {
    super(message)
    this.status = status
  }
}

// ---------------------------------------------------------------------------
// Parsing

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔',
  deg: '°', ndash: '–', mdash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', times: '×', eacute: 'é', egrave: 'è',
  aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', reg: '®', trade: '™', copy: '©',
}

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    return NAMED[e.toLowerCase()] ?? m
  })
}

/** Plain text: no tags, entities decoded, spaces tidied, no em dashes. */
export function tidy(s: unknown, max: number): string {
  if (typeof s !== 'string' && typeof s !== 'number') return ''
  let t = String(s).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ')
  t = decode(decode(t)) // some sites encode twice
  t = t.replace(/<[^>]*>/g, ' ').replace(/\s*—\s*/g, ' – ').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t
}

const asArray = (x: unknown): unknown[] => (Array.isArray(x) ? x : x == null ? [] : [x])

function isRecipe(node: Record<string, unknown>): boolean {
  return asArray(node['@type']).some((t) => typeof t === 'string' && /(^|[/#:])recipe$/i.test(t))
}

function findRecipe(x: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 6 || x == null || typeof x !== 'object') return null
  if (Array.isArray(x)) {
    for (const y of x) {
      const r = findRecipe(y, depth + 1)
      if (r) return r
    }
    return null
  }
  const node = x as Record<string, unknown>
  if (isRecipe(node)) return node
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'about', 'hasPart', 'itemListElement', 'item']) {
    const r = findRecipe(node[k], depth + 1)
    if (r) return r
  }
  return null
}

function parseJson(raw: string): unknown {
  const text = raw
    .replace(/^\s*<!--/, '')
    .replace(/-->\s*$/, '')
    .replace(/^\s*\/\/\s*<!\[CDATA\[/, '')
    .replace(/\/\/\s*\]\]>\s*$/, '')
    .trim()
  try {
    return JSON.parse(text)
  } catch {
    try {
      // Raw line breaks and tabs inside strings are common and not valid JSON.
      return JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' '))
    } catch {
      return null
    }
  }
}

function steps(x: unknown, out: string[], depth = 0): void {
  if (depth > 6 || out.length >= 40) return
  if (typeof x === 'string') {
    const parts = /<li[\s>]/i.test(x) ? x.split(/<\/?li[^>]*>/i) : x.split(/\n+|<br\s*\/?>\s*<br\s*\/?>|<\/p>/i)
    for (const p of parts) {
      const t = tidy(p, 800)
      if (t) out.push(t)
    }
    return
  }
  if (Array.isArray(x)) return void x.forEach((y) => steps(y, out, depth + 1))
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>
    if (o.itemListElement) return steps(o.itemListElement, out, depth + 1)
    const t = tidy(o.text ?? o.name ?? o.description, 800)
    if (t) out.push(t)
  }
}

function serves(x: unknown): string | null {
  for (const y of asArray(x)) {
    const t = tidy(y, 40)
    if (t) return t
  }
  return null
}

function meta(html: string, prop: string): string {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i')
  const tag = html.match(re)?.[0]
  return tag?.match(/content=["']([^"']*)["']/i)?.[1] ?? ''
}

/** The recipe in a page, or null when it has none we can read. */
export function parseRecipe(html: string, pageUrl: string): Recipe | null {
  const blocks = html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)
  let node: Record<string, unknown> | null = null
  for (const b of blocks) {
    node = findRecipe(parseJson(b[1]))
    if (node) break
  }
  if (!node) return null
  const ingredients = asArray(node.recipeIngredient ?? node.ingredients)
    .flatMap((x) => (typeof x === 'string' && x.includes('\n') ? x.split('\n') : [x]))
    .map((x) => tidy(x, 200))
    .filter(Boolean)
    .slice(0, 60)
  const method: string[] = []
  steps(node.recipeInstructions, method)
  if (!ingredients.length && !method.length) return null
  const title = tidy(node.name, 120) || tidy(meta(html, 'og:title'), 120) || tidy(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], 120)
  return { url: pageUrl, title, site: siteName(pageUrl), serves: serves(node.recipeYield ?? node.yield), ingredients, steps: method.slice(0, 40) }
}

export const siteName = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

// ---------------------------------------------------------------------------
// Fetching, safely. Only public web addresses, so the function can't be used to
// reach anything private.

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number)
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19))
    )
  }
  if (v === 6) {
    const s = ip.toLowerCase()
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isPrivateAddress(mapped[1])
    return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith('ff') || s.startsWith('64:ff9b:') || s.startsWith('2001:db8')
  }
  return true
}

export type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void

export function safeLookup(hostname: string, options: { all?: boolean } | number, cb: LookupCb) {
  dnsLookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err, '')
    const list = addrs as LookupAddress[]
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) return cb(Object.assign(new Error('Blocked address'), { code: 'EBLOCKED' }), '')
    if (typeof options === 'object' && options.all) return cb(null, list)
    cb(null, list[0].address, list[0].family)
  })
}

export function checkUrl(raw: string): URL {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    throw new RecipeError('That doesn’t look like a web link.', 400)
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new RecipeError('Recipe links start with https://', 400)
  if (u.username || u.password || u.port) throw new RecipeError('That link can’t be read.', 400)
  if (isIP(u.hostname.replace(/^\[|\]$/g, '')) || !u.hostname.includes('.') || /\.(local|internal|localhost)$/i.test(u.hostname))
    throw new RecipeError('That link can’t be read.', 400)
  return u
}

function get(u: URL, lookup: typeof safeLookup): Promise<{ status: number; location?: string; type: string; body: Readable }> {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? httpsRequest : httpRequest)(
      u,
      {
        method: 'GET',
        lookup: lookup as never,
        // A fresh connection every time, so every address goes through the check.
        agent: false,
        timeout: TIMEOUT_MS,
        headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'gzip, deflate, br', 'accept-language': 'en-AU,en;q=0.8' },
      },
      (res) => {
        const enc = String(res.headers['content-encoding'] || '').toLowerCase()
        const body: Readable = enc === 'gzip' ? res.pipe(createGunzip()) : enc === 'deflate' ? res.pipe(createInflate()) : enc === 'br' ? res.pipe(createBrotliDecompress()) : res
        resolve({ status: res.statusCode ?? 0, location: res.headers.location, type: String(res.headers['content-type'] || ''), body })
      },
    )
    req.on('timeout', () => req.destroy(new RecipeError('That site took too long to answer.', 504)))
    req.on('error', reject)
    req.end()
  })
}

function readCapped(body: Readable): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    body.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BYTES) {
        body.destroy()
        return resolve(Buffer.concat(chunks).toString('utf8'))
      }
      chunks.push(c)
    })
    body.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    body.on('error', reject)
  })
}

/** `lookup` is only swapped out by tests. */
export async function fetchRecipe(raw: string, lookup: typeof safeLookup = safeLookup): Promise<Recipe> {
  let u = checkUrl(raw)
  const first = u.toString()
  for (let hop = 0; hop < 5; hop++) {
    let r
    try {
      r = await get(u, lookup)
    } catch (e) {
      if (e instanceof RecipeError) throw e
      const code = (e as NodeJS.ErrnoException).code
      throw new RecipeError(code === 'EBLOCKED' ? 'That link can’t be read.' : code === 'ENOTFOUND' ? 'Couldn’t find that website. Check the link.' : 'Couldn’t reach that website.', 502)
    }
    if (r.status >= 300 && r.status < 400 && r.location) {
      r.body.resume()
      u = checkUrl(new URL(r.location, u).toString())
      continue
    }
    if (r.status === 401 || r.status === 403 || r.status === 429) {
      r.body.resume()
      throw new RecipeError('That site won’t let Tinsel read it. Try another recipe, or save just the link.', 502)
    }
    if (r.status !== 200) {
      r.body.resume()
      throw new RecipeError(r.status === 404 ? 'That page doesn’t exist. Check the link.' : 'Couldn’t read that page.', 502)
    }
    if (!/html|xml/i.test(r.type)) {
      r.body.resume()
      throw new RecipeError('That link isn’t a web page.', 422)
    }
    const recipe = parseRecipe(await readCapped(r.body), first)
    if (!recipe) throw new RecipeError('Couldn’t find a recipe on that page. Try another link, or save just the link.', 422)
    return recipe
  }
  throw new RecipeError('That link redirects too many times.', 502)
}

// ---------------------------------------------------------------------------

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const send = (status: number, body: unknown, cache = 'no-store') => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', cache)
    res.setHeader('x-robots-tag', 'noindex')
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'GET') return send(405, { error: 'Use GET.' })
  const link = new URL(req.url ?? '/', 'http://x').searchParams.get('url')
  if (!link) return send(400, { error: 'Paste a recipe link.' })
  try {
    const recipe = await fetchRecipe(link)
    // Recipes don't change often: let Vercel's cache answer repeats for a day.
    send(200, { recipe }, 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800')
  } catch (e) {
    const err = e instanceof RecipeError ? e : new RecipeError('Couldn’t read that recipe.', 500)
    send(err.status, { error: err.message })
  }
}
