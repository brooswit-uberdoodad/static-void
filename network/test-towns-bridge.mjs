// NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/test-towns-bridge.mjs ABS_OVERLAY
// (the overlay from tools/build-network-overlay.mjs.)
//
// Towns through the emitted Unity adapter, over the world module's real
// reducers, clocks and views (in-memory tables, no server). A blueprint reaches
// the page once while its work is near, a changed block as its section only; a
// page that keeps what it hears, as StreamedTowns does, has what the server has.
// So has one that draws the towns from afar (DistantWorks): each picture comes
// once, and again when it is another.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL, fileURLToPath} from 'node:url'
import {join, dirname} from 'node:path'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
const [overlay] = process.argv.slice(2)
assert(overlay, 'usage: node network/test-towns-bridge.mjs OVERLAY')
const require = createRequire(import.meta.url)
const ts = require('typescript')

const out = mkdtempSync(join(tmpdir(), 'towns-bridge-'))
require('./world/fixtures/towns.cjs')(out, (pack, tiles) => { // the first room's world has distant land, and townsfolk with a use for all there is
  require('./world/fixtures/homes.cjs').homely(pack, 100, true, tiles)
  pack.terrain.profile = {name: 'coast-to-summit', version: 1, seeds: [pack.seeds[0]], view: {default: 512, max: 768}}
  pack.towns.reputation = {kill: {loss: 40, gain: 20}, block: {loss: 2, gain: 1}, fade: 3, least: -320, most: 200}
})
const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'horizon'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const {api, client, timer, db, survey} = require('./world/test-module.cjs')(out)
const {unpackBlocks} = require(join(out, 'check/masonry.js')), OTHERS = ['stone', 'ore', 'metal', 'gems', 'food']
const {createStaticVoidSpacetimeBridge: make} =
  await import(pathToFileURL(join(overlay, 'network/client/unity-bridge-adapter.js')))

