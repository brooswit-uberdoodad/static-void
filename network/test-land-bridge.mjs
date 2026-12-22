// NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/test-land-bridge.mjs ABS_OVERLAY
// (the overlay from tools/build-network-overlay.mjs.)
//
// Distant land through the emitted Unity adapter, over the world module's real
// reducers, clock and views (in-memory tables, no server). The page hears a
// view a few squares at a time, each square once while it stays in view, the
// view distance control works, and a game without onLand asks for nothing.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL, fileURLToPath} from 'node:url'
import {join, dirname} from 'node:path'
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
const [overlay] = process.argv.slice(2)
assert(overlay, 'usage: node network/test-land-bridge.mjs OVERLAY')
const require = createRequire(import.meta.url)
const ts = require('typescript')
const here = dirname(fileURLToPath(import.meta.url))

const out = mkdtempSync(join(tmpdir(), 'land-bridge-'))
const {stage, defaults} = require('./world/stage.cjs')
const pack = JSON.parse(readFileSync(defaults.world, 'utf8'))
pack.seeds = [11, ...pack.seeds]
pack.terrain = {...pack.terrain, profile: {name: 'coast-to-summit', version: 1, seeds: [11], view: {default: 512, max: 768}}}
writeFileSync(join(out, 'World.json'), JSON.stringify(pack))
stage(out, {world: join(out, 'World.json')})
const program = ts.createProgram(['survey', 'walk', 'items', 'rules'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const {api, client, timer, db} = require('./world/test-module.cjs')(out)
const {createStaticVoidSpacetimeBridge: make} =
  await import(pathToFileURL(join(overlay, 'network/client/unity-bridge-adapter.js')))

globalThis.location = {protocol: 'https:', host: 'fixture.invalid', pathname: '/fixture'}
const listeners = new Set(), subscriptions = []
const changed = () => { for (const f of [...listeners]) f() }
const ids = {}
const identity = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return name }}

function connection(name) {
  const ctx = client(identity(name))
  let connected = true, closed
  const table = view => ({
    iter: () => (connected && view ? view(ctx) : [])[Symbol.iterator](),
    onInsert: f => listeners.add(f), onDelete: f => listeners.add(f), onUpdate: f => listeners.add(f),
    removeOnInsert: f => listeners.delete(f), removeOnDelete: f => listeners.delete(f), removeOnUpdate: f => listeners.delete(f),
  })
  const reducers = {}
  for (const r of ['joinRoom', 'setViewDistance']) reducers[r] = args => {
    try { api[r](ctx, args) } catch (e) { return Promise.reject(Object.assign(new Error(e.message), {name: 'SenderError'})) }
    changed()
    return Promise.resolve()
  }
  const conn = {
    ctx, reducers,
    db: Object.fromEntries(Object.keys(api).filter(v => /InMyRoom$|^my[A-Z]|^distantLand$|^viewDistance$/.test(v)).map(v => [v, table(api[v])])),
    subscriptionBuilder() {
      let applied, ended = false
      const b = {onApplied(f) { applied = f; return b }, onError() { return b },
        subscribe(sql) {
          subscriptions.push({name, sql: [sql].flat()})
          queueMicrotask(() => { if (connected) applied?.() })
          return {unsubscribe() { ended = true }, isEnded: () => ended}
        }}
      return b
    },
    disconnect() { if (!connected) return; connected = false; api.leave(ctx); closed?.() },
  }
  const builder = {withUri() { return builder }, withDatabaseName() { return builder },
    withToken() { return builder }, onConnectError() { return builder },
    onConnect(f) { builder.connected = f; return builder }, onDisconnect(f) { closed = f; return builder },
    build() { queueMicrotask(() => builder.connected(conn, identity(name), 'fixture-only')); return conn }}
  return {conn, builder}
}
const pause = ms => new Promise(r => setTimeout(r, ms))
// The server's own clock, until a view is made, and the page's animation frames.
async function settle() {
  for (let i = 0; i < 60; i++) {
    const row = db.farClock.roomId.find('alpha')
    if (row) { api.farTurn(timer(1_000_000n), {clock: row}); changed() }
    await pause(1)
  }
  await pause(400)
}

async function player(name, onlineAction, land = true) {
  const {conn, builder} = connection(name)
  const bridge = make({builder: () => builder})
  // As DistantLand keeps them: squares arrive once and go when no longer named.
  const out = {conn, bridge, errors: [], frames: 0, got: 0, most: 0, tiles: new Map()}
  const options = {gameObject: name, database: 'fixture', uri: 'wss://other.invalid', onlineAction,
    onConnected() { bridge.joinRoom(name, 'alpha') }, onSnapshot() {}, onMotion() {}, onWindow() {},
    onError(e) { out.errors.push(e) }}
  if (land) options.onLand = json => {
    const frame = JSON.parse(json)
    out.view = frame; out.frames++; out.got += frame.add.length; out.most = Math.max(out.most, frame.add.length)
    for (const key of [...out.tiles.keys()]) if (!frame.keys.includes(key)) out.tiles.delete(key)
    for (const {key, tile} of frame.add) { assert(!out.tiles.has(key), 'a square is sent once'); out.tiles.set(key, tile) }
  }
  bridge.connect(options)
  await settle()
  return out
}
const whole = p => p.tiles.size === p.view.tiles && p.view.keys.length === p.view.tiles && p.view.keys.every(k => p.tiles.has(k))

const ann = await player('A', 'host')
assert.deepEqual(ann.errors, [])
assert.deepEqual([ann.view.seed, ann.view.cells, ann.view.most], [11, 512, 768])
assert(ann.view.tiles > 20 && whole(ann), 'the whole view reached the page')
assert(ann.most <= 4, 'a few squares a frame')
const [tile] = ann.tiles.values()
assert.deepEqual([tile.level, tile.heights.length, tile.land.length], [0, 37 * 37, 33 * 33])

const first = new Set(ann.tiles.keys()), before = ann.got
ann.bridge.setViewDistance('A', 768); await settle()
assert.equal(ann.view.cells, 768)
assert(whole(ann))
assert.equal(ann.got - before, [...ann.tiles.keys()].filter(k => !first.has(k)).length, 'only new squares are sent')
ann.bridge.setViewDistance('A', -5); ann.bridge.setViewDistance('A', 1.5); await settle()
assert.equal(ann.view.cells, 768, 'nonsense never reaches the server')
ann.bridge.setViewDistance('A', 0); await settle()
assert.deepEqual([ann.view.cells, ann.view.keys.length, ann.tiles.size], [0, 0, 0], 'off is off')
assert.deepEqual(ann.errors, [])

const plain = await player('P', 'join', false)
assert(!subscriptions.some(s => s.name === 'P' && s.sql.some(q => q.includes('distant_land'))), 'no land subscription without onLand')
assert.deepEqual(plain.errors, [])

const heard = ann.frames
ann.bridge.disconnect('A'); changed(); await settle()
assert.equal(ann.frames, heard, 'silent after leaving')
rmSync(out, {recursive: true, force: true})
console.log('land bridge: ' + ann.got + ' squares in ' + ann.frames + ' frames, once each, view distance 512, 768 and off')
