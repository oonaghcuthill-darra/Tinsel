// Checks the recipe reader: parsing real-world JSON-LD shapes, and refusing
// anything that isn't a public web page. Run with: npm run test:recipe
// The fetch checks need port 80 and an /etc/hosts entry, so they run only as root.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { lookup } from 'node:dns'
import type Anthropic from '@anthropic-ai/sdk'
import { checkUrl, cleanDish, fetchRecipe, findByName, isPrivateAddress, parseRecipe, RecipeError, safeLookup, searchRecipePages, type Create, type Recipe } from '../api/recipe.ts'

let passed = 0
const ok = (name: string, fn: () => void | Promise<void>) =>
  Promise.resolve()
    .then(fn)
    .then(() => (passed++, console.log('ok  ', name)))
    .catch((e) => {
      console.log('FAIL', name, '\n    ', e.message)
      process.exitCode = 1
    })

const page = (ld: unknown, extra = '') =>
  `<!doctype html><html><head><title>Page title | Site</title><meta property="og:title" content="OG title">${extra}<script type="application/ld+json">${typeof ld === 'string' ? ld : JSON.stringify(ld)}</script></head><body>Hi</body></html>`

// A Yoast-style @graph, with sections, steps and entities.
const yoast = page({
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebPage', name: 'Chimichurri' },
    {
      '@type': 'Recipe',
      name: 'Chimichurri &amp; friends',
      recipeYield: ['6', '6 people'],
      recipeIngredient: ['1 cup flat-leaf parsley, finely chopped', '4 garlic cloves &ndash; minced', '<strong>½ cup</strong> olive oil', '  '],
      recipeInstructions: [
        { '@type': 'HowToSection', name: 'Sauce', itemListElement: [{ '@type': 'HowToStep', text: 'Chop the parsley and garlic.' }, { '@type': 'HowToStep', text: 'Stir in the oil &mdash; slowly.' }] },
        { '@type': 'HowToStep', text: 'Rest for 20 minutes.' },
      ],
    },
  ],
})

await ok('Yoast @graph with sections', () => {
  const r = parseRecipe(yoast, 'https://www.example.com.au/chimichurri')!
  assert.equal(r.title, 'Chimichurri & friends')
  assert.equal(r.site, 'example.com.au')
  assert.equal(r.serves, '6')
  assert.deepEqual(r.ingredients, ['1 cup flat-leaf parsley, finely chopped', '4 garlic cloves – minced', '½ cup olive oil'])
  assert.deepEqual(r.steps, ['Chop the parsley and garlic.', 'Stir in the oil – slowly.', 'Rest for 20 minutes.'])
  assert.ok(!JSON.stringify(r).includes('—'), 'em dash left in')
})

await ok('Plain Recipe with a string method', () => {
  const r = parseRecipe(page({ '@type': 'Recipe', name: 'Pav', recipeIngredient: ['4 egg whites'], recipeInstructions: 'Whisk.\nBake.\n\nCool in the oven.' }), 'https://a.com/pav')!
  assert.deepEqual(r.steps, ['Whisk.', 'Bake.', 'Cool in the oven.'])
  assert.equal(r.serves, null)
})

await ok('Array of types and an HTML list method', () => {
  const r = parseRecipe(page([{ '@type': 'Organization' }, { '@type': ['Recipe', 'NewsArticle'], name: 'Margs', recipeIngredient: '60ml tequila', recipeInstructions: '<ol><li>Shake</li><li>Strain</li></ol>' }]), 'https://b.com/m')!
  assert.deepEqual(r.ingredients, ['60ml tequila'])
  assert.deepEqual(r.steps, ['Shake', 'Strain'])
})

await ok('Recipe under mainEntity, title from the page', () => {
  const r = parseRecipe(page({ '@type': 'WebPage', mainEntity: { '@type': 'http://schema.org/Recipe', recipeIngredient: ['Salt'] } }), 'https://c.com/x')!
  assert.equal(r.title, 'OG title')
  assert.deepEqual(r.steps, [])
})

await ok('Raw line breaks inside JSON strings', () => {
  const r = parseRecipe(page('{"@type":"Recipe","name":"Line\nbreak","recipeIngredient":["a\tb"]}'), 'https://d.com')!
  assert.equal(r.title, 'Line break')
  assert.deepEqual(r.ingredients, ['a b'])
})

