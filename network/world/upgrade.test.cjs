// Rooms saved before the pack's seed list changed (pack.ts formerSeeds,
// index.ts roomSeed): a server with people in it is published again with new
// seeds at the front of the list. In-memory tables (test-module.cjs) go from
// the first build to the second, as a publish keeps them:
//   - everyone resumes on the ground they left, with their items, and what lay
//     on the ground is still there;
//   - someone still connected goes on walking on it;
//   - only a new host or a switch reads the new list, and both clear the room;
//   - a later list change moves no room either, with or without formerSeeds;
//   - with another catalog, somebody still connected walks and shoots as before,
//     though the chunks their page holds are from the build it came with.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/upgrade.test.cjs
//     [--world F --catalog F --rules F]   a game's data; its pack needs formerSeeds
//     [--engine DIR]                      an older engine checkout for the first build
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage, defaults} = require('./stage.cjs')

const args = process.argv.slice(2), options = {}
for (let i = 0; i < args.length; i += 2) options[args[i].replace(/^--/, '')] = args[i + 1]
const engine = options.engine
delete options.engine
options.rules ??= path.join(__dirname, 'fixtures/item-rules.ts')
const pack = JSON.parse(fs.readFileSync(options.world ?? defaults.world, 'utf8'))
if (!options.world) {
  pack.formerSeeds = pack.seeds.slice(0, 3)
  pack.seeds = [11, 12, ...pack.formerSeeds]
  pack.terrain.profile = {name: 'coast-to-summit', version: 1, seeds: [11, 12], view: {default: 512, max: 768}}
}
const former = pack.formerSeeds, coast = pack.terrain.profile?.seeds ?? []
assert.ok(former && pack.seeds[0] !== former[0], 'this pack should start new rooms on another seed than before')

const clone = v => JSON.parse(JSON.stringify(v))
function build(world, from = __dirname, more) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-'))
  fs.writeFileSync(out + '/World.json', JSON.stringify(world))
  require(path.join(from, 'stage.cjs')).stage(out, {...options, world: out + '/World.json', ...more})
  const roots = ['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules'].map(f => out + '/src/' + f + '.ts')
  const program = ts.createProgram(roots, {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  build.last = out
  return {out, from}
}
const publish = ({out, from}, tables) => require(path.join(from, 'test-module.cjs'))(out, tables)

const before = clone(pack)
before.seeds = former
delete before.formerSeeds
delete before.terrain.profile
if (before.towns?.natural) { delete before.towns.natural; delete before.towns.ring?.land } // new with those seeds
const first = build(before, engine && path.join(path.resolve(engine), 'network/world')), second = build(pack)
// Plain names for players, equal when the same.
if (!String.prototype.isEqual)
  Object.defineProperty(String.prototype, 'isEqual', {value(other) { return String(this) === String(other) }})
let clock = 1_000_000n
const at = ctx => { ctx.timestamp.microsSinceUnixEpoch = (clock += 1_000_000n); return ctx }
const plain = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x)
const rowsOf = (db, table, roomId) => plain([...db[table].iter()].filter(r => r.roomId === roomId)
  .sort((a, b) => plain(a) < plain(b) ? -1 : 1))
// The choice the game's rules make a switch of.
const switching = ({rules}) => Array.from({length: 1000}, (_, i) => i + 1).find(c => rules.encounterRequest(c) === 'world')
const seedsIn = (db, roomId) => new Set([...db.chunk.iter()].filter(c => c.roomId === roomId).map(c => JSON.parse(c.payload).seed))

