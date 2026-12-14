// POST /api/kit (from the /bought page) and GET /api/kit (Vercel's daily check).
//
// Asks Kit for its Tinsel sales. Each new sale gets one setup link, saved on the buyer's Kit
// subscriber record in the `tinsel_setup_link` custom field, and then the buyer is tagged
// "Tinsel link ready". A Kit automation on that tag emails them the link.
//
// Nothing in the request is trusted: anyone can call this, and all it does is check Kit.
// Settings in Vercel:
//   KIT_API_KEY                Kit's v4 API key.
//   SUPABASE_SERVICE_ROLE_KEY  Supabase's secret (service role) key, for the kit_* functions.
//   KIT_PRODUCT                Optional. The product's name or id in Kit. Default "Tinsel".
//   KIT_TAG                    Optional. Default "Tinsel link ready".
//   SITE_URL                   Optional. Where setup links point. Default https://tinsel-chrissy.vercel.app
import type { IncomingMessage, ServerResponse } from 'node:http'

type Json = Record<string, unknown>
type Env = Record<string, string | undefined>
type Fetch = typeof fetch

export const FIELD = 'tinsel_setup_link'
const KIT = 'https://api.kit.com/v4'

export type Sale = { id: string; email: string }

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')
const lc = (s: string) => s.toLowerCase()

/** Paid, not refunded. Kit's exact words aren't documented, so unknown ones are logged and skipped. */
export function paid(status: unknown): boolean | null {
  const s = lc(str(status))
  if (/^(paid|complete|completed|succeeded|success|fulfilled)$/.test(s)) return true
  if (/refund|cancel|fail|void|dispute|pending|unpaid/.test(s)) return false
  return null
}

/** The Tinsel sales in one page of Kit's purchases. */
export function tinselSales(purchases: unknown, product: string, log: (m: string) => void = () => {}): Sale[] {
  const want = lc(product.trim())
  const out: Sale[] = []
  for (const p of Array.isArray(purchases) ? (purchases as Json[]) : []) {
    const items = Array.isArray(p.products) ? (p.products as Json[]) : []
    const ours = items.some((i) => [i.name, i.pid, i.lid, i.id, i.product_id, i.sku].some((v) => lc(str(v)) === want))
    if (!ours) continue
    const id = str(p.id) || str(p.transaction_id)
    const sub = (p.subscriber ?? {}) as Json
    const email = lc(str(p.email_address) || str(p.email) || str(sub.email_address))
    const ok = paid(p.status)
    if (ok === null) log(`Kit sale ${id || '?'} has status "${str(p.status)}", skipped until it reads as paid`)
    if (ok && id && /^[^@\s]+@[^@\s]+$/.test(email)) out.push({ id, email })
  }
  return out
}

export class Kit {
  private key: string
  private go: Fetch
  constructor(key: string, go: Fetch = fetch) {
    this.key = key
    this.go = go
  }

