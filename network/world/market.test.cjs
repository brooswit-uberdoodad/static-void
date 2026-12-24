// What a town pays and asks for what it is made of (market.ts), and what
// somebody carries of it (stacks.ts): the arithmetic, with no town and no room.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/market.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'market-'))
process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
const program = ts.createProgram(['market', 'stacks'].map(f => path.join(__dirname, f + '.ts')),
  {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out})
assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
program.emit()
const {pays, asks, within, lotsUpTo} = require(out + '/market.js')
const {RESOURCES, isResource, total, stock} = require(out + '/ledger.js')
const {checkStacks, purse, roomFor, exchange, merges, stackDefs} = require(out + '/stacks.js')

let n = 1
const roll = max => (n = Math.imul(n, 48271) % 0x7fffffff, Math.abs(n) % max)

// ---- The curve ----
const at = (have, need, worth = 10000) => ({have, need, worth})
// The definition, unit by unit, in plain fractions: what the sums must come to.
const share = (s, need) => !need ? 0.5 : s <= need ? 2 - s / need : Math.max(0.5, 1 - (s / need - 1) / 2)
for (let i = 0; i < 400; i++) {
  const need = roll(4) ? roll(60) : 0, q = at(roll(200), need, 1 + roll(30000)), k = 1 + roll(90)
  let sum = 0; for (let s = q.have; s < q.have + k; s++) sum += q.worth / 100 * share(s, need)
  assert.ok(Math.abs(pays(q, k) - Math.floor(sum * 0.75 + 1e-6)) <= 0, JSON.stringify([q, k, sum]))
  if (k > q.have) { assert.equal(asks(q, k), undefined); continue }
  sum = 0; for (let s = q.have - k; s < q.have; s++) sum += q.worth / 100 * share(s, need)
  assert.equal(asks(q, k), Math.ceil(sum * 1.25 - 1e-6), JSON.stringify([q, k, sum]))
}
// Dearer the scarcer, and bounded both ways: a unit is never paid more than 1.5 times its worth, nor asked under 0.625.
for (let have = 1; have < 400; have++) {
  assert.ok(pays(at(have, 100), 1) <= pays(at(have - 1, 100), 1) && asks(at(have + 1, 100), 1) <= asks(at(have, 100), 1))
  assert.ok(pays(at(have, 100), 1) >= 37 && pays(at(have, 100), 1) <= 150 && asks(at(have, 100), 1) >= 62 && asks(at(have, 100), 1) <= 250)
}
assert.ok(pays(at(50, 200), 1) > pays(at(50, 100), 1), 'and dearer the more is needed')
assert.deepEqual([pays(at(0, 100), 1), pays(at(100, 100), 1), pays(at(200, 100), 1), pays(at(9999, 100), 1), pays(at(5, 0), 1)], [150, 75, 37, 37, 37])
// None in stock is a price to sell at and nothing to buy. No worth is no price at all: the two are told apart.
assert.equal(asks(at(0, 100), 1), undefined); assert.equal(pays(at(0, 100), 1), 150)
assert.equal(pays({have: 0, need: 100, worth: 0}, 1), undefined); assert.equal(asks({have: 50, need: 100, worth: 0}, 1), undefined)
for (const bad of [0, -1, 1.5, NaN, Infinity]) assert.ok(pays(at(5, 5), bad) === undefined && asks(at(5, 5), bad) === undefined)
// A single unit of something cheap is worth less than a coin, so it fetches none; and is asked for a coin.
assert.deepEqual([pays(at(100, 100, 100), 1), asks(at(100, 100, 100), 1), pays(at(100, 100, 100), 10)], [0, 2, 7])
assert.ok(Number.isSafeInteger(pays({have: 0, need: 1e6, worth: 1000000}, 1e5)))

