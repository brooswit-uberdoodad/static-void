// How many a lookout holds (towns.ts watch, masonry.ts outlooks): as many
// places as are asked for where there is room, all of them where there isn't,
// and only as many archers kept from the march as there are places to stand.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-watch-room.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-watch-room-'))
const WIDE = 4, ASKED = 8
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns, town = t.tilesets.town, inside = {groups: ['room', 'stair'], frame: 'house'}, open = Array(4).fill('open|solid')
  town.tiles.push({name: 'beacon', group: 'walk', room: 'deck-lookout', sockets: open, rows: ['......', '.G..C.', '......', '......', '....G.', '......']})
  // A closed loft with a low window to each side of a tile, most with a post in front.
  const shut = [706, 701, 701, 701], rows = ['......', '.P..P.', '......', '......', '.P..P.', '......']
  town.frames.loft = {solid: [shut, [706, 0, 701, 701], shut, shut, shut, shut]}
  town.tiles.push({name: 'loft', group: 'loft', sockets: open, rows}, {name: 'perch', group: 'loft', room: 'loft-lookout', sockets: open, rows: Array(6).fill('......')})
  const door = {level: 0, side: 2, socket: 'entry', name: 'door'}
  t.structures.tower = {tileset: 'town', width: 2, depth: 2, border: 'solid', openings: [door],
    levels: [inside, {groups: ['walk', 'stair'], frame: 'walk', rooms: ['deck-lookout']}]}
  t.structures.loft = {tileset: 'town', width: 2, depth: 2, border: 'solid', roof: true, openings: [door],
    levels: [inside, {groups: ['loft', 'stair'], frame: 'loft', rooms: ['loft-lookout']}]}
  t.buildings.tower = {structure: 'tower', needs: ['barracks'], watch: WIDE}
  t.buildings.loft = {structure: 'loft', needs: ['barracks'], watch: ASKED}
  t.buildings.farm.food = 20
  t.order = ['hall', 'farm', 'barracks', 'tower', 'loft', 'farm', 'farm', 'ring']
  t.start = {gold: 9000, wood: 9000, built: 13, workers: 6}
  t.workers = 6; t.raid = {size: 4, first: 240, for: 200}
  for (const o of t.towns) o.units = o.units.filter(u => !u.creature.endsWith('-fighter')).map(u => ({...u, seconds: 4})) // archers, and nobody else
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {spanOf} = require(out + '/check/survey.js'), {Fabric, SECTION, outlooks, unpackBlocks} = require(out + '/check/masonry.js')

// ---- The places on a deck ----
const EYE = 1.5
const deck = (w, d, most) => {
  const blocks = []
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) blocks.push({id: 700, x, y: 8, z, turns: 0})
  return outlooks(new Fabric(blocks, Uint8Array.from(blocks, () => 1), spanOf), spanOf, {x: 0, y: 9, z: 0}, 0, EYE, most)
}
const own = list => new Set(list.map(p => p.x + ',' + p.z)).size
const eight = deck(9, 9, 8)
assert.equal(own(eight), 8, 'eight places on a deck of nine by nine: ' + JSON.stringify(eight))
assert.deepEqual(deck(9, 9, 2), eight.slice(0, 2), 'the same first ones, however many are asked for')
for (const p of eight) for (const q of eight) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 3, 'and spread out: ' + JSON.stringify(eight))
for (const [w, d] of [[1, 1], [3, 1], [2, 2]]) assert.equal(own(deck(w, d, 8)), w * d, 'every cell of ' + w + ' by ' + d + ', and no more')
assert.equal(deck(3, 1, 8).length, 3)