// --- A room in use, saved by the build before ------------------------------
// index: how often the room had been switched. Two players: A left a while ago,
// H is the last one in it, and stays connected or leaves with the publish.
function saved(roomId, index, stays) {
  const old = publish(first), {api, db, client} = old
  const host = client('H'), a = client('A')
  api.joinRoom(at(host), {roomId, intent: 'host'})
  api.joinRoom(at(a), {roomId, intent: 'join'})
  for (let i = 0; i < index; i++)
    api.actionIntent(at(host), {sequence: db.player.identity.find('H').actionSeq + 1, choice: switching(old)})
  // A few steps, to be somewhere of their own.
  for (const ctx of [a, host]) for (let i = 1; i <= 12; i++) api.walkIntent(at(ctx), {sequence: i, mx: ctx === a ? 1000 : 0, mz: ctx === a ? 0 : 1000})
  // Something someone dropped, on top of what the room put out.
  db.item.insert({...[...db.item.iter()].find(i => i.roomId === roomId) ?? assert.fail('the rules put items on the ground'), id: 0n, x: 2, z: -1})
  const chunks = new Map([...db.chunk.iter()].map(c => [c.key, c.payload])), seeds = [...seedsIn(db, roomId)]
  api.leave(at(a))
  if (!stays) api.leave(at(host))
  // As a build before room_seed left it.
  if (db.roomSeed) db.roomSeed.roomId.delete(roomId)
  assert.equal([...db.room.iter()].length, index ? 1 : 0)
  const seed = former[(old.survey.rooms.indexOf(roomId) + index) % former.length]
  assert.deepEqual(seeds, [seed])
  return {old, host, seed, chunks}
}

const {rooms, townsOf} = require(second.out + '/check/survey.js')
/** Where players begin: at the origin, or at a town where the pack's towns keep scores. */
const begins = ({x, z}, seed) => pack.towns?.reputation
  ? townsOf(seed).some(({site: s}) => Math.hypot(s.x + s.size / 2 - x, s.z + s.size / 2 - z) < s.size / 2 + 45)
  : Math.abs(x) <= 1 && Math.abs(z) <= 1
let walked = 0
const uses = [[rooms[0], 0], [rooms[1], 0], [rooms[1], Math.min(3, former.length - 1)], [rooms[0], former.length]]
// And a place in the old list whose next in the new one is the same seed, if there is any.
const twice = Array.from({length: former.length * pack.seeds.length}, (_, i) => i)
  .find(i => former[i % former.length] === pack.seeds[(i + 1) % pack.seeds.length])
if (twice !== undefined) uses.push([rooms[0], twice])
for (const [roomId, index] of uses) {
  for (const stays of [false, true]) {
    const why = roomId + ' switched ' + index + (stays ? ', host still in' : ', empty')
    const {old, host, seed, chunks} = saved(roomId, index, stays)
    const place = {...old.db.lastTile.identity.find('A')}
    const things = rowsOf(old.db, 'item', roomId)
    const now = publish(second, old.db), {api, db, client} = now

    let h
    assert.equal(db.roomSeed.roomId.find(roomId), undefined)
    if (stays) {
      // The same connection goes on: its next steps are on the ground it stands on.
      h = {...client('H'), connectionId: host.connectionId}
      const from = {...db.motion.identity.find('H')}
      for (let i = 13; i <= 20; i++) api.walkIntent(at(h), {sequence: i, mx: 0, mz: -1000})
      const to = db.motion.identity.find('H')
      assert.ok(to.sequence === 20 && to.z < from.z, why + ': walks on')
      walked++
    }
    const a = client('A')
    api.joinRoom(at(a), {roomId, intent: 'resume'})
    const back = db.player.identity.find('A')
    assert.deepEqual([back.x, back.z, back.health, back.actionSeq], [place.x, place.z, place.health, place.actionSeq], why + ': resumes in place')
    assert.equal(db.motion.identity.find('A').y, place.feet ?? 0, why + ': on the same ground')
    assert.deepEqual([...seedsIn(db, roomId)], [seed], why + ': on the same seed')
    assert.equal(db.roomSeed.roomId.find(roomId)?.seed, seed, why + ': which the room now keeps itself')
    let same = 0
    for (const c of db.chunk.iter()) if (chunks.has(c.key)) { assert.equal(c.payload, chunks.get(c.key), why + ': chunk for chunk'); same++ }
    assert.ok(same >= 6, why + ': ' + same + ' chunks to compare')
    assert.equal(rowsOf(db, 'item', roomId), things, why + ': nothing on the ground moved')
    // Joining does the same as resuming: no landscape under anyone.
    const b = client('B')
    api.joinRoom(at(b), {roomId, intent: 'join'})
    assert.deepEqual([...seedsIn(db, roomId)], [seed], why + ': a newcomer joins that world')
    assert.equal(rowsOf(db, 'item', roomId), things)
    assert.equal([...db.farLand.iter()].length, 0)

    // A switch moves on to another seed of the new list and clears the room.
    api.actionIntent(at(a), {sequence: db.player.identity.find('A').actionSeq + 1, choice: switching(now)})
    const [next, ...more] = seedsIn(db, roomId)
    assert.ok(!more.length && next !== seed && pack.seeds.includes(next), why + ': switches to ' + next)
    assert.equal(db.roomSeed.roomId.find(roomId).seed, next)
    const together = [...db.player.iter()].filter(p => p.roomId === roomId)
    assert.ok(together.every(p => begins(p, next)), why + ': back at the start')
    assert.equal(new Set(together.map(p => p.x + ',' + p.z)).size, together.length, why + ': side by side')
    assert.ok(![...db.item.iter()].some(i => i.roomId === roomId && i.x === 2 && i.z === -1), why + ': the old ground is cleared')

    // Everyone leaves. A new host starts on the new list's first; nobody resumes from the last world.
    const start = pack.seeds[rooms.indexOf(roomId) % pack.seeds.length]
    for (const ctx of [h, a, b]) if (ctx) api.leave(at(ctx))
    api.joinRoom(at(client('C')), {roomId, intent: 'host'})
    assert.deepEqual([...seedsIn(db, roomId)], [start], why + ': a new host starts on the new list')
    assert.throws(() => api.joinRoom(at(client('A')), {roomId, intent: 'resume'}), why + ': no resume into another world')
  }
}

