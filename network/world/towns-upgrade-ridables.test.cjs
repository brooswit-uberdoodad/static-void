// The saved-town upgrade (towns-upgrade.test.cjs) for what soldiers ride: a room
// saved when a rider's mount was part of them and a siege crew threw stones from
// the hand, published again with stables that make mounts and siege works that
// make engines. A veteran in the saddle, a crew, somebody on the way to a job
// that is paid for, and both studies learnt: each has what they had, once, on the
// new contract; nothing is paid for twice; what is learnt still counts; and all
// of it stays so over two more reloads.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-upgrade-ridables.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {homely} = require('./fixtures/homes.cjs')
const load = require('./test-module.cjs')

const kinds = {steed: {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true},
  engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'sling', braced: true}}
const RIDER = {gold: 160, wood: 20, metal: 10}, CREW = {gold: 200, wood: 80, metal: 20}
const sword = [{'kit0.mainHand': 'sword'}], sling = [{'kit0.mainHand': 'sling'}]
/** now: with stables and siege works that make what is ridden. The price of the two together is what one was. */
function town(pack, now) {
  homely(pack, 4000)
  const t = pack.towns
  t.buildings.stable = {structure: 'farm', needs: ['barracks']}; t.buildings.siege = {structure: 'farm', needs: ['barracks']}
  t.order = ['hall', 'farm', 'barracks', 'stable', 'siege', 'house', 'farm', 'house']
  t.start = {gold: 4000, wood: 4000, metal: 4000, food: 600, built: 9, workers: 4}
  t.folk = {start: 5, hands: 4, near: 120, idle: 2}; t.workers = 4
  t.raid = {size: 4, first: 36000, for: 400}
  if (now) pack.ridables = {kinds}
  for (const o of t.towns) {
    const n = o.name
    o.units = o.units.filter(u => !/militia|guard|fighter/.test(u.creature))
    o.units.push({creature: n + '-rider', role: 'soldier', at: 'stable', seconds: 18, equipment: 'sword', gear: sword, health: 7, rest: 1.2,
      ...now ? {cost: {gold: 60, metal: 10}, places: 2, rides: {ridable: 'steed', cost: {gold: 100, wood: 20}, seconds: 20}} : {cost: RIDER, places: 3, rides: {pace: 1.5, tall: 2.4}}},
    {creature: n + '-crew', role: 'soldier', at: 'siege', seconds: 24, health: 5, rest: 1.2,
      ...now ? {cost: {gold: 60, metal: 10}, equipment: 'sword', gear: sword, places: 1, rides: {ridable: 'engine', cost: {gold: 140, wood: 80, metal: 10}, seconds: 30}}
        : {cost: CREW, equipment: 'sling', gear: sling, places: 1, pace: 0.75}})
    o.studies = [{name: 'tack', at: 'stable', cost: {gold: 90}, seconds: 10, units: [n + '-rider'], health: 2},
      {name: 'winch', at: 'siege', cost: {gold: 90}, seconds: 10, units: [n + '-crew'], rest: 0.3}]
  }
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  sling: {hand:'two', equipment:'sling'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'sling') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:3_000_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:2, burst:1}};'
function build(now) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-upgrade-ridables-'))
  process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
  require('./fixtures/towns.cjs')(out, pack => town(pack, now), ruled)
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'ridables'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  return out
}
const copy = v => typeof v === 'object' && v !== null && !v.isEqual && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v
const text = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x)
const save = db => Object.fromEntries(Object.entries(db).map(([name, table]) => [name, [...table.iter()].map(copy)]))
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
let clock = 1_000_000n, ticks = 0
function run({api, db, timer}, seconds, each) {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n
    const camp = db.campClock.roomId.find('alpha')
    if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); each?.() }
    for (const [table, turn] of [['attackClock', 'attackTurn'], ['shotClock', 'shotTurn']]) { const row = db[table].roomId.find('alpha'); if (row) api[turn](timer(clock), {clock: row}) }
  }
}
const TOWNS = ['ember', 'tide'], at = n => 'alpha/' + n
const living = (db, n, kind) => [...db.folk.iter()].filter(f => f.town === at(n) && f.unit === n + '-' + kind && db.npc.key.find(f.key)?.health)
const paid = (db, n) => [...db.hiring.iter()].filter(r => r.town === at(n) && r.until && /-(rider|crew)$/.test(r.unit))
const learnt = db => [...db.training.iter()].filter(r => r.unit.startsWith('known:')).map(r => r.key + ' ' + r.unit).sort()
const hand = (db, f) => [...db.item.iter()].find(i => i.owner === 'npc:' + f.key && i.slot === 'kit0.mainHand')?.def
const slings = db => [...db.item.iter()].filter(i => i.def === 'sling').length