await ok('Skips broken JSON-LD blocks and finds the next', () => {
  const html = page({ '@type': 'Recipe', name: 'Second', recipeIngredient: ['x'] }, '<script type="application/ld+json">{ not json</script>')
  assert.equal(parseRecipe(html, 'https://e.com')!.title, 'Second')
})

await ok('No recipe, or one with nothing in it', () => {
  assert.equal(parseRecipe('<html><body>No data</body></html>', 'https://f.com'), null)
  assert.equal(parseRecipe(page({ '@type': 'Recipe', name: 'Empty' }), 'https://f.com'), null)
})

await ok('Caps long lists', () => {
  const r = parseRecipe(page({ '@type': 'Recipe', recipeIngredient: Array.from({ length: 90 }, (_, i) => 'item ' + i), recipeInstructions: Array.from({ length: 90 }, (_, i) => 'step ' + i) }), 'https://g.com')!
  assert.equal(r.ingredients.length, 60)
  assert.equal(r.steps.length, 40)
})

await ok('Private and reserved addresses', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1'])
    assert.ok(isPrivateAddress(ip), ip)
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip)
})

await ok('Refuses links that are not public web pages', () => {
  for (const u of ['javascript:alert(1)', 'ftp://a.com/x', 'file:///etc/passwd', 'http://127.0.0.1/', 'http://[::1]/', 'http://localhost/', 'https://user:pw@a.com/', 'https://a.com:8080/', 'https://printer.local/', 'not a link'])
    assert.throws(() => checkUrl(u), RecipeError, u)
  assert.equal(checkUrl(' https://www.recipetineats.com/chimichurri/ ').hostname, 'www.recipetineats.com')
})

// Finding a recipe from a name, with Claude played by canned replies.
const reply = (stop: string, content: unknown[]) => ({ stop_reason: stop, content }) as unknown as Anthropic.Beta.BetaMessage
const results = (...urls: string[]) => ({ type: 'web_search_tool_result', tool_use_id: 's', content: urls.map((url) => ({ type: 'web_search_result', url, title: 'Title of ' + url, encrypted_content: '', page_age: null })) })
const pick = (...urls: string[]) => ({ type: 'tool_use', id: 't', name: 'pick_recipe_pages', input: { urls } })
const claude = (...replies: Anthropic.Beta.BetaMessage[]) => {
  const sent: Anthropic.Beta.MessageCreateParamsNonStreaming[] = []
  const create: Create = async (p) => (sent.push(structuredClone(p)), replies.shift()!)
  return { create, sent }
}
const recipe = (url: string, n = 3): Recipe => ({ url, title: 'R', site: 's', serves: null, ingredients: Array(n).fill('x'), steps: [] })

await ok('Tidies a dish name into one search', () => {
  assert.equal(cleanDish('  Chimichurri!!  Sauce '), 'chimichurri sauce')
  assert.equal(cleanDish('Mum’s <b>Pav</b>'), 'mum’s b pav b')
  assert.equal(cleanDish('x'.repeat(90)).length, 60)
})

await ok('Keeps only picked pages that the search really returned', async () => {
  const c = claude(reply('tool_use', [results('https://www.a.com/chimi/', 'https://b.com/c'), pick('https://a.com/chimi', 'https://made-up.com/x', 'https://b.com/c#top')]))
  const pages = await searchRecipePages('chimichurri', c.create)
  assert.deepEqual(pages.map((p) => p.url), ['https://www.a.com/chimi/', 'https://b.com/c'])
  const req = c.sent[0]
  assert.equal(req.model, 'claude-opus-5-5')
  assert.equal(req.messages[0].content, 'Dish: chimichurri')
  assert.ok(req.tools?.some((t) => 'type' in t && t.type === 'web_search_20260318' && t.max_uses === 3))
  assert.ok(!('tool_choice' in req))
})

await ok('Carries on after a paused search, and gives up on a refusal', async () => {
  const c = claude(reply('pause_turn', [results('https://a.com/1')]), reply('tool_use', [pick('https://a.com/1')]))
  assert.deepEqual((await searchRecipePages('pav', c.create)).map((p) => p.url), ['https://a.com/1'])
  assert.equal(c.sent.length, 2)
  assert.equal(c.sent[1].messages.length, 2)
  assert.equal(c.sent[1].messages[1].role, 'assistant')
  assert.deepEqual(await searchRecipePages('pav', claude(reply('refusal', [])).create), [])
  assert.deepEqual(await searchRecipePages('pav', claude(reply('end_turn', [results('https://a.com/1')])).create), [])
})

