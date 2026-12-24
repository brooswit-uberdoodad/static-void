// Whose bed is whose, and what is in each building (the tables home and
// work_stock in index.ts):
//   1. Who dies or is gone leaves their bed; nobody else's goes with it.
//   2. A resume keeps them all; a new host begins them again.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-beds.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {open} = require('./fixtures/homes.cjs')({})

const w = open('alpha'), {db, api} = w, [ember, tide] = w.sites.map(t => t.name)
w.run(1); assert.deepEqual([db.home.count(), db.workStock.count()], [0, 0], 'nothing writes either yet')
const all = [ember, tide].flatMap(n => w.people(n)), [goes, ...stay] = all; assert.ok(stay.length)
for (const n of [ember, tide]) {
  const hall = w.works(n, 'hall')[0]
  w.people(n).forEach((f, i) => db.home.insert({key: f.key, roomId: 'alpha', town: f.town, work: hall.key, n: i}))
  db.workStock.insert({key: hall.key + '/stock/ore', roomId: 'alpha', town: hall.town, work: hall.key, resource: 'ore', amount: 3, war: 1})
}
const beds = () => [...db.home.iter()].map(h => h.key).sort()
assert.deepEqual(beds(), all.map(f => f.key).sort())

// ---- 1. ----
w.kill(goes); w.until('who is dead is gone', 60, () => !db.folk.key.find(goes.key))
assert.deepEqual(beds(), stay.map(f => f.key).sort()); assert.equal(db.workStock.count(), 2, 'what is in a building is the town\'s')

// ---- 2. ----
const rows = () => ['folk', 'home', 'workStock'].map(t => JSON.stringify([...db[t].iter()], (_, v) => typeof v === 'bigint' ? String(v) : v)), kept = rows()
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'resume'}); assert.deepEqual(rows(), kept)
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'host'}); assert.deepEqual([db.home.count(), db.workStock.count()], [0, 0])
console.log('PASS towns-beds: a bed goes with whose it is, and beds and what is in a building go with their town')