// ---- As it was ----
const old = load(build(false)), player = old.client(who)
player.timestamp.microsSinceUnixEpoch = clock
old.api.joinRoom(player, {roomId: 'alpha', intent: 'host'})
{ // a player with a sling of their own
  const m = old.db.motion.identity.find(player.sender), {id} = old.db.item.insert({id: 0n, roomId: 'alpha', def: 'sling', owner: '', slot: '', scope: 'alpha', x: Math.round(m.x), z: Math.round(m.z)})
  old.api.pickUp(player, {itemId: id}); old.api.moveItem(player, {itemId: id, to: 'kit0.mainHand'})
}
let saved
const ready = () => learnt(old.db).filter(k => k.startsWith(at('ember'))).length === 2 && living(old.db, 'ember', 'rider').length && living(old.db, 'ember', 'crew').length && paid(old.db, 'ember').some(r => r.unit === 'ember-rider')
// Towns learn once everybody is trained: so one falls after that, and somebody is on the way to take over.
const fall = () => { const gone = living(old.db, 'ember', 'rider'); if (learnt(old.db).length === 4 && gone.length === 3) old.db.npc.key.update({...old.db.npc.key.find(gone[2].key), health: 0}) }
for (let s = 0; s < 1000 && !saved; s++) fall(), run(old, 1, () => { if (!saved && ready()) saved = save(old.db) })
assert.ok(saved, 'a rider, a crew, one on the way to a paid job, and both studies: ' + text([learnt(old.db), TOWNS.map(n => [living(old.db, n, 'rider').length, living(old.db, n, 'crew').length, paid(old.db, n)])]))
const from = Number(clock / 1_000_000n)
{ // the veteran: hurt, out in the fields
  const f = saved.folk.find(f => f.unit === 'ember-rider' && saved.npc.find(o => o.key === f.key)?.health); saved.npc.find(o => o.key === f.key).health = 4
}
const had = Object.fromEntries(TOWNS.map(n => [n, {rider: living(old.db, n, 'rider').map(f => f.key), crew: living(old.db, n, 'crew').map(f => f.key), paid: paid(old.db, n).map(r => [r.key, r.unit])}]))
const owned = saved.item.filter(i => i.owner === who.toHexString()).map(text), known = learnt(old.db), thrown = slings(old.db)
console.log('saved after', from, 's:', text(had))

// ---- Published, and reloaded twice ----
const next = build(true)
function publish(rows) { const module = load(next); for (const [name, all] of Object.entries(rows)) for (const row of all) module.db[name].insert(copy(row)); return module }
const made = new Map()
const watch = (now) => { for (const r of now.db.training.iter()) if (r.unit.startsWith('ride:')) made.set(r.key + r.unit, (made.get(r.key + r.unit) ?? new Set()).add(r.until)) }
const METAL = (db, n) => { const s = [...db.townStock.iter()].find(s => s.town === at(n) && s.resource === 'metal'); return s ? s.amount + s.war : 0 }
let now = publish(saved), stock = n => { const t = now.db.town.key.find(at(n)); return {gold: t.gold + (t.warGold ?? 0), wood: t.wood + (t.warWood ?? 0), metal: METAL(now.db, n)} }
assert.equal(now.db.ridable.count(), 0)
const before = Object.fromEntries(TOWNS.map(n => [n, stock(n)]))
const first = {} // each town, on the turn it hands them over
run(now, 1, () => { for (const n of TOWNS) if (!first[n]) {
  const herd = [...now.db.ridable.iter()].filter(r => r.home.startsWith(at(n) + '/')).map(r => r.key)
  if (herd.length) first[n] = {herd, ...stock(n)}
} })
assert.ok(TOWNS.every(n => first[n]), 'they get them within the first second')
const {db} = now
for (const n of TOWNS) {
  for (const [kind, ridden] of [['rider', 'steed'], ['crew', 'engine']]) for (const key of had[n][kind]) {
    const own = [...db.ridable.iter()].filter(r => r.keeper === 'npc:' + key)
    assert.deepEqual(own.map(r => [r.kind, r.rider, r.health, r.faction]), [[ridden, 'npc:' + key, kinds[ridden].health, n]], 'one, and up on it: ' + key)
    assert.equal(db.riding.key.find('npc:' + key).on, own[0].key)
  }
  for (const [key, unit] of had[n].paid) {
    const own = [...db.ridable.iter()].filter(r => r.keeper === 'npc:' + key)
    assert.deepEqual(own.map(r => [r.kind, r.rider, r.parked]), [[unit.endsWith('rider') ? 'steed' : 'engine', '', true]], 'theirs stands ready for whoever has paid for the job')
  }
  for (const key of had[n].crew) assert.equal(hand(db, {key}), 'sword', 'no sling in hand any more')
}
for (const n of TOWNS) {
  assert.equal(first[n].herd.length, had[n].rider.length + had[n].crew.length + had[n].paid.length, 'and none besides')
  for (const r of ['gold', 'wood', 'metal']) assert.ok(first[n][r] >= before[n][r] - 5 /* a block or two that a mason lays meanwhile */, 'with nothing paid for them: ' + r + ' ' + text([first[n], before[n]]))
}
assert.equal(slings(db), thrown, 'the slings they had they carry still, no more and no fewer')
const veteran = had.ember.rider[0]; assert.ok(db.npc.key.find(veteran).health <= 4 + 1, 'the veteran is as hurt as before')
const all = TOWNS.flatMap(n => first[n].herd)

