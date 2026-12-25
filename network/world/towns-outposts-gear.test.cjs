// Where a finished piece goes (townsfolk.ts shelfFor), in a town that makes less than its buildings wait for.
//   shelf    A new one goes to a building with none of it and a place free for somebody who takes one along, before any other, outposts too.
//   people   So both an outpost's people come, in a whole set each, all of it made and paid for in that town.
//   home     And meanwhile the town goes on taking up militia, a guard and fighters in what it makes.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-outposts-gear.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const HAND = 'kit0.mainHand', T = 'ember', KEY = 'alpha/' + T, LOAD = 'load:alpha/town:' + T + '#', GEAR = ['handaxe', 'staff', 'clothes', 'sword']
const change = pack => {
  const t = pack.towns
  t.raid = {size: 3, first: 36_000, for: 500}; t.outposts.most = 1
  t.order = ['hall', 'farm', 'barracks', 'house', 'barracks', 'farm', 'house', 'barracks']
  t.buildings.house.homes = 16
  Object.assign(t.start, {gold: 6000, wood: 4000, food: 3000, metal: 3000, cloth: 3000, built: 8}); t.folk.start = 14
  // One place for each kind of thing at the hall, and slow: there is less than everybody waits for.
  const piece = (name, item, from, station) => ({name, from, items: {[item]: 1}, seconds: 25, station: [station]})
  t.buildings.hall.recipes = [piece('axe', 'handaxe', {wood: 10}, 'desk'), piece('club', 'staff', {wood: 10}, 'desk'), piece('sword', 'sword', {metal: 10}, 'desk'), piece('shirt', 'clothes', {cloth: 5}, 'desk')]
  for (const town of t.towns) {
    const unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('worker'), {kit: [{[HAND]: 'handaxe', chest: 'clothes'}], least: []})
    Object.assign(unit('militia'), {kit: [{[HAND]: 'staff', chest: 'clothes'}], places: 2})
    Object.assign(unit('guard'), {kit: [{[HAND]: 'sword', chest: 'clothes'}], places: 1})
    Object.assign(unit('soldier'), {kit: [{[HAND]: 'sword', chest: 'clothes'}], places: 2})
  }
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  clothes: {slots:['chest']},\n  staff: {hand:'two', equipment:'staff'},")
const {towns: def, check, open} = homes({gather: true, coast: true, outposts: true, stations: true, change, ruled}); check(def)

const w = open('alpha'), {db, host} = w, {people} = w.api.inside, unitOf = u => u.split('-').at(-1)
const out = () => w.works(T, 'outpost').find(k => k.finished && !k.missing), now = () => Math.round(Number(w.clock) / 1e6)
/** What is on its way there by hand (towns-carried) counts as there: no second one is sent before it comes. */
const comes = (i, work) => i.slot === work && /^(bound|load):/.test(i.owner)
const have = (work, item) => w.holdings.onShelf(host, KEY, work, item).length + [...db.item.iter()].filter(i => i.def === item && comes(i, work)).length + [...db.hiring.iter()].filter(r => r.work === work).flatMap(r => [...db.item.iter()].filter(i => i.owner === 'aside:' + r.key && i.def === item)).length
/** Whether a building has a place free for somebody who takes one of these along. */
const free = (k, item) => def.towns.find(t => t.name === T).units.some(u => {
  if (!u.kit || !Object.values(u.kit[0]).includes(item)) return false
  const places = k.name === 'outpost' ? def.outposts.jobs[u.creature] ?? 0 : k.name === u.at ? u.places ?? Infinity : def.buildings[k.name].jobs?.[u.creature] ?? 0
  return [...db.station.iter()].filter(r => r.work === k.key && r.unit === u.creature && db.folk.key.find(r.key)).length < places
})
/** How many of each there are by every building that has to have some. */
const shelves = () => w.works(T).filter(k => k.finished && !k.missing).flatMap(k => Object.entries(people.floors(host, KEY, k.key)).filter(([, floor]) => floor).map(([item]) => ({work: k.key, name: k.name, item, n: have(k.key, item), free: free(k, item)})))
const posted = () => { const k = out(); return k ? w.people(T).filter(f => db.posted.key.find(f.key)?.work === k.key && !db.hiring.key.find(f.key)) : [] }
const of = kind => w.people(T).filter(f => unitOf(f.unit) === kind && !db.hiring.key.find(f.key)).length
const wears = f => new Set([...db.item.iter()].filter(i => i.owner === 'npc:' + f.key).map(i => i.def))
const known = new Set([...db.item.iter()].map(i => i.id)), hands = new Map(), at = {out: 0, brought: 0, first: 0, more: 0}, made = {}
let before = [], fresh = []
w.finished = (c, o) => { if (c.town === KEY) for (const item of Object.keys(o.items ?? {})) { fresh.push(item); made[item] = (made[item] ?? 0) + 1 } }
const look = () => {
  fresh = []; w.books()
  const is = shelves(), had = (work, item) => before.find(s => s.work === work && s.item === item)
  // What comes to an outpost's shelf was in somebody's hands on the way.
  for (const i of db.item.iter()) if (i.owner.startsWith(LOAD)) hands.set(i.id, i.slot); else if (hands.has(i.id)) { if (i.owner && out()?.key === hands.get(i.id)) at.brought++; hands.delete(i.id) }
  for (const i of db.item.iter()) if (!known.has(i.id)) {
    known.add(i.id)
    if (i.owner !== 'stock:' + KEY && !i.owner.startsWith('bound:' + KEY + '/') || !fresh.includes(i.def)) continue
    const here = had(i.slot, i.def); if (!here) continue
    // Those with none and a place free, before and still now: it could have been sent to any of them.
    const wait = is.filter(s => s.item === i.def && !s.n && s.free && had(s.work, i.def)?.n === 0 && had(s.work, i.def).free)
    assert.ok(!here.n || !wait.length, `a ${i.def} for ${here.name}, which had ${here.n}, and ${wait.map(s => s.name)} waits`)
    at[here.n ? 'more' : here.name === 'outpost' ? 'out' : 'first']++
  }
  before = is
}
assert.ok(![...db.item.iter()].some(i => i.owner.startsWith('stock:')), 'nothing by at first')
w.until('an outpost', 1500, () => !!out(), look)
const since = now(), were = {militia: of('militia'), fighter: of('fighter')}
w.until('its people', 900, () => posted().length >= 2, look)
const took = now() - since
assert.deepEqual(posted().map(f => unitOf(f.unit)).sort(), ['militia', 'worker'])
for (const f of posted()) { const has = wears(f); assert.ok(has.has('clothes') && has.has(unitOf(f.unit) === 'worker' ? 'handaxe' : 'staff'), 'in a whole set: ' + [...has]) }
assert.ok(at.brought >= 2, 'made in town and carried there')
w.until('militia, a guard and fighters at home', 1800, () => of('militia') >= 3 && of('guard') >= 1 && of('fighter') >= 2, look)
for (const item of GEAR) assert.ok(made[item] >= [...db.item.iter()].filter(i => i.def === item && (i.owner === 'stock:' + KEY || i.owner.startsWith('npc:' + KEY) || i.owner.startsWith('bound:' + KEY) || i.owner.startsWith(LOAD))).length, 'and none that nobody made: ' + item)
console.log(`PASS an outpost has its people ${took} s after it stands, ${at.brought} pieces carried there, ${at.first} to others with none and ${at.more} to those with some; at home ${were.militia} militia and ${were.fighter} fighters became ${of('militia')} and ${of('fighter')} by ${now()} s`)
