// A running world with homes and jobs is published again as a game where towns
// also gather, smelt and pay for their ground (towns.ts deposits, makes, land).
// Nothing they have moves, goes or is paid for again; what they begin from then
// on is; whoever stood where a deposit lies now gets out; and they go on to
// metal, and the guards and soldiers it takes. See towns-upgrade.test.cjs for the rest.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-gather-upgrade.test.cjs
'use strict'
const assert = require('node:assert/strict')
const stage = require('./fixtures/homes.cjs')
const raid = p => { p.towns.raid = {size: 2, first: 240, for: 120} }
const old = stage({coast: true, change: raid}).open('alpha')
old.run(14 * 60, old.books)
const names = old.sites.map(s => s.name)
const {towns, open} = stage({coast: true, gather: true, change: pack => {
  raid(pack)
  pack.towns.former = [['hall', 'farm', 'house', 'barracks', 'farm', 'house', 'ring']] // what they were begun by
}})
const text = r => JSON.stringify(r, (_, v) => typeof v === 'bigint' ? String(v) : v), dump = (db, t) => [...db[t].iter()].map(text).sort()
const saved = Object.fromEntries(['townPlan', 'townSite', 'townBlocks', 'townWork', 'felling', 'growth', 'burden', 'hiring', 'training', 'townStock'].map(t => [t, dump(old.db, t)]))
const had = Object.fromEntries(names.map(n => [n, {has: old.stores(n), people: old.people(n).map(f => f.key + ' ' + f.unit).sort(), next: old.town(n).next}]))

const w = open('alpha', {from: old}), {db} = w
// Somebody stands right where a deposit lies now.
const [n] = names, stuck = w.people(n, 'worker')[0], spot = w.sites[0].deposits[0]
db.npcBody.key.update({...db.npcBody.key.find(stuck.key), x: spot.x + 0.5, z: spot.z + 0.5, y: 0, vy: 0})
// One look, with nobody acting yet.
for (const f of [...db.folk.iter()]) db.folk.key.update({...f, nextAt: w.clock + 60_000_000n})
for (const t of [...db.town.iter()]) db.town.key.update({...t, nextAt: w.clock + 60_000_000n})
w.run(0.5)
for (const [t, rows] of Object.entries(saved)) assert.deepEqual(dump(db, t), rows, t + ' is as it was saved')
for (const name of names) {
  assert.deepEqual(w.people(name).map(f => f.key + ' ' + f.unit).sort(), had[name].people, 'everybody is there')
  assert.deepEqual(w.stores(name), had[name].has, 'with all they had, and nothing taken for the ground they stand on')
}
for (const f of [...db.folk.iter()]) db.folk.key.update({...f, nextAt: w.clock})
for (const t of [...db.town.iter()]) db.town.key.update({...t, nextAt: w.clock})
w.lose(() => {})
let out = 0
const watch = () => { w.books(); const b = db.npcBody.key.find(stuck.key); if (!out && b && Math.max(Math.abs(b.x - spot.x - 0.5), Math.abs(b.z - spot.z - 0.5)) > 3) out = Number(w.clock) }
const trained = name => ['guard', 'soldier'].every(r => w.people(name, r).length)
const seen = new Set()
w.until('both smelt, and arm guards and soldiers', 45 * 60, () => { for (const name of names) if (trained(name)) seen.add(name); return seen.size === 2 }, watch)
assert.ok(out, 'who stood in the way got out')
for (const name of names) {
  assert.ok(w.works(name, 'smelter')[0].finished && w.stores(name).metal >= 0)
  const kept = saved.townPlan.filter(r => r.includes('"alpha/' + name + '/')), now = new Set(dump(db, 'townPlan'))
  assert.ok(kept.length === had[name].next && kept.every(r => now.has(r)), name + ' has all it had where it was')
}
const later = names.reduce((sum, name) => sum + w.town(name).next - had[name].next, 0)
assert.ok(w.ledger.land > 0 && later > 0)
console.log(`PASS towns-gather-upgrade: ${names.map(name => had[name].next).join(' and ')} works kept, ${later} more begun for ${w.ledger.land} gold of ground, ${w.ledger.batches} batches, ${w.ledger.ticks} ticks on the books`)
