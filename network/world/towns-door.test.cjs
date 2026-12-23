// A foe by the barracks (folk.quiet, townsfolk.ts): nobody is taken on to work
// while they stand there, but a town with the hands it needs still calls those
// without a job to arms, who learn it for the usual pay.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-door.test.cjs
'use strict'
const assert = require('node:assert/strict')
const staged = require('./fixtures/homes.cjs')({metal: 400, change: p => {
  p.towns.order = ['hall', 'farm', 'house', 'farm', 'barracks']; p.towns.raid.first = 36_000
  p.towns.start = {...p.towns.start, gold: 2000, wood: 1000, built: 10}
  p.towns.folk = {...p.towns.folk, start: 7, hands: 4, idle: 3, quiet: 100}
}})
const w = staged.open('alpha'), {db} = w, [ember, tide] = w.sites.map(s => s.name), mine = () => [...db.hiring.iter()].filter(o => o.town.endsWith('/' + ember))
const role = f => w.unit(ember, f.unit).role
w.run(1, w.books)
w.until('it has the hands it needs', 5 * 60, () => w.people(ember, 'worker').length >= 4 && !mine().some(o => role(o) === 'worker'), w.books)

// One of the rival's stands by the barracks and does nothing at all.
const {site, plan} = w.sites[0], barracks = w.works(ember, 'barracks')[0], {x, z} = plan.works[barracks.index].front, foe = w.people(tide)[0]
const hold = () => { db.npc.key.update({...db.npc.key.find(foe.key), health: 500})
  db.npcBody.key.update({...db.npcBody.key.find(foe.key), x: site.x + x, z: site.z + z, y: site.base, vy: 0, grip: 0})
  db.folk.key.update({...db.folk.key.find(foe.key), nextAt: w.clock + 900_000_000n}) }
// Those in arms have fallen, and three wait for a job.
w.lose(() => {
  for (const o of mine()) db.hiring.key.delete(o.key)
  const folk = w.unit(ember, ember + '-folk').creature, all = w.people(ember), workers = all.filter(f => role(f) === 'worker').slice(0, 4)
  const rest = all.filter(f => !workers.includes(f))
  assert.ok(rest.length >= 2, 'somebody besides its workers: ' + all.length)
  for (const f of rest) db.folk.key.update({...db.folk.key.find(f.key), unit: folk, job: '', path: '', leg: 0})
  w.ledger.fees.clear() // whoever had learnt something before may learn again
  hold()
})
assert.deepEqual([w.people(ember, 'worker').length, w.people(ember).every(f => ['worker', 'folk'].includes(role(f)))], [4, true])
const {born} = w.town(ember), called = new Set()
const look = () => { hold(); w.books(); for (const o of mine()) { assert.notEqual(role(o), 'worker', 'nobody is taken on to work'); called.add(o.unit) } }
w.until('somebody is called to arms', 60, () => called.size > 0, look)
w.until('and learns it', 2 * 60, () => w.people(ember).some(f => !['worker', 'folk'].includes(role(f))), look)
assert.equal(w.town(ember).born, born, 'nobody new comes out to the foe')
console.log('PASS towns-door: called ' + [...called].join(', '))
