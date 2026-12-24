// Two rules a town's soldiers keep whoever looks (towns.ts pace, share): any
// pace, in quarters, is as fast with a player beside them as with nobody near,
// and no faster in the second a player leaves them, nor behind after it, though the server starts again just then; and two barracks that choose in one look know of each other's choice, and of
// those who came in it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-paces.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const names = ['ember', 'tide'], who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-paces-')), PACE = {ember: 1.25, tide: 1.75}
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm', 'barracks', 'farm']
  t.start = {gold: 5000, wood: 5000, built: 12, workers: 6}; t.workers = 6; t.raid = {size: 3, first: 5, for: 600}
  for (const town of t.towns) {
    town.units = town.units.filter(u => u.role === 'worker')
    for (const [kind, gold] of [['rider', 50], ['guard', 60]]) town.units.push({creature: town.name + '-' + kind, role: 'soldier', at: 'barracks',
      cost: {gold}, seconds: 5, equipment: 'sword', health: 50, rides: {pace: PACE[town.name], tall: 2.6}})
  }
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
let {api, client, timer, db} = require('./test-module.cjs')(out)
const a = client(who); let clock = 1_000_000n
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const row = name => db.town.key.find('alpha/' + name), turn = () => {
  clock += 100_000n; a.timestamp.microsSinceUnixEpoch = clock
  api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')})
}
const works = name => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + name && w.name === 'barracks' && w.finished)
const learning = name => [...db.training.iter()].filter(r => r.town === 'alpha/' + name)
const folk = name => [...db.folk.iter()].filter(f => f.town === 'alpha/' + name)
for (let i = 0; i < 3000 && !names.every(n => row(n)?.born && works(n).length === 2); i++) turn()
assert.ok(names.every(n => works(n).length === 2), 'two barracks each')

// One look at a town with these soldiers, these in training and this put by for more.
const look = (soldiers, done, gold) => {
  for (const r of learning('ember')) db.training.key.delete(r.key)
  for (const f of folk('ember')) if (!f.unit.endsWith('-worker')) for (const t of ['folk', 'npc', 'npcBody', 'route']) db[t].key.delete(f.key)
  const [f] = folk('ember'), at = works('ember').map(w => w.key)
  soldiers.forEach((kind, i) => {
    const key = f.key + '-' + i
    db.npc.insert({...db.npc.key.find(f.key), key, spawn: key.slice(6), creature: 'ember-' + kind, health: 50})
    db.npcBody.insert({...db.npcBody.key.find(f.key), key}); db.folk.insert({...f, key, unit: 'ember-' + kind, nextAt: clock + 10_000_000n})
    db.allegiance.insert({key: 'npc:' + key, roomId: 'alpha', faction: 'ember'})
  })
  done.forEach((kind, i) => db.training.insert({key: at[i], roomId: 'alpha', town: 'alpha/ember', unit: 'ember-' + kind, until: clock}))
  // Nothing more put by in this look than what is said here.
  db.town.key.update({...row('ember'), gold: 0, wood: 0, warGold: gold, warWood: 0, raidAt: clock + 900_000_000n, raidUntil: 0n, nextAt: clock})
  const {born} = row('ember')
  turn()
  assert.equal(row('ember').born - born, done.length, 'those who are done have come')
  return learning('ember').map(r => r.unit.slice(6)).sort()
}
assert.deepEqual(look([], [], 500), ['guard', 'rider'], 'the second barracks counts what the first has just begun')
assert.deepEqual(look([], [], 100), ['rider'], 'and waits for the dear kind when that is due, rather than begin a second cheap one')
assert.deepEqual(look(['guard'], ['rider'], 500), ['guard', 'rider'], 'one that has just come counts')
assert.deepEqual(look([], ['rider'], 55), [], 'so the cheap kind is not begun again in the look it came in')