function whole(label) {
  const {db} = now
  assert.deepEqual(learnt(db).filter(k => known.includes(k)), known, label + ': what was learnt is')
  assert.ok(![...db.training.iter()].some(r => r.unit.startsWith('study:') && known.some(k => k.startsWith(r.key))), label + ': and is not begun again')
  assert.deepEqual([...db.item.iter()].filter(i => i.owner === who.toHexString()).map(text), owned, label + ": the player's own sling is theirs")
  assert.equal([...db.training.iter()].filter(r => r.unit.startsWith('ridden:')).length, 4, label + ': done once for each unit of each town')
  const keepers = [...db.ridable.iter()].filter(r => r.health && r.keeper).map(r => r.keeper)
  assert.equal(new Set(keepers).size, keepers.length, label + ': nobody has two')
  assert.equal(new Set([...db.riding.iter()].map(r => r.on)).size, db.riding.count(), label + ': one seat each')
  for (const n of TOWNS) {
    for (const f of [...living(db, n, 'crew'), ...living(db, n, 'rider')]) assert.equal(hand(db, f), 'sword', label + ': none in the job as it was: ' + f.key)
    for (const key of [...had[n].rider, ...had[n].crew]) if (db.npc.key.find(key)?.health) assert.equal(keepers.filter(k => k === 'npc:' + key).length, 1, label + ': still one')
    // As many as it had, or as there are places for.
    assert.ok([...db.ridable.iter()].filter(r => r.health && r.home.startsWith(at(n) + '/') && r.kind === 'steed').length <= Math.max(2, had[n].rider.length + had[n].paid.length), label)
    assert.ok([...db.ridable.iter()].filter(r => r.health && r.home.startsWith(at(n) + '/') && r.kind === 'engine').length <= Math.max(1, had[n].crew.length + had[n].paid.filter(p => p[1].endsWith('crew')).length), label)
  }
  for (const key of all) assert.equal([...db.ridable.iter()].filter(r => r.key === key).length, 1, label + ': the same ones')
}
whole('published')
for (const reload of [1, 2]) {
  now = publish(save(now.db)); const count = now.db.ridable.count()
  run(now, 0.2); assert.equal(now.db.ridable.count(), count, 'none came with the reload'); whole('reload ' + reload)
  run(now, 60, () => watch(now)); whole('a minute after reload ' + reload)
}
// Whoever had paid has the job by now, and what stood ready for them; and nothing was made where there was one.
for (const [key, unit] of had.ember.paid) {
  for (let s = 0; s < 200 && now.db.folk.key.find(key)?.unit !== unit && now.db.npc.key.find(key)?.health; s += 5) run(now, 5, () => watch(now))
  assert.equal(now.db.folk.key.find(key)?.unit, unit, 'the job they paid for'); whole('hired')
  assert.equal(now.db.npc.key.find(key).health, 7 + 2, 'with what the town had learnt for it')
}
for (let s = 0; s < 300 && !TOWNS.every(n => [...living(now.db, n, 'rider'), ...living(now.db, n, 'crew')].every(f => !now.db.riding.key.find('npc:' + f.key))); s += 5) run(now, 5, () => watch(now))
for (const n of TOWNS) for (const f of [...living(now.db, n, 'rider'), ...living(now.db, n, 'crew')]) assert.ok(!now.db.riding.key.find('npc:' + f.key) && [...now.db.ridable.iter()].find(r => r.keeper === 'npc:' + f.key)?.parked, 'they brought them home: ' + f.key)
whole('at home')
console.log('PASS saved riders and crews have theirs, once;', all.length, 'handed over, made since:', [...made.values()].reduce((sum, s) => sum + s.size, 0))