// --- A new host right after the publish: the first on the new list, all reset --
{
  const roomId = rooms[0], {old} = saved(roomId, 0, false)
  assert.ok([...old.db.lastTile.iter()].length === 2)
  const {api, db, client} = publish(second, old.db)
  const c = client('C')
  api.joinRoom(at(c), {roomId, intent: 'host'})
  assert.deepEqual([...seedsIn(db, roomId)], [pack.seeds[0]])
  assert.equal([...db.lastTile.iter()].length, 0, 'places on the old ground are let go')
  assert.ok(![...db.item.iter()].some(i => i.roomId === roomId && i.x === 2 && i.z === -1), 'and what lay on it')
  assert.throws(() => api.joinRoom(at(client('A')), {roomId, intent: 'resume'}))
  if (coast.includes(pack.seeds[0])) assert.ok([...db.vista.iter()].length === 1, 'the coast has its view')

  // --- The next list change: the room knows its seed, formerSeeds or not ----
  api.walkIntent(at(c), {sequence: 1, mx: 1000, mz: 0})
  api.leave(at(c))
  for (const formerSeeds of pack.towns?.natural ? [former] : [former, undefined]) { // natural seeds need the list (pack.ts)
    const later = clone(pack)
    later.seeds = [...pack.seeds].reverse()
    later.formerSeeds = formerSeeds
    const again = publish(build(later), {...db}), c2 = again.client('C')
    again.api.joinRoom(at(c2), {roomId, intent: 'resume'})
    assert.deepEqual([...seedsIn(again.db, roomId)], [pack.seeds[0]], 'a room that kept its seed stays on it')
    again.api.leave(at(c2))
  }
}

