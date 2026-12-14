// Checks api/kit.ts against a pretend Kit and a pretend database. Run with: npm run test:kit
// Kit's real field names aren't all documented, so a real test purchase is still needed.
import assert from 'node:assert/strict'
import { Db, FIELD, Kit, paid, sync, tinselSales } from '../api/kit.ts'

let passed = 0
const ok = (name: string, fn: () => void | Promise<void>) =>
  Promise.resolve()
    .then(fn)
    .then(() => (passed++, console.log('ok  ', name)))
    .catch((e) => {
      console.log('FAIL', name, '\n    ', e.message)
      process.exitCode = 1
    })

type Call = { method: string; path: string; body: Record<string, unknown> | null; key: string | null }

/** A pretend Kit: purchases over two pages, subscribers, tags. */
function fakeKit(purchases: unknown[], opts: { tags?: { id: number; name: string }[]; failPut?: boolean; hasField?: boolean } = {}) {
  const calls: Call[] = []
  const tags = opts.tags ?? []
  const fields = new Map<string, string>()
  const tagged = new Set<string>()
  const go = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url))
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ method, path: u.pathname + u.search, body, key: new Headers(init?.headers).get('x-kit-api-key') })
    const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status })
    const p = u.pathname.replace('/v4', '')
    if (method === 'GET' && p === '/purchases') {
      const second = u.searchParams.get('after') === 'c1'
      return json(200, { purchases: second ? purchases.slice(2) : purchases.slice(0, 2), pagination: { has_next_page: !second && purchases.length > 2, end_cursor: second ? null : 'c1' } })
    }
    if (method === 'GET' && p === '/subscribers') {
      const e = u.searchParams.get('email_address')!
      return json(200, { subscribers: e.includes('nobody') ? [] : [{ id: 100 + e.length, email_address: e }] })
    }
    if (method === 'PUT' && p.startsWith('/subscribers/')) {
      if (opts.failPut) return json(500, { errors: ['nope'] })
      fields.set(p.split('/')[2], (body.fields as Record<string, string>)[FIELD])
      return json(200, { subscriber: {} })
    }
    if (method === 'GET' && p === '/custom_fields') return json(200, { custom_fields: opts.hasField ? [{ id: 1, key: FIELD, label: FIELD }] : [] })
    if (method === 'POST' && p === '/custom_fields') return json(201, { custom_field: { id: 2, key: FIELD, label: body.label } })
    if (method === 'GET' && p === '/tags') return json(200, { tags, pagination: { has_next_page: false } })
    if (method === 'POST' && p === '/tags') return json(201, { tag: { id: 77, name: body.name } })
    if (method === 'DELETE' && /^\/tags\/\d+\/subscribers\/\d+$/.test(p)) {
      const had = tagged.delete(p.split('/')[4])
      return had ? new Response(null, { status: 204 }) : json(404, { errors: ['Not Found'] })
    }
    if (method === 'POST' && /^\/tags\/\d+\/subscribers$/.test(p)) {
      tagged.add(String(100 + String(body.email_address).length))
      return json(201, { subscriber: {} })
    }
    return json(404, { errors: ['Not Found'] })
  }) as typeof fetch
  return { go, calls, fields, tagged }
}

/** A pretend database that behaves like the kit_* functions. */
function fakeDb(due = true) {
  const sales = new Map<string, { email: string; token: string; delivered: boolean }>()
  let n = 0
  const go = (async (url: string | URL, init?: RequestInit) => {
    const fn = String(url).split('/').pop()
    const a = JSON.parse(String(init?.body ?? '{}'))
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 })
    if (fn === 'kit_sync_due') return json(due)
    if (fn === 'kit_take_sale') {
      if (!sales.has(a.p_purchase)) sales.set(a.p_purchase, { email: a.p_email, token: 'tok' + String(++n).padStart(20, '0'), delivered: false })
      const s = sales.get(a.p_purchase)!
      return json([{ token: s.token, delivered: s.delivered }])
    }
    if (fn === 'kit_sale_delivered') return (sales.get(a.p_purchase)!.delivered = true), json(null)
    return new Response('{}', { status: 404 })
  }) as typeof fetch
  return { db: new Db('http://db.test', 'local-secret', go), sales }
}

const sale = (id: number, email: string, status = 'paid', name = 'Tinsel') => ({
  id,
  transaction_id: 'tx' + id,
  status,
  email_address: email,
  products: [{ name, pid: 'p' + id, quantity: 1 }],
})

