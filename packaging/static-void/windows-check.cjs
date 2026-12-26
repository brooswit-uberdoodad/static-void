'use strict'
// Goes through the packaged app on a real Windows, as somebody who has nothing
// else installed: starts Static Void.exe, uses its windows, and looks at what became of
// the files. test.cjs is the same without Electron.
//   node packaging/static-void/windows-check.cjs APP_ZIP PICTURES
// The exe gets a new home folder and an environment of Windows' own, without the
// Node that runs this. What is in the page is asked through Chromium's debugging port,
// and what is Windows' own (the folder window, messages, closing) is done by
// windows.ps1. With Unity's builds of the editor and the player in the app it waits until they
// run, but what a user does inside them is for a person to try: files are changed
// through what the editor itself calls, and only stand-ins.cjs says what it sees of a world.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {spawn, spawnSync, execFile} = require('node:child_process')
const {promisify} = require('node:util')

const [zip, pictures] = process.argv.slice(2).map(p => path.resolve(p))
const scratch = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'static void '))), profile = path.join(scratch, 'some one')
const wait = ms => new Promise(r => setTimeout(r, ms))
/** What this gives once it is something, or else what it is that never came. */
async function until(what, look, seconds = 60) {
  let last
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(200)) try { const found = await look(); if (found) return found } catch (error) { last = error }
  throw Error(`${what}: not within ${seconds} s${last ? ', ' + last.message : ''}`)
}
const print = dir => fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(d => d.isFile()).map(d => path.join(d.parentPath, d.name)).sort()
  .map(f => path.relative(dir, f) + ' ' + createHash('sha256').update(fs.readFileSync(f)).digest('hex')).join('\n')

/** Windows' own environment, and nothing of whoever runs this. */
function clean() {
  const {SystemRoot, SystemDrive, ComSpec, ProgramFiles, ProgramData, PATHEXT, NUMBER_OF_PROCESSORS, PROCESSOR_ARCHITECTURE} = process.env
  const local = path.join(profile, 'AppData', 'Local'), temp = path.join(local, 'Temp')
  // Windows' folder window complains when a user has no desktop.
  for (const d of [temp, path.join(profile, 'AppData', 'Roaming'), ...['Desktop', 'Documents', 'Downloads'].map(f => path.join(profile, f))]) fs.mkdirSync(d, {recursive: true})
  return {SystemRoot, windir: SystemRoot, SystemDrive, ComSpec, ProgramFiles, ProgramData, PATHEXT, NUMBER_OF_PROCESSORS, PROCESSOR_ARCHITECTURE,
    PATH: [path.join(SystemRoot, 'System32'), SystemRoot].join(';'), USERPROFILE: profile, HOMEDRIVE: profile.slice(0, 2), HOMEPATH: profile.slice(2),
    APPDATA: path.join(profile, 'AppData', 'Roaming'), LOCALAPPDATA: local, TEMP: temp, TMP: temp}
}
const env = clean()