await ok('Uses the best page that reads, or keeps the link', async () => {
  const pages = [{ url: 'https://a.com/1', title: 'One | A Site' }, { url: 'https://b.com/2', title: 'Two &amp; more' }]
  const claim = async () => true
  const read = async (u: string) => (u.includes('a.com') ? Promise.reject(new RecipeError('blocked')) : recipe(u))
  assert.equal((await findByName('Pav', { search: async () => pages, read, claim })).url, 'https://b.com/2')
  const none = await findByName('Pav', { search: async () => pages, read: async () => Promise.reject(new Error('x')), claim })
  assert.deepEqual([none.url, none.title, none.site, none.ingredients.length], ['https://a.com/1', 'One', 'a.com', 0])
  const empty = await findByName('Pav', { search: async () => pages, read: async (u) => recipe(u, 0), claim })
  assert.equal(empty.ingredients.length, 0)
})

await ok('Checks the name and the daily limit before searching', async () => {
  let searched = 0
  const search = async () => (searched++, [])
  const read = async (u: string) => recipe(u)
  await assert.rejects(findByName('!!', { search, read, claim: async () => true }), /Type the name/)
  await assert.rejects(findByName('Pav', { search, read, claim: async () => false }), /all its recipe searches/)
  assert.equal(searched, 0)
  await assert.rejects(findByName('Pav', { search, read, claim: async () => true }), /Couldn’t find a recipe for that/)
})

// Fetching through a local server. Root only: needs port 80 and /etc/hosts.
if (process.getuid?.() === 0) {
  const HOST = 'recipes.tinsel-test.example'
  const hosts = readFileSync('/etc/hosts', 'utf8')
  appendFileSync('/etc/hosts', `\n127.0.0.1 ${HOST}\n`)
  const server = createServer((req, res) => {
    if (req.url === '/go') return res.writeHead(301, { location: '/recipe' }).end()
    if (req.url === '/loop') return res.writeHead(302, { location: '/loop' }).end()
    if (req.url === '/away') return res.writeHead(302, { location: 'http://127.0.0.1/recipe' }).end()
    if (req.url === '/blocked') return res.writeHead(403).end()
    if (req.url === '/json') return res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    if (req.url === '/none') return res.writeHead(200, { 'content-type': 'text/html' }).end('<html>hi</html>')
    if (req.url === '/recipe') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' }).end(gzipSync(yoast))
    res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(80, '127.0.0.1', r))
  // Stands in for a public address, so the local server can play a recipe site.
  const anyAddress: typeof safeLookup = (h, o, cb) => lookup(h, { all: true }, (e, a) => (e ? cb(e, '') : typeof o === 'object' && o.all ? cb(null, a) : cb(null, a[0].address, a[0].family)))
  const fails = async (path: string, re: RegExp, lk = anyAddress) => {
    await assert.rejects(fetchRecipe(`http://${HOST}${path}`, lk), (e: Error) => re.test(e.message))
  }
  try {
    await ok('Follows a redirect and unzips the page', async () => {
      const r = await fetchRecipe(`http://${HOST}/go`, anyAddress)
      assert.equal(r.title, 'Chimichurri & friends')
      assert.equal(r.url, `http://${HOST}/go`)
    })
    await ok('The real address check blocks a name that points inside', () => fails('/recipe', /can’t be read/, safeLookup))
    await ok('Refuses a redirect to a private address', () => fails('/away', /can’t be read/))
    await ok('Stops redirect loops', () => fails('/loop', /redirects too many/))
    await ok('Explains a blocked site', () => fails('/blocked', /won’t let Tinsel/))
    await ok('Explains a missing page', () => fails('/nope', /doesn’t exist/))
    await ok('Refuses a page that isn’t HTML', () => fails('/json', /isn’t a web page/))
    await ok('Explains a page with no recipe', () => fails('/none', /Couldn’t find a recipe/))
  } finally {
    server.close()
    writeFileSync('/etc/hosts', hosts)
  }
} else console.log('skip  fetch checks (run as root to include them)')

console.log(process.exitCode ? '\nSome recipe checks failed.' : `\nAll ${passed} recipe checks passed.`)
