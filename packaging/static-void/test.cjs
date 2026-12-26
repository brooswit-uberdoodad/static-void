'use strict'
// The desktop app without Electron: laid out as it is packaged, in a
// folder with spaces, and run from there with nothing of this checkout, no
// NODE_PATH and a home of its own. Needs typescript, as the server's tests do:
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node packaging/static-void/test.cjs
// It runs the rules of the engine's own small game. In place of the player and of
// SpacetimeDB are programs of a few lines, which say what they were given. The window
// itself, its dialogs and the package around it take Electron.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {EventEmitter, once} = require('node:events')
const {createHash} = require('node:crypto')
const {spawnSync} = require('node:child_process')
const {test, after} = require('node:test')
const {layOut} = require('./lay-out.cjs')

const root = path.join(__dirname, '../..'), yard = path.join(root, 'project/examples/pocket-yard')
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-app-')))
// Windows that a failed test left open would keep this from ending.
const apps = []
after(async () => { for (const e of apps) await gone(e); fs.rmSync(scratch, {recursive: true, force: true}) })
const typescript = path.dirname(require.resolve('typescript/package.json')), version = require('typescript/package.json').version

const build = path.join(scratch, 'unity/out')
fs.mkdirSync(path.join(build, 'Build'), {recursive: true})
for (const f of ['out.loader.js', 'out.framework.js', 'out.data', 'out.wasm']) fs.writeFileSync(path.join(build, 'Build', f), 'the ' + f)
/** The player, as tools/assemble-browser.mjs leaves it. */
const web = path.join(scratch, 'web'), unity = more => `<head><title>It</title></head><body><div id="unity-container"><canvas id="unity-canvas"></canvas></div>${more}</body>`
for (const [f, text] of [['index.html', unity('<script>window.StaticVoidNetworkReady = 1</script>')], ['Build/out.wasm', 'the player'], ['TemplateData/StaticVoidNetwork/network/client/index.js', 'the client']]) {
  fs.mkdirSync(path.dirname(path.join(web, 'game', f)), {recursive: true})
  fs.writeFileSync(path.join(web, 'game', f), text)
}
/** The world server for any game: it takes the one in front of it, or doesn't. */
const server = path.join(scratch, 'server')
fs.mkdirSync(path.join(server, 'dist'), {recursive: true})
fs.writeFileSync(path.join(server, 'dist/bundle.js'), `if (typeof STATIC_VOID_GAME.rules.entityStep !== 'function') throw Error("The rules' entityStep has to be a function")
publish({hash: STATIC_VOID_GAME.hash, health: STATIC_VOID_GAME.rules.initialPlayerHealth})`)
const installed = path.join(scratch, 'Program Files', 'Static Void')
fs.mkdirSync(path.dirname(installed))
layOut(installed, {build, web, server, typescript, version})
// SpacetimeDB as far as the app uses it: one server for a folder of data, and a program that runs a module and publishes it.
fs.mkdirSync(path.join(installed, 'spacetime'))
const arg = `const arg = name => process.argv[process.argv.indexOf('--' + name) + 1]\n`
for (const [name, text] of [['spacetimedb-standalone', `${arg}const fs = require('fs'), [host, port] = arg('listen-addr').split(':'), kept = arg('data-dir') + '/game', lock = arg('data-dir') + '/lock'
try { fs.writeFileSync(lock, '', {flag: 'wx'}) } catch { process.exit(1) }
process.on('SIGTERM', () => { fs.rmSync(lock); process.exit() })
require('http').createServer((request, response) => {
  if (request.url === '/v1/ping') return response.end()
  if (request.method === 'POST') return request.pipe(fs.createWriteStream(kept)).on('finish', () => response.end())
  response.end(fs.readFileSync(kept))
}).listen(port, host)`], ['spacetimedb-cli', `${arg}let game
try { require('vm').runInNewContext(require('fs').readFileSync(arg('js-path'), 'utf8'), {publish: g => { game = g }}) } catch (error) { console.error('Error: Uncaught ' + error); process.exit(1) }
fetch(arg('server') + '/game', {method: 'POST', body: JSON.stringify(game)})`]]) fs.writeFileSync(path.join(installed, 'spacetime', name), '#!/usr/bin/env node\n' + text, {mode: 0o755})
const simulated = {skip: process.platform === 'win32' && 'the programs in place of SpacetimeDB are scripts'}

// From here on nothing finds typescript but what the app came with.
delete process.env.NODE_PATH
require('node:module').Module._initPaths()
process.env.STATIC_VOID_HOME = path.join(scratch, 'home of mine')
const {start, plain} = require(path.join(installed, 'windows.cjs')), {begin, besides, FILE} = require(path.join(installed, 'begin.cjs'))

let made = 0
/** A game in a folder with spaces. */
const game = change => {
  const dir = path.join(scratch, `my game ${++made}`)
  fs.cpSync(yard, dir, {recursive: true})
  change?.(dir)
  return dir
}
const print = dir => fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(d => d.isFile()).map(d => path.join(d.parentPath, d.name)).sort()
  .map(f => path.relative(dir, f) + ' ' + createHash('sha256').update(fs.readFileSync(f)).digest('hex')).join('\n')

