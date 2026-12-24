// What goes wrong while a town's workers make things (townsfolk.ts craft, tidy, setTo):
//   half   All of its workers are short of something and there are places for them all: half of them at most make things.
//   left   Somebody dies at it: it stays as far as it was, and the next goes on with it, for the one price.
//   way    Somebody stands in the place: it is made at another, and that one isn't lost.
//   again  Published with somebody at it: the same.
//   lost   Its building in ruins: what was begun waits there until most of that stands again.
//   own    Another town that can't pay for it makes none, and gets none of the first one's.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-bench.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', HAND = 'kit0.mainHand', LONG = 90
const change = pack => {
  const t = pack.towns
  t.raid = {size: 3, first: 36_000, for: 500}
  t.start = {...t.start, gold: 1500, wood: 1500, food: 1500, cloth: 60}
  t.order = ['hall', 'farm', 'house']
  t.buildings.house.homes = 10
  t.buildings.hall.recipes = [{name: 'axe', from: {wood: 10, cloth: 1}, items: {handaxe: 1}, seconds: LONG, station: ['desk', 'bench']}]
  for (const town of t.towns) Object.assign(town.units.find(u => u.role === 'worker'), {kit: [{[HAND]: 'handaxe'}], least: []})
}
const {towns, check, open} = homes({coast: true, gather: true, stations: true, change}); check(towns)

// ---- half ----
const hands = 6, busy = {ember: 0, tide: 0}
{
  const {towns, check, open} = homes({coast: true, gather: true, stations: true, change: pack => {
    change(pack); pack.towns.start.workers = hands
    Object.assign(pack.towns.buildings.hall.recipes[0], {seconds: 30, station: ['desk', 'post', 'bench']})
  }}); check(towns)
  const w = open(ROOM), made = n => [...w.db.item.iter()].filter(i => i.def === 'handaxe' && i.owner.startsWith('npc:') && w.db.folk.key.find(i.owner.slice(4))?.town === ROOM + '/' + n).length
  w.until('everybody has one', 10 * 60, () => made('ember') >= hands && made('tide') >= hands, () => {
    w.books()
    for (const n of ['ember', 'tide']) {
      const all = w.people(n, 'worker'), at = all.filter(f => f.job === 'craft').length
      assert.ok(at * 2 <= all.length, `${at} of ${all.length} workers of ${n} make things`); busy[n] = Math.max(busy[n], at)
    }
  })
  for (const n of ['ember', 'tide']) assert.ok(busy[n] > 1, 'more than one at once: ' + busy[n])
}

