// What somebody of a town can't get to (townsfolk.ts, what they got nowhere with): they leave it alone for
// a while, somebody else may have it, and they turn to the next thing there is a way to.
//   1. Two works nobody can get at, one still to build and one to mend, and trees and a mine that anybody can:
//      nobody keeps either spoken for, and they bring home loads instead. A search cut short, or put off
//      because others looked first, leaves nothing alone. Each is looked at again after a while, not before.
//   2. A way up to one of them opens: that one is built, and then the other, once there is a way to it as well.
//   3. Soldiers leave a foe they can't get at for one they can, and one with nobody else to go for goes home, a
//      look when they are by there again, until the way is open.
//   4. A guard whose way to a stop on the round is shut goes on to the next, and back there once it is open.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-blocked.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-blocked-'))
const LOAD = 100, HANDS = 6
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']; t.start = {gold: 3000, wood: 3000, built: 40, workers: HANDS}; t.workers = HANDS; t.load = LOAD
  t.raid = {size: 20, first: 36_000, for: 600}
  const [worker, fighter] = t.towns[0].units
  t.towns[0].units = [{...worker, health: 30}, {...fighter, health: 60}, {...fighter, creature: 'ember-guard', role: 'guard', cost: {gold: 80}, health: 60}]
  t.towns[1].units = t.towns[1].units.slice(0, 1)
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {townsOf} = require(out + '/check/survey.js'), {SECTION, packBlocks, unpackBlocks} = require(out + '/check/masonry.js'), {findPath, standAt} = require(out + '/check/nav.js')
const {api, client, timer, db} = require('./test-module.cjs')(out)
const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}); let clock = 1_000_000n
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const turn = () => { clock += 100_000n; a.timestamp.microsSinceUnixEpoch = clock; api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')})
  const blow = db.attackClock.roomId.find('alpha'); if (blow) api.attackTurn(timer(clock), {clock: blow})
  const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot}) }
for (let i = 0; i < 100; i++) turn()

const HAND = 'alpha/ember', here = townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(t => t.name === 'ember'), town = () => db.town.key.find(HAND)
const now = f => db.folk.key.find(f.key), body = f => db.npcBody.key.find(f.key), npc = f => db.npc.key.find(f.key), work = key => db.townWork.key.find(key)
const folk = unit => [...db.folk.iter()].filter(f => f.unit === unit && npc(f)?.health), off = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)
const until = (done, seconds, what, each = () => {}) => { for (let i = 0; i < seconds * 10; i++) { if (done()) return i / 10; turn(); each() } if (done()) return seconds; assert.fail(what + ' within ' + seconds + ' s: ' + JSON.stringify([...db.folk.iter()].filter(f => f.town === HAND).map(f => [f.unit, f.job, f.at, f.tries, f.shun, body(f).x, body(f).z, body(f).y]))) }
const shunned = f => now(f).shun.split('\n').filter(Boolean).map(r => { const [goal, since, end] = r.split('\t'); return {goal, since: BigInt(since), end: BigInt(end)} }).filter(r => r.end > clock)
// JOB TARGET@PLACE, also on the way to a gate.
const claim = f => { const {job, at} = now(f), all = job === 'gate' ? at : job + ' ' + at, cut = all.indexOf(' '); return {job: all.slice(0, cut), target: all.slice(cut + 1).split('@')[0]} }

