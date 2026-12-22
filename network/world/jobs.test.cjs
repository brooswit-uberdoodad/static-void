// The arithmetic behind a town's economy, with no town: what it owns and what
// things cost (ledger.ts), and who takes which job (jobs.ts).
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/jobs.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'jobs-'))
const program = ts.createProgram(['ledger', 'jobs'].map(f => path.join(__dirname, f + '.ts')),
  {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out})
assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
program.emit()
const {RESOURCES, stock, plus, less, covers, pay, most, least, parts, total, noPrice} = require(out + '/ledger.js')
const {ROLES, inArms, isRole, openings, nearest, raises} = require(out + '/jobs.js')

// ---- What it owns ----
assert.deepEqual(RESOURCES, ['gold', 'wood', 'stone', 'ore', 'metal', 'gems', 'food'])
assert.deepEqual(stock({ore: 2}), {gold: 0, wood: 0, stone: 0, ore: 2, metal: 0, gems: 0, food: 0})
assert.deepEqual(parts({food: 3, gold: 1, wood: 0}), [['gold', 1], ['food', 3]])
assert.equal(total(plus({gold: 2, ore: 1}, {gold: 3}, 2)), 9)
assert.deepEqual(less({gold: 5, wood: 1}, {gold: 2, wood: 4}), stock({gold: 3}))
assert.deepEqual(most({gold: 1}, {gold: 4, food: 2}), stock({gold: 4, food: 2})); assert.deepEqual(least({gold: 1, ore: 9}, {gold: 4}), stock({gold: 1}))
assert.ok(covers({}, {}) && covers({gold: 5}, {gold: 5}) && !covers({gold: 5}, {gold: 5, metal: 1}) && !covers({gold: 5}, {gold: 5}, {gold: 1}))
// Whole or not at all, and never below nothing: a thousand payments drawn at random.
let n = 1
const roll = max => (n = Math.imul(n, 48271) % 0x7fffffff, Math.abs(n) % max)
let have = stock({gold: 400, wood: 400, stone: 400, ore: 400, metal: 400, gems: 400, food: 400}), paid = 0, refused = 0
for (let i = 0; i < 1000; i++) {
  const price = Object.fromEntries(RESOURCES.filter(() => roll(3)).map(r => [r, roll(12)])), left = pay(have, price)
  if (!left) { refused++; assert.ok(RESOURCES.some(r => (price[r] ?? 0) > have[r])); continue }
  assert.equal(total(left) + total(price), total(have)); assert.ok(RESOURCES.every(r => left[r] >= 0))
  have = left; paid++
}
assert.ok(paid > 50 && refused > 50)
assert.equal(noPrice({gold: 1, food: 0}), undefined)
for (const bad of [undefined, 3, [], {silver: 1}, {gold: 1.5}, {wood: -1}, {ore: 100001}]) assert.ok(noPrice(bad), JSON.stringify(bad))

// ---- Who does what ----
assert.ok(isRole('guard') && !isRole('toString') && !isRole('king'))
assert.deepEqual(Object.keys(ROLES).filter(inArms), ['guard', 'militia', 'soldier', 'healer'])
assert.deepEqual(Object.keys(ROLES).filter(r => ROLES[r].fights && ROLES[r].raids), ['soldier'], 'guards and militia stay at home')
const jobs = [
  {creature: 'folk', role: 'folk', at: 'home', cost: {food: 10}, seconds: 5},
  {creature: 'worker', role: 'worker', at: 'hall', cost: {}, seconds: 2},
  {creature: 'club', role: 'militia', at: 'muster', cost: {wood: 10}, seconds: 4, places: 2},
  {creature: 'guard', role: 'guard', at: 'watch', cost: {gold: 5}, seconds: 4, places: 1},
  {creature: 'sword', role: 'soldier', at: 'barracks', needs: ['smeltery'], cost: {gold: 5, metal: 4}, seconds: 8, share: 2},
  {creature: 'bow', role: 'soldier', at: 'barracks', cost: {gold: 5, wood: 5}, seconds: 8}]
