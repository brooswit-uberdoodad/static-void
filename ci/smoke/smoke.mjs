// Two independent browsers play the exact build through the real landing page:
// one hosts, one joins, the host moves, and the server must confirm each step.
// Env: HOST, DB, COMMIT, OUT (screenshots), SPACETIME (CLI), ROOT_DIR, SERVER.
// Run with HOME pointing at an NSS store that trusts only the smoke test's CA.
import {chromium} from 'playwright'
import {PNG} from 'pngjs'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
const {HOST, DB, COMMIT, OUT, SPACETIME, ROOT_DIR, SERVER} = process.env
const site = `https://${HOST}/`
const game = `/versions/${COMMIT}/game/index.html`
const sleep = ms => new Promise(r => setTimeout(r, ms))
const fail = message => { throw Error(message) }

// The server's view, as the database owner: player is a private table.
function players(strict = false) {
  let out
  try { out = execFileSync(SPACETIME, ['--root-dir', ROOT_DIR, 'sql', '--no-config', '-y', '--format', 'json',
    '-s', SERVER, DB, 'SELECT identity, room_id, x, z FROM player'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}) }
  catch (e) { if (strict) throw e; console.log(`sql failed, retrying: ${e.stderr ?? e.message}`); return [] }
  return JSON.parse(out)[0].rows.map(([identity, room, x, z]) => ({id: JSON.stringify(identity), room, x, z}))
}
async function until(what, test, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(1000)) {
    const value = test(players())
    if (value) return value
  }
  fail(`timed out after ${seconds}s waiting for ${what}; server has ${JSON.stringify(players())}`)
}

// Fraction of the canvas, away from the status boxes along its top and bottom
// edges, that differs from its most common colour: 0 means a flat screen.
function detail(png) {
  const {width, height, data} = PNG.sync.read(png)
  const counts = new Map(), at = (x, y) => (y * width + x) * 4
  const top = Math.min(70, height / 4), bottom = height - top
  for (let y = top; y < bottom; y += 2) for (let x = 0; x < width; x += 2) {
    const i = at(x, y), k = data[i] >> 3 << 10 | data[i + 1] >> 3 << 5 | data[i + 2] >> 3
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  let total = 0, most = 0
  for (const n of counts.values()) { total += n; most = Math.max(most, n) }
  return 1 - most / total
}

const browser = await chromium.launch({args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`,
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist']})
const errors = []
async function player(name, link) {
  const context = await browser.newContext({viewport: {width: 960, height: 600}})
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`))
  page.on('console', m => console.log(`[${name}] ${m.text()}`))
  await page.goto(site)
  for (const [text, mode] of [['Host an online game', 'host'], ['Join an online game', 'join']]) {
    const href = await page.getByRole('link', {name: text}).getAttribute('href')
    if (href !== `${game}?online=${mode}`) fail(`landing page "${text}" links to ${href}, not ${game}?online=${mode}`)
  }
  await page.getByRole('link', {name: link}).click()
  await page.waitForURL(`${site.slice(0, -1)}${game}?online=${link.startsWith('Host') ? 'host' : 'join'}`)
  return page
}
async function shot(page, name) {
  const png = await page.locator('canvas').first().screenshot()
  writeFileSync(`${OUT}/${name}.png`, png)
  const share = detail(png)
  console.log(`${name}: ${(share * 100).toFixed(1)}% of the canvas differs from its main colour`)
  if (share < 0.01) fail(`${name}'s canvas is flat after joining`)
}

try {
  if (players(true).length) fail('the smoke database should start empty')
  const host = await player('host', 'Host an online game')
  const [a] = await until('the host to join', rows => rows.length === 1 && rows, 240)
  console.log(`host joined room ${a.room} at ${a.x},${a.z}`)
  const guest = await player('guest', 'Join an online game')
  await until('the guest to join the host\'s room', rows => rows.length === 2 && rows.every(r => r.room === a.room), 240)
  console.log('guest joined the same room')

  // A move counts only when the server's row for the host changes.
  await host.locator('canvas').first().click()
  let moved
  for (const key of ['w', 's', 'a', 'd']) {
    await host.keyboard.down(key); await sleep(1500); await host.keyboard.up(key)
    moved = await until(`the host's move (${key})`, rows => {
      const r = rows.find(r => r.id === a.id)
      return r && (r.x !== a.x || r.z !== a.z) && r
    }, 10).catch(() => null)
    if (moved) break
  }
  if (!moved) fail('the server confirmed no move by the host')
  console.log(`server confirmed the host's move to ${moved.x},${moved.z}`)

  await sleep(3000)
  await shot(host, 'host')
  await shot(guest, 'guest')
  if (errors.length) fail(`page errors:\n${errors.join('\n')}`)
  console.log('Smoke passed: two players joined through the landing page and the server confirmed a move.')
} finally {
  await browser.close()
}