const quiet = () => {}

await ok('paid statuses', () => {
  assert.equal(paid('paid'), true)
  assert.equal(paid('Completed'), true)
  assert.equal(paid('refunded'), false)
  assert.equal(paid('partially_refunded'), false)
  assert.equal(paid('pending'), false)
  assert.equal(paid('something new'), null)
  assert.equal(paid(undefined), null)
})

await ok('only paid Tinsel sales with an id and email count', () => {
  const logs: string[] = []
  const got = tinselSales(
    [
      sale(1, 'Jill@Example.com '),
      sale(2, 'joe@example.com', 'refunded'),
      sale(3, 'kim@example.com', 'paid', 'Another product'),
      sale(4, 'not-an-email'),
      { ...sale(5, 'lou@example.com'), id: undefined },
      sale(6, 'max@example.com', 'mystery'),
      { status: 'paid', products: [{ name: 'tinsel' }], email: 'ned@example.com', transaction_id: 'tx7' },
    ],
    'Tinsel',
    (m) => logs.push(m),
  )
  assert.deepEqual(got, [
    { id: '1', email: 'jill@example.com' },
    { id: 'tx5', email: 'lou@example.com' },
    { id: 'tx7', email: 'ned@example.com' },
  ])
  assert.equal(logs.length, 1)
  assert.match(logs[0], /mystery/)
  assert.doesNotMatch(logs[0], /@/, 'logs never hold an email')
})

await ok('matches the product by id too', () => {
  assert.equal(tinselSales([sale(1, 'a@b.co', 'paid', 'Xmas')], 'p1').length, 1)
})

await ok('a new sale: link saved on the buyer, tag swapped, marked sent', async () => {
  const k = fakeKit([sale(1, 'jill@example.com'), sale(2, 'kim@example.com', 'paid', 'Other'), sale(3, 'joe@example.com')], { tags: [{ id: 42, name: 'Tinsel link ready' }] })
  const { db, sales } = fakeDb()
  const r = await sync(new Kit('kit-key', k.go), db, {}, quiet)
  assert.deepEqual(r, { checked: true, sales: 2, sent: 2, failed: 0 })
  assert.ok(k.calls.every((c) => c.key === 'kit-key'), 'every Kit call sends the API key')
  assert.ok(k.calls.some((c) => c.path.includes('after=c1')), 'reads the second page')
  assert.equal(k.fields.get('116'), 'https://tinsel-chrissy.vercel.app/new?t=' + sales.get('1')!.token)
  assert.equal(k.fields.get('115'), 'https://tinsel-chrissy.vercel.app/new?t=' + sales.get('3')!.token)
  assert.ok(k.tagged.has('116') && k.tagged.has('115'))
  const order = k.calls.filter((c) => !c.path.startsWith('/v4/custom_fields') && (c.method !== 'GET' || c.path.startsWith('/v4/subscribers'))).map((c) => c.method + ' ' + c.path.split('?')[0])
  assert.deepEqual(order.slice(0, 4), ['GET /v4/subscribers', 'PUT /v4/subscribers/116', 'DELETE /v4/tags/42/subscribers/116', 'POST /v4/tags/42/subscribers'])
  assert.ok(sales.get('1')!.delivered && sales.get('3')!.delivered)
})

await ok('running again sends nothing twice', async () => {
  const k = fakeKit([sale(1, 'jill@example.com')], { tags: [{ id: 42, name: 'Tinsel link ready' }] })
  const { db, sales } = fakeDb()
  await sync(new Kit('k', k.go), db, {}, quiet)
  const token = sales.get('1')!.token
  const before = k.calls.length
  const r = await sync(new Kit('k', k.go), db, {}, quiet)
  assert.deepEqual(r, { checked: true, sales: 1, sent: 0, failed: 0 })
  assert.equal(sales.get('1')!.token, token, 'same link')
  assert.deepEqual(k.calls.slice(before).map((c) => c.method + ' ' + c.path.split('?')[0]), ['GET /v4/purchases'])
})

await ok('a second Christmas for the same buyer emails again', async () => {
  const k = fakeKit([sale(1, 'jill@example.com'), sale(9, 'jill@example.com')], { tags: [{ id: 42, name: 'Tinsel link ready' }] })
  const { db, sales } = fakeDb()
  await sync(new Kit('k', k.go), db, {}, quiet)
  const dels = k.calls.filter((c) => c.method === 'DELETE')
  assert.equal(dels.length, 2, 'tag taken off before each add, so the automation starts again')
  assert.equal(k.fields.get('116'), 'https://tinsel-chrissy.vercel.app/new?t=' + sales.get('9')!.token)
  assert.notEqual(sales.get('1')!.token, sales.get('9')!.token)
})