const town = ({has = {}, count = {}, town = {}, war = {}, hands = 2, workers = 6} = {}) => ({jobs, stands: b => has[b] ?? 0, met: b => !!has[b],
  count: c => count[c] ?? 0, workers, hands, purse: {town, war}})
const names = (t, at) => openings(town(t), at).map(j => j.creature)
const all = {hall: 1, home: 1, muster: 1, watch: 1, barracks: 1, smeltery: 1}, rich = {gold: 100, wood: 100, metal: 100}
assert.deepEqual(names({has: all, war: rich}, 'home'), [], 'nobody takes up having no job')
assert.deepEqual(names({has: all, war: rich}, 'muster'), [], 'the first hands come before anybody in arms')
assert.deepEqual(names({has: all, war: rich}, 'hall'), ['worker'])
assert.deepEqual(names({has: {...all, hall: 0}, war: rich}, 'hall'), [], 'and nobody offers a job in ruins')
// Wood pays for a club long before there is any metal, and a sword waits for it.
const woods = {has: {...all, smeltery: 0}, count: {worker: 2}, war: {wood: 20}}
assert.deepEqual(names(woods, 'muster'), ['club']); assert.deepEqual(names(woods, 'barracks'), [])
assert.deepEqual(names({...woods, war: rich}, 'barracks'), ['bow'], 'needs a smeltery')
assert.deepEqual(names({...woods, has: all, war: {gold: 9, metal: 3}}, 'barracks'), [], 'a metal too few')
assert.deepEqual(names({...woods, has: all, war: rich}, 'barracks'), ['sword', 'bow'])
// So many places at each building, and two buildings have twice as many.
assert.deepEqual(names({...woods, count: {worker: 2, guard: 1, club: 1, sword: 2, bow: 1}, has: all, war: rich}, 'watch'), [])
assert.deepEqual(names({...woods, count: {worker: 2, guard: 1, club: 1, sword: 2, bow: 1}, has: {...all, watch: 2}, war: rich}, 'watch'), ['guard'])
// Nobody gets ahead of their share.
assert.deepEqual(names({has: all, war: rich, count: {worker: 2, club: 1, guard: 1, sword: 1, bow: 2}}, 'barracks'), ['sword'])
// More workers turn and turn about with those in arms, but where none of those can be paid.
assert.deepEqual(names({has: all, war: rich, count: {worker: 3}}, 'hall'), [])
assert.deepEqual(names({has: all, war: rich, count: {worker: 3, bow: 3}}, 'hall'), ['worker'])
assert.deepEqual(names({has: all, count: {worker: 3}}, 'hall'), ['worker'])
assert.deepEqual(names({has: all, count: {worker: 6}}, 'hall'), [], 'as many as a town keeps')

const folk = [{key: 'b', x: 3, z: 4}, {key: 'a', x: -3, z: 4}, {key: 'c', x: 40, z: 0}]
assert.equal(nearest(folk, {x: 0, z: 0}, 5).key, 'a'); assert.equal(nearest(folk, {x: 38, z: 0}, 5).key, 'c'); assert.equal(nearest(folk, {x: 0, z: 0}, 4), undefined)

const home = {start: 1, hands: 2, near: 60, idle: 1}, raised = t => raises(jobs[0], {beds: 4, living: 1, idle: 0, workers: 1, food: {food: 10}, ...t}, home)
assert.ok(raised({})); assert.ok(!raised({food: {food: 9}})); assert.ok(!raised({living: 4}), 'no bed'); assert.ok(!raised({idle: 1}))
assert.ok(!raised({workers: 2, food: {food: 19}}) && raised({workers: 2, food: {food: 20}}), 'the next one\'s food is kept by')
assert.ok(raised({living: 0, workers: 0}), 'and brings an empty town back')

fs.rmSync(out, {recursive: true, force: true})
console.log('PASS jobs and ledger: ' + paid + ' payments whole, ' + refused + ' refused; ' + Object.keys(ROLES).length + ' kinds of job')
