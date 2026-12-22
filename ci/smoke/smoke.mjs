// Two independent browsers play the exact build through the real landing page:
// one hosts, one joins, the host moves, and the server must confirm each step.
// Env: HOST, DB, COMMIT, OUT (screenshots), SPACETIME (CLI), ROOT_DIR, SERVER.
// Run with HOME pointing at an NSS store that trusts only the smoke test's CA.
// Evidence for a failure goes to OUT: canvases right after each admission and
// at the failure, the module's log, and a per-key record of what reached the
// host page, what it sent, and what the server did. The guest must then be
// handed the host's new cell: a watcher on the page's Spacetime bridge records
// each room snapshot the guest's page passes to the game (guest-view.json).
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
// The module's own log, where a reducer that refused a step says why.
function moduleLog() {
  try { return execFileSync(SPACETIME, ['--root-dir', ROOT_DIR, 'logs', '--no-config', '-s', SERVER, DB],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}) }
  catch (e) { return `spacetime logs failed: ${e.stderr ?? e.message}` }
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
// Probes only watch: key events as the page's window sees them (capture phase,
// before the game), the page's own animation frames, focus and visibility.
const probe = () => {
  const s = window.__smoke = {keys: [], frames: 0, events: []}
  const at = () => Math.round(performance.now())
  for (const type of ['keydown', 'keyup'])
    addEventListener(type, e => s.keys.push([type, e.code, e.isTrusted, e.target?.id || e.target?.tagName]), true)
  addEventListener('focus', e => e.target === window && s.events.push([at(), 'focus']))
  addEventListener('blur', e => e.target === window && s.events.push([at(), 'blur']))
  document.addEventListener('visibilitychange', () => s.events.push([at(), document.visibilityState]))
  const tick = () => { s.frames++; requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  // The page installs globalThis.StaticVoidSpacetimeBridge; wrap its connect so
  // each snapshot is noted only after the game's own handler took it. The
  // snapshot itself is passed on unchanged.
  s.self = null; s.view = []; s.snapshots = 0
  let bridge
  Object.defineProperty(globalThis, 'StaticVoidSpacetimeBridge', {configurable: true, get: () => bridge, set: value => {
    bridge = value
    if (!value || typeof value.connect !== 'function' || value.connect.smoke) return
    const connect = value.connect
    value.connect = Object.assign(function (options) {
      const onConnected = options.onConnected, onSnapshot = options.onSnapshot
      return connect.call(this, {...options,
        onConnected: info => { const r = onConnected(info); s.self = info?.identity ?? null; return r },
        onSnapshot: snapshot => {
          const r = onSnapshot(snapshot)
          s.snapshots++
          const others = (snapshot?.players ?? []).filter(p => p.identity !== s.self)
            .map(p => [p.identity, p.roomId, p.x, p.z])
          const key = JSON.stringify([snapshot?.roomId, others])
          if (s.view.at(-1)?.key !== key) s.view.push({at: at(), key, room: snapshot?.roomId, others})
          if (s.view.length > 200) s.view.shift()
          return r
        }})
    }, {smoke: true})
  }})
}
const state = page => page.evaluate(() => ({focused: document.hasFocus(), visibility: document.visibilityState,
  active: document.activeElement?.id || document.activeElement?.tagName, keys: __smoke.keys.length,
  frames: __smoke.frames, events: __smoke.events.slice(-6)}))
async function player(name, link) {
  const context = await browser.newContext({viewport: {width: 960, height: 600}})
  await context.addInitScript(probe)
  const page = await context.newPage()
  page.sent = 0
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`))
  page.on('console', m => console.log(`[${name}] ${m.text()}`))
  page.on('websocket', ws => {
    console.log(`[${name}] websocket open ${ws.url().replace(/\?.*/, '')}`)
    ws.on('framesent', () => page.sent++)
    ws.on('socketerror', e => console.log(`[${name}] websocket error: ${e}`))
    ws.on('close', () => console.log(`[${name}] websocket closed after ${page.sent} messages sent`))
  })
  await page.goto(site)
  for (const [text, mode] of [['Host an online game', 'host'], ['Join an online game', 'join']]) {
    const href = await page.getByRole('link', {name: text}).getAttribute('href')
    if (href !== `${game}?online=${mode}`) fail(`landing page "${text}" links to ${href}, not ${game}?online=${mode}`)
  }
  await page.getByRole('link', {name: link}).click()
  await page.waitForURL(`${site.slice(0, -1)}${game}?online=${link.startsWith('Host') ? 'host' : 'join'}`)
  return page
}
// Saves the canvas; returns its share of detail, or -1 if it can't be taken.
async function capture(page, name) {
  try {
    const png = await page.locator('canvas').first().screenshot({timeout: 10000})
    writeFileSync(`${OUT}/${name}.png`, png)
    const share = detail(png)
    console.log(`${name}: ${(share * 100).toFixed(1)}% of the canvas differs from its main colour`)
    return share
  } catch (e) { console.log(`${name}: no screenshot (${e.message.split('\n')[0]})`); return -1 }
}
async function shot(page, name) {
  if (await capture(page, name) < 0.01) fail(`${name}'s canvas is flat after joining`)
}

const pages = {}
try {
  if (players(true).length) fail('the smoke database should start empty')
  const host = pages.host = await player('host', 'Host an online game')
  const [a] = await until('the host to join', rows => rows.length === 1 && rows, 240)
  console.log(`host joined room ${a.room} at ${a.x},${a.z}`)
  await capture(host, 'host-admitted')
  const guest = pages.guest = await player('guest', 'Join an online game')
  await until('the guest to join the host\'s room', rows => rows.length === 2 && rows.every(r => r.room === a.room), 240)
  console.log('guest joined the same room')
  await capture(guest, 'guest-admitted')
  await capture(host, 'host-after-guest')

  // The host's page must be in front and focused before it gets keys.
  await host.bringToFront()
  await host.locator('canvas').first().click()
  await sleep(500)
  const ready = await state(host)
  console.log(`host page before moving: ${JSON.stringify(ready)}`)
  if (!ready.focused || ready.visibility !== 'visible')
    fail(`the host page is not focused and visible after opening the guest: ${JSON.stringify(ready)}`)

  // A move counts only when the server's row for the host changes. Each key
  // records what reached the page, the frames it drew, what it sent the
  // server, and the server's row, so a failure says where the move stopped.
  let moved
  const tries = []
  for (const key of ['w', 's', 'a', 'd']) {
    const before = {...await state(host), sent: host.sent}
    await host.keyboard.down(key); await sleep(1500); await host.keyboard.up(key)
    moved = await until(`the host's move (${key})`, rows => {
      const r = rows.find(r => r.id === a.id)
      return r && (r.x !== a.x || r.z !== a.z) && r
    }, 10).catch(() => null)
    const after = {...await state(host), sent: host.sent}
    const row = players().find(r => r.id === a.id)
    const t = {key, keyEvents: after.keys - before.keys, frames: after.frames - before.frames,
      messagesSent: after.sent - before.sent, focused: after.focused, visibility: after.visibility,
      server: row ? `${row.room} ${row.x},${row.z}` : 'no row for the host'}
    console.log(`key ${key}: ${JSON.stringify(t)}`)
    tries.push(t)
    if (moved) break
  }
  if (!moved) {
    const keys = tries.reduce((n, t) => n + t.keyEvents, 0)
    const frames = Math.min(...tries.map(t => t.frames))
    const sent = tries.reduce((n, t) => n + t.messagesSent, 0)
    const where = keys === 0 ? 'no key events reached the host page'
      : frames < 10 ? `the host page drew as few as ${frames} frames while a key was held`
      : sent === 0 ? 'the host page got the keys but sent the server nothing (no movement intent)'
      : `the host page sent ${sent} messages but the server kept the host in place (see module.log for the reducer's reply)`
    fail(`the server confirmed no move by the host: ${where}`)
  }
  console.log(`server confirmed the host's move to ${moved.x},${moved.z}`)

  // The guest's page must be handed the host at the server's current cell,
  // which differs from where the host joined. Only the server's row and the
  // guest's last snapshot are compared; nothing is sent to the game.
  const view = () => guest.evaluate(() => ({self: __smoke.self, snapshots: __smoke.snapshots, view: __smoke.view}))
  let seen
  for (const end = Date.now() + 15000; !seen && Date.now() < end; await sleep(1000)) {
    const r = players().find(r => r.id === a.id), v = await view(), last = v.view.at(-1)
    const others = last?.others ?? []
    if (r && (r.x !== a.x || r.z !== a.z) && others.length === 1 && String(last.room) === String(a.room) &&
      others[0][2] === r.x && others[0][3] === r.z) seen = {server: r, guest: others[0], snapshots: v.snapshots}
  }
  const v = await view()
  writeFileSync(`${OUT}/guest-view.json`, JSON.stringify({hostJoinedAt: [a.x, a.z], room: a.room, ...v}, null, 1))
  if (!seen) {
    const r = players().find(r => r.id === a.id), last = v.view.at(-1)
    const where = v.snapshots === 0 ? 'the guest page passed the game no room snapshots'
      : !last?.others.length ? 'the guest\'s last snapshot has no other player'
      : `the guest's last snapshot shows ${JSON.stringify(last.others)} in room ${last.room}`
    fail(`the guest was not handed the host's move: server has the host at ${r ? `${r.room} ${r.x},${r.z}` : 'no row'}; ${where}`)
  }
  console.log(`guest page was handed the host at ${seen.guest[2]},${seen.guest[3]} (server ${seen.server.x},${seen.server.z}) after ${seen.snapshots} snapshots`)

  await sleep(3000)
  await shot(host, 'host')
  await shot(guest, 'guest')
  if (errors.length) fail(`page errors:\n${errors.join('\n')}`)
  console.log('Smoke passed: two players joined through the landing page, the server confirmed a move, and the guest was handed it.')
} catch (e) {
  for (const [name, page] of Object.entries(pages)) await capture(page, `${name}-at-failure`)
  console.log(`server rows at failure: ${JSON.stringify(players())}`)
  // The module's errors and warnings, here too, since the artifact may be out of reach.
  const notes = moduleLog().split('\n').filter(l => /ERROR|WARN|panic/.test(l))
  console.log(`module errors and warnings (${notes.length}):\n${notes.slice(-40).join('\n')}`)
  if (errors.length) console.log(`page errors:\n${errors.join('\n')}`)
  throw e
} finally {
  writeFileSync(`${OUT}/module.log`, moduleLog())
  await browser.close()
}