// ---- No way round ----
// Buy and sell back, or sell and buy back, in any pieces, over any stretch of the curve: never a coin ahead.
const pieces = k => { const all = []; while (k) { const p = 1 + roll(roll(3) ? Math.min(k, 7) : k); if (p > k) continue; all.push(p); k -= p } return all }
let crossed = 0, even = 0
for (let i = 0; i < 6000; i++) {
  const need = roll(120), worth = 1 + roll(roll(2) ? 400 : 20000), start = roll(260), first = roll(2) ? 'buy' : 'sell', k = 1 + roll(150)
  if (first === 'buy' && k > start) continue
  let have = start, gold = 0
  const step = (way, p) => {
    if (way === 'buy') { gold -= asks({have, need, worth}, p); have -= p } else { gold += pays({have, need, worth}, p); have += p }
  }
  for (const p of pieces(k)) step(first, p)
  if ([need, 2 * need].some(edge => (start - edge) * (have - edge) < 0)) crossed++
  for (const p of pieces(k)) step(first === 'buy' ? 'sell' : 'buy', p)
  assert.equal(have, start); assert.ok(gold <= 0, JSON.stringify({need, worth, start, first, k, gold}))
  if (!gold) even++
}
assert.ok(crossed > 800, 'across what is needed and twice that, ' + crossed + ' times'); assert.equal(even, 0)
// And wandering about for long, however: ending with as much as at first, never ahead.
for (let i = 0; i < 200; i++) {
  const need = 1 + roll(80), worth = 1 + roll(6000), start = roll(150)
  let have = start, gold = 0
  for (let j = 0; j < 40; j++) {
    const buy = roll(2), p = 1 + roll(40)
    if (buy && p > have) continue
    gold += buy ? -asks({have, need, worth}, p) : pays({have, need, worth}, p); have += buy ? -p : p
  }
  if (have !== start) gold += have > start ? -asks({have, need, worth}, have - start) : pays({have, need, worth}, start - have)
  assert.ok(gold <= 0)
}
// Splitting never pays: one sale of many fetches at least what the same in pieces does, and costs no more.
for (let i = 0; i < 500; i++) {
  const q = at(150 + roll(100), roll(150), 1 + roll(30)), k = 1 + roll(150), by = pieces(k)
  let sold = 0, bought = 0, up = q.have, down = q.have
  for (const p of by) { sold += pays({...q, have: up}, p); up += p; bought += asks({...q, have: down}, p); down -= p }
  assert.ok(sold <= pays(q, k) && bought >= asks(q, k))
}
// The most for so much gold, and what is offered.
for (let i = 0; i < 300; i++) {
  const q = at(1 + roll(200), roll(100), 1 + roll(50)), gold = roll(3000), most = within(gold, q.have, k => asks(q, k))
  assert.ok((!most || asks(q, most) <= gold) && (most === q.have || asks(q, most + 1) > gold))
}
assert.deepEqual([lotsUpTo(0), lotsUpTo(1), lotsUpTo(10), lotsUpTo(37), lotsUpTo(150)], [[], [1], [1, 10], [1, 10, 37], [1, 10, 100, 150]])

// ---- What somebody carries ----
const defs = {sword: {hand: 'one'}, ...Object.fromEntries(RESOURCES.map(r => [r + '-load', {resource: r, stack: r === 'gold' ? 1000 : 150}]))}
checkStacks(defs)
assert.deepEqual(Object.keys(stackDefs(defs)), [...RESOURCES], 'every resource there is can be carried')
for (const [bad, why] of [[{a: {resource: 'silver', stack: 5}}, /no resource/], [{a: {stack: 5}}, /no resource/], [{a: {resource: 'ore'}}, /stack must/],
  [{a: {resource: 'ore', stack: 0}}, /stack must/], [{a: {resource: 'ore', stack: 5, hand: 'one'}}, /nowhere else/], [{a: {resource: 'ore', stack: 5}, b: {resource: 'ore', stack: 5}}, /Two kinds/],
  [{a: {resource: 'ore', stack: 5, hundred: 0}}, /hundred must/], [{a: {resource: 'ore', stack: 5, hundred: 1.5}}, /hundred must/], [{a: {resource: 'gold', stack: 5, hundred: 100}}, /hundred must/], [{a: {hundred: 5}}, /no resource/]])
  assert.throws(() => checkStacks(bad), why)