/** One page of the app, over Chromium's own protocol. */
async function page(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map()
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(Error('The page can\'t be reached')) })
  let last = 0
  socket.onmessage = ({data}) => { const {id, result, error} = JSON.parse(data); waiting.get(id)?.(error ? Promise.reject(Error(error.message)) : result); waiting.delete(id) }
  // It may be gone before it answers.
  socket.onclose = () => { for (const answer of waiting.values()) answer(Promise.reject(Error('The page is gone'))) }
  const send = (method, params = {}) => new Promise((resolve, reject) => { if (socket.readyState !== 1) return reject(Error('The page is gone')); waiting.set(++last, resolve); socket.send(JSON.stringify({id: last, method, params})) })
  const run = async code => {
    const {result, exceptionDetails} = await send('Runtime.evaluate', {expression: code, awaitPromise: true, returnByValue: true, userGesture: true})
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  // A page that closes may be gone before it says so.
  return {target, run, close: () => send('Page.close').catch(() => {}),
    /** What the editor asks, from its own page and with its key. */
    ask: (method, url, body) => run(`fetch(${JSON.stringify(url)}, {method: '${method}', headers: {'x-static-void-key': location.hash.slice(1)}${body === undefined ? '' : ', body: ' + JSON.stringify(JSON.stringify(body))}})
      .then(async r => ({status: r.status, body: await r.json()}))`),
    click: async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1}) },
    async picture(name) { fs.writeFileSync(path.join(pictures, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64')) }}
}

const running = new Map() // the app of each process
/** Starts the exe with a command line exactly as written. */
async function start(exe, line = '', {cwd = profile} = {}) {
  const port = await new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const {port} = s.address(); s.close(() => resolve(port)) }) })
  const child = spawn(exe, [`--remote-debugging-port=${port}`, '--remote-allow-origins=*', `"--user-data-dir=${path.join(profile, 'AppData', 'Roaming', 'Static Void')}"`, line],
    {cwd, env, argv0: `"${exe}"`, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe']})
  let said = ''
  for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', d => { said += d })
  const ended = new Promise(resolve => { child.on('exit', code => { running.delete(child); resolve(code) }); child.on('error', error => { said += error; resolve(-1) }) })
  const powershell = path.join(env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const app = {child, ended,
    all: async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`, {signal: AbortSignal.timeout(10000)})).json()).filter(t => t.type === 'page'),
    pages: async () => (await app.all()).filter(t => t.url.startsWith('http://127.0.0.1:')),
    async page(at = () => true) {
      const target = await until('a window with a page', async () => (await app.pages()).find(at)).catch(error => { throw Error(`${error.message}\n${said}`) })
      const it = await page(target)
      // Its message goes when the editor runs, and says so if it can't.
      await until('the editor in the page', () => it.run('document.readyState === "complete" && document.getElementById("said").hidden'), 180)
        .catch(async error => { throw Error(`${error.message}: ${await it.run('document.body.innerText')}`) })
      return it
    },
    /** The page that plays a game, once the player is in its world. */
    async player() {
      const target = await until('a window that plays', async () => {
        const all = await app.all(), plays = all.find(t => t.url.startsWith('staticvoid://app/index.html')), asks = all.find(t => t.url.startsWith('http://127.0.0.1:'))
        if (plays || !asks) return plays
        const start = await page(asks), problem = await start.run('window.loadSaid') ?? (await start.ask('GET', '/recents')).body.started
        return problem && {problem}
      }, 120).catch(error => { throw Error(`${error.message}\n${said}`) })
      if (target.problem) throw Error(`It isn't played: ${target.problem}\n${said}`)
      const it = await page(target)
      await until('the world', () => it.run('window.played ? played.health && played.chunks || played.problem : document.getElementById("unity-loading-bar")?.style.display === "none"'), 180)
        .catch(async error => { throw Error(`${error.message}: ${await it.run('document.body.innerText')}\n${said}`) })
      return it
    },
    async windows(what, text = '') {
      const {stdout} = await promisify(execFile)(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'windows.ps1'), '-App', child.pid, '-Do', what, ...text ? ['-Text', text] : []])
        .catch(async error => { throw Error(`${what} ${text}: ${error.stderr || error.message}`) })
      return stdout.trim().replace(/\r/g, '')
    },
    shoot: name => promisify(execFile)(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'windows.ps1'), '-App', child.pid, '-Do', 'shoot', '-Text', path.join(pictures, name + '.png')]).catch(() => {}),
    async close() {
      await app.windows('close')
      const code = await Promise.race([ended, wait(20000).then(() => 'still there')])
      assert.equal(code, 0, `it ended with ${code}\n${said}`)
    }}
  running.set(child, app)
  return app
}

/** What Load in the start screen does. The page is gone once it plays. */
const load = (it, dir) => it.run(`void fetch('/load', {method: 'POST', headers: {'x-static-void-key': location.hash.slice(1)}, body: ${JSON.stringify(JSON.stringify({path: dir}))}}).then(r => r.json()).then(b => { window.loadSaid = b.problem })`)
/** Looks at a page that plays: the game's own tiles, on ground that is made of them, by its own rules. */
async function plays(it, dir, health = 3) {
  assert.equal(await it.run("fetch('project/tiles.json').then(r => r.text())"), fs.readFileSync(path.join(dir, 'data/tiles.json'), 'utf8'))
  if (await it.run('window.played !== undefined')) assert.deepEqual(await it.run('played'), {health: [health], chunks: 9, ofItsTiles: true})
  await fills(it)
}