await ok('makes the custom field once if Kit doesn’t have it, not if it does', async () => {
  const k = fakeKit([sale(1, 'jill@example.com'), sale(3, 'joe@example.com')], { tags: [{ id: 42, name: 'Tinsel link ready' }] })
  await sync(new Kit('k', k.go), fakeDb().db, {}, quiet)
  assert.deepEqual(k.calls.filter((c) => c.path.startsWith('/v4/custom_fields')).map((c) => c.method), ['GET', 'POST'])
  assert.deepEqual(k.calls.find((c) => c.method === 'POST' && c.path === '/v4/custom_fields')!.body, { label: FIELD })
  const k2 = fakeKit([sale(1, 'jill@example.com')], { tags: [{ id: 42, name: 'Tinsel link ready' }], hasField: true })
  await sync(new Kit('k', k2.go), fakeDb().db, {}, quiet)
  assert.deepEqual(k2.calls.filter((c) => c.path.startsWith('/v4/custom_fields')).map((c) => c.method), ['GET'])
})

await ok('makes the tag if it isn’t in Kit yet, and uses the settings', async () => {
  const k = fakeKit([sale(1, 'jill@example.com', 'paid', 'Tinsel Christmas')])
  const { db } = fakeDb()
  const r = await sync(new Kit('k', k.go), db, { KIT_PRODUCT: 'tinsel christmas', KIT_TAG: 'Send link', SITE_URL: 'https://tinsel.dev/' }, quiet)
  assert.equal(r.sent, 1)
  assert.deepEqual(k.calls.find((c) => c.method === 'POST' && c.path === '/v4/tags')!.body, { name: 'Send link' })
  assert.match(k.fields.get('116')!, /^https:\/\/tinsel\.dev\/new\?t=tok/)
})

await ok('a failure is left to try again, and others still go', async () => {
  const k = fakeKit([sale(1, 'nobody@example.com'), sale(2, 'joe@example.com')], { tags: [{ id: 42, name: 'Tinsel link ready' }] })
  const { db, sales } = fakeDb()
  const logs: string[] = []
  const r = await sync(new Kit('k', k.go), db, {}, (m) => logs.push(m))
  assert.deepEqual(r, { checked: true, sales: 2, sent: 1, failed: 1 })
  assert.equal(sales.get('1')!.delivered, false)
  assert.equal(sales.get('2')!.delivered, true)
  assert.ok(logs.every((m) => !m.includes('@')), 'logs never hold an email')
})

await ok('Kit refusing the update leaves it unsent', async () => {
  const k = fakeKit([sale(1, 'jill@example.com')], { tags: [{ id: 42, name: 'Tinsel link ready' }], failPut: true })
  const { db, sales } = fakeDb()
  const r = await sync(new Kit('k', k.go), db, {}, quiet)
  assert.equal(r.failed, 1)
  assert.equal(sales.get('1')!.delivered, false)
  assert.equal(k.tagged.size, 0, 'not tagged, so no email without a link')
})

await ok('checked too recently: Kit isn’t asked', async () => {
  const k = fakeKit([sale(1, 'jill@example.com')])
  const { db } = fakeDb(false)
  assert.deepEqual(await sync(new Kit('k', k.go), db, {}, quiet), { checked: false, sales: 0, sent: 0, failed: 0 })
  assert.equal(k.calls.length, 0)
})

await ok('database key: new secret keys go in apikey only', async () => {
  const seen: Headers[] = []
  const go = (async (_u: string | URL, init?: RequestInit) => (seen.push(new Headers(init?.headers)), new Response('true'))) as typeof fetch
  await new Db('http://db.test', 'sb_secret_abc', go).due()
  await new Db('http://db.test', 'eyJhbGciOi.jwt', go).due()
  assert.equal(seen[0].get('apikey'), 'sb_secret_abc')
  assert.equal(seen[0].get('authorization'), null)
  assert.equal(seen[1].get('authorization'), 'Bearer eyJhbGciOi.jwt')
})

console.log(process.exitCode ? 'Some Kit checks FAILED' : `All ${passed} Kit checks passed`)
