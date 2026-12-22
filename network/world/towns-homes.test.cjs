// Homes, jobs and food in a town with townsfolk (townsfolk.ts, jobs.ts, ledger.ts):
//   1. What a world pack may say of them.
//   2. A job: heard of, walked to, paid for there once, learnt, and then the
//      same person has it. What refuses one costs nothing.
//   3. A field: picked by whoever stands in it, no more than has grown, and it
//      grows again only once it is bare.
//   4. Guards and soldiers take the metal there is and militia never any, and
//      only soldiers go out to the rival.
//   5. A new host begins them all again; a resume keeps them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-homes.test.cjs
'use strict'
const assert = require('node:assert/strict')
const METAL = 160
const {towns, check, open} = require('./fixtures/homes.cjs')({metal: METAL, change: p => { p.towns.raid = {size: 2, first: 240, for: 120} }})
const notes = []

// ---- 1. The data ----
check(towns)
const bad = (change, why) => { const t = JSON.parse(JSON.stringify(towns)); change(t); assert.throws(() => check(t), why) }
const unit = (t, role) => t.towns[0].units.find(u => u.role === role)
bad(t => { delete t.folk }, /takes folk/)
bad(t => { t.folk.hands = 0 }, /folk needs/)
bad(t => { t.folk.relief = 1 }, /relief must be true or false/)
bad(t => { t.folk.near = 119 }, /hear across the town/)
bad(t => { t.folk.start = 0 }, /nobody there on the first day/)
bad(t => { delete t.buildings.hall.homes }, /hall must have homes/)
bad(t => { t.buildings.farm.food = 5 }, /has food/)
bad(t => { t.towns[0].units = t.towns[0].units.filter(u => u.role !== 'folk') }, /one unit of the role folk/)
bad(t => { unit(t, 'folk').cost = {gold: 10} }, /folk/)
bad(t => { unit(t, 'worker').cost = {gems: 1} }, /gems, which no town can come by/)
bad(t => { unit(t, 'militia').cost.metal = 1 }, /must cost no metal/)
bad(t => { unit(t, 'guard').cost = {gold: 50} }, /must cost some metal/)
bad(t => { unit(t, 'soldier').cost = {metal: 5} }, /must cost some gold/)
bad(t => { unit(t, 'militia').places = 0 }, /places must be/)

const w = open('alpha'), {db, api} = w, {perform, characterOf, sceneOf} = api.inside, [ember, tide] = w.sites.map(t => t.name)
const role = f => w.unit(f.town.split('/')[1], f.unit).role, again = f => db.folk.key.find(f.key), has = () => w.stores(ember)
/** Has somebody do it right now, whether townsfolk.ts would or not. */
const act = (f, task) => {
  const b = db.npcBody.key.find(f.key); db.npcBody.key.update({...b, readyAt: 0n})
  perform(w.host, characterOf(w.host, 'npc:' + f.key), {act: 'work', task}, sceneOf(w.host, 'alpha', true))
}
/** Nobody there but these, and nothing begun: what follows is theirs alone. */
const put = (f, x, z, y) => { db.npcBody.key.update({...db.npcBody.key.find(f.key), x, z, y, vy: 0}) }