// --- Another catalog: a page left open goes on, and so do the shots in its room --
{
  const tiles = JSON.parse(fs.readFileSync(options.catalog ?? defaults.catalog, 'utf8')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-'))
  tiles.definitions.push({...tiles.definitions[0], id: 60001}) // one no world places, so the ground is the same but for whose it is
  fs.writeFileSync(dir + '/Tiles.json', JSON.stringify(tiles, null, 1) + '\n')
  const more = {catalog: dir + '/Tiles.json'}
  if (options.rules === path.join(__dirname, 'fixtures/item-rules.ts')) // whose bow doesn't shoot
    fs.writeFileSync(more.rules = dir + '/rules.ts', fs.readFileSync(options.rules, 'utf8') +
      `export const projectile = (p:{equipment:string}) => p.equipment === 'bow' ? {speed:20, range:12, damage:1, cooldownMicros:1_000_000n} : undefined;\n`)
  const roomId = rooms[0], {old, host, chunks} = saved(roomId, 0, true), {api, db, client, timer} = publish(build(pack, __dirname, more), old.db)
  const h = {...client('H'), connectionId: host.connectionId}, from = {...db.motion.identity.find('H')}, stale = plain([...db.chunk.iter()])
  for (let i = 13; i <= 20; i++) api.walkIntent(at(h), {sequence: i, mx: 0, mz: -1000})
  assert.ok(db.motion.identity.find('H').sequence === 20 && db.motion.identity.find('H').z < from.z, 'an old page walks on')
  const {x, z} = db.motion.identity.find('H'), bow = db.item.insert({id: 0n, roomId, def: 'bow', owner: '', slot: '', scope: roomId, x: Math.round(x), z: Math.round(z)})
  api.pickUp(at(h), {itemId: bow.id}); api.moveItem(at(h), {itemId: bow.id, to: 'kit0.mainHand'}); api.setDrawn(at(h), {drawn: true})
  api.shootIntent(at(h), {sequence: db.player.identity.find('H').actionSeq + 1, ax: 0, ay: 300, az: 1000})
  const shot = [...db.projectile.iter()].find(p => p.roomId === roomId); assert.ok(shot, 'and shoots')
  for (let i = 0; i < 200 && db.shotClock.roomId.find(roomId); i++) api.shotTurn(timer(clock += 50_000n), {clock: db.shotClock.roomId.find(roomId)})
  assert.ok(!db.projectile.id.find(shot.id), 'the shot flies, stops and is cleared away')
  assert.equal(plain([...db.chunk.iter()]), stale, 'with the chunks of that page left as they are')
  // The next to join makes the ground again, as before.
  api.joinRoom(at(client('A')), {roomId, intent: 'resume'})
  for (const c of db.chunk.iter()) { assert.ok(!chunks.has(c.key) || c.payload !== chunks.get(c.key)); assert.equal(JSON.parse(c.payload).catalog, require(build.last + '/check/catalog.js').hash) }
}

// --- What the pack may say -------------------------------------------------
{
  const {compile} = require(second.out + '/check/pack.js'), {catalog} = require(second.out + '/check/catalog.js')
  const defs = new Map(catalog.definitions.map(d => [d.id, d]))
  const solid = id => { const d = defs.get(id); return !!d && !d.shape && d.solidHeight > 0 } // as survey.ts tells it
  const shapeOf = id => { const d = defs.get(id); return d?.shape ? {shape: d.shape, height: d.shape === 'block' ? d.height : 1, climb: d.climb, ledge: d.ledge, beam: d.beam, capRgb: d.capRgb} : undefined }
  const check = edit => { const p = clone(pack); edit(p); return compile(p, id => defs.has(id), shapeOf, solid) }
  check(() => {})
  assert.throws(() => check(p => { p.formerSeeds = [] }), RangeError)
  assert.throws(() => check(p => { p.formerSeeds = [999999] }), RangeError, 'a former seed the pack dropped')
  if (coast.length) {
    assert.throws(() => check(p => { p.terrain.profile.seeds = [...coast, former[0]] }), RangeError, 'a landscape under a saved room')
    assert.throws(() => check(p => { delete p.terrain.profile.seeds }), RangeError, 'every seed includes those')
  }
}

console.log('PASS upgrade: saved rooms keep their seed, ground, places and items (' + walked + ' with someone still walking), ' +
  'a switch and a new host read the new list and clear the room, a later list moves nobody, and a page from before another catalog walks and shoots on')