// ---- The rest: one piece at a time ----
let w = open(ROOM)
const T = 'ember', KEY = ROOM + '/' + T, TIDE = ROOM + '/tide'
const crafts = (key = KEY) => [...w.db.craft.iter()].filter(c => c.town === key), at = () => crafts().find(c => c.paid && c.until), axes = key => [...w.db.item.iter()].filter(i => i.def === 'handaxe' && (i.owner === 'stock:' + key || w.db.folk.key.find(i.owner.slice(4))?.town === key)).length
const left = c => Number(c.until - w.clock) / 1000
const look = () => {
  w.books()
  for (const c of w.db.craft.iter()) if (c.who) assert.equal(w.db.folk.key.find(c.who)?.town ?? c.town, c.town, 'their own town’s')
  assert.equal(crafts(TIDE).filter(c => c.paid).length, 0, 'it can’t pay'); assert.equal(axes(TIDE), 0, 'and gets none of another’s')
}
// The other town has no cloth, and nowhere to get any.
const until = (what, seconds, yes) => { try { w.until(what, seconds, () => !!yes(), look) } catch (e) { console.log(what, JSON.stringify([w.stores('tide'), crafts(TIDE).map(c => ({...c, until: +String(c.until)}))]), JSON.stringify({clock: Number(w.clock) / 1e6, axes: axes(KEY), crafts: crafts().map(c => ({...c, until: +String(c.until)})), stores: w.stores(T), people: w.people(T).map(f => [f.key, f.unit, f.job, f.target, w.db.npc.key.find(f.key)?.health]), crafted: w.ledger.crafted}).replace(/"/g, '')); throw e } }
const theirs = () => [...w.db.townStock.iter()].find(r => r.town === TIDE && r.resource === 'cloth')
until('its stores', 10, theirs); w.lose(() => w.db.townStock.key.update({...theirs(), amount: 0}))

// ---- left ----
until('somebody at it', 60 * 60, () => at() && left(at()) < LONG * 1000 - 20_000)
const first = at(), had = left(first), bought = w.ledger.crafts, done = () => w.ledger.crafted.axe ?? 0
assert.equal(done(), axes(KEY)); w.kill(w.db.folk.key.find(first.who)); w.run(2, look)
const rest = w.db.craft.key.find(first.key); assert.ok(rest.paid && !rest.until && rest.who !== first.who, 'it stays'); assert.ok(rest.left <= had && rest.left > had - 3000, 'as far as it was: ' + rest.left + ' of ' + had)
const before = done()
until('somebody else at it', 30 * 60, () => w.db.craft.key.find(first.key)?.until)
const next = w.db.craft.key.find(first.key); assert.notEqual(next.who, first.who); assert.ok(left(next) <= rest.left, 'where they left it')
until('it is made', 10 * 60, () => !w.db.craft.key.find(first.key)?.paid || w.db.craft.key.find(first.key).who !== next.who || done() > before)
assert.ok(done() > before, 'it is made')
assert.equal(w.ledger.crafts - done(), crafts().filter(c => c.paid).length, 'each paid for once')

// ---- way ----
// The place somebody works at, as the plan of its building has it.
const placeOf = c => { const [work, name] = c.key.slice('station:'.length).split('#'), kind = name.replace(/\d+$/, ''); return JSON.parse(w.db.townPlan.key.find(work).spots).filter(s => s.name === 'station:' + kind)[+name.slice(kind.length)] }
// There is always call for more: whatever is on the shelf goes.
const sell = () => w.lose(() => { for (const i of [...w.db.item.iter()]) if (i.owner === 'stock:' + KEY) w.db.item.id.delete(i.id) })
sell(); until('somebody at one more', 30 * 60, () => at() && left(at()) > 40_000)
{
  // They die, and a player stands in the place.
  const c = at(), spot = placeOf(c), n = done(), b = w.db.npcBody.key.find(c.who); assert.ok(Math.hypot(b.x - spot.x, b.z - spot.z) < 1, 'at the place itself')
  const stand = () => w.db.motion.identity.update({...[...w.db.motion.iter()][0], x: spot.x, z: spot.z, y: spot.y})
  w.kill(w.db.folk.key.find(c.who)); w.run(2, stand)
  w.until('another is made at another place', 30 * 60, () => done() > n, () => { stand(); look(); assert.ok(!w.db.craft.key.find(c.key)?.until, 'nobody works where somebody stands') })
  const kept = w.db.craft.key.find(c.key); assert.ok(kept?.paid && !kept.who, 'and what was begun there is still there')
  sell(); w.db.motion.identity.update({...[...w.db.motion.iter()][0], x: spot.x + 60}); until('it is gone on with once the place is free', 30 * 60, () => w.db.craft.key.find(c.key)?.until)
}

// ---- again ----
until('somebody at the next', 30 * 60, () => at() && left(at()) < LONG * 1000 - 20_000)
{
  const c = at(), was = left(c), n = axes(KEY), old = w
  w = open(ROOM, {from: old}); w.run(3, look)
  const now = w.db.craft.key.find(c.key); assert.ok(now?.paid, 'still there'); assert.equal(now.recipe, c.recipe); assert.ok((now.until ? left(now) : now.left) <= was)
  until('it is made after that', 20 * 60, () => axes(KEY) > n)
  assert.equal(done(), axes(KEY) - n); assert.equal(w.ledger.crafts + 1 - done(), crafts().filter(o => o.paid).length, 'and not paid for again')
}

// ---- lost ----
sell(); until('somebody at another', 30 * 60, () => at() && left(at()) > 40_000)
{
  const hall = w.works(T, 'hall')[0], c = at(); w.raze(hall); w.run(5, look)
  const kept = w.db.craft.key.find(c.key), n = done(); assert.ok(kept?.paid && !kept.until, 'in ruins it stays'); assert.ok(w.db.townWork.key.find(hall.key).missing > 0)
  // In use again is with most of it there (townsfolk.ts inUse).
  const down = () => { const k = w.db.townWork.key.find(hall.key); return k.missing * 2 >= k.total }
  until('most of the hall stands again', 3 * 3600, () => { if (down()) { const k = w.db.craft.key.find(c.key); assert.ok(k?.paid && !k.until, 'nobody works in ruins'); assert.equal(done(), n) } return !down() })
  until('and it is made', 40 * 60, () => done() > n)
}
assert.equal(done() + crafts().filter(c => c.paid).length, w.ledger.crafts + 1)
console.log('PASS towns-bench: ' + bought + ' begun by the time the first was left; ' + done() + ' made after the new version; ' + busy.ember + ' and ' + busy.tide + ' of ' + hands + ' at it at once')
