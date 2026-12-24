// What somebody of a town picks up out there they keep, if it is better than what the town has for them
// (townsfolk.ts fitOut, index.ts bettered): a set of gear in stock is for whoever has nothing, or less.
// All of it by the town's own turns: they see it on the ground, fetch it, and come home to a full shelf.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-better.test.cjs
'use strict'
const assert = require('node:assert/strict')
const stage = require('./fixtures/homes.cjs')
const ROOM = 'alpha', MAIN = 'kit0.mainHand', OFF = 'kit0.offHand', WORTH = {battleaxe: 6, handaxe: 4, sword: 2, mace: 1}
/** The rules, with what each weapon is worth; a shield is worth nothing by itself. */
const ruled = source => Object.entries(WORTH).reduce((s, [item, worth]) => {
  const to = s.replace(new RegExp(`\\n  ${item}: \\{`), `$&worth:${worth}, `); assert.notEqual(to, s, item); return to
}, source.replace('cleave?:number}>', 'cleave?:number, worth?:number}>'))
const change = pack => {
  const t = pack.towns
  t.raid = {size: 2, first: 36000, for: 120}
  t.start = {...t.start, gold: 2000, wood: 2000, food: 2000}
  t.buildings.house.homes = 12
  t.buildings.hall.recipes = ['sword', 'shield'].map(name => ({name, from: {wood: 10}, items: {[name]: 1}, seconds: 10, station: ['desk']}))
  for (const town of t.towns) Object.assign(town.units.find(u => u.role === 'soldier'), {at: 'hall', station: ['post', 'desk'], places: 4, kit: [{[MAIN]: 'sword', [OFF]: 'shield'}], least: [], scavenge: 6})
}
const w = stage({coast: true, metal: 400, stations: true, change, ruled}).open(ROOM), {db, host} = w, {made, stockOf, countOf} = w.holdings
const soldiers = n => w.people(n).filter(f => f.unit === n + '-fighter'), key = f => 'npc:' + f.key
const wears = f => Object.fromEntries(w.holdings.piecesOf(host, key(f)).map(i => [i.slot, i.def]))
const body = f => db.npcBody.key.find(f.key), names = w.sites.map(s => s.name)
w.until('a town with four soldiers', 40 * 60, () => names.some(n => soldiers(n).length >= 4), () => w.books())
const N = names.find(n => soldiers(n).length >= 4), T = ROOM + '/' + N, hall = w.works(N, 'hall')[0], site = db.townSite.key.find(hall.key)
for (const f of soldiers(N)) assert.deepEqual(wears(f), {}, 'they began with nothing: there was nothing')

const bare = () => soldiers(N).filter(f => !Object.keys(wears(f)).length)
/** Something on the ground by one who has nothing, by another a minute later, until one of them comes by it by themselves. */
function finds(item) {
  let n = 0
  const {id} = db.item.insert({id: 0n, roomId: ROOM, def: item, owner: '', slot: '', scope: ROOM, x: 0, z: 0})
  w.until('somebody picks up the ' + item, 15 * 60, () => {
    const it = db.item.id.find(id); if (it.owner) return true
    if (n++ % 600 === 0) { const all = bare(), b = body(all[n % all.length]); db.item.id.update({...it, x: Math.round(b.x), z: Math.round(b.z)}) }
  }, () => w.books())
  const who = soldiers(N).find(f => key(f) === db.item.id.find(id).owner)
  assert.ok(who, 'one of its soldiers'); assert.ok(!db.issued.id.find(id))
  return {id, who}
}
const axe = finds('battleaxe'), hatchet = finds('handaxe'), mace = finds('mace')
assert.equal(new Set([axe, hatchet, mace].map(p => p.who.key)).size, 3)
assert.deepEqual([axe, hatchet, mace].map(p => wears(p.who)), [{[MAIN]: 'battleaxe'}, {[MAIN]: 'handaxe'}, {[MAIN]: 'mace'}])

// ---- They come home, and the hall has a whole set for every one of them ----
const all = soldiers(N).length, stock = () => countOf(host, stockOf(T))
for (let i = 0; i < all; i++) for (const item of ['sword', 'shield']) made(host, ROOM, T, item, hall.key)
const kept = new Map([axe, hatchet].map(p => [p.who.key, p.id])), home = new Map()
const look = () => {
  w.books()
  for (const [k, id] of kept) assert.deepEqual([db.item.id.find(id).owner, db.item.id.find(id).slot], ['npc:' + k, MAIN], 'nobody gives up the better one')
  assert.ok(!Object.values(wears(axe.who)).includes('shield'), 'no shield with both hands on an axe')
  const b = body(axe.who); if (b && b.x > site.minX && b.x < site.maxX && b.z > site.minZ && b.z < site.maxZ) home.set(axe.who.key, (home.get(axe.who.key) ?? 0) + 1)
}
w.until('the one with a mace has a sword and shield for it, as has whoever had nothing', 10 * 60, () =>
  soldiers(N).filter(f => !kept.has(f.key)).every(f => wears(f)[MAIN] === 'sword' && wears(f)[OFF] === 'shield'), look)
assert.equal(db.item.id.find(mace.id).owner, stockOf(T), 'and the mace is the town’s')
w.until('the one with a hatchet has a shield to go with it', 10 * 60, () => wears(hatchet.who)[OFF] === 'shield', look)
w.until('the one with the great axe has been in the hall a good while', 20 * 60, () => (home.get(axe.who.key) ?? 0) > 100, look)
w.run(120, look)
assert.deepEqual(wears(axe.who), {[MAIN]: 'battleaxe'}); assert.deepEqual(wears(hatchet.who), {[MAIN]: 'handaxe', [OFF]: 'shield'})
const holding = soldiers(N).length, {sword, shield} = stock()
assert.deepEqual([sword, shield], [2 * all - all - (holding - 2), all - (holding - 1)], 'theirs are still on the shelf')
console.log(`PASS towns-better: ${holding} soldiers in ${N}, an axe and a hatchet kept, and still in stock: ${sword} sword, ${shield} shield, 1 mace`)