/** The game has all of the page, without Unity's line of buttons under it. How wide and high that is. */
async function fills(it) {
  await until("the game's canvas", () => it.run('document.getElementById("unity-canvas") !== null'))
  const {width, height, box, buttons} = await it.run(`(() => { const {x, y, width, height} = document.getElementById('unity-canvas').getBoundingClientRect(), under = document.getElementById('unity-footer')
    return {width: innerWidth, height: innerHeight, box: [x, y, width, height], buttons: under.getClientRects().length} })()`)
  assert.deepEqual([box, buttons], [[0, 0, width, height], 0])
  return `${width},${height}`
}
/** And still has when somebody makes the window smaller and larger again. */
async function sizes(app, it) {
  let was = await fills(it)
  const seen = new Set([was])
  for (const size of ['800,560', '1000,700']) {
    await app.windows('size', size)
    await until(`a window of ${size}`, async () => await it.run('`${innerWidth},${innerHeight}`') !== was)
    // The window is made larger in more than one go.
    await wait(1000)
    was = await fills(it)
    seen.add(was)
  }
  assert.equal(seen.size, 3, [...seen].join(' and '))
}

/** Makes one tile's colour another through the editor's own way of saving, and looks at the file. */
async function edited(it, dir) {
  const file = 'data/tiles.json', {body: {project, files}} = await it.ask('POST', '/game', {root: dir}), was = files[file]
  assert.equal(project.root, dir)
  const changes = [{file, was, text: was.replace(/"rgb": \d+/, '"rgb": 16711935')}]
  const first = (await it.ask('POST', '/save', {root: dir, trust: null, changes})).body
  assert.equal(first.code, 'untrusted')
  const saved = (await it.ask('POST', '/save', {root: dir, trust: first.rules.hash, changes})).body
  assert.deepEqual([saved.ok, saved.problem], [true, undefined])
  const now = fs.readFileSync(path.join(dir, file), 'utf8').split('\n'), before = was.split('\n')
  assert.deepEqual([now.length, now.filter((l, i) => l !== before[i]).length], [before.length, 1])
}

let passed = 0
/** needs: whether what an earlier one leaves for it is there. */
async function step(name, run, needs = () => true) {
  if (!needs()) return console.log(`SKIP ${name}: it goes on with what one before it didn't get to`)
  const from = Date.now(), took = () => `(${((Date.now() - from) / 1000).toFixed(1)} s)`
  try {
    await Promise.race([run(), wait(240000).then(() => { throw Error('Not done within 4 minutes') })])
    passed++; console.log(`PASS ${name} ${took()}`)
  } catch (error) {
    // The others say something too.
    console.log(`FAIL ${name} ${took()}\n`, error)
    process.exitCode = 1
    for (const [child, app] of running) {
      await app.shoot('failed ' + name.replace(/[^a-z0-9]+/gi, ' ').slice(0, 40).trim())
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'])
    }
  }
}

