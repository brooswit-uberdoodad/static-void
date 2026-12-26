'use strict'
// node packaging/desktop/test.cjs: the desktop app's server runner and menu
// addresses, without Electron, SpacetimeDB or a network.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {EventEmitter} = require('node:events')
const {PassThrough} = require('node:stream')
const {localServer, lanAddresses} = require('./app/server.cjs')
const {parseServer, gamePage, mayReach, contentPolicy} = require('./app/address.cjs')

;(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-desktop-'))
  const module = path.join(tmp, 'bundle.js')
  fs.writeFileSync(module, 'module')
  function fixture({publishCode = 0, foreign = false, never = false, early = false} = {}) {
    const runs = [], children = [], killed = []
    let up = foreign
    const spawn = (file, args) => {
      const child = new EventEmitter()
      child.kill = () => { killed.push(path.basename(file)); setImmediate(() => { up = false; child.emit('exit', 0) }) }
      runs.push([path.basename(file), args])
      children.push(child)
      if (file.includes('spacetimedb-cli')) {
        child.stderr = new PassThrough()
        if (publishCode) child.stderr.write('Uploading\n\x1b[31mError: \x1b[0mthe rules are wrong\n')
        setImmediate(() => child.emit('close', publishCode))
      }
      else if (early) {
        child.stderr = new PassThrough()
        child.stderr.write('\x1b[31mError: \x1b[0mthe world is of a newer version\n')
        setImmediate(() => setImmediate(() => child.emit('exit', 1)))
      }
      else if (!never) setTimeout(() => { up = true }, 5)
      return child
    }
    const fetch = async url => { assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/v1\/ping$/); if (!up) throw Error('refused'); return {ok: true} }
    const server = localServer({bin: '/bin-dir', module, worlds: path.join(tmp, 'worlds' + Math.random()), database: 'game',
      spawn, fetch, wait: ms => new Promise(r => setTimeout(r, Math.min(ms, 2)))})
    return {server, runs, children, killed, fix: () => { publishCode = 0 }}
  }

  // Solo: one server on loopback, the module published once into this version's world.
  const a = fixture()
  assert.deepEqual(await a.server.start('127.0.0.1'), {port: 3000, database: 'game'})
  assert.equal(a.runs.length, 2)
  const [[standalone, sargs], [cli, cargs]] = a.runs
  assert.equal(standalone, 'spacetimedb-standalone')
  assert.deepEqual(sargs.slice(0, 3), ['start', '--listen-addr', '127.0.0.1:3000'])
  assert(sargs.includes('--data-dir') && sargs.includes('--jwt-priv-key-path') && sargs.includes('--jwt-pub-key-path'))
  assert.equal(cli, 'spacetimedb-cli')
  assert.deepEqual(cargs.slice(-3), ['--js-path', module, 'game'])
  assert(cargs.includes('--delete-data=never'))
  assert.equal(fs.readFileSync(path.join(a.server.root, 'published'), 'utf8'), a.server.version)
  assert(fs.existsSync(path.join(a.server.root, 'private.pem')))
  await a.server.start('127.0.0.1')
  assert.equal(a.runs.length, 2, 'same bind keeps the running server')
  // Hosting on the LAN restarts on every interface; the world is already published.
  await a.server.start('0.0.0.0')
  assert.equal(a.server.bind, '0.0.0.0')
  assert.deepEqual(a.runs.map(r => r[0]), ['spacetimedb-standalone', 'spacetimedb-cli', 'spacetimedb-standalone'])
  assert.equal(a.runs[2][1][2], '0.0.0.0:3000')
  await a.server.stop()
  assert.equal(a.server.bind, undefined)
  console.log('PASS solo publishes once, LAN hosting rebinds, stop')

  await assert.rejects(fixture({foreign: true}).server.start('127.0.0.1'), /already in use/)
  // A module that can't be published leaves no server behind, and the same start works once it can.
  const wrong = fixture({publishCode: 1})
  for (let i = 1; i <= 2; i++) {
    await assert.rejects(wrong.server.start('127.0.0.1'), /Could not set up the local world \(publish exited 1\):\nUploading\nError: the rules are wrong$/)
    assert.equal(wrong.server.bind, undefined)
    assert.deepEqual(wrong.killed, Array(i).fill('spacetimedb-standalone'))
  }
  wrong.fix()
  assert.deepEqual(await wrong.server.start('127.0.0.1'), {port: 3000, database: 'game'})
  assert.equal(wrong.server.bind, '127.0.0.1')
  await wrong.server.stop()
  await assert.rejects(fixture({early: true}).server.start('127.0.0.1'), /stopped while starting \(exit 1\):\nError: the world is of a newer version$/)
  const slow = fixture({never: true})
  await assert.rejects(slow.server.start('127.0.0.1'), /did not start/)
  assert.equal(slow.server.bind, undefined)
  console.log('PASS port in use, publish failure, early exit and no answer')

  assert.deepEqual(lanAddresses({lo: [{family: 'IPv4', address: '127.0.0.1', internal: true}],
    eth0: [{family: 'IPv4', address: '192.168.1.20', internal: false}, {family: 'IPv6', address: 'fe80::1', internal: false}]}),
    ['192.168.1.20'])

  // Every page the menu opens is one the engine's WebGL bridge accepts, and nothing else parses.
  const jslib = fs.readFileSync(path.join(__dirname, '../../Packages/com.brooswit.staticvoid/Runtime/Plugins/WebGL/StaticVoidSpacetimeBridge.jslib'), 'utf8')
  const accepts = new RegExp(/var desktop = \/(.+)\/\.exec\(location\.search\)/.exec(jslib)[1].replace(/\\\\/g, '\\'))
  for (const [text, host, port] of [['192.168.1.20', '192.168.1.20', 3000], [' My-PC.local:3001 ', 'my-pc.local', 3001]]) {
    assert.deepEqual(parseServer(text), {host, port})
    const page = new URL(gamePage('join', host, port, 'game'))
    assert.equal(page.host, 'app'); assert.equal(page.pathname, '/index.html')
    assert.match(page.search, accepts)
  }
  assert.match(new URL(gamePage('host', '127.0.0.1', 3000, 'game')).search, accepts)
  for (const bad of ['', 'http://1.2.3.4', '1.2.3.4:0', '1.2.3.4:70000', 'a/b', '..', 'a..b', '[::1]:3000', 'x y'])
    assert.equal(parseServer(bad), null, bad)
  console.log('PASS LAN addresses, join address parsing, pages the WebGL bridge accepts')

  // Telemetry: nothing of it unless whoever starts the app asks, and then its one address.
  const vm = require('node:vm'), {forPage} = require('./app/telemetry.cjs')
  const before = "default-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:; connect-src 'self' blob: data: ws://127.0.0.1:3000 http://127.0.0.1:3000"
  const to = 'http://127.0.0.1:4318/v1/metrics', game = '127.0.0.1:3000'
  for (const env of [{}, {STATIC_VOID_TELEMETRY: 'off'}, {STATIC_VOID_TELEMETRY: 'personal', STATIC_VOID_TELEMETRY_ENDPOINT: 'https://collector.example.com/v1/metrics'}]) {
    const off = forPage(env)
    assert.equal(off.to, undefined); assert.equal(off.text, undefined)
    assert.equal(contentPolicy(game, off.to), before)
    assert(!mayReach(to, game, off.to))
  }
  const on = forPage({STATIC_VOID_TELEMETRY: 'local'})
  assert.equal(on.to, to); assert.equal(JSON.parse(on.text).endpoint, to)
  assert.equal(contentPolicy(game, on.to), before + ' ' + to)
  for (const [url, ok] of [[to, true], ['ws://127.0.0.1:3000/x', true], ['http://127.0.0.1:3000/v1/ping', true], [to + '?a', false], ['http://127.0.0.1:4318/', false],
    ['http://127.0.0.1:4319/v1/metrics', false], ['https://127.0.0.1:3000/', false], ['https://example.com/', false], ['', false]]) assert.equal(mayReach(url, game, on.to), ok, url)
  // Its settings go to the game's page alone, not to the menu, and only when there are any.
  const preload = fs.readFileSync(path.join(__dirname, 'app/preload.cjs'), 'utf8')
  const exposed = (href, argv, isMainFrame = true) => {
    const got = {}
    vm.runInNewContext(preload, {require: () => ({contextBridge: {exposeInMainWorld: (name, what) => { got[name] = what }}, ipcRenderer: {}}), decodeURIComponent, process: {argv, isMainFrame}, location: {href}})
    return got
  }
  const page = gamePage('host', '127.0.0.1', 3000, 'game'), argv = ['electron', '--static-void-telemetry=' + encodeURIComponent(on.text)]
  assert.deepEqual(Object.keys(exposed(page, ['electron'])), [])
  assert.equal(exposed(page, argv).staticVoidTelemetry, on.text)
  assert.deepEqual(Object.keys(exposed(page, argv, false)), [])
  assert.deepEqual(Object.keys(exposed('staticvoid://app/menu.html', argv)), ['staticVoidDesktop'])
  console.log('PASS telemetry: off changes nothing the page may reach; on adds one exact address, and only the game page hears of it')
  fs.rmSync(tmp, {recursive: true, force: true})
})().catch(error => { console.error(error); process.exit(1) })