/** Electron as far as the app uses it, with a user who gives these answers. */
function electron({first = true, picks = [], closes = [], trusts = [], fails = [], beside = installed} = {}) {
  const e = {windows: [], said: [], asked: [], trusted: [], quits: 0, menu: null}
  apps.push(e)
  const app = Object.assign(new EventEmitter(), {isPackaged: true, getPath: name => { assert.equal(name, 'exe'); return path.join(beside, 'Static Void') }, whenReady: async () => {}, quit: () => { e.quits++ }, requestSingleInstanceLock: data => { e.lock = data; return first }})
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super()
      const contents = this.webContents = Object.assign(new EventEmitter(), {reloads: 0, reload() { this.reloads++ }, setWindowOpenHandler(f) { this.opens = f },
        session: {setPermissionRequestHandler(f) { contents.permits = f }, protocol: {handle(scheme, f) { assert.equal(scheme, 'staticvoid'); contents.answers = f }}, webRequest: {onBeforeRequest(filter, f) { contents.passes = url => { let ok; f({url}, r => { ok = !r.cancel }); return ok } }}}})
      this.options = options
      e.windows.push(this)
    }
    /** link: where the editor is. at: what it shows. unsaved: whether the page there has changes. */
    async loadURL(address) {
      if (this.unsaved && !this.#leaves()) return new Promise(() => {})
      this.unsaved = false
      if (fails.length) throw Object.assign(Error('(-176)'), {code: fails.shift()})
      this.at = address
      if (address.startsWith('http:')) this.link = address
      this.emit('loaded', address)
    }
    #leaves() { let goes = false; this.webContents.emit('will-prevent-unload', {preventDefault() { goes = true }}); return goes }
    focus() { this.focused = true }
    /** Whether it closed. */
    close() {
      if (this.unsaved && !this.#leaves()) return false
      this.destroy()
      return true
    }
    destroy() { e.windows.splice(e.windows.indexOf(this), 1); this.emit('closed'); if (!e.windows.length) app.emit('window-all-closed') }
  }
  const dialog = {
    showErrorBox: (_title, text) => { e.said.push(text); e.told?.() },
    showMessageBoxSync: (_win, options) => { e.asked.push(options); return closes.shift() ?? 0 },
    showMessageBox: async (_win, options) => { e.trusted.push(options); return {response: trusts.shift() ?? 0} },
    showOpenDialog: async (_win, options) => { e.picking = options; const at = picks.shift(); return {canceled: !at, filePaths: at ? [at] : []} },
  }
  return Object.assign(e, {electron: {app, BrowserWindow, Menu: {buildFromTemplate: t => t, setApplicationMenu: m => { e.menu = m }}, dialog, protocol: {registerSchemesAsPrivileged: s => { e.schemes = s }}}, app})
}
/** Starts the app with what follows its name on a command line. */
async function started(args, e = electron(), windows = 1) {
  const argv = process.argv
  process.argv = ['/opt/static-void', ...args]
  try { await start(e.electron) } finally { process.argv = argv }
  if (windows) await linked(e.windows[0])
  return e
}
/** Until the window shows such a page. */
const shows = async (win, what) => { while (!what.test(win.at ?? '')) await once(win, 'loaded'); return win.at }
const editor = /^http:/, player = /^staticvoid:.*index\.html/, linked = win => shows(win, editor)
const gone = async e => { for (const win of [...e.windows]) win.destroy() }

/** What the window's page asks. */
const ask = (win, method, url, body) => new Promise((resolve, reject) => {
  const {hostname, port, hash} = new URL(win.link)
  http.request({hostname, port, path: url, method, headers: {'x-static-void-key': hash.slice(1)}}, response => {
    let text = ''
    response.setEncoding('utf8').on('data', d => { text += d }).on('end', () => resolve({status: response.statusCode, body: JSON.parse(text)}))
  }).on('error', reject).end(body === undefined ? undefined : JSON.stringify(body))
})

/** Changes a tile's colour as the window does: refused until the rules are trusted, then one line. */
async function edited(win, dir) {
  const {project, files} = (await ask(win, 'POST', '/game', {root: dir})).body, file = 'data/tiles.json', was = files[file]
  assert.equal(project.root, dir)
  const text = was.replace(/"rgb": \d+/, '"rgb": 16711935'), changes = [{file, was, text}]
  assert.notEqual(text, was)
  const first = (await ask(win, 'POST', '/save', {root: dir, trust: null, changes})).body
  assert.equal(first.code, 'untrusted')
  assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), was)
  const saved = (await ask(win, 'POST', '/save', {root: dir, trust: first.rules.hash, changes})).body
  assert.deepEqual([saved.ok, saved.problem], [true, undefined])
  const now = fs.readFileSync(path.join(dir, file), 'utf8').split('\n'), before = was.split('\n')
  assert.equal(now.length, before.length)
  assert.equal(now.filter((line, i) => line !== before[i]).length, 1)
}

test('started alone: a folder from the computer\'s own window, a copy of it changed, and that again from the ones opened lately', async () => {
  const dir = game(), before = print(dir)
  let e = await started([], electron({picks: [undefined, dir]})), win = e.windows[0]
  assert.deepEqual((await ask(win, 'GET', '/game')).body, {none: true})
  assert.deepEqual((await ask(win, 'GET', '/recents')).body, {recents: [], picks: true, loads: true})
  assert.deepEqual((await ask(win, 'POST', '/pick', {})).body, {path: ''})
  assert.deepEqual((await ask(win, 'POST', '/pick', {})).body, {path: dir})
  assert.deepEqual(e.picking.properties, ['openDirectory'])
  const {project, copy} = (await ask(win, 'POST', '/open', {path: dir, copy: true})).body
  assert.equal(copy, true)
  assert(project.root.startsWith(process.env.STATIC_VOID_HOME))
  await edited(win, project.root)
  assert.equal(win.close(), true)
  assert.equal(e.quits, 1)

  e = await started([])
  win = e.windows[0]
  const lately = (await ask(win, 'GET', '/recents')).body.recents
  assert.deepEqual([lately[0].path, lately[0].copy], [project.root, true])
  const again = (await ask(win, 'POST', '/open', {path: lately[0].path})).body
  assert(again.files['data/tiles.json'].includes('"rgb": 16711935'))
  assert.equal(print(dir), before, 'the game itself')
  await gone(e)
})