// The connection's tables, under the names the generated client really gives
// them (a view's export, not its SQL name): a cast in the adapter hides a wrong
// one from the compiler, and a name made up here would hide it from this test.
const generated = [...readFileSync(join(overlay, 'network/client/index.js'), 'utf8')
  .matchAll(/(\w+):\s*__table\(\{\s*name:\s*['"](\w+)['"]/g)].map(([, property, name]) => ({property, name}))
assert(generated.some(t => t.name === 'distant_works'), 'the generated client has the distant_works view')
for (const t of generated) assert.equal(typeof api[t.property], 'function', 'the module exports the view behind ' + t.property)

globalThis.location = {protocol: 'https:', host: 'fixture.invalid', pathname: '/fixture'}
const listeners = new Set(), subscriptions = []
const changed = () => { for (const f of new Set([...listeners].flatMap(ears => [...ears]))) f() }
const ids = {}
const identity = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return name }}
let clock = 1_000_000n

// lacks: views the server hasn't got, though the page was built with them: one that asks for any gets nothing of what it asks for with it.
function connection(name, lacks) {
  const ctx = client(identity(name))
  let connected = true, closed
  const table = (view, ears = new Set()) => ({
    ears, iter: () => (connected && view ? view(ctx) : [])[Symbol.iterator](),
    ...Object.fromEntries(['Insert', 'Delete', 'Update'].flatMap(on => [
      ['on' + on, f => { ears.add(f); listeners.add(ears) }], ['removeOn' + on, f => { ears.delete(f) }]])),
  })
  const reducers = {joinRoom(args) {
    ctx.timestamp.microsSinceUnixEpoch = clock
    try { api.joinRoom(ctx, args) } catch (e) { return Promise.reject(Object.assign(new Error(e.message), {name: 'SenderError'})) }
    changed()
    return Promise.resolve()
  }}
  const conn = {
    ctx, reducers,
    db: Object.fromEntries(generated.filter(t => /_in_my_room$|_in_my_window$|^my_|^distant_works$/.test(t.name)).map(t => [t.property, table(lacks.includes(t.name) ? undefined : api[t.property])])),
    subscriptionBuilder() {
      let applied, failed, ended = false
      const b = {onApplied(f) { applied = f; return b }, onError(f) { failed = f; return b },
        subscribe(sql) {
          const no = lacks.find(view => [sql].flat().some(q => q.endsWith(' ' + view)))
          subscriptions.push({name, sql: [sql].flat(), refused: !!no})
          queueMicrotask(() => { if (!connected) return; if (no) { ended = true; failed?.({event: new Error('no such table: ' + no)}) } else applied?.() })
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
const settle = () => new Promise(r => setTimeout(r, 250))
function run(seconds) {
  for (let i = 0; i < seconds * 10; i++) {
    clock += 100_000n
    const row = db.campClock.roomId.find('alpha')
    if (row) api.campTurn(timer(clock), {clock: row})
    const far = db.farClock.roomId.find('alpha')
    if (far) api.farTurn(timer(clock), {clock: far})
  }
}

async function player(name, onlineAction, {towns = true, lacks = []} = {}) {
  const {conn, builder} = connection(name, lacks)
  const bridge = make({builder: () => builder})
  const page = {conn, bridge, errors: [], frames: 0, blueprints: 0, sections: 0, most: 0, works: new Map(), stumps: [], towns: [], far: new Map(), pictures: 0, widest: 0}
  const options = {gameObject: name, database: 'fixture', uri: 'wss://other.invalid', onlineAction,
    onConnected() { bridge.joinRoom(name, 'alpha') }, onSnapshot() {}, onMotion() {}, onWindow() {},
    onError(e) { page.errors.push(e) }}
  // As StreamedTowns keeps them.
  if (towns) options.onTowns = json => {
    const frame = JSON.parse(json)
    page.frames++; page.blueprints += frame.add.length; page.sections += frame.masonry.length; page.most = Math.max(page.most, json.length)
    for (const key of [...page.works.keys()]) if (!frame.keys.includes(key)) page.works.delete(key)
    for (const w of frame.add) page.works.set(w.key, {blocks: JSON.stringify(w.blocks), full: w.full, sections: new Map()})
    for (const m of frame.masonry) {
      const work = page.works.get(m.work)
      assert(work, 'a section never comes before its blueprint')
      if (m.state) work.sections.set(m.section, m.state); else work.sections.delete(m.section)
    }
    page.stumps = frame.stumps; page.towns = frame.towns
  }
  // As DistantWorks keeps them.
  if (towns) options.onDistantWorks = json => {
    const frame = JSON.parse(json)
    page.pictures += frame.add.length; page.widest = Math.max(page.widest, frame.add.reduce((n, w) => n + JSON.stringify(w.work).length, 0))
    for (const key of [...page.far.keys()]) if (!frame.keys.includes(key)) page.far.delete(key)
    for (const {key, work} of frame.add) {
      assert(frame.keys.includes(key) && page.far.get(key) !== JSON.stringify(work), 'the same picture is never sent twice')
      page.far.set(key, JSON.stringify(work))
    }
  }
  bridge.connect(options)
  await settle()
  return page
}
function same(page, why, {stocked = true, scored = true} = {}) {
  const {ctx} = page.conn, works = api.worksInMyWindow(ctx), masonry = api.masonryInMyWindow(ctx)
  assert.deepEqual([...page.works.keys()].sort(), works.map(w => w.key).sort(), why)
  for (const w of works) assert.deepEqual([JSON.parse(page.works.get(w.key).blocks), page.works.get(w.key).full], [JSON.parse(w.blocks), w.full], why)
  assert.deepEqual([...page.works].flatMap(([key, w]) => [...w.sections].map(([n, s]) => key + '/' + n + '=' + s)).sort(),
    masonry.map(m => m.key + '=' + m.state).sort(), why)
  assert.deepEqual(page.stumps, api.stumpsInMyWindow(ctx).map(({object, x, z, base}) => ({object, x, z, base})), why)
  assert.deepEqual(page.towns.map(t => [t.name, t.gold, t.wood, t.missing]), api.townsInMyRoom(ctx).map(t => [t.name, t.gold, t.wood, t.missing]), why)
  assert(page.towns.every(t => !!t.stocked === stocked), why)
  assert(page.towns.every(t => !t.stocked || t.deals.join() === OTHERS.join()), why)
  assert.deepEqual(page.towns.filter(t => t.stocked).flatMap(t => OTHERS.map(r => [t.key, r, t[r], t['war' + r[0].toUpperCase() + r.slice(1)]])), (stocked ? api.storesInMyRoom(ctx) : []).map(s => [s.town, s.resource, s.amount, s.war]), why)
  assert(page.towns.every(t => 'score' in t === scored && 'least' in t === scored && 'most' in t === scored), why)
  assert.deepEqual(page.towns.filter(t => 'score' in t).map(t => ({town: t.name, score: t.score, least: t.least, most: t.most})), scored ? api.myReputation(ctx) : [], why)
  assert.deepEqual([...page.far].sort(), api.distantWorks(ctx).map(w => [w.key, JSON.stringify(JSON.parse(w.payload))]).sort(), why + ', from afar')
}

// Put down beside what the first town is building, or on the ground at a spot.
const place = (p, spot) => {
  const {site} = survey.townsOf(survey.seedFor('alpha', 0))[0], me = p.conn.ctx.sender
  const work = [...db.townWork.iter()].filter(w => w.town === 'alpha/ember').sort((a, b) => b.index - a.index)[0]
  const {x, z} = spot ?? unpackBlocks(db.townPlan.key.find(work.key).blocks)[0]
  api.leave(p.conn.ctx)
  db.lastTile.identity.update({...db.lastTile.identity.find(me), x, z, feet: site.base, feetSeed: spot ? -1n : BigInt(survey.seedFor('alpha', 0))})
  p.conn.ctx.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(p.conn.ctx, {roomId: 'alpha', intent: 'resume'})
}

const ann = await player('A', 'host')
assert.deepEqual(ann.errors, [])
run(1); assert(api.worksInMyWindow(ann.conn.ctx).length, 'somebody new comes in at one of the towns')
place(ann, {x: 0, z: 0}); run(150); changed(); await settle()
same(ann, 'far from both towns')
assert.equal(ann.works.size, 0, 'no blueprint for a town out of sight')
assert.equal(ann.towns.length, 2, 'but both ledgers')
assert(ann.towns.every(t => t.metal + t.warMetal > 0) && ann.towns.some(t => t.stone || t.ore || t.gems || t.food), 'with all they have in stock: ' + JSON.stringify(ann.towns))
assert(ann.far.size >= 3 && ann.pictures >= ann.far.size, 'and what stands of both, from afar: ' + ann.far.size)

// To the first town: every work near, each blueprint once.
place(ann); changed(); await settle()
assert(ann.works.size > 1, 'the town is sent: ' + ann.works.size)
same(ann, 'in the town')
const sent = ann.blueprints, heard = ann.sections
assert.equal(sent, ann.works.size, 'each blueprint once')

for (let i = 0; i < 30 && (i < 6 || ann.sections - heard < 20); i++) { run(10); changed(); await settle(); same(ann, 'while they build') }
assert(ann.sections > heard, 'new blocks were seen')
assert(ann.blueprints - sent <= ann.works.size, 'a blueprint is not sent again for its blocks')
const bob = await player('B', 'join')
place(bob); changed(); await settle()
assert.equal(db.explorer.count(), 2, 'let in though a wall went up where they left')
same(bob, 'somebody who comes later')
assert.deepEqual([...bob.works].sort(), [...ann.works].sort(), 'two pages, one town')

// What the towns make of each player goes to that player alone, as soon as it changes.
assert.deepEqual([ann, bob].flatMap(p => p.towns.map(t => t.score)), [0, 0, 0, 0], 'nobody to either town yet')
db.reputation.insert({key: 'alpha/ember/player:A', roomId: 'alpha', faction: 'ember', who: 'player:A', score: -40, at: clock})
db.reputation.insert({key: 'alpha/tide/player:A', roomId: 'alpha', faction: 'tide', who: 'player:A', score: 20, at: clock})
changed(); await settle(); same(ann, 'after a killing'); same(bob, 'seen by another')
assert.deepEqual([ann, bob].map(p => p.towns.map(t => t.score)), [[-40, 20], [0, 0]], 'the killer\'s scores, not the other\'s')

const plain = await player('P', 'join', {towns: false})
assert(!subscriptions.some(s => s.name === 'P' && s.sql.some(q => q.includes('works'))), 'no town subscription without onTowns or onDistantWorks')
assert.deepEqual([ann.errors, bob.errors, plain.errors], [[], [], []])

// A page built with the views of their stock and of the scores, on a server that hasn't got one of them, or either:
// the towns, their blocks and the other come as ever, and of what is missing it is told nothing, not that there is none.
const ears = p => ['worksInMyWindow', 'masonryInMyWindow', 'stumpsInMyWindow', 'townsInMyRoom', 'myReputation', 'storesInMyRoom'].map(t => p.conn.db[t].ears.size)
for (const [name, lacks] of [['O', ['stores_in_my_room']], ['Q', ['my_reputation']], ['R', ['my_reputation', 'stores_in_my_room']]]) {
  const old = await player(name, 'join', {lacks}), has = {stocked: !lacks.includes('stores_in_my_room'), scored: !lacks.includes('my_reputation')}
  const why = ', on a server without ' + lacks.join(' and ')
  for (const table of ['myReputation', 'storesInMyRoom']) assert.equal(typeof old.conn.db[table]?.iter, 'function', 'it has a table for each all the same')
  assert.deepEqual(subscriptions.filter(s => s.name === name && s.refused).map(s => s.sql), lacks.map(view => ['SELECT * FROM ' + view]), 'only that is refused' + why)
  db.reputation.insert({key: 'alpha/ember/player:' + name, roomId: 'alpha', faction: 'ember', who: 'player:' + name, score: -40, at: clock})
  place(old); changed(); await settle(); same(old, 'there' + why, has)
  assert(old.works.size > 1 && old.sections > 0 && old.towns.length === 2, 'the towns and their blocks are there' + why)
  if (!has.stocked) assert(old.towns.every(t => OTHERS.every(r => !(r in t))), 'nothing said of their stock' + why)
  if (has.scored) assert(old.towns.some(t => t.score < 0), 'and who is angry' + why)
  const seen = old.sections
  for (let i = 0; i < 30 && old.sections === seen; i++) { run(10); changed(); await settle(); same(old, 'while they build' + why, has); same(bob, 'and on this one') }
  assert(old.sections > seen, 'and go on being built' + why)
  assert.deepEqual(old.errors, [], 'no error, and still there' + why)
  old.bridge.disconnect(name); changed(); await settle()
  assert.deepEqual(ears(old), [0, 0, 0, 0, 0, 0], 'nobody is left listening' + why)
}
assert(ears(ann).every(n => n === 1), 'one ear for each')

const last = ann.frames, lastPictures = ann.pictures
ann.bridge.disconnect('A'); run(5); changed(); await settle()
assert.deepEqual([ann.frames, ann.pictures], [last, lastPictures], 'silent after leaving')
assert.deepEqual(ears(ann), [0, 0, 0, 0, 0, 0], 'and nobody listening, to their stock either')
rmSync(out, {recursive: true, force: true})
console.log('towns bridge: ' + ann.blueprints + ' blueprints once each and ' + ann.sections + ' sections in ' + ann.frames + ' frames, the largest ' +
  Math.round(ann.most / 1000) + ' KB; ' + ann.pictures + ' pictures of ' + ann.far.size + ' works from afar, ' + ann.widest + ' bytes at most in a frame; two pages agree with the server, and so do those on servers without their stock, the scores or both')
process.exit(0)
