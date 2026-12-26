'use strict'
// node packaging/desktop/test.cjs: the desktop app's server runner and menu
// addresses, without Electron, SpacetimeDB or a network.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {EventEmitter} = require('node:events')
const {PassThrough} = require('node:stream')
const {localServer, lanAddresses} = require('./app/server.cjs')
const {parseServer, gamePage} = require('./app/address.cjs')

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
  fs.rmSync(tmp, {recursive: true, force: true})
})().catch(error => { console.error(error); process.exit(1) })
