// Checks the recipe reader: parsing real-world JSON-LD shapes, and refusing
// anything that isn't a public web page. Run with: npm run test:recipe
// The fetch checks need port 80 and an /etc/hosts entry, so they run only as root.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { lookup } from 'node:dns'
import { checkUrl, fetchRecipe, isPrivateAddress, parseRecipe, RecipeError, safeLookup } from '../api/recipe.ts'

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