// ---- 2. A job ----
w.run(1, w.books)
let [first] = w.people(ember)
const fee = unit(towns, 'worker').cost.gold, start = has()
assert.deepEqual([start.gold, start.metal, start.food], [towns.start.gold, METAL, 0])
w.until('somebody is told of the hall\'s job', 10, () => !!db.hiring.key.find(first.key), w.books)
let row = db.hiring.key.find(first.key)
assert.equal(row.until, 0n, 'and has not paid')
assert.deepEqual(has(), start)
// From afar it can't be taken up; nor by who was never told of it, nor a building's that isn't there.
const from = db.npcBody.key.find(first.key)
put(first, from.x + 30, from.z, from.y); act(first, {on: 'job'})
assert.equal(db.hiring.key.find(first.key).until, 0n); assert.deepEqual(has(), start)
put(first, from.x, from.z, from.y)
const [other] = w.people(tide), theirs = db.hiring.key.find(other.key)
if (theirs) db.hiring.key.delete(other.key)
act(other, {on: 'job'}); assert.ok(!db.hiring.key.find(other.key))
w.until('it is paid for', 30, () => !!db.hiring.key.find(first.key)?.until, w.books)
assert.equal(has().gold, start.gold - fee)
row = db.hiring.key.find(first.key)
act(first, {on: 'job'}); act(first, {on: 'job'})
assert.deepEqual([has().gold, db.hiring.key.find(first.key).until], [start.gold - fee, row.until], 'once')
assert.equal(role(again(first)), 'folk')
const where = db.npcBody.key.find(first.key), before = db.npc.key.find(first.key)
w.until('and learnt', 20, () => role(again(first)) === 'worker')
const now = db.npc.key.find(first.key), body = db.npcBody.key.find(first.key)
assert.ok(now.creature === ember + '-worker' && before.creature === ember + '-folk' && now.revision > before.revision && now.spawn === before.spawn, 'the same person, seen as what they are now')
assert.ok(body.equipment === 'handaxe' && Math.hypot(body.x - where.x, body.z - where.z) < 3 && !db.hiring.key.find(first.key))
assert.equal(w.people(ember).length, 1, 'and nobody else')

// ---- 3. A field ----
const farm = w.works(ember, 'farm')[0], {each, again: rest} = towns.buildings.farm.grows, crop = {on: 'crop', work: farm.key}
w.until('somebody stands in the farm', 60, () => { const f = again(first); return db.burden.key.find(f.key)?.amount > 0 })
const held = () => db.burden.key.find(first.key)?.amount ?? 0, left = () => db.growth.key.find(farm.key)?.left
for (let i = 0; i < 6; i++) act(again(first), crop)
assert.deepEqual([held(), left()], [each, 0], 'all that has grown, and no more')
act(again(first), {on: 'crop', work: w.works(tide, 'farm')[0].key}); act(again(first), {on: 'crop', work: ember + '/0'})
assert.equal(held(), each)
assert.equal(db.growth.key.find(farm.key).at, w.clock + BigInt(rest) * 1_000_000n, 'bare until it has grown again')
w.lose(() => {})
w.until('it is brought home', 120, () => has().food === each && !held())
notes.push('a job for ' + fee + ' gold once, a field of ' + each + ' picked bare')

// ---- 4. Who is what ----
const roles = {}, watch = () => {
  w.books()
  for (const n of [ember, tide]) for (const f of w.people(n)) {
    (roles[n] ??= new Set()).add(role(f))
    if (f.raid) assert.equal(role(f), 'soldier', 'only soldiers go out')
  }
}
w.until('both have militia, guards and soldiers', 30 * 60, () => [ember, tide].every(n => ['militia', 'guard', 'soldier'].every(r => roles[n]?.has(r))), watch)
w.until('and the soldiers go out', 20 * 60, () => w.town(ember).raids + w.town(tide).raids > 0 && [...db.folk.iter()].some(f => f.raid), watch)
for (const n of [ember, tide]) for (const u of w.defOf(n).units) if (u.places) {
  const at = w.works(n, u.at).filter(k => k.finished).length
  assert.ok(w.people(n).filter(f => f.unit === u.creature).length <= u.places * at, n + ' has no more than its places of ' + u.creature)
}
notes.push(w.ledger.ticks + ' ticks on the books, ' + w.ledger.learnt + ' jobs taken up, metal left ' + has().metal + ' and ' + w.stores(tide).metal)

// ---- 5. Again, and on ----
const rows = () => ['folk', 'town', 'townStock', 'growth', 'burden', 'hiring', 'training'].map(t => JSON.stringify([...db[t].iter()], (_, v) => typeof v === 'bigint' ? String(v) : v)), kept = rows()
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'resume'})
assert.deepEqual(rows(), kept, 'a resume leaves them as they were')
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'host'})
w.lose(() => {}); w.run(1)
assert.deepEqual([[...db.folk.iter()].length, [...db.burden.iter()].length, has()], [2, 0, start], 'a new host begins with one resident each')
console.log('PASS towns-homes: homes, jobs and food\n  ' + notes.join('\n  '))
