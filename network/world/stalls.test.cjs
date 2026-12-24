// What a town's shops and fences offer somebody and what comes of taking it up
// (stalls.ts), without a town.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/stalls.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stalls-'))
process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
const program = ts.createProgram(['stalls'].map(f => path.join(__dirname, f + '.ts')), {strict: true, skipLibCheck: true,
  target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out, types: []})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const {offers, takeUp, wanted} = require(out + '/stalls.js'), {purse} = require(out + '/stacks.js')

const defs = {coins: {resource: 'gold', stack: 1000}, logs: {resource: 'wood', stack: 100, hundred: 100}, rocks: {resource: 'stone', stack: 100, hundred: 30},
  fibre: {resource: 'fiber', stack: 100, hundred: 60}, sword: {price: 100, hand: 'one'}}
const SPACE = 8
// Somebody with a backpack, and a town: what it has, what it needs, what it keeps back.
function world({gold = 0, wood = 0, town = {wood: 500}, need = {wood: 200}, keep = {}, chest = 1000, gear = []} = {}) {
  const w = {id: 100n, pack: [], town: {...town}, need, keep, chest, goods: gear.map((def, i) => ({id: BigInt(i + 1), def}))}
  const slot = () => { for (let i = 0; ; i++) if (!w.pack.some(p => p.slot === 'pack:' + i)) return 'pack:' + i }
  for (const [def, n] of [['coins', gold], ['logs', wood]]) for (let left = n; left > 0; left -= defs[def].stack) w.pack.push({id: w.id++, def, slot: slot(), amount: Math.min(left, defs[def].stack)})
  w.stand = trade => ({trade, raw: true, sells: ['sword'], goods: w.goods, spare: () => w.goods.length, gold: w.chest,
    shelves: Object.fromEntries(Object.entries(w.town).map(([r, have]) => [r, {have, need: w.need[r] ?? 0, spare: have - (w.keep[r] ?? 0)}]))})
  w.offers = trade => offers(defs, w.stand(trade), w.pack, SPACE)
  w.take = (trade, ask) => {
    const before = JSON.stringify([w.pack, w.town, w.chest], (k, v) => typeof v === 'bigint' ? v + '' : v)
    const done = takeUp(defs, w.stand(trade), w.pack, SPACE, ask)
    assert.equal(JSON.stringify([w.pack, w.town, w.chest], (k, v) => typeof v === 'bigint' ? v + '' : v), before, 'asking changes nothing')
    if (typeof done === 'string' || !done.resource) return done
    for (const {id, amount} of done.change.now) w.pack.find(p => p.id === id).amount = amount
    w.pack = w.pack.filter(p => !done.change.gone.includes(p.id))
    for (const m of done.change.more) w.pack.push({id: w.id++, ...m})
    const sign = ask.side === 'buy' ? 1 : -1
    w.town[done.resource] -= sign * done.n; w.chest += sign * done.gold
    return done
  }
  w.has = () => purse(defs, w.pack)
  return w
}
const line = (list, what, n) => list.find(o => o.what === what && (n === undefined || o.n === n))

// The hall sells what the town can spare, and only that.
let w = world({gold: 500, keep: {wood: 440}})
assert.deepEqual(w.offers('shop').filter(o => o.kind === 'resource').map(o => [o.side, o.what, o.n, o.gold, o.have, o.want, o.why]),
  [['buy', 'wood', 1, 1, 60, 50, ''], ['buy', 'wood', 10, 7, 60, 50, ''], ['buy', 'wood', 60, 38, 60, 50, '']])
assert.equal(w.take('shop', {what: 'wood', side: 'buy', n: 61, gold: 500}), 'none', 'what the town keeps is not for sale')
assert.equal(w.take('shop', {what: 'wood', side: 'sell', n: 1, gold: 0}), 'no such thing', 'a shop buys nothing')
assert.equal(w.take('shop', {what: 'wood', side: 'buy', n: 10, gold: 6}), 'price changed', 'never dearer than it was shown')
assert.equal(w.take('shop', {what: 'wood', side: 'buy', n: 10, gold: 9}).gold, 7, 'and at the price there is now when that is better')
assert.deepEqual([w.has().wood, w.has().gold, w.town.wood, w.chest], [10, 493, 490, 1007])

// Out of it is not the same as nothing to do with it.
w = world({gold: 500, town: {wood: 0, fiber: 0}, need: {wood: 100}})
assert.deepEqual(w.offers('shop').map(o => [o.what, o.have, o.want, o.why]).slice(0, 2), [['wood', 0, 200, 'none'], ['fiber', 0, 50, 'none']])
assert.equal(line(w.offers('shop'), 'stone'), undefined, 'a town that has nothing to do with stone says nothing of it')
assert.equal(w.take('shop', {what: 'stone', side: 'buy', n: 1, gold: 500}), 'no such thing')
// A fence says what the town would pay before anybody has any.
assert.deepEqual([line(w.offers('fence'), 'wood')].map(o => [o.side, o.n, o.gold, o.have, o.why]), [['sell', 10, 14, 0, 'none']])
assert.equal(w.offers('fence').some(o => o.kind === 'resource' && o.side === 'buy'), false, 'and has none to sell')
assert.equal(w.take('fence', {what: 'wood', side: 'buy', n: 1, gold: 500}), 'no such thing')