test('started with a directory: that game, or why not', async () => {
  const dir = game()
  let e = await started([dir, '--edit'])
  assert.equal((await ask(e.windows[0], 'GET', '/game')).body.project.root, dir)
  assert(!('at' in (await ask(e.windows[0], 'GET', '/recents')).body))
  await gone(e)
  const before = print(dir)
  e = await started([dir, '--edit-copy'])
  const {project, copy} = (await ask(e.windows[0], 'GET', '/game')).body
  assert.deepEqual([copy, project.root.startsWith(process.env.STATIC_VOID_HOME)], [true, true])
  await edited(e.windows[0], project.root)
  assert.equal(print(dir), before)
  await gone(e)
  e = await started([dir + ' that moved', '--edit'])
  assert.deepEqual((await ask(e.windows[0], 'GET', '/game')).body, {none: true})
  const {started: why, at} = (await ask(e.windows[0], 'GET', '/recents')).body
  assert.match(why, /no folder at .*that moved/)
  assert.equal(at, undefined, 'or it would say so twice')
  await gone(e)
  assert.deepEqual(e.said, [])
  // Without what to do with it the start screen asks that.
  e = await started([dir])
  assert.deepEqual((await ask(e.windows[0], 'GET', '/game')).body, {none: true})
  const now = (await ask(e.windows[0], 'GET', '/recents')).body
  assert.deepEqual([now.at, now.started], [dir, undefined])
  assert.equal((await ask(e.windows[0], 'POST', '/open', {path: dir})).status, 200)
  assert.deepEqual(Object.keys((await ask(e.windows[0], 'GET', '/recents')).body).sort(), ['loads', 'picks', 'recents'], 'it is over once a game is open')
  await gone(e)
})

const own = (win, file) => win.webContents.answers(new Request('staticvoid://app/' + file))
const key = (win, key, more) => win.webContents.emit('before-input-event', {preventDefault() {}}, {type: 'keyDown', key, ...more})
/** Looks at a window that plays: its page is the player with this game's own data, and its server has this game. */
async function plays(win, dir, health = 3) {
  const at = new URL(await shows(win, player)), server = at.searchParams.get('server'), tiles = fs.readFileSync(path.join(dir, 'data/tiles.json'))
  assert.match(at.search, /^\?online=host&server=127\.0\.0\.1:\d+&database=game$/)
  assert.match(await (await own(win, 'index.html')).text(), /StaticVoidNetworkReady/)
  assert.equal(await (await own(win, 'project/tiles.json')).text(), tiles.toString())
  const listing = await (await own(win, 'project/game.json')).json(), goals = path.join(dir, 'data/goals.json')
  assert.equal(listing.tiles, 'tiles.json')
  assert.deepEqual(listing.goals, fs.existsSync(goals) ? ['goals-1.json'] : undefined)
  if (listing.goals) assert.equal(await (await own(win, 'project/goals-1.json')).text(), fs.readFileSync(goals, 'utf8'))
  const steps = path.join(dir, 'data/steps.json')
  assert.deepEqual(listing.clips, fs.existsSync(steps) ? [{name: 'Feet/a step', file: 'sounds/1.wav'}] : undefined)
  if (listing.clips) {
    assert.equal(await (await own(win, 'project/' + listing.movementSounds)).text(), fs.readFileSync(steps, 'utf8'))
    assert(fs.readFileSync(path.join(dir, 'Resources/Feet/a step.wav')).equals(Buffer.from(await (await own(win, 'project/sounds/1.wav')).arrayBuffer())))
  }
  assert.deepEqual(await (await fetch(`http://${server}/game`)).json(), {hash: createHash('sha256').update(tiles).digest('hex'), health})
  // Its own server, and nothing else: not even the editor's files.
  assert.deepEqual([`ws://${server}/v1`, win.link, 'http://127.0.0.1:1/', 'https://example.com/'].map(url => win.webContents.passes(url)), [true, false, false, false])
  let permitted
  win.webContents.permits(null, 'pointerLock', ok => { permitted = ok })
  assert(permitted)
  return server
}
const over = async server => { for (let i = 0; ; i++) { try { await fetch(`http://${server}/v1/ping`) } catch { return } assert(i < 100, 'it still runs'); await new Promise(r => setTimeout(r, 50)) } }
const rules = (dir, change) => { const f = path.join(dir, 'rules.ts'); fs.writeFileSync(f, change(fs.readFileSync(f, 'utf8'))) }

