// A raid on a town with a wall round it, by two of the same: one who can run up walls and one
// who can't. The gate is a long way round from where they come, the wall right ahead. Through the
// module's own turns, from their own town's doors on:
//   1. whoever has no skill goes in by the gate, on foot all the way;
//   2. whoever has it weighs up both ways in, takes the wall because it takes less, runs and leaps
//      up it, lands on it and gets down inside, and is there first and fights with what they carry;
//   3. none of them is ever anywhere they didn't get to tick by tick, and no turn looks for longer
//      than it may.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-raid-ways.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const SEED = 11, out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-raid-ways-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  pack.seeds = [SEED, SEED + 1, SEED + 2]
  t.start = {gold: 9000, wood: 9000, built: 60, workers: 2}; t.workers = 2; t.raid = {size: 2, first: 3600, for: 600}
  for (const town of t.towns) {
    for (const u of town.units) { u.health = 40; if (u.role === 'soldier') { u.cost = {gold: 1}; u.seconds = 1 } }
    // The one with the skill, and otherwise the same as the one without.
    const [, plain] = town.units; town.units[2] = {...plain, creature: town.name + '-archer', share: 1, skills: {wallrun: 4}}
  }
}, rules => rules + '\nexport const wallrun = {walljump: {}};\n')
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'leaps', 'masonry', 'towns', 'bodies'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out), nav = require(out + '/check/nav.js'), {townsOf} = require(out + '/check/survey.js')
// Every look for a way there is, and what it came to.
const looks = [], find = nav.findPath
nav.findPath = (g, from, goals, how = {}) => {
  const was = how.spent?.looked ?? 0, flown = how.leaps?.trials.flown ?? 0, way = find(g, from, goals, how)
  looks.push({g, from, goals, how, way, looked: (how.spent?.looked ?? 0) - was, flown: (how.leaps?.trials.flown ?? 0) - flown})
  return way
}
const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
let clock = 1_000_000n, ticks = 0
const stamp = () => { a.timestamp.microsSinceUnixEpoch = clock }
stamp(); api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const step = () => {
  clock += 50_000n; stamp()
  if (++ticks % 2 === 0) api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')})
  for (const [k, f] of [['attackClock', 'attackTurn'], ['shotClock', 'shotTurn']]) { const row = db[k].roomId.find('alpha'); if (row) api[f](timer(clock), {clock: row}) }
}
const run = (seconds, done = () => false) => { for (let i = 0; i < seconds * 20 && !done(); i++) step() }
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.unit === n + '-' + kind && db.npc.key.find(f.key)?.health)
const show = o => JSON.stringify(o, (_, v) => typeof v === 'bigint' ? '' + v : v)