// ---- Two towns, each with a wide deck and a loft too small for what is asked ----
const {api, client, timer, db} = require('./test-module.cjs')(out)
const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const run = seconds => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
}
const names = ['ember', 'tide'], row = n => db.town.key.find('alpha/' + n)
const base = n => require(out + '/check/survey.js').townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(s => s.name === n).site.base
const archers = n => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && f.unit === n + '-archer' && db.npc.key.find(f.key)?.health)
const work = (n, name) => [...db.townWork.iter()].find(w => w.town === 'alpha/' + n && w.name === name)
const placesOf = (n, name) => {
  const p = db.townPlan.key.find(work(n, name).key), blocks = unpackBlocks(p.blocks)
  return outlooks(new Fabric(blocks, Uint8Array.from(blocks, () => 1), spanOf), spanOf, JSON.parse(p.spots).find(s => s.name.includes('lookout')), base(n), EYE)
}
// Who really stands at a place of their own there.
const posted = (n, name) => {
  const w = work(n, name), places = placesOf(n, name), at = new Set()
  for (const f of archers(n)) if (f.job === 'watch' && f.at.split('#')[0] === w.key) {
    const p = places[+f.at.split('#')[1]], b = db.npcBody.key.find(f.key)
    if (Math.hypot(b.x - p.x, b.z - p.z) < 0.8 && Math.abs(b.y - p.y) < 0.6) at.add(f.at)
  }
  return at.size
}
let s = 0
for (; s < 30 && !names.every(n => work(n, 'tower')?.finished && work(n, 'loft')?.finished); s++) run(1)
const room = Object.fromEntries(names.map(n => [n, placesOf(n, 'loft').length]))
console.log('places in the lofts', room, 'on the decks', names.map(n => placesOf(n, 'tower').length))
for (const n of names) {
  assert.ok(room[n] > 0 && room[n] < ASKED, 'fewer places than asked for in the loft of ' + n)
  assert.ok(placesOf(n, 'tower').length >= WIDE, 'room for all on the deck of ' + n)
}
const full = n => posted(n, 'tower') === WIDE && posted(n, 'loft') === room[n]
for (; s < 235 && !names.every(full); s += 5) run(5)
console.log('after', s, 's', names.map(n => [archers(n).length, posted(n, 'tower'), posted(n, 'loft')]))
assert.ok(names.every(full), 'every place taken, by somebody who climbed there')

// Three places in the loft of tide lose their floor just before the march: those are no places now.
const GONE = 3
while (clock < row('tide').raidAt - 2_000_000n) run(1)
{
  const w = work('tide', 'loft'), blocks = unpackBlocks(db.townPlan.key.find(w.key).blocks), holes = placesOf('tide', 'loft').slice(0, GONE)
  const lost = new Set(blocks.flatMap((b, i) => holes.some(p => p.x === b.x && p.z === b.z && b.y === p.y) ? [i] : []))
  assert.equal(lost.size, GONE, 'a block under each')
  for (const r of [...db.townBlocks.iter()]) if (r.work === w.key)
    db.townBlocks.key.update({...r, state: [...r.state].map((c, i) => lost.has(r.section * SECTION + i) ? '0' : c).join('')})
  db.townWork.key.update({...db.townWork.key.find(w.key), missing: GONE, stamp: clock + 1n})
}
const marched = {}
for (; s < 400 && !names.every(n => marched[n]); s += 0.05) {
  const were = new Map(names.flatMap(n => archers(n).map(f => [f.key, f])))
  run(0.05)
  for (const n of names) if (!marched[n] && row(n).raids) {
    // Whoever had their own turn in the same look, or only just came, may miss the call. Nobody else does without a place.
    const all = archers(n), home = all.filter(f => !f.raid), idle = home.filter(f => f.job !== 'watch' && were.get(f.key)?.nextAt > clock)
    marched[n] = {all: all.length, out: all.length - home.length, watch: home.filter(f => f.job === 'watch').length, idle: idle.length}
  }
}
for (const n of names) {
  assert.ok(marched[n], n + ' marches')
  const {all, out, watch, idle} = marched[n], places = WIDE + room[n] - (n === 'tide' ? GONE : 0)
  console.log(n, 'marched', out, 'of', all, 'and left', watch, 'on watch and', idle, 'to come up to', places, 'places')
  assert.equal(watch + idle, places, 'one of ' + n + ' stays for each place there is, and nobody for one there is not')
}
console.log('PASS a lookout is filled as far as it has places, and keeps nobody else from the march')