// How far one goes in a second, the most there is: a way with nothing on it.
const top = {far: {ember: 0, tide: 0}, near: {ember: 0, tide: 0}}, steps = () => new Map([...db.npcBody.iter()].map(b => [b.key, b]))
const home = db.motion.identity.find(a.sender), hold = at => { // where the player stands
  db.motion.identity.update({...db.motion.identity.find(a.sender), ...at}); db.player.identity.update({...db.player.identity.find(a.sender), x: Math.round(at.x), z: Math.round(at.z)})
}
const riding = name => folk(name).filter(f => !f.unit.endsWith('-worker') && f.raid && db.npc.key.find(f.key).health)
for (const where of ['far', 'near']) for (const name of names) for (let s = 0; s < 900 && top[where][name] < 4 * PACE[name] - 0.02; s++) {
  db.town.key.update({...row(name), warGold: 500, raidAt: row(name).raidUntil ? row(name).raidAt : clock})
  const some = riding(name)[0], body = some && db.npcBody.key.find(some.key)
  hold(where === 'near' && body ? {x: body.x + 20, z: body.z, y: body.y} : {x: home.x, z: home.z, y: home.y})
  if (where === 'near') turn() // they notice at their next look, and look every turn from then on
  const was = steps(); for (let i = 0; i < 10; i++) turn(); const now = steps(), me = db.motion.identity.find(a.sender)
  for (const f of riding(name)) if (was.has(f.key) && now.has(f.key)) {
    const p = was.get(f.key), q = now.get(f.key), off = Math.max(Math.abs(p.x - me.x), Math.abs(p.z - me.z))
    if (where === 'near' ? off < 60 && s : off > 90) top[where][name] = Math.max(top[where][name], Math.hypot(q.x - p.x, q.z - p.z))
  }
}
console.log('fastest second', JSON.stringify(top))
for (const where of ['far', 'near']) for (const name of names)
  assert.ok(Math.abs(top[where][name] - 4 * PACE[name]) < 0.02, `${PACE[name]} times as fast, ${where}: ${top[where][name]} cells in a second`)

// A player beside one leaves them: no second of theirs has more in it than any other, whichever tenth it is
// counted from, and what comes after is no less. By turns, while both towns are on their way to each other,
// and every other time the server starts again, on what it had saved, in the tenth after they leave.
const stays = {ember: 0, tide: 0}, most = [{...stays}, {...stays}], after = [{...stays}, {...stays}]
for (let s = 0; s < 24; s++) {
  const name = names[s % 2], restarts = (s >> 1) % 2, some = riding(name).at(-1), body = () => some && db.npcBody.key.find(some.key), track = []
  if (!body()) { for (let i = 0; i < 10; i++) turn(); continue }
  const go = n => { for (let i = 0; i < n && body(); i++) { turn(); if (body()) track.push({x: body().x, z: body().z}) } }
  hold({x: body().x + 20, z: body().z, y: body().y}); go(12 + s % 5) // they notice at their next look
  const at = track.length - 1; hold({x: body().x + 300, z: body().z, y: body().y})
  if (restarts) ({api, client, timer, db} = require('./test-module.cjs')(out, db))
  go(21)
  const gone = (i, j) => Math.hypot(track[j].x - track[i].x, track[j].z - track[i].z)
  for (let i = 0; i + 10 < track.length; i++) {
    assert.ok(gone(i, i + 10) <= 4 * PACE[name] + 0.02, `${name}: ${gone(i, i + 10)} cells in a second, from ${i - at} tenths after a player left${restarts ? ' and the server started again' : ''}`)
    if (i < at && i + 10 > at) most[restarts][name] = Math.max(most[restarts][name], gone(i, i + 10))
  }
  if (track.length > at + 21) after[restarts][name] = Math.max(after[restarts][name], gone(at, at + 21))
}
for (const [i, how] of ['', ' and the server started again'].entries()) {
  console.log('as a player leaves' + how, JSON.stringify(most[i]), 'two seconds after', JSON.stringify(after[i]))
  for (const name of names) assert.ok(after[i][name] > 8 * PACE[name] - 0.02, `${name}: as fast after a player left${how}: ${after[i][name]} cells in two seconds`)
}
fs.rmSync(out, {recursive: true, force: true})
console.log('PASS a rider at one and a quarter or one and three quarters is as fast near a player as far from one, and two barracks in one look keep the shares')