test('Load in the start screen: it asks before the rules run, plays the game as it is, and goes back', simulated, async () => {
  const list = {format: 1, milestone: 'a', version: 1, goals: [{id: 'door', title: 'Open a door', kind: 'event', event: 'door'}]}
  const goals = (d, count) => fs.writeFileSync(path.join(d, 'data/goals.json'), JSON.stringify({...list, goals: [{...list.goals[0], count}]}))
  const dir = game(d => {
    goals(d)
    fs.writeFileSync(path.join(d, 'data/steps.json'), JSON.stringify({format: 1, stride: 1, sounds: [{event: 'step', clips: ['Feet/a step'], volume: .5, near: 1, far: 9}]}))
    fs.mkdirSync(path.join(d, 'Resources/Feet'), {recursive: true})
    fs.writeFileSync(path.join(d, 'Resources/Feet/a step.wav'), Buffer.from([82, 73, 70, 70, 0, 255, 128, 13, 10]))
    const file = path.join(d, 'static-void.json'), manifest = JSON.parse(fs.readFileSync(file))
    fs.writeFileSync(file, JSON.stringify({...manifest, authored: [...manifest.authored, 'data/goals.json', 'data/steps.json']}))
  }), before = print(dir), e = await started([], electron({trusts: [0, 1, 1]})), win = e.windows[0], worlds = path.join(process.env.STATIC_VOID_HOME, 'worlds')
  const no = await ask(win, 'POST', '/load', {path: dir})
  assert.equal(no.status, 409)
  assert.match(no.body.problem, /Pocket Yard isn’t played, because that runs its rules \(rules\.ts\)/)
  const [{message, detail, buttons, defaultId, cancelId}] = e.trusted
  assert.deepEqual([message, buttons, defaultId, cancelId], ['Do you trust the rules of Pocket Yard?', ['Don’t play', 'Trust and play'], 0, 0])
  assert(detail.includes(path.join(dir, 'rules.ts')))
  assert(!fs.existsSync(worlds) && editor.test(win.at))
  assert.equal((await own(win, 'index.html')).status, 404)

  assert.deepEqual((await ask(win, 'POST', '/load', {path: dir})).body, {})
  let server = await plays(win, dir)
  key(win, 'F5')
  key(win, 'F5', {shift: true})
  await shows(win, /wait\.html/)
  await linked(win)
  await over(server)
  assert.equal((await own(win, 'project/tiles.json')).status, 404)
  assert.deepEqual((await ask(win, 'GET', '/game')).body, {none: true})
  const {recents, at, started: why} = (await ask(win, 'GET', '/recents')).body
  assert.deepEqual([recents[0].path, at, why], [dir, dir, undefined], 'its folder is in place')

  // The same rules aren't asked about again in this window. Others are.
  assert.deepEqual((await ask(win, 'POST', '/load', {path: recents[0].path})).body, {})
  await plays(win, dir)
  assert.deepEqual([e.trusted.length, print(dir)], [2, before])
  key(win, 'F5', {shift: true})
  await linked(win)
  // A goal that was edited since is in what is played next.
  goals(dir, 2)
  rules(dir, text => text.replace(/initialPlayerHealth\s*=\s*\d+/, 'initialPlayerHealth = 7'))
  assert.deepEqual((await ask(win, 'POST', '/load', {path: dir})).body, {})
  server = await plays(win, dir, 7)
  assert.equal(e.trusted.length, 3)
  assert.deepEqual(e.said, [])
  win.close()
  await over(server)
})

test('started with --load, by a file beside the program or once more: each asks first', simulated, async () => {
  const dir = game(), beside = handedOut({directory: 'yard', mode: 'load'}), inside = path.join(beside, 'yard')
  fs.cpSync(yard, inside, {recursive: true})
  for (const [args, from, root] of [[[dir, '--load'], installed, dir], [[], beside, inside]]) {
    let e = electron({beside: from, trusts: [1]})
    await started(args, e, 0)
    assert.equal(e.windows[0].at, 'staticvoid://app/wait.html', 'and no start screen before it')
    await plays(e.windows[0], root)
    assert.equal(e.trusted.length, 1)
    // One more, of which the rules weren't agreed to.
    e.app.emit('second-instance', {}, [], '/', {directory: dir, mode: 'load'})
    const other = e.windows[1]
    await linked(other)
    const {started: why, at} = (await ask(other, 'GET', '/recents')).body
    assert.match(why, /isn’t played, because that runs its rules/)
    assert.equal(at, dir)
    assert.deepEqual([e.trusted.length, e.said], [2, []])
    await gone(e)
    // What isn't there is said there too, and nothing is asked.
    e = await started([dir + ' that moved', '--load'])
    assert.match((await ask(e.windows[0], 'GET', '/recents')).body.started, /no folder at .*that moved/)
    assert.equal(e.trusted.length, 0)
    await gone(e)
  }
})

