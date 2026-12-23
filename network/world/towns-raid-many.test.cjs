// Four raiders who can run up walls set out in the same turn, on a town with a wall round it. What each
// skill is good for takes longer to look for than a way on foot, so they take it in turns:
//   1. whoever looks begins only in a turn with the time left for it, and the rest go on waiting;
//   2. one such look is no longer than it may be;
//   3. nobody waits for good: all of them find a way and get in.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-raid-many.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const SEED = 11, out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-raid-many-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  pack.seeds = [SEED, SEED + 1, SEED + 2]
  t.start = {gold: 9000, wood: 9000, built: 60, workers: 2}; t.workers = 2; t.raid = {size: 4, first: 3600, for: 600}
  for (const town of t.towns) {
    for (const u of town.units) { u.health = 40; if (u.role === 'soldier') { u.cost = {gold: 1}; u.seconds = 1 } }
    // Those with the skill, and one without who trains first.
    const [, plain] = town.units; town.units[2] = {...plain, creature: town.name + '-archer', share: 9, skills: {wallrun: 4}}
  }
}, rules => rules + '\nexport const wallrun = {walljump: {}};\n')
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'leaps', 'masonry', 'towns', 'bodies'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out), nav = require(out + '/check/nav.js'), {townsOf} = require(out + '/check/survey.js')
// Every look for a way in a turn, in order.
let turn = []; const find = nav.findPath
nav.findPath = (g, from, goals, how = {}) => {
  const was = how.spent?.looked ?? 0, flown = how.leaps?.trials.flown ?? 0, way = find(g, from, goals, how)
  turn.push({from, way, skilled: !!how.leaps, was, looked: (how.spent?.looked ?? 0) - was, flown: (how.leaps?.trials.flown ?? 0) - flown})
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

const FOUR = 4, ROOM = 1500, COMPARED = 6000, TRIED = 40
const [ember, tide] = ['ember', 'tide'].map(n => townsOf(SEED).find(t => t.name === n))
run(120, () => [ember, tide].every(t => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + t.name).length >= t.plan.works.length) && folk('tide', 'archer').length >= FOUR)
assert.ok(folk('tide', 'archer').length >= FOUR, 'enough of them: ' + folk('tide', 'archer').length)
const {x: X, z: Z, size: N} = ember.site, inside = b => b.x >= X && b.z >= Z && b.x < X + N && b.z < Z + N
db.town.key.update({...db.town.key.find('alpha/tide'), raidAt: clock, nextAt: clock})
// All of them due in the same turn, which is as bad as it gets.
turn = []; step(); step()
const who = folk('tide', 'archer').filter(f => f.raid).slice(0, FOUR).map(f => ({key: f.key}))
assert.equal(who.length, FOUR, 'all of them are off on it')
for (const {key} of who) db.folk.key.update({...db.folk.key.find(key), nextAt: clock})

let most = 0, together = 0, longest = 0, time = 0
for (; time < 120 && !who.every(w => w.in); time += 1 / 20) {
  turn = []; step()
  const theirs = turn.filter(l => l.skilled), spot = l => l.from.x + ',' + l.from.z, firsts = theirs.filter((l, i) => !i || spot(l) !== spot(theirs[i - 1]))
  for (const l of firsts) assert.ok(l.was < ROOM, 'begun with the time left for it: ' + show(l.was))
  for (const l of theirs) longest = Math.max(longest, l.looked)
  assert.ok(turn.reduce((sum, l) => sum + l.flown, 0) <= 30, 'no more leaps tried out than there may be')
  together = Math.max(together, firsts.length)
  if (theirs.length) most = Math.max(most, turn.reduce((sum, l) => sum + l.looked + l.flown * TRIED, 0))
  for (const w of who) {
    const b = db.npcBody.key.find(w.key)
    if (b && !w.off && db.route.key.find(w.key)) w.off = time
    if (b && !w.in && inside(b)) w.in = time
  }
}
const said = show({who, most, longest, together})
assert.ok(longest > ROOM / 2, 'a look that is worth waiting for: ' + said)
assert.ok(most <= ROOM + COMPARED + 30 * TRIED, 'no turn looks for longer than one of them begun just in time: ' + said)
assert.ok(who.every(w => w.off <= 5), 'all of them are off before long: ' + said)
assert.ok(who.every(w => w.in), 'and get in: ' + said)
fs.rmSync(out, {recursive: true, force: true})
console.log(`towns-raid-many: PASS (four at once: at most ${most} places looked at in a turn, off within ${Math.max(...who.map(w => w.off)).toFixed(1)} s, all in after ${Math.max(...who.map(w => w.in)).toFixed(1)} s)`)