  async call(path: string, init: { method?: string; body?: Json } = {}): Promise<Json> {
    const r = await this.go(KIT + path, {
      method: init.method ?? 'GET',
      headers: { 'X-Kit-Api-Key': this.key, accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(8000),
    })
    const body = (await r.json().catch(() => ({}))) as Json
    if (!r.ok) throw new Error(`Kit ${init.method ?? 'GET'} ${path.split('?')[0]}: ${r.status} ${JSON.stringify(body).slice(0, 200)}`)
    return body
  }

  /** Every purchase, a page at a time. */
  async *purchases(): AsyncGenerator<unknown[]> {
    let after = ''
    for (let page = 0; page < 50; page++) {
      const b = await this.call(`/purchases?per_page=500${after ? '&after=' + encodeURIComponent(after) : ''}`)
      yield Array.isArray(b.purchases) ? b.purchases : []
      const pg = (b.pagination ?? {}) as Json
      after = str(pg.end_cursor)
      if (!pg.has_next_page || !after) return
    }
  }

  async subscriberId(email: string): Promise<string | null> {
    const b = await this.call('/subscribers?status=all&email_address=' + encodeURIComponent(email))
    const s = Array.isArray(b.subscribers) ? (b.subscribers as Json[]) : []
    return str(s.find((x) => lc(str(x.email_address)) === email)?.id ?? s[0]?.id) || null
  }

  async tagId(name: string): Promise<string> {
    let after = ''
    for (let page = 0; page < 20; page++) {
      const b = await this.call(`/tags?per_page=500${after ? '&after=' + encodeURIComponent(after) : ''}`)
      const hit = (Array.isArray(b.tags) ? (b.tags as Json[]) : []).find((t) => lc(str(t.name)) === lc(name))
      if (hit) return str(hit.id)
      const pg = (b.pagination ?? {}) as Json
      after = str(pg.end_cursor)
      if (!pg.has_next_page || !after) break
    }
    const made = await this.call('/tags', { method: 'POST', body: { name } })
    return str(((made.tag ?? made) as Json).id)
  }

  /** Make the custom field the link goes in, if Kit doesn't have it yet. */
  async ensureField(): Promise<void> {
    const b = await this.call('/custom_fields?per_page=500')
    const have = (Array.isArray(b.custom_fields) ? (b.custom_fields as Json[]) : []).some((f) => str(f.key) === FIELD || lc(str(f.label)) === FIELD)
    if (!have) await this.call('/custom_fields', { method: 'POST', body: { label: FIELD } })
  }

  /** Save the link on the buyer and tag them, which starts the Kit email. */
  async deliver(email: string, link: string, tag: string): Promise<void> {
    const id = await this.subscriberId(email)
    if (!id) throw new Error('Kit has no subscriber for a Tinsel buyer yet')
    await this.call(`/subscribers/${encodeURIComponent(id)}`, { method: 'PUT', body: { email_address: email, fields: { [FIELD]: link } } })
    // Someone buying a second Christmas already has the tag, and adding it again wouldn't start
    // the email. So take it off first (not there is fine).
    await this.call(`/tags/${encodeURIComponent(tag)}/subscribers/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {})
    await this.call(`/tags/${encodeURIComponent(tag)}/subscribers`, { method: 'POST', body: { email_address: email } })
  }
}

export class Db {
  private base: string
  private key: string
  private go: Fetch
  constructor(base: string, key: string, go: Fetch = fetch) {
    this.base = base
    this.key = key
    this.go = go
  }

  async rpc(fn: string, args: Json = {}): Promise<unknown> {
    // New Supabase secret keys (sb_secret_...) go in apikey only; older JWT keys go in both.
    const auth: Record<string, string> = this.key.startsWith('sb_') ? {} : { authorization: 'Bearer ' + this.key }
    const r = await this.go(this.base.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: this.key, ...auth, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(5000),
    })
    const body = await r.json().catch(() => null)
    if (!r.ok) throw new Error(`Database ${fn}: ${r.status} ${JSON.stringify(body).slice(0, 200)}`)
    return body
  }
  due = async () => (await this.rpc('kit_sync_due')) === true
  take = async (s: Sale) => ((await this.rpc('kit_take_sale', { p_purchase: s.id, p_email: s.email })) as { token: string; delivered: boolean }[])[0]
  delivered = (id: string) => this.rpc('kit_sale_delivered', { p_purchase: id })
}

export type Result = { checked: boolean; sales: number; sent: number; failed: number }

/** Check Kit once. Safe to run any number of times: a sale only ever gets one link. */
export async function sync(kit: Kit, db: Db, env: Env, log: (m: string) => void = console.log): Promise<Result> {
  const res: Result = { checked: false, sales: 0, sent: 0, failed: 0 }
  if (!(await db.due())) return res
  res.checked = true
  const product = env.KIT_PRODUCT?.trim() || 'Tinsel'
  const site = (env.SITE_URL?.trim() || 'https://tinsel-chrissy.vercel.app').replace(/\/+$/, '')
  let tag = ''
  for await (const page of kit.purchases()) {
    for (const sale of tinselSales(page, product, log)) {
      res.sales++
      try {
        const row = await db.take(sale)
        if (!row || row.delivered) continue
        if (!tag) {
          await kit.ensureField()
          tag = await kit.tagId(env.KIT_TAG?.trim() || 'Tinsel link ready')
        }
        await kit.deliver(sale.email, `${site}/new?t=${row.token}`, tag)
        await db.delivered(sale.id)
        res.sent++
      } catch (e) {
        // Left undelivered, so the next check tries again.
        res.failed++
        log(`Kit sale ${sale.id}: ${e instanceof Error ? e.message : e}`)
      }
    }
  }
  if (!res.sales) log(`Kit: no paid sales of "${product}" found yet`)
  return res
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const send = (status: number, body: unknown) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-robots-tag', 'noindex')
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'GET' && req.method !== 'POST') return send(405, { error: 'Use POST.' })
  const env = process.env
  const base = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL
  if (!env.KIT_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !base) return send(503, { error: 'Kit isn’t set up here yet.' })
  try {
    // Only says whether it worked, never who bought.
    const r = await sync(new Kit(env.KIT_API_KEY), new Db(base, env.SUPABASE_SERVICE_ROLE_KEY), env)
    send(200, { ok: r.failed === 0, checked: r.checked })
  } catch (e) {
    console.error('kit sync', e)
    send(502, { error: 'Couldn’t check Kit just now.' })
  }
}