const [ember, tide] = ['ember', 'tide'].map(n => townsOf(SEED).find(t => t.name === n))
run(60, () => [ember, tide].every(t => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + t.name).length >= t.plan.works.length && folk(t.name, 'fighter').length && folk(t.name, 'archer').length))
const {x: X, z: Z, size: N} = ember.site, inside = b => b.x >= X && b.z >= Z && b.x < X + N && b.z < Z + N
const gates = ember.plan.gates.map(g => ({x: X + g.in.x, z: Z + g.in.z}))
db.town.key.update({...db.town.key.find('alpha/tide'), raidAt: clock, nextAt: clock})
looks.length = 0
const who = [['plain', folk('tide', 'fighter')[0]], ['skilled', folk('tide', 'archer')[0]]].map(([name, f]) => ({name, f, last: {...db.npcBody.key.find(f.key)}, high: 0, leaps: [], ran: 0, looks: 0}))
let most = {looked: 0, flown: 0}, time = 0
run(160, () => {
  time += 1 / 20
  const turn = {looked: 0, flown: 0}
  for (const l of looks.splice(0)) {
    turn.looked += l.looked; turn.flown += l.flown
    const w = who.find(w => Math.hypot(w.last.x - l.from.x, w.last.z - l.from.z) < 6 && !!l.how.leaps === (w.name === 'skilled'))
    if (w && !w.way && l.way && !inside(l.from) && inside(l.way[l.way.length - 1])) {
      // The same look by somebody with no skill: the gate, and what it takes to walk it.
      const gate = find(l.g, l.from, l.goals, {...l.how, leaps: undefined, spent: undefined})
      Object.assign(w, {way: l.way, looked: l.looked, gate, set: time})
    }
  }
  most = {looked: Math.max(most.looked, turn.looked), flown: Math.max(most.flown, turn.flown)}
  for (const w of who) {
    const b = db.npcBody.key.find(w.f.key); if (!b || w.done) continue
    if (w.down) { if (b.readyAt > w.down.at) w.done = {time, holds: b.equipment, climbing: db.folk.key.find(w.f.key).climbing}; continue }
    const f = db.folk.key.find(w.f.key), legs = JSON.parse(db.route.key.find(f.key)?.legs ?? '[]'), move = legs[4 * f.leg + 3]
    assert.ok(Math.hypot(b.x - w.last.x, b.z - w.last.z) < 7 && Math.abs(b.y - w.last.y) < 9, w.name + ' on their own feet: ' + show([w.last, b]))
    if (/^leap/.test(move) && (b.vy || b.grip)) { assert.ok(f.climbing, 'both hands free: ' + show([time, w.name, b, f, legs.slice(4 * f.leg - 12, 4 * f.leg + 8)])); if (w.leaps[w.leaps.length - 1] !== move) w.leaps.push(move) }
    w.ran = Math.max(w.ran, [...db.wallrun.iter()].find(r => r.key.endsWith(f.key))?.used ?? 0)
    if (inside(b) && !w.over) w.over = {x: b.x, z: b.z, time}
    if (w.over) w.high = Math.max(w.high, b.y)
    if (w.over && !w.down && !b.vy && !b.grip && Math.min(b.x - X, b.z - Z, X + N - b.x, Z + N - b.z) >= 6 && b.y < 1) w.down = {at: b.readyAt, x: b.x, z: b.z, time}
    w.last = {...b}
  }
  return who.every(w => w.done)
})
const [plain, skilled] = who, near = w => Math.min(...gates.map(g => Math.hypot(g.x - w.over.x, g.z - w.over.z)))
const long = way => way.reduce((sum, l, i) => sum + (i ? Math.hypot(l.x - way[i - 1].x, l.z - way[i - 1].z) : 0), 0)
const said = JSON.stringify(who.map(({name, over, down, done, high, leaps, ran, way, gate, set, looked}) => ({name, over, down, done, high, leaps, ran, set, looked, long: way && long(way), gate: gate && long(gate)})), (_, v) => typeof v === 'bigint' ? '' + v : v)

// ---- 1. By the gate ----
assert.ok(plain.down && plain.done, 'the plain one gets in: ' + said)
assert.ok(near(plain) < 16 && plain.high < 1 && !plain.ran && !plain.leaps.length && plain.way.every(l => !/^leap/.test(l.move)), 'on foot, by the gate: ' + said)

// ---- 2. Over the wall ----
assert.ok(skilled.down && skilled.done, 'the skilled one gets in: ' + said)
assert.ok(near(skilled) > 30, 'nowhere near a gate: ' + said)
assert.ok(skilled.leaps.length === 1 && / up$/.test(skilled.leaps[0]) && skilled.ran >= 20 && skilled.high >= 4.5, 'by a run up the wall and a leap up off it: ' + said)
assert.ok(skilled.gate && skilled.gate.every(l => !/^leap/.test(l.move)) && long(skilled.gate) > 1.5 * long(skilled.way), 'with a gate they might have taken, much further round: ' + said)
assert.ok(skilled.down.time - skilled.set < long(skilled.gate) / 4, 'and down inside sooner than anybody walks round to it: ' + said)
for (const w of who) assert.ok(w.done.holds === 'sword' && !w.done.climbing, w.name + ' strikes with what they carry: ' + said)

// ---- 3. And no more looking than there may be ----
assert.ok(most.flown <= 30 && most.looked < 12000, 'in one turn: ' + show(most))
fs.rmSync(out, {recursive: true, force: true})
console.log(`towns-raid-ways: PASS (over the wall ${long(skilled.way).toFixed(0)} cells, by the gate ${long(skilled.gate).toFixed(0)}; inside ${(skilled.down.time - skilled.set).toFixed(1)} s after setting out for it; at most ${most.looked} places looked at and ${most.flown} leaps tried in a turn)`)
