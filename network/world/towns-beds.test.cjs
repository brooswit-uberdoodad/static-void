// Whose bed is whose, and what is in each building (the tables home,
// home_owner and work_stock in index.ts):
//   1. Who dies or is gone leaves their bed; nobody else's goes with it.
//   2. A resume keeps them all; a new host begins them again.
//   3. A town cleared takes every bed, bought home and store that names it, also a bed whose person has no body
//      or no rows at all any more, and nothing of another town or another room. The same in a pack
//      with no townsfolk, and in one with no towns.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-beds.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), ts = require('typescript')
const {open} = require('./fixtures/homes.cjs')({})

const w = open('alpha'), {db, api} = w, [ember, tide] = w.sites.map(t => t.name)
w.until('each has a bed', 30, () => db.home.count() === db.folk.count() && db.folk.count() > 1); assert.equal(db.workStock.count(), 0, 'nothing writes that one yet')
const all = [ember, tide].flatMap(n => w.people(n)), [goes, ...stay] = all; assert.ok(stay.length)
for (const n of [ember, tide]) {
  const hall = w.works(n, 'hall')[0]
  db.workStock.insert({key: hall.key + '/stock/ore', roomId: 'alpha', town: hall.town, work: hall.key, resource: 'ore', amount: 3, war: 1})
}
const beds = () => [...db.home.iter()].map(h => h.key).sort()
assert.deepEqual(beds(), all.map(f => f.key).sort())

// ---- 1. ----
w.kill(goes); w.until('who is dead is gone', 60, () => !db.folk.key.find(goes.key))
assert.ok(!db.home.key.find(goes.key)); for (const f of stay) assert.ok(db.home.key.find(f.key)); assert.equal(db.workStock.count(), 2, 'what is in a building is the town\'s')

// ---- 2. ----
const rows = () => ['folk', 'home', 'workStock'].map(t => JSON.stringify([...db[t].iter()], (_, v) => typeof v === 'bigint' ? String(v) : v)), kept = rows()
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'resume'}); assert.deepEqual(rows(), kept)
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'host'}); assert.deepEqual([db.home.count(), db.workStock.count()], [0, 0])

// ---- 3. ----
/** Beds and stores of both towns, and of a room beside theirs, some of them nobody's any more; then the first town is cleared. */
function cleared(m, ctx, town, other, folk) {
  const {db, api: {inside}} = m, home = (key, at, roomId = 'alpha') => db.home.insert({key, roomId, town: at, work: at + '/0', n: db.home.count()})
  const store = (at, roomId = 'alpha') => db.workStock.insert({key: at + '/0/stock/ore', roomId, town: at, work: at + '/0', resource: 'ore', amount: 3, war: 1})
  const bought = (at, roomId = 'alpha') => db.homeOwner.insert({key: at + '/9', roomId, town: at, owner: 'player:aa'})
  const keys = table => [...db[table].iter()].map(r => r.key).sort()
  for (const h of [...db.home.iter()]) db.home.key.delete(h.key)
  // Without a body, dropNpc has little left to do, but the bed is given up.
  home('alpha/bodiless', town); inside.dropNpc(ctx, 'alpha/bodiless'); assert.deepEqual(keys('home'), [])
  const gone = ['alpha/orphan', 'alpha/town:nobody#7'], kept = ['alpha/stray', 'beta/orphan']
  for (const k of gone) home(k, town)
  home(kept[0], other); home(kept[1], town.replace('alpha', 'beta'), 'beta')
  // One whose body is gone but whose place in the town is not.
  const [half, theirs] = [town, other].map(at => folk.find(f => f.town === at))
  if (half) { home(half.key, town); db.npcBody.key.delete(half.key); home(theirs.key, other); kept.push(theirs.key) }
  store(town); store(other); store(town.replace('alpha', 'beta'), 'beta')
  for (const [at, roomId] of [[town], [other], [town.replace('alpha', 'beta'), 'beta']]) bought(at, roomId)
  const rest = () => JSON.stringify(['home', 'homeOwner', 'workStock'].map(t => [...db[t].iter()].filter(r => r.town !== town))), before = rest()
  inside.people.clear(ctx, 'alpha', town)
  assert.deepEqual(keys('home'), kept.sort(), 'every bed of that town, and no other')
  assert.deepEqual(keys('workStock'), [other, town.replace('alpha', 'beta')].map(t => t + '/0/stock/ore').sort(), 'and all in its buildings')
  assert.deepEqual(keys('homeOwner'), [other, town.replace('alpha', 'beta')].map(t => t + '/9').sort(), 'and whose a home there was')
  assert.equal(rest(), before, 'the others as they were')
  inside.people.clear(ctx, 'alpha'); assert.deepEqual([...db.home.iter(), ...db.homeOwner.iter(), ...db.workStock.iter()].map(r => r.roomId), ['beta', 'beta', 'beta'], 'a room cleared leaves the other room')
}
w.run(1); cleared(w, w.host, 'alpha/' + ember, 'alpha/' + tide, [...db.folk.iter()])

// Rows from before go too in a pack whose towns have no townsfolk any more, and in one with no towns.
for (const change of [() => {}, pack => { delete pack.towns }]) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'beds-')); process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
  assert.ok(!require('./fixtures/towns.cjs')(out, change).towns?.folk)
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  const m = require('./test-module.cjs')(out), host = m.client(w.host.sender)
  m.api.joinRoom(host, {roomId: 'alpha', intent: 'host'})
  cleared(m, host, 'alpha/ember', 'alpha/tide', [])
}
console.log('PASS towns-beds: a bed goes with whose it is, and beds and what is in a building go with their town, whoever they were of')
