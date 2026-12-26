'use strict'
// The desktop app without Electron: laid out as it is packaged, in a
// folder with spaces, and run from there with nothing of this checkout, no
// NODE_PATH and a home of its own. Needs typescript, as the server's tests do:
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node packaging/static-void/test.cjs
// It runs the rules of the engine's own small game. The window itself, the
// folder dialog and the package around it take Electron.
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
const installed = path.join(scratch, 'Program Files', 'Static Void')
fs.mkdirSync(path.dirname(installed))
layOut(installed, {build, typescript, version})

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
function electron({first = true, picks = [], closes = [], beside = installed} = {}) {
  const e = {windows: [], said: [], asked: [], quits: 0, menu: null}
  apps.push(e)
  const app = Object.assign(new EventEmitter(), {isPackaged: true, getPath: name => { assert.equal(name, 'exe'); return path.join(beside, 'Static Void') }, whenReady: async () => {}, quit: () => { e.quits++ }, requestSingleInstanceLock: data => { e.lock = data; return first }})
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super()
      const contents = this.webContents = Object.assign(new EventEmitter(), {reloads: 0, reload() { this.reloads++ }, setWindowOpenHandler(f) { this.opens = f },
        session: {setPermissionRequestHandler(f) { contents.permits = f }, webRequest: {onBeforeRequest(filter, f) { contents.passes = url => { let ok; f({url}, r => { ok = !r.cancel }); return ok } }}}})
      this.options = options
      e.windows.push(this)
    }
    async loadURL(link) { this.link = link; this.emit('loaded', link) }
    focus() { this.focused = true }
    /** unsaved: as the page says it. Whether it closed. */
    close(unsaved) {
      let stays = Boolean(unsaved)
      if (unsaved) this.webContents.emit('will-prevent-unload', {preventDefault() { stays = false }})
      if (!stays) this.destroy()
      return !stays
    }
    destroy() { e.windows.splice(e.windows.indexOf(this), 1); this.emit('closed'); if (!e.windows.length) app.emit('window-all-closed') }
  }
  const dialog = {
    showErrorBox: (_title, text) => { e.said.push(text); e.told?.() },
    showMessageBoxSync: (_win, options) => { e.asked.push(options); return closes.shift() ?? 0 },
    showOpenDialog: async (_win, options) => { e.picking = options; const at = picks.shift(); return {canceled: !at, filePaths: at ? [at] : []} },
  }
  return Object.assign(e, {electron: {app, BrowserWindow, Menu: {buildFromTemplate: t => t, setApplicationMenu: m => { e.menu = m }}, dialog}, app})
}
/** Starts the app with what follows its name on a command line. */
async function started(args, e = electron(), windows = 1) {
  const argv = process.argv
  process.argv = ['/opt/static-void', ...args]
  try { await start(e.electron) } finally { process.argv = argv }
  if (windows) await linked(e.windows[0])
  return e
}
const linked = win => win.link ? win.link : once(win, 'loaded')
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
  assert.deepEqual((await ask(win, 'GET', '/recents')).body, {recents: [], picks: true, loads: false})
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
  // Without what to do with it the start screen asks that, and with loading it says that it can't yet.
  for (const [args, says] of [[[dir], undefined], [['--load', dir], /can’t load games yet/]]) {
    e = await started(args)
    assert.deepEqual((await ask(e.windows[0], 'GET', '/game')).body, {none: true})
    const {at, started: why} = (await ask(e.windows[0], 'GET', '/recents')).body
    assert.equal(at, dir)
    if (says) assert.match(why, says); else assert.equal(why, undefined)
    assert.equal((await ask(e.windows[0], 'POST', '/open', {path: dir})).status, 200)
    assert.deepEqual(Object.keys((await ask(e.windows[0], 'GET', '/recents')).body).sort(), ['loads', 'picks', 'recents'], 'it is over once a game is open')
    await gone(e)
  }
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
  assert.equal(win.close(true), false)
  assert.equal((await ask(win, 'GET', '/game')).status, 200)
  assert.equal(win.close(true), true)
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
  assert.throws(() => layOut(installed, {build, typescript, version}), {code: 'EEXIST'})
  assert.throws(() => layOut(path.join(scratch, 'other'), {build, typescript, version: '0.0.1'}), /needs typescript 0\.0\.1/)
  assert.throws(() => layOut(path.join(scratch, 'other'), {build: scratch, typescript, version}), /Missing .*out\.wasm/)
  assert(!fs.existsSync(path.join(scratch, 'other')))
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
  const made = run('packaging/static-void/build.sh', ['linux', 'x64', build, 'static-void-linux-x64.tar.gz'], {TYPESCRIPT: module})
  assert.equal(made.status, 0, made.stderr)
  const inside = list(path.join(scratch, 'static-void-linux-x64.tar.gz'))
  for (const f of ['main.cjs', 'node_modules/typescript/lib/typescript.js', 'network/world/stage.cjs', 'editor/Build/out.wasm']) assert(inside.includes('Static Void-made/app/' + f), f)
  const asked = fs.readFileSync(log, 'utf8').trim().split('\n')
  assert.deepEqual([asked[1], ...asked.slice(3, 7), asked.at(-1)], ['@electron/packager@20', 'Static Void', '--platform=linux', '--arch=x64', '--electron-version=45.8.2', '--no-prune'])
  // Another package under typescript's name isn't taken.
  const other = run('packaging/static-void/build.sh', ['linux', 'x64', build, 'other.tar.gz'])
  assert.notEqual(other.status, 0)
  assert.match(other.stderr, /isn't the package/)

  const web = path.join(scratch, 'web')
  fs.mkdirSync(path.join(web, 'game'), {recursive: true})
  fs.writeFileSync(path.join(web, 'game/index.html'), '')
  fs.writeFileSync(path.join(scratch, 'bundle.js'), '')
  const played = run('packaging/desktop/build.sh', ['linux', 'x64', web, path.join(scratch, 'bundle.js'), 'yard-linux-x64.tar.gz'])
  assert.equal(played.status, 0, played.stderr)
  assert(list(path.join(scratch, 'yard-linux-x64.tar.gz')).includes('yard-made/app/web/index.html'))
  assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').at(-1), '--overwrite')
})
