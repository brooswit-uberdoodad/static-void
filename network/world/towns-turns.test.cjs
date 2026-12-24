// A turn for the shops (towns.ts `folk.shops`, townsfolk.ts turnsOf): what a shop is known for and has none of is made while the
// town still builds, by one of its people at a time and for the whole price. Mending, a foe and gear somebody waits for go before it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-turns.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', T = 'ember', KEY = ROOM + '/' + T, HAND = 'kit0.mainHand'
const ware = (name, from, staple) => ({name, from, items: {[name]: 1}, seconds: 12, station: ['desk'], target: 2, ...staple && {staple}})
const WARES = [ware('dart', {wood: 9}, true), ware('charm', {wood: 5})], NAMES = WARES.map(r => r.name)
const ruled = s => s.replace("  bow: {hand:'two', equipment:'bow'},", "$&\n" + NAMES.map(n => `  '${n}': {slots:['chest'], price:20},\n`).join(''))
  .replace('impact?:number, block?:boolean', 'impact?:number, price?:number, block?:boolean')
const stageOf = shops => homes({coast: true, gather: true, stations: true, ruled, change: pack => {
  const t = pack.towns
  t.raid = {size: 3, first: 36_000, for: 500}
  t.start = {...t.start, gold: 3000, wood: 4500, food: 1500, stone: 3000}
  t.order = ['hall', 'farm', 'house', ...Array(8).fill('farm')]; t.buildings.house.homes = 10
  t.buildings.hall.wares = structuredClone(WARES)
  t.buildings.hall.recipes = [{name: 'axe', from: {wood: 400}, items: {handaxe: 1}, seconds: 12, station: ['desk']}]
  if (shops) t.folk.shops = true
  for (const town of t.towns) { delete town.studies; Object.assign(town.units.find(u => u.role === 'worker'), {kit: [{[HAND]: 'handaxe'}], least: []}) }
}})
const on = stageOf(true), off = stageOf(false)

// ---- What the data may say ----
on.check(on.towns); off.check(off.towns)
for (const shops of ['yes', 1, null]) { const t = structuredClone(on.towns); t.folk.shops = shops; assert.throws(() => on.check(t), /folk shops must be true or false/) }

const at = w => {
  const {db, host} = w, {stockOf, piecesOf} = w.holdings, seen = new Set(), begun = []
  const o = {begun, of: def => piecesOf(host, stockOf(KEY)).filter(i => i.def === def),
    crafts: () => [...db.craft.iter()].filter(c => c.town === KEY), builds: () => w.works(T).some(k => !k.finished),
    broken: () => w.works(T).some(k => k.finished && (k.missing || k.hurt)),
    out: () => w.lose(() => { for (const i of o.of('dart')) db.item.id.delete(i.id) }),
    // What is begun, when, and with what still to be done; the books say that each is paid for whole, once.
    look: () => {
      w.books()
      const all = o.crafts(), wares = all.filter(c => NAMES.includes(c.recipe) && c.who)
      assert.ok(wares.length <= 1, 'one of its people at a time')
      for (const c of all) { const id = c.key + ' ' + c.recipe + ' ' + c.who + ' ' + c.paid; if (c.paid && c.until && !seen.has(id)) { seen.add(id); begun.push({what: c.recipe, builds: o.builds(), broken: o.broken(), axes: o.of('handaxe').length}) } if (!c.paid) for (const s of [...seen]) if (s.startsWith(c.key + ' ')) seen.delete(s) }
      for (const s of [...seen]) if (!all.some(c => s === c.key + ' ' + c.recipe + ' ' + c.who + ' true')) seen.delete(s)
    }}
  return o
}
const names = l => l.map(b => b.what)