// A farm's plot with something else on it: a floor of a few blocks four up, a ladder to it, or none,
// and over that some more to lay that only who stands up there can reach.
const [mend, build] = [...db.townWork.iter()].filter(w => w.town === HAND && w.name === 'farm').map(w => w.key)
assert.ok(mend && build && work(mend).finished, 'two farms stand')
const middles = new Map([mend, build].map(k => { const s = db.townSite.key.find(k); return [k, {x: (s.minX + s.maxX) >> 1, z: (s.minZ + s.maxZ) >> 1}] }))
const FLOOR = 4, HIGH = 8
function replan(key, cubes, full, state, finished = true) {
  const w = work(key), missing = [...state].filter(c => c === '0').length
  db.townPlan.key.update({...db.townPlan.key.find(key), blocks: packBlocks(cubes), full})
  for (const r of [...db.townBlocks.iter()].filter(r => r.work === key)) db.townBlocks.key.delete(r.key)
  for (let i = 0; i * SECTION < state.length; i++) db.townBlocks.insert({key: key + '/' + i, roomId: 'alpha', work: key, section: i, state: state.slice(i * SECTION, (i + 1) * SECTION)})
  db.townWork.key.update({...w, total: cubes.length, missing, hurt: 0, finished: finished || !missing, stamp: w.stamp >= clock ? w.stamp + 1n : clock})
}
function lay(key, {ladder, over = 3, finished = true}) {
  const {x, z} = middles.get(key), cube = (id, dx, y, dz, there = true) => ({id, x: x + dx, y: here.site.base + y, z: z + dz, turns: 0, there})
  const cubes = [[-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1]].map(([i, j]) => cube(701, i, FLOOR - 1, j))
  for (let y = 0; ladder && y < FLOOR; y++) cubes.push(cube(704, 0, y, 0))
  for (let i = 0; i < over; i++) cubes.push(cube(701, i - 1, HIGH, 1, false))
  replan(key, cubes, '3'.repeat(cubes.length), cubes.map(c => c.there ? '3' : '0').join(''), finished)
}
const top = key => ({...middles.get(key), z: middles.get(key).z + 1, y: here.site.base + FLOOR}), ground = () => api.inside.sceneOf(a, 'alpha', true)
const muster = {x: here.site.x + here.plan.muster.x, z: here.site.z + here.plan.muster.z, y: here.site.base}
const way = (from, to) => !!findPath(ground(), from, [to], {hands: true, budget: 60_000})
// Ground there is a way to, no nearer to a place than that.
const level = (at, least) => { for (let r = least; r < least + 20; r++) for (const [i, j] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { const c = {x: at.x + i, z: at.z + j, y: here.site.base}
  if (standAt(ground(), c.x, c.z, c.y) === c.y && way(muster, c)) return c } assert.fail('no open ground there') }
const notes = []

// ---- 1. Nothing to build that anybody can get at ----
{
  const hands = folk('ember-worker'), lies = [mend, build], ours = o => lies.includes(o.split(/[#@]/)[0])
  const spoken = key => hands.filter(f => { const c = claim(f); return c.job === 'block' && c.target.split('#')[0] === key })
  assert.equal(hands.length, HANDS)
  for (const k of lies) lay(k, {ladder: true, finished: k === mend})
  assert.ok(lies.every(k => way(muster, top(k))), 'up by the ladders')
  const had = new Set()
  until(() => had.size === 2, 60, 'both are spoken for', () => lies.forEach(k => { if (spoken(k).length) had.add(k) }))
  // Before anybody is up there: the ladders go.
  assert.ok(lies.every(k => work(k).missing === 3), 'nothing laid yet')
  for (const k of lies) lay(k, {ladder: false, finished: k === mend})
  assert.ok(lies.every(k => !way(muster, top(k))), 'no way up')
  const shut = clock, tried = new Map(), laps = []
  let loads = 0
  const was = new Map(hands.map(f => [f.key, now(f)])), held = new Map()
  const each = () => {
    for (const f of hands) {
      const p = was.get(f.key), n = now(f), c = claim(f); was.set(f.key, n)
      if (p.gold + p.wood >= LOAD && !(n.gold + n.wood)) loads++
      // From outside the town they come for it as far as the gate, and not again and again.
      const on = c.job === 'block' && ours(c.target); held.set(f.key, on ? (held.get(f.key) ?? 0) + 1 : 0)
      if (clock > shut + 20_000_000n) assert.ok(!on || n.job === 'gate' && held.get(f.key) < 300, 'nobody keeps what they can\'t get at')
      for (const {goal, since, end} of shunned(f)) {
        const key = f.key + ' ' + goal, last = tried.get(key); if (last === since) continue
        tried.set(key, since)
        if (!ours(goal)) assert.ok(end - since <= 10_000_000n, 'the rest is left alone only for whoever stands in the way: ' + goal)
        else if (last && last > shut) laps.push(Number(since - last) / 1e6)
      }
    }
  }
  const t = until(() => lies.every(k => !spoken(k).length && hands.some(f => shunned(f).some(o => o.goal.startsWith(k)))), 20, 'both are let go of', each)
  const l = until(() => loads, 120, 'a load is brought home', each)
  until(() => laps.length > 3, 120, 'they look at them again', each)
  assert.ok(lies.every(k => work(k).missing === 3) && laps.every(n => n >= 30), 'but not at once: ' + Math.min(...laps))
  notes.push(`two works out of reach: let go of in ${t} s, the first load home ${l} s on, looked at again after ${Math.min(...laps)} s at the soonest`)

  // ---- 2. One of them opens ----
  // All of them look in the same turn, more than there is time for: whoever is put off leaves nothing alone for that.
  lay(build, {ladder: true, finished: false})
  hands.forEach((f, i) => { if (db.route.key.find(f.key)) db.route.key.delete(f.key)
    db.npcBody.key.update({...body(f), x: muster.x + 2 * (i % 3) - 2, z: muster.z + 2 * (i >> 1) - 2, y: muster.y, vy: 0, grip: 0, readyAt: 0n}); db.folk.key.update({...now(f), job: '', at: '', leg: 0, tries: 0, shun: '', gold: 0, wood: 0, nextAt: clock}) })
  turn()
  const cut = hands.filter(f => now(f).tries && !now(f).at), wait = hands.filter(f => !now(f).tries && !now(f).at)
  assert.ok(cut.length && wait.length, 'some searches were cut short and some put off: ' + [cut.length, wait.length])
  assert.ok([...cut, ...wait].every(f => !now(f).shun && !db.route.key.find(f.key)), 'which says nothing about what they were after')
  const early = until(() => !work(build).missing, 120, 'the one with a way up is built', () => { for (const f of hands) assert.ok(!shunned(f).some(o => o.goal.startsWith(build) && o.end - o.since > 10_000_000n), 'and that is left alone by nobody') })
  assert.equal(work(mend).missing, 3, 'the other is not')
  notes.push(`with a way up it is built in ${early} s`)
  // And with the way open at last while they leave it alone:
  until(() => hands.every(f => shunned(f).some(o => o.goal.startsWith(mend))), 90, 'all of them leave the other alone')
  lay(mend, {ladder: true})
  const late = until(() => !work(mend).missing, 120, 'and that too once it opens')
  notes.push(`and the other ${late} s after it opens`)
}

// ---- 3. A foe out of reach ----
until(() => folk('ember-fighter').length && folk('ember-guard').length, 120, 'a soldier and a guard')
const still = f => db.folk.key.update({...now(f), nextAt: clock + 900_000_000n})
{
  for (const f of [...folk('ember-worker'), ...folk('ember-guard'), ...folk('tide-worker')]) still(f)
  const [fighter] = folk('ember-fighter'), [high, low] = folk('tide-worker'), pin = (f, at) => { db.npc.key.update({...npc(f), health: 500, x: at.x, z: at.z}); db.npcBody.key.update({...body(f), ...at, vy: 0, grip: 0}); still(f) }
  lay(mend, {ladder: false, over: 0})
  const up = top(mend), near = level(up, 5), far = level(up, 14)
  assert.ok(!way(muster, up), 'no way up')
  db.npcBody.key.update({...body(fighter), ...near, vy: 0}); db.folk.key.update({...now(fighter), job: '', at: '', foe: '', shun: '', tries: 0, nextAt: clock})
  const hurt = f => npc(f).health < 500, places = [[high, up], [low, far]]; let looks = 0, last = ''
  const each = () => {
    for (const f of folk('ember-guard')) still(f) // whoever has learnt it since too
    for (const [f, at] of places) db.npcBody.key.update({...body(f), ...at, vy: 0})
    const own = shunned(fighter).find(o => o.goal === 'npc:' + high.key); if (own && own.since !== last) { looks++; last = own.since }
  }
  pin(high, up); pin(low, far)
  const t = until(() => hurt(low), 60, 'the one they can get at is hit', each)
  assert.ok(!hurt(high) && looks === 1, 'and the nearer left alone')
  // Nobody but the one up there: home with them, and nothing more about it.
  places.pop(); for (const table of ['folk', 'npc', 'npcBody']) db[table].key.delete(low.key)
  const beside = change => { if (db.route.key.find(fighter.key)) db.route.key.delete(fighter.key); db.npcBody.key.update({...body(fighter), ...near, vy: 0, readyAt: 0n}); db.folk.key.update({...now(fighter), job: '', at: '', foe: '', leg: 0, tries: 0, nextAt: clock, ...change}) }
  beside(); looks = 0
  let rows = 0, was = now(fighter)
  for (let i = 0; i < 450; i++) { turn(); each(); const n = now(fighter); if (n.job !== was.job || n.shun !== was.shun) rows++; was = n }
  assert.ok(!hurt(high) && looks <= 1 && was.job === 'rest' && rows < 15, 'home, without fretting: ' + [looks, was.job, rows])
  // By there again they look again, and with a ladder there they are up it before long.
  looks = 0; beside(); until(() => looks, 5, 'another look, the while over', each)
  lay(mend, {ladder: true, over: 0})
  const u = until(() => hurt(high), 60, 'up the ladder once there is one', () => { each(); if (off(body(fighter), near) > 12) beside() })
  assert.ok(u > 9, 'not at once: ' + u)
  notes.push(`a soldier leaves a foe out of reach for the next, hit after ${t} s, and is up there ${u} s after the way opens`)
}

// ---- 4. A stop on the round nobody gets to ----
{
  until(() => folk('ember-guard').length > 1, 120, 'two guards')
  const [guard, gate, ...rest] = folk('ember-guard')
  for (const f of [...rest, ...folk('ember-fighter'), ...folk('tide-worker')]) for (const table of ['folk', 'npc', 'npcBody', 'route']) if (db[table].key.find(f.key)) db[table].key.delete(f.key)
  db.town.key.update({...town(), gold: 0, wood: 0, warGold: 0, warWood: 0})
  lay(mend, {ladder: true, over: 0})
  const stops = [], shut = middles.get(build)
  // The other stays where it is, or one of them could keep the other from the same stop on every round.
  for (const [f, at] of [[gate, muster], [guard, level(middles.get(mend), 12)]]) { db.npcBody.key.update({...body(f), ...at, vy: 0, grip: 0}); db.folk.key.update({...now(f), job: '', at: '', foe: '', shun: '', leg: 0, tries: 0, nextAt: clock}) }
  still(gate)
  const each = () => { const {job, target} = claim(guard); if (job === 'round' && target !== stops[stops.length - 1]) stops.push(target) }
  const round = until(() => stops.length > 2 && stops.indexOf(stops[stops.length - 1]) < stops.length - 1, 400, 'once round', each), all = new Set(stops)
  const place = o => { const [x, z] = o.split(',').map(Number); return {x, z} }
  const square = o => { const {x, z} = place(o), all = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) all.push([x + i, z + j]); return all }
  const door = [...all].find(o => square(o).every(([x, z]) => here.worksAt(x, z).length)); assert.ok(door, 'a stop to fill in')
  const {x, z} = place(door)
  until(() => off(body(guard), {x, z}) > 12, 60, 'well off that one', each)
  // All there is to stand on there is filled in, each block a part of whatever work has the cell.
  const kept = [], add = new Map()
  for (const [i, j] of square(door)) for (const y of [0, 1]) {
    const [index] = here.worksAt(i, j); add.set(index, [...add.get(index) ?? [], {id: 701, x: i, y: here.site.base + y, z: j, turns: 0}])
  }
  for (const [index, cubes] of add) {
    const key = HAND + '/' + index, plan = db.townPlan.key.find(key), rows = [...db.townBlocks.iter()].filter(r => r.work === key).sort((p, q) => p.section - q.section)
    kept.push({key, plan, rows}); replan(key, [...unpackBlocks(plan.blocks), ...cubes], plan.full + '3'.repeat(cubes.length), rows.map(r => r.state).join('') + '3'.repeat(cubes.length))
  }
  assert.ok(square(door).every(([x, z]) => standAt(ground(), x, z, here.site.base) === undefined), 'nowhere to stand')
  stops.length = 0
  until(() => new Set(stops.filter(o => o !== door)).size >= all.size - 1, 2 * round + 60, 'on to all the others', each)
  assert.ok(off(body(guard), {x, z}) > 3, 'and not there')
  for (const {key, plan, rows} of kept) replan(key, unpackBlocks(plan.blocks), plan.full, rows.map(r => r.state).join(''))
  stops.length = 0
  const back = until(() => off(body(guard), {x, z}) <= 3, 2 * round + 60, 'there again once it is open', each)
  notes.push(`a guard goes round ${all.size} stops without the one filled in, and is back there ${back} s after`)
}
console.log('PASS towns blocked: ' + notes.join('; '))