const lot = (id, r, slot, amount) => ({id: BigInt(id), def: r + '-load', slot: 'pack:' + slot, amount})
const pack = [{id: 1n, def: 'sword', slot: 'kit0.mainHand', amount: 0}, lot(2, 'wood', 0, 100), lot(3, 'wood', 2, 150), lot(4, 'gold', 1, 30)]
assert.deepEqual(purse(defs, pack), stock({wood: 250, gold: 30}))
assert.deepEqual([roomFor(defs, pack, 4, 'wood'), roomFor(defs, pack, 3, 'wood'), roomFor(defs, pack, 3, 'ore'), roomFor({sword: {}}, pack, 4, 'ore')], [200, 50, 0, 0])
assert.deepEqual(exchange(defs, pack, 4, {}, {wood: 60}), {now: [{id: 2n, amount: 150}], gone: [], more: [{def: 'wood-load', slot: 'pack:3', amount: 10}]})
assert.deepEqual(exchange(defs, pack, 4, {wood: 160}), {now: [{id: 2n, amount: 90}], gone: [3n], more: []})
assert.equal(exchange(defs, pack, 3, {}, {ore: 1}), undefined, 'a full pack takes nothing')
assert.equal(exchange(defs, pack, 4, {wood: 251}), undefined, 'nor gives what it has too little of')
// Records that are none: nothing goes out and nothing comes in, whichever side they are on and whatever is beside them.
for (const bad of [{silver: 1}, {silver: 0}, {toString: 1}, {wood: -1}, {wood: 1.5}, {wood: NaN}, {wood: Infinity}, {wood: '60'}, {wood: 5n}, {wood: null}, {wood: 100001}, {wood: 2 ** 53}, null, 60, 'wood', [60]]) {
  assert.equal(exchange(defs, pack, 4, bad), undefined, 'out'); assert.equal(exchange(defs, pack, 4, {}, bad), undefined, 'in')
  assert.equal(exchange(defs, pack, 4, {gold: 1}, bad), undefined); assert.equal(exchange(defs, pack, 4, bad, {gold: 1}), undefined)
}
assert.deepEqual(exchange(defs, pack, 4, {wood: 0}, {ore: 0}), {now: [], gone: [], more: []}, 'none of something is a record')
// What is sold makes room for what it fetches.
assert.deepEqual(exchange(defs, pack, 3, {wood: 150}, {ore: 7}), {now: [], gone: [3n], more: [{def: 'ore-load', slot: 'pack:2', amount: 7}]})
assert.deepEqual([merges(defs, pack[1], pack[2]), merges(defs, pack[2], pack[1]), merges(defs, pack[1], pack[3]), merges(defs, pack[0], pack[0])], [0, 50, 0, 0])
// Thousands of changes at random: every one whole, in order, within its bounds, and to the unit.
let have = [], next = 10n, done = 0, refused = 0
for (let i = 0; i < 5000; i++) {
  const before = purse(defs, have), some = most => Object.fromEntries(RESOURCES.filter(() => !roll(3)).map(r => [r, roll(most(r) + 1)]))
  // Mostly what they have, now and then more than that.
  const give = some(r => roll(12) ? before[r] : before[r] + 200), take = some(r => r === 'gold' ? 900 : 260), change = exchange(defs, have, 8, give, take)
  if (!change) { refused++; continue }
  const now = new Map(change.now.map(c => [c.id, c.amount])), gone = new Set(change.gone)
  have = [...have.filter(i => !gone.has(i.id)).map(i => now.has(i.id) ? {...i, amount: now.get(i.id)} : i), ...change.more.map(m => ({id: next++, ...m}))]
  const after = purse(defs, have)
  for (const r of RESOURCES) assert.equal(after[r], before[r] - (give[r] ?? 0) + (take[r] ?? 0), r)
  assert.equal(new Set(have.map(i => i.slot)).size, have.length)
  for (const it of have) assert.ok(it.amount > 0 && it.amount <= defs[it.def].stack && Number(it.slot.slice(5)) < 8)
  done++
}
assert.ok(done > 300 && refused > 300, done + ' ' + refused)
console.log('PASS market and stacks: ' + crossed + ' round trips across what a town needs, none ahead; ' + done + ' changes to a backpack whole, ' + refused + ' refused')