// ---- While it builds ----
// Its buildings take next to no wood, spare axes a great deal of it: all this while there are some to be made, and nothing is over.
const w = on.open(ROOM), o = at(w), v = off.open(ROOM), p = at(v)
const stock = (w, o) => w.run(420, () => { o.look(); o.out() })
stock(w, o); stock(v, p)
assert.ok(o.begun.findIndex(b => b.what === 'dart') >= 4, 'what the first of them work with comes before: ' + names(o.begun))
{
  o.begun.length = p.begun.length = 0
  for (const [t, q] of [[w, o], [v, p]]) t.run(240, () => { q.look(); q.out() })
  assert.ok(o.begun.filter(b => b.what === 'dart' && b.builds).length >= 6, 'one after another, with more to build: ' + names(o.begun)); assert.ok(!names(o.begun).includes('charm'), 'what a shop isn’t known for waits')
  assert.deepEqual(names(p.begun).filter(n => n !== 'axe'), [], 'without a word of it all of that waits')
}
/** With none on the shelf and nobody at one. */
const none = () => { w.until('nobody at anything for the shop', 300, () => !o.crafts().some(c => NAMES.includes(c.recipe)), () => { o.look(); o.out() }); o.out(); o.begun.length = 0 }
/** Too little wood for the spare axes it is still short of: what is made last of all for a shop is out of the question, only a turn is not. */
const tight = () => w.lose(() => {
  if (!w.db.townSpare.key.find(KEY + '/stock/wood')) { const [axe] = o.of('handaxe'); if (axe && o.of('handaxe').length > 1) w.db.item.id.delete(axe.id) }
  w.db.town.key.update({...w.town(T), wood: 300})
})
let n = 0
const watch = () => { o.look(); if (n++ % 10 === 0) tight() }
const soon = (why, look = watch) => w.until(why, 120, () => names(o.begun).includes('dart'), look)

// ---- Mending goes first ----
{
  none()
  const farm = w.works(T, 'farm').find(k => k.finished), {db} = w; tight()
  w.lose(() => { let n = 24
    for (const r of [...db.townBlocks.iter()].filter(r => r.work === farm.key)) db.townBlocks.key.update({...r, state: r.state.replace(/[^0]/g, c => n-- > 0 ? '0' : c)})
    db.townWork.key.update({...db.townWork.key.find(farm.key), missing: 24, stamp: w.clock + 1n}) })
  assert.ok(o.broken()); w.until('it is mended', 20 * 60, () => !o.broken(), () => { watch(); if (o.broken()) assert.ok(!o.crafts().some(c => c.recipe === 'dart'), 'nobody makes anything for the shop meanwhile') })
  soon('and then one is made')
}

// ---- And a foe ----
{
  none()
  const {db} = w, {site} = w.sites[0], foe = w.people('tide')[0]
  const wait = () => { const x = site.x - 40, z = site.z + (site.size >> 1)
    db.npc.key.update({...db.npc.key.find(foe.key), health: 500, x, z}); db.npcBody.key.update({...db.npcBody.key.find(foe.key), x, z, y: site.base, vy: 0, grip: 0})
    db.folk.key.update({...db.folk.key.find(foe.key), foe: '', raid: true, nextAt: w.clock + 900_000_000n}) }
  // On a raid that lasts; it only stands there.
  const until = n => db.town.key.update({...w.town('tide'), raidUntil: n})
  w.lose(() => { db.folk.key.update({...db.folk.key.find(foe.key), unit: 'tide-fighter'}); until(w.clock + 36_000_000_000n); wait() }); w.run(2, wait); none()
  w.run(120, () => { wait(); watch(); assert.ok(!o.crafts().some(c => c.recipe === 'dart'), 'not with one of them outside') })
  w.lose(() => { db.folk.key.update({...db.folk.key.find(foe.key), raid: false, unit: foe.unit}); until(0n) }) // on the way home now
  soon('it is over, and one is made')
}

// ---- And gear somebody waits for ----
{
  none()
  // With too little for the first of them nothing is taken from it either.
  const bare = wood => w.lose(() => { for (const i of o.of('handaxe')) w.db.item.id.delete(i.id); w.db.town.key.update({...w.town(T), wood}) })
  w.until('nobody makes any', 60, () => !o.crafts().length, () => { bare(300); o.look() }); w.run(3, () => bare(300)); o.begun.length = 0
  w.run(60, () => { bare(300); o.look(); assert.ok(!names(o.begun).includes('dart'), 'not out of what an axe somebody waits for takes') })
  bare(9000)
  soon('one is made', o.look); const at = names(o.begun).indexOf('dart'); assert.ok(at >= 3 && names(o.begun).slice(0, at).every(n => n === 'axe'), 'axes first: ' + names(o.begun))
}
console.log('PASS towns-turns: a shop’s own goods are made while the town builds, one at a time and paid for whole; mending, a foe and needed gear go first; without folk.shops they wait')