;(async () => {
  assert(zip && pictures && process.platform === 'win32', 'Usage, on Windows: node packaging/static-void/windows-check.cjs APP_ZIP PICTURES')
  fs.mkdirSync(pictures, {recursive: true})
  for (const program of ['node', 'npm', 'npx', 'git', 'spacetime', 'dotnet']) assert.notEqual(spawnSync(path.join(env.SystemRoot, 'System32/where.exe'), [program], {env}).status, 0, `${program} is in reach`)
  // Unpacked as a user would, into a folder that is nowhere near this checkout.
  const programs = path.join(scratch, 'My Programs')
  fs.mkdirSync(programs)
  assert.equal(spawnSync(path.join(env.SystemRoot, 'System32/tar.exe'), ['-xf', zip, '-C', programs], {stdio: 'inherit'}).status, 0)
  const home = path.join(programs, fs.readdirSync(programs)[0]), exe = path.join(home, 'Static Void.exe')
  assert(fs.existsSync(exe), exe)
  const games = path.join(scratch, 'My Games'), game = path.join(games, 'pocket yard'), second = path.join(games, 'another yard')
  const yard = (dir, change = text => text) => {
    fs.cpSync(path.join(__dirname, '../../project/examples/pocket-yard'), dir, {recursive: true})
    const rules = path.join(dir, 'rules.ts'), was = fs.readFileSync(rules, 'utf8'), now = change(was)
    fs.writeFileSync(rules, now)
    return dir
  }
  for (const dir of [game, second]) yard(dir)
  const before = print(game)
  let copy

  await step('started alone: Windows\' own folder window, a copy, one tile of it changed, and a close that asks first', async () => {
    const app = await start(exe), it = await app.page()
    assert.deepEqual((await it.ask('GET', '/game')).body, {none: true})
    assert.deepEqual((await it.ask('GET', '/recents')).body, {recents: [], picks: true, loads: true})
    await it.picture('1 start')
    const picking = it.ask('POST', '/pick', {})
    await wait(3000)
    await app.shoot('2 folder window')
    assert.equal(await app.windows('pick', game), 'Choose a game’s folder')
    assert.deepEqual((await picking).body, {path: game})
    const {project} = (await it.ask('POST', '/open', {path: game, copy: true})).body
    assert(project.root.startsWith(path.join(profile, '.static-void', 'copies')), project.root)
    await edited(it, project.root)
    copy = project.root
    // Chromium asks nothing for a page that nobody used.
    await it.click(20, 20)
    await it.run('window.staticVoidEditorUnsaved = true')
    await app.windows('close')
    await wait(2000)
    await app.shoot('3 unsaved')
    assert.match(await app.windows('press', 'Keep editing'), /Some changes aren’t saved/)
    assert.equal((await it.ask('GET', '/game')).body.project.root, copy)
    await app.windows('close')
    await app.windows('press', 'Close without saving')
    assert.equal(await Promise.race([app.ended, wait(20000)]), 0)
  })

  await step('again: that copy is the first of the ones opened lately, with what was changed', async () => {
    const app = await start(exe), it = await app.page(), [first, next] = (await it.ask('GET', '/recents')).body.recents
    assert.deepEqual([first.path, first.copy, next.path], [copy, true, game])
    assert((await it.ask('POST', '/open', {path: first.path})).body.files['data/tiles.json'].includes('"rgb": 16711935'))
    await app.close()
  }, () => copy)

  await step('a quoted path with spaces, and a second start that is one more window', async () => {
    const app = await start(exe, `"${game}" --edit`), it = await app.page()
    assert.equal((await it.ask('GET', '/game')).body.project.root, game)
    await it.picture('4 a game by its path')
    const other = await start(exe, `"${second}\\" --edit`)
    assert.equal(await Promise.race([other.ended, wait(30000)]), 0)
    const another = await app.page(t => t.id !== it.target.id)
    assert.equal((await another.ask('GET', '/game')).body.project.root, second)
    await edited(another, second)
    another.close()
    await until('one window', async () => (await app.pages()).length === 1)
    await app.close()
  })

  await step('a file beside the program, started from elsewhere, and a game that isn\'t there', async () => {
    fs.cpSync(second, path.join(home, 'my game'), {recursive: true})
    fs.writeFileSync(path.join(home, 'static-void.start.json'), '{"directory": "my game", "mode": "edit"}')
    let app = await start(exe, '', {cwd: games})
    assert.equal((await (await app.page()).ask('GET', '/game')).body.project.root, path.join(home, 'my game'))
    await app.close()
    fs.rmSync(path.join(home, 'static-void.start.json'))
    app = await start(exe, '"no such yard" --edit', {cwd: games})
    assert.match((await (await app.page()).ask('GET', '/recents')).body.started, /no folder at .*My Games\\no such yard/)
    await app.close()
  })

  const no = 'Don’t play', yes = 'Trust and play'
  await step('Load in the start screen: Windows asks about its rules, it is played as it is, and Shift+F5 goes back', async () => {
    const app = await start(exe)
    let it = await app.page()
    const refused = it.ask('POST', '/load', {path: game})
    await wait(3000)
    await app.shoot('5 trust')
    assert.match(await app.windows('press', no), /Do you trust the rules of Pocket Yard\?[^]*rules\.ts/)
    const {status, body} = await refused
    assert.equal(status, 409)
    assert.match(body.problem, /isn’t played, because that runs its rules/)
    await load(it, game)
    await app.windows('press', yes)
    const player = await app.player()
    await plays(player, game)
    await app.shoot('6 playing')
    await sizes(app, player)
    await app.shoot('7 playing in another size')
    await app.windows('key', '+{F5}')
    it = await app.page()
    const {at, started} = (await it.ask('GET', '/recents')).body
    assert.deepEqual([at, started], [game, undefined])
    // Its rules were agreed to in this window, and its world is there already.
    await load(it, game)
    await plays(await app.player(), game)
    await app.close()
  })

  await step('--load plays the changed copy, and a file beside the program a game with other rules', async () => {
    let app = await start(exe, `"${copy}" --load`)
    await app.windows('press', yes)
    await plays(await app.player(), copy)
    await app.close()
    const other = yard(path.join(home, 'other rules'), text => text.replace('initialPlayerHealth = 3', 'initialPlayerHealth = 7'))
    fs.writeFileSync(path.join(home, 'static-void.start.json'), '{"directory": "other rules", "mode": "load"}')
    app = await start(exe, '', {cwd: games})
    await app.windows('press', yes)
    await plays(await app.player(), other, 7)
    await app.close()
    fs.rmSync(path.join(home, 'static-void.start.json'))
  }, () => copy)

  await step('F5 in the editor: unsaved changes are asked about, and Shift+F5 goes back to that game', async () => {
    const app = await start(exe, `"${second}" --edit`)
    let it = await app.page()
    await it.click(20, 20)
    await it.run('window.staticVoidEditorUnsaved = true')
    await app.windows('key', '{F5}')
    assert.match(await app.windows('press', 'Keep editing'), /Some changes aren’t saved/)
    assert.equal((await it.ask('GET', '/game')).body.project.root, second)
    await app.windows('key', '{F5}')
    await app.windows('press', 'Leave without saving')
    await app.windows('press', yes)
    await plays(await app.player(), second)
    await app.windows('key', '+{F5}')
    it = await app.page()
    assert.equal((await it.ask('GET', '/game')).body.project.root, second)
    await app.close()
  })

  await step('rules that can\'t be played: it says why, plays nothing else, and changes nothing', async () => {
    for (const [name, change, why, asked] of [['unreadable', text => text + '\nconst = 5\n', /rules can't be read/, false], ['throws', text => text + '\nthrow Error("not today")\n', /not today/, true]]) {
      const dir = yard(path.join(games, name), change), was = print(dir), app = await start(exe, `"${dir}" --load`)
      if (asked) await app.windows('press', yes)
      const it = await app.page(), {at, started} = (await it.ask('GET', '/recents')).body
      assert.match(started, why)
      assert.deepEqual([at, print(dir)], [dir, was])
      await it.picture('8 ' + name)
      await app.close()
    }
  })

  await step('the game that was copied is as it was, and nothing of the app still runs', async () => {
    assert.equal(print(game), before)
    const list = spawnSync(path.join(env.SystemRoot, 'System32/tasklist.exe'), ['/fo', 'csv'], {encoding: 'utf8'}).stdout
    assert(list.includes('tasklist.exe') && !/Static Void|spacetimedb/i.test(list), list)
  })
  console.log(`${passed} of 9 passed`)
})().catch(async error => { console.error(error); process.exitCode = 1 }).finally(async () => {
  for (const child of running.keys()) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'])
  try { fs.rmSync(scratch, {recursive: true, force: true, maxRetries: 5, retryDelay: 500}) } catch { /* Windows still has one of its files */ }
  process.exit()
})