test('rules that can\'t be played say so, and nothing is played or changed', simulated, async () => {
  for (const [change, says, asked] of [
    [text => text + '\nconst = 5\n', /rules can't be read: .*\(line \d+\)/, 0],
    [text => "import {x} from './other'\n" + text + '\nexport const y = x\n', /rules import \.\/other, and rules have to be one file/, 0],
    [text => text + '\nthrow Error("not today")\n', /doesn't take Pocket Yard: .*not today/s, 1],
    [text => text.replace(/export function entityStep/, 'function entityStep'), /entityStep/, 1]]) {
    const dir = game(d => rules(d, change)), before = print(dir), e = await started([dir, '--load'], electron({trusts: [1]})), win = e.windows[0]
    const {started: why, at} = (await ask(win, 'GET', '/recents')).body
    assert.match(why, says)
    assert.deepEqual([e.trusted.length, at, print(dir), editor.test(win.at)], [asked, dir, before, true])
    await gone(e)
  }
})

test('from the editor and back: unsaved changes are asked about, and what is saved is what is played', simulated, async () => {
  const dir = game(), e = await started([dir, '--edit'], electron({closes: [0, 1], trusts: [1, 0]})), win = e.windows[0], play = e.menu.find(m => m.label === 'Game').submenu
  await edited(win, dir)
  win.unsaved = true
  key(win, 'F5')
  await new Promise(r => setTimeout(r, 200))
  assert.deepEqual([e.asked.length, editor.test(win.at), e.trusted.length], [1, true, 0])
  assert.deepEqual(e.asked[0].buttons, ['Keep editing', 'Leave without saving'])
  key(win, 'F5')
  const server = await plays(win, dir)
  play[1].click(null, win)
  await linked(win)
  await over(server)
  assert.equal((await ask(win, 'GET', '/game')).body.project.root, dir)

  // An open game that can't be played is gone on with. A user's own no needs no message.
  rules(dir, text => text + '\n// other\n')
  key(win, 'F5')
  await shows(win, /wait/)
  await linked(win)
  assert.deepEqual([e.trusted.length, e.said, (await ask(win, 'GET', '/game')).body.project.root], [2, [], dir])
  rules(dir, text => text + '\nconst = 5\n')
  play[0].click(null, win)
  await shows(win, /wait/)
  await linked(win)
  while (!e.said.length) await new Promise(r => setTimeout(r, 20))
  assert.match(e.said[0], /rules can't be read/)
  play[2].click(null, win)
  await shows(win, /wait/)
  await linked(win)
  assert.deepEqual((await ask(win, 'GET', '/game')).body, {none: true})
  await gone(e)
})

test('telemetry: off nobody hears of it, and local times both the editor and what is played, for this one address', simulated, async () => {
  const c = require('../../telemetry/collector.cjs').collector({versions: ['1.4.2']}), to = `http://127.0.0.1:${await c.listen(0)}/v1/metrics`, dir = game()
  /** Edits, plays and closes; what the player's page was let do. */
  const session = async () => {
    const e = await started([dir, '--edit'], electron({trusts: [0, 1]})), win = e.windows[0]
    await edited(win, dir)
    key(win, 'F5')
    await shows(win, /wait/)
    await linked(win)
    assert.equal((await ask(win, 'GET', '/game')).body.project.root, dir)
    key(win, 'F5')
    await shows(win, player)
    const {preload, additionalArguments} = win.options.webPreferences, policy = (await own(win, 'index.html')).headers.get('Content-Security-Policy')
    const seen = {preload, given: additionalArguments, policy: policy.includes(to), passes: win.webContents.passes(to), other: win.webContents.passes(to + '?a')}
    await plays(win, dir)
    key(win, 'F5', {shift: true})
    await linked(win)
    assert.equal(win.webContents.passes(to), false, 'the editor has its own')
    win.close()
    return seen
  }
  try {
    process.env.STATIC_VOID_TELEMETRY_ENDPOINT = to
    assert.deepEqual(await session(), {preload: undefined, given: undefined, policy: false, passes: false, other: false})
    await new Promise(r => setTimeout(r, 1500))
    assert.equal(c.about().batches, 0)
    process.env.STATIC_VOID_TELEMETRY = 'local'
    fs.cpSync(yard, dir, {recursive: true})
    const seen = await session()
    assert.deepEqual([path.basename(seen.preload), seen.policy, seen.passes, seen.other], ['preload.cjs', true, true, false])
    assert(fs.existsSync(seen.preload))
    assert.equal(JSON.parse(decodeURIComponent(seen.given[0].split('=')[1])).endpoint, to)
    // On a slow computer it takes long enough for what was measured to come in more than one part.
    const names = ['mount', 'save', 'preview'].map(n => 'sv.editor.' + n)
    const all = () => c.about().windows.flatMap(w => w.groups), counts = () => names.map(n => all().flatMap(g => g.series).filter(s => s.name === n).reduce((sum, s) => sum + s.count, 0))
    // The user's no to the first F5 is no preview.
    const expected = [1, 2, 1]
    for (let i = 0; counts().some((n, i) => n < expected[i]); i++) { assert(i < 60, `only ${counts()} came`); await new Promise(r => setTimeout(r, 50)); await c.turn() }
    // And no more, nor from anybody else.
    await new Promise(r => setTimeout(r, 500))
    await c.turn()
    const about = c.about()
    assert.deepEqual([counts(), [...new Set(all().map(g => g.surface))], about.refused, about.ignored], [expected, ['editor'], 0, 0])
    for (const word of ['yard', 'my game', 'tiles', path.basename(scratch)]) assert(!JSON.stringify(about).toLowerCase().includes(word.toLowerCase()), word)
  } finally { delete process.env.STATIC_VOID_TELEMETRY; delete process.env.STATIC_VOID_TELEMETRY_ENDPOINT; await c.close() }
})

test('a world plays in one window at a time', simulated, async () => {
  const dir = game(), e = electron({trusts: [1, 1]})
  await started([dir, '--load'], e, 0)
  await plays(e.windows[0], dir)
  e.app.emit('second-instance', {}, [], '/', {directory: dir, mode: 'load'})
  await linked(e.windows[1])
  assert.match((await ask(e.windows[1], 'GET', '/recents')).body.started, /in another window/)
  await plays(e.windows[0], dir)
  await gone(e)
})

test('a file with Windows line ends keeps them', async () => {
  const dir = game(d => { const f = path.join(d, 'data/tiles.json'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('\n', '\r\n')) })
  const e = await started([dir, '--edit'])
  await edited(e.windows[0], dir)
  const text = fs.readFileSync(path.join(dir, 'data/tiles.json'), 'utf8')
  assert.equal(text.split('\r\n').length, text.split('\n').length)
  await gone(e)
})

/** A folder with the program in it, and a file beside that if there is one. */
const handedOut = file => {
  const dir = path.join(scratch, `handed out ${++made}`)
  fs.mkdirSync(dir)
  if (file !== undefined) fs.writeFileSync(path.join(dir, FILE), typeof file === 'string' ? file : JSON.stringify(file))
  return dir
}

test('a file beside the program: its game is opened, wherever the program is started from', async () => {
  const dir = handedOut({directory: 'games/pocket yard', mode: 'edit'}), inside = path.join(dir, 'games/pocket yard')
  fs.cpSync(yard, inside, {recursive: true})
  const roots = []
  for (const [args, beside] of [[[], dir], [[inside, '--edit'], installed], [['--edit', inside], dir]]) {
    const e = await started(args, electron({beside}))
    roots.push((await ask(e.windows[0], 'GET', '/game')).body.project.root)
    await gone(e)
  }
  // By the start screen it is the same.
  const e = await started([], electron({picks: [inside]})), {path: picked} = (await ask(e.windows[0], 'POST', '/pick', {})).body
  roots.push((await ask(e.windows[0], 'POST', '/open', {path: picked, copy: false})).body.project.root)
  await gone(e)
  assert.deepEqual(roots, [inside, inside, inside, inside])

  // Both are moved elsewhere together. Then the game alone goes.
  const moved = path.join(scratch, 'moved away')
  fs.renameSync(dir, moved)
  const there = await started([], electron({beside: moved}))
  assert.equal((await ask(there.windows[0], 'GET', '/game')).body.project.root, path.join(moved, 'games/pocket yard'))
  await gone(there)
  fs.renameSync(path.join(moved, 'games'), path.join(moved, 'other'))
  const lost = await started([], electron({beside: moved}))
  assert.match((await ask(lost.windows[0], 'GET', '/recents')).body.started, /no folder at .*moved away.games.pocket yard/)
  await gone(lost)
})

test('what the command line says goes before the file, and what is wrong with the file is said', () => {
  const at = (file, ...args) => { const beside = handedOut(file); return [begin(args, {beside, from: '/work', platform: 'linux'}), beside] }
  const both = {directory: '../my game', mode: 'load'}
  let [how, beside] = at(both)
  assert.deepEqual(how, {directory: path.join(beside, '../my game'), mode: 'load'})
  ;[how, beside] = at(both, '--edit')
  assert.deepEqual(how, {directory: path.join(beside, '../my game'), mode: 'edit'})
  assert.deepEqual(at(both, 'other')[0], {directory: '/work/other', mode: 'load'})
  assert.deepEqual(at(both, 'other', '--edit-copy')[0], {directory: '/work/other', mode: 'edit-copy'})
  assert.deepEqual(at({directory: '/games/one'})[0], {directory: '/games/one'})
  assert.deepEqual(at({})[0], {})
  assert.deepEqual(at('\uFEFF{"directory": "/one", "mode": "edit"}')[0], {directory: '/one', mode: 'edit'})
  assert.match(at({mode: 'edit'})[0].problem, /which game/)
  assert.match(at(undefined, '--load')[0].problem, /which game/)
  for (const [wrong, words] of [
    ['{"directory": "C:\\My Games\\yard"}', /isn't JSON\. A \\ in a path is written as \\\\ there/], ['{', /isn't JSON\.$/], ['[]', /has to be \{/], ['null', /has to be \{/],
    [{folder: 'x'}, /"folder", which means nothing there/], [{directory: 5}, /"directory" in .* path of a folder/], [{directory: ' '}, /path of a folder/],
    [{...both, mode: 'play'}, /"mode" in .* "load", "edit" or "edit-copy"/], [{...both, mode: null}, /"mode" in/]]) {
    const {problem, ...rest} = at(wrong)[0]
    assert.match(problem, words)
    assert.deepEqual(rest, {}, 'nothing is guessed from the rest of it')
    // A command line that says it all needs no file; one that says some of it is not lost.
    assert.deepEqual(at(wrong, '/one', '--edit')[0], {directory: '/one', mode: 'edit'})
    assert.deepEqual([at(wrong, '/one')[0].directory, at(wrong, '/one')[0].problem], ['/one', problem])
  }
  const odd = handedOut()
  fs.mkdirSync(path.join(odd, FILE))
  assert.match(begin([], {beside: odd}).problem, /can't be read/)
})

test('where the program is, and paths as Windows has them', () => {
  assert.equal(besides('C:\\My Apps\\Static Void\\Static Void.exe', 'win32'), 'C:\\My Apps\\Static Void')
  assert.equal(besides('/opt/static void/Static Void', 'linux'), '/opt/static void')
  assert.equal(besides('/Applications/Static Void.app/Contents/MacOS/Static Void', 'darwin'), '/Applications')
  const beside = handedOut({directory: 'games/pocket yard', mode: 'edit'}), {directory} = begin([], {beside, platform: 'win32'})
  assert(directory.endsWith('\\games\\pocket yard'), directory)
})

test('the directory on a command line', () => {
  const beside = handedOut(), read = (args, from, platform) => begin(args, {beside, from, platform}).directory
  const win = (...args) => read(args, 'C:\\work', 'win32'), unix = (...args) => read(args, '/work', 'linux')
  assert.equal(win('C:\\My Games\\pocket yard'), 'C:\\My Games\\pocket yard')
  assert.equal(win('C:\\My Games\\pocket yard"'), 'C:\\My Games\\pocket yard')
  // As Windows hands on: "C:\My Games\pocket yard\" --edit
  assert.deepEqual(begin(['C:\\My Games\\pocket yard" --edit'], {beside, from: 'C:\\work', platform: 'win32'}), {directory: 'C:\\My Games\\pocket yard', mode: 'edit'})
  assert.equal(win('--no-sandbox', 'pocket yard'), 'C:\\work\\pocket yard')
  assert.equal(unix('--no-sandbox', '../a b/'), '/a b')
  for (const f of [win, unix]) for (const none of [[], [''], ['--flag']]) assert.equal(f(...none), undefined)
})

test('a second start is one more window of the first, with a game of its own', async () => {
  const one = game(), two = game(), other = electron({first: false})
  await started([two, '--edit'], other, 0)
  assert.deepEqual([other.lock, other.quits, other.windows.length], [{directory: two, mode: 'edit'}, 1, 0])
  const e = await started([one, '--edit'])
  e.app.emit('second-instance', {}, [], '/', other.lock)
  await linked(e.windows[1])
  assert(e.windows[1].focused)
  for (const [win, dir] of [[e.windows[0], one], [e.windows[1], two]]) assert.equal((await ask(win, 'GET', '/game')).body.project.root, dir)
  assert.notEqual(e.windows[0].options.webPreferences.partition, e.windows[1].options.webPreferences.partition)
  e.menu.find(m => m.label === 'File').submenu[0].click()
  await linked(e.windows[2])
  assert.deepEqual((await ask(e.windows[2], 'GET', '/game')).body, {none: true})
  e.windows[1].close()
  assert.equal(e.quits, 0)
  assert.equal((await ask(e.windows[0], 'GET', '/game')).status, 200)
  await gone(e)
  assert.equal(e.quits, 1)
})

test('a window reaches its own game\'s files and nothing else, and keeps no secrets of the app from its page', async () => {
  const e = await started([]), win = e.windows[0], contents = win.webContents, {origin} = new URL(win.link)
  assert(contents.passes(origin + '/game') && !win.options.webPreferences.preload)
  for (const url of ['https://example.com/', 'http://127.0.0.1:1/', origin.replace('127.0.0.1', 'localhost') + '/', origin.replace('http', 'ws') + '/', 'nonsense']) assert(!contents.passes(url), url)
  assert.deepEqual([win.options.webPreferences.sandbox, win.options.webPreferences.contextIsolation, win.options.webPreferences.nodeIntegration], [true, true, false])
  assert(!win.options.webPreferences.partition.startsWith('persist:'))
  assert.deepEqual(contents.opens(), {action: 'deny'})
  let stopped = false, permitted
  contents.emit('will-navigate', {preventDefault() { stopped = true }})
  contents.permits(null, 'media', ok => { permitted = ok })
  assert.deepEqual([stopped, permitted], [true, false])
  assert.deepEqual(plain({Path: 'x', Node_Path: 'y', NODE_OPTIONS: 'z'}), {Path: 'x', ELECTRON_RUN_AS_NODE: '1'})
  await gone(e)
})

test('closing with changes that aren\'t saved asks first', async () => {
  const e = await started([], electron({closes: [0, 1]})), win = e.windows[0]
  win.unsaved = true
  assert.equal(win.close(), false)
  assert.equal((await ask(win, 'GET', '/game')).status, 200)
  assert.equal(win.close(), true)
  assert.deepEqual(e.asked[0].buttons, ['Keep editing', 'Close without saving'])
  assert.deepEqual([e.asked.length, e.said, e.quits], [2, [], 1])
  // Its process ends by itself.
  for (let i = 0; ; i++) { try { await ask(win, 'GET', '/game') } catch { break } assert(i < 100, 'it still runs'); await new Promise(r => setTimeout(r, 50)) }
})

test('what stops by itself is said', async () => {
  let e = await started([]), win = e.windows[0]
  win.webContents.emit('render-process-gone', {}, {reason: 'crashed'})
  assert.deepEqual([win.webContents.reloads, e.asked[0].message], [1, 'Static Void stopped.'])
  await gone(e)

  // Windows that is short of something for a moment is asked again, and one that stays so is said.
  e = await started([], electron({fails: Array(3).fill('ERR_NO_BUFFER_SPACE')}))
  assert.equal((await ask(e.windows[0], 'GET', '/game')).status, 200)
  assert.deepEqual(e.said, [])
  await gone(e)
  e = electron({fails: Array(5).fill('ERR_NO_BUFFER_SPACE')})
  const short = new Promise(resolve => { e.told = resolve })
  await started([], e, 0)
  await short
  assert.match(e.said[0], /can’t start here/)

  // An app with a file missing says which.
  const broken = path.join(scratch, 'broken')
  fs.cpSync(installed, broken, {recursive: true})
  fs.rmSync(path.join(broken, 'editor/Build/out.wasm'))
  e = electron()
  const told = new Promise(resolve => { e.told = resolve })
  await require(path.join(broken, 'windows.cjs')).start(e.electron)
  await told
  assert.match(e.said[0], /out\.wasm/)
  assert.deepEqual([e.said.length, e.windows.length, e.quits], [1, 0, 1])
})

test('what is packaged: all of it named, with the server\'s own typescript, and nothing twice', () => {
  const about = JSON.parse(fs.readFileSync(path.join(installed, 'package.json')))
  assert.deepEqual([about.main, about.productName, about.dependencies], ['main.cjs', 'Static Void', {typescript: version}])
  const all = {build, web, server, typescript, version}, other = path.join(scratch, 'other')
  assert.throws(() => layOut(installed, all), {code: 'EEXIST'})
  assert.throws(() => layOut(other, {...all, version: '0.0.1'}), /needs typescript 0\.0\.1/)
  assert.throws(() => layOut(other, {...all, build: scratch}), /Missing .*out\.wasm/)
  // A player or a server that is one game's own would play that, whatever is opened.
  assert.throws(() => layOut(other, {...all, web: scratch}), /isn't what tools\/assemble-browser\.mjs made/)
  // The page is Unity's own, and only its size is changed.
  const its = fs.readFileSync(path.join(web, 'game/index.html'), 'utf8'), page = fs.readFileSync(path.join(installed, 'player/index.html'), 'utf8')
  assert.equal(page.replace(/<style>[^]*?<\/style>\n/, ''), its)
  assert.match(page, /#unity-canvas \{[^}]*width: 100% !important; height: 100% !important/)
  const strange = path.join(scratch, 'web with another page')
  fs.cpSync(web, strange, {recursive: true})
  for (const change of [t => t.replace('id="unity-canvas"', ''), t => t.replace('</head>', ''), t => t + '</head>']) {
    fs.writeFileSync(path.join(strange, 'game/index.html'), change(its))
    assert.throws(() => layOut(other, {...all, web: strange}), /isn't the one that Unity makes/)
  }
  assert(!fs.existsSync(other))
  const taken = path.join(scratch, 'web of a game'), strict = path.join(scratch, 'server of a game')
  fs.cpSync(web, taken, {recursive: true})
  fs.mkdirSync(path.join(taken, 'game/project'))
  assert.throws(() => layOut(other, {...all, web: taken}), /has a game in it/)
  fs.mkdirSync(path.join(strict, 'dist'), {recursive: true})
  fs.writeFileSync(path.join(strict, 'dist/bundle.js'), 'a game')
  assert.throws(() => layOut(other, {...all, server: strict}), /isn't the world server for any game/)
  assert(!fs.existsSync(other))
  assert(!fs.existsSync(path.join(installed, 'project/test.cjs')))
})

/** npx, npm and curl that only make what these scripts need of them, and say how they were asked. */
function tools() {
  const bin = fs.mkdtempSync(path.join(scratch, 'bin ')), log = path.join(bin, 'log')
  const write = (name, text) => fs.writeFileSync(path.join(bin, name), '#!/usr/bin/env bash\nset -e\n' + text, {mode: 0o755})
  write('npx', `printf '%s\\n' "$@" > "$LOG"; while (( $# )); do [[ $1 == --out ]] && out=$2; [[ $1 == @electron/* ]] && app=$2 title=$3; shift; done; mkdir -p "$out/$title-made"; cp -R "$app" "$out/$title-made/app"\n`)
  write('npm', `echo other > typescript-$(cut -d@ -f2 <<<"$3").tgz\n`)
  write('curl', `while (( $# )); do [[ $1 == -o ]] && out=$2; shift; done; d=$(mktemp -d); touch "$d/spacetimedb-standalone" "$d/spacetimedb-cli"; tar czf "$out" -C "$d" .\n`)
  return {log, run: (script, args, env = {}) => spawnSync('bash', [path.join(root, script), ...args], {encoding: 'utf8', cwd: scratch, env: {...process.env, ...env, LOG: log, PATH: bin + path.delimiter + process.env.PATH}})}
}
const list = file => spawnSync('tar', ['tzf', file], {encoding: 'utf8'}).stdout.trim().split('\n')

test('the scripts: Static Void and a game are packaged by the same one', {skip: process.platform === 'win32'}, () => {
  const {log, run} = tools(), wanted = require('../../network/world/package.json').dependencies.typescript
  // Of the version that the server has, as far as it says.
  const module = path.join(scratch, 'typescript')
  fs.mkdirSync(path.join(module, 'lib'), {recursive: true})
  for (const f of ['lib/typescript.js', 'LICENSE.txt', 'ThirdPartyNoticeText.txt']) fs.writeFileSync(path.join(module, f), '')
  fs.writeFileSync(path.join(module, 'package.json'), JSON.stringify({name: 'typescript', version: wanted}))
  const made = run('packaging/static-void/build.sh', ['linux', 'x64', build, web, server, 'static-void-linux-x64.tar.gz'], {TYPESCRIPT: module})
  assert.equal(made.status, 0, made.stderr)
  const inside = list(path.join(scratch, 'static-void-linux-x64.tar.gz'))
  for (const f of ['main.cjs', 'node_modules/typescript/lib/typescript.js', 'network/world/any-game.cjs', 'editor/Build/out.wasm', 'player/index.html', 'module.js', 'spacetime/spacetimedb-standalone']) assert(inside.includes('Static Void-made/app/' + f), f)
  const asked = fs.readFileSync(log, 'utf8').trim().split('\n')
  assert.deepEqual([asked[1], ...asked.slice(3, 7), ...asked.slice(-2)], ['@electron/packager@20', 'Static Void', '--platform=linux', '--arch=x64', '--electron-version=45.8.2', '--no-asar', '--no-prune'])
  // Another package under typescript's name isn't taken.
  const other = run('packaging/static-void/build.sh', ['linux', 'x64', build, web, server, 'other.tar.gz'])
  assert.notEqual(other.status, 0)
  assert.match(other.stderr, /isn't the package/)

  fs.writeFileSync(path.join(scratch, 'bundle.js'), '')
  const played = run('packaging/desktop/build.sh', ['linux', 'x64', web, path.join(scratch, 'bundle.js'), 'yard-linux-x64.tar.gz'])
  assert.equal(played.status, 0, played.stderr)
  assert(list(path.join(scratch, 'yard-linux-x64.tar.gz')).includes('yard-made/app/web/index.html'))
  assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').at(-1), '--no-asar')
})