// Too few to be worth a coin, no gold here or there, and no room.
w = world({wood: 1})
assert.deepEqual([line(w.offers('fence'), 'wood').why, w.take('fence', {what: 'wood', side: 'sell', n: 1, gold: 0})], ['too few', 'too few'])
w = world({wood: 300, chest: 20})
assert.deepEqual(w.offers('fence').filter(o => o.what === 'wood').map(o => [o.n, o.gold, o.why]), [[10, 3, ''], [55, 20, ''], [100, 37, 'town short of gold']])
assert.equal(w.take('fence', {what: 'wood', side: 'sell', n: 100, gold: 37}), 'town short of gold')
w = world({gold: 3})
assert.deepEqual(w.offers('shop').filter(o => o.what === 'wood').map(o => [o.n, o.why]), [[1, ''], [4, ''], [10, 'short of gold'], [100, 'short of gold']])
w = world({gold: 1500, wood: 560})
assert.equal(w.pack.length, 8)
assert.deepEqual(w.offers('shop').filter(o => o.what === 'wood').map(o => [o.n, o.why]), [[1, ''], [10, ''], [40, ''], [100, 'no room']])
assert.equal(w.take('shop', {what: 'wood', side: 'buy', n: 100, gold: 500}), 'no room')
for (const n of [0, -1, 1.5, NaN, Infinity]) assert.equal(w.take('shop', {what: 'wood', side: 'buy', n, gold: 500}), 'no such thing', String(n))
assert.equal(w.take('shop', {what: 'wood', side: 'buy', n: 1, gold: NaN}), 'no such thing')

// Gear goes by its own price, and a stack is never gear.
w = world({gold: 100, gear: ['sword']})
assert.deepEqual([line(w.offers('shop'), 'sword')].map(o => [o.kind, o.gold, o.have, o.want, o.why]), [['gear', 100, 1, 100, '']])
assert.deepEqual(w.take('shop', {what: 'sword', side: 'buy', n: 1, gold: 100}), {gold: 100, id: 1n, def: 'sword', change: {now: [], gone: [100n], more: []}})
assert.equal(w.take('shop', {what: 'sword', side: 'buy', n: 2, gold: 200}), 'no such thing')
assert.ok(line(w.offers('fence'), 'sword#1').gold === 75)

// What is worn or in hand is nobody's to buy; what is in the backpack makes room for its own price.
w.pack.push({id: 50n, def: 'sword', slot: 'kit0.mainHand', amount: 0}, {id: 51n, def: 'sword', slot: 'pack:4', amount: 0})
assert.deepEqual(w.offers('fence').filter(o => o.kind === 'gear' && o.side === 'sell').map(o => [o.what, o.gold]), [['sword#51', 25]])
assert.equal(w.take('fence', {what: 'sword#50', side: 'sell', n: 1, gold: 0}), 'no such thing')
w = world({wood: 700}); w.pack.push({id: 51n, def: 'sword', slot: 'pack:7', amount: 0})
assert.deepEqual(w.take('fence', {what: 'sword#51', side: 'sell', n: 1, gold: 25}).change.more, [{def: 'coins', slot: 'pack:7', amount: 25}])

// The keys tell every offer from every other.
for (const trade of ['shop', 'fence']) { const all = world({gold: 900, wood: 250, gear: ['sword', 'sword'], town: {wood: 500, stone: 40, fiber: 0}}).offers(trade); assert.equal(new Set(all.map(o => o.key)).size, all.length) }

// Bought at the hall and sold to a fence of the same town, in whatever helpings, across what it needs and twice that: never a coin made.
assert.deepEqual([0, 50, 100, 150, 200, 900].map(have => wanted({have, need: 100})), [200, 150, 100, 75, 50, 50])
let roll = 7
const dice = n => { roll = (roll * 48271) % 2147483647; return roll % n }
for (let game = 0; game < 400; game++) {
  const need = 1 + dice(300), have = dice(3 * need), g = world({gold: 900, town: {wood: have}, need: {wood: need}, chest: 5000}), all = () => g.has().gold
  const start = all(), wood = have
  for (let k = 0; k < 12; k++) {
    const n = 1 + dice(1 + dice(120)), buy = dice(2)
    g.take(buy ? 'shop' : 'fence', {what: 'wood', side: buy ? 'buy' : 'sell', n, gold: buy ? 1e6 : 0})
    assert.equal(g.town.wood + g.has().wood, wood, 'no wood comes or goes'); assert.equal(g.chest + all(), 5000 + start, 'nor gold')
  }
  if (g.has().wood) g.take('fence', {what: 'wood', side: 'sell', n: g.has().wood, gold: 0})
  assert.ok(all() <= start, 'a round trip never pays: ' + need + ' needed, ' + have + ' there, ' + (all() - start))
}
console.log('PASS a hall sells what its town can spare and a fence buys for its stores, at a price by what it has and needs; what it is out of says so, what it has no use for is not there; refusals change nothing; no round trip pays')
