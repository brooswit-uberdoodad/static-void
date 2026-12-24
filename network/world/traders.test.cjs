// What shops and fences deal in (trade.ts), who becomes a building's master
// (masters.ts) and who fetches what (errands.ts), without a town.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/traders.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'traders-'))
const program = ts.createProgram(['items', 'trade', 'masters', 'errands'].map(f => path.join(__dirname, f + '.ts')), {strict: true, skipLibCheck: true,
  target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out, types: []})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const items = require(out + '/items.js'), trade = require(out + '/trade.js'), masters = require(out + '/masters.js'), errands = require(out + '/errands.js')

// Prices: a quarter and three quarters, never the same, whatever the price.
assert.deepEqual([trade.offered(100), trade.asked(100)], [25, 75])
for (let p = items.CHEAPEST; p <= 5000; p++) {
  assert.ok(trade.offered(p) >= 1 && trade.offered(p) < trade.asked(p) && trade.asked(p) <= p, 'a fence at ' + p)
  assert.ok(Number.isInteger(trade.offered(p)) && Number.isInteger(trade.asked(p)))
}
const def = price => () => items.checkDefs({thing: {price}}, [], 4)
def(4)(); def(undefined)()
for (const bad of [0, 3, -4, 10.5, NaN, '100', 1_000_001]) assert.throws(def(bad), /price must be a whole number/, String(bad))

// A small market: rows of items with an owner, purses of gold. `strike` does what deal says, all in one go.
const defs = {sword: {price: 100, hand: 'one'}, bow: {price: 30, hand: 'two'}, boots: {price: 5, slots: ['feet']}, relic: {}}
const market = () => {
  const rows = new Map([[1n, {id: 1n, def: 'sword', owner: 'stock:ember'}], [2n, {id: 2n, def: 'sword', owner: 'stock:ember'}], [3n, {id: 3n, def: 'sword', owner: 'ada'}],
    [4n, {id: 4n, def: 'sword', owner: 'bea'}], [5n, {id: 5n, def: 'relic', owner: 'ada'}], [6n, {id: 6n, def: 'boots', owner: 'ada'}]])
  const gold = {ada: 200, bea: 200, 'town:ember': 60, 'town:tide': 500}, room = {ada: true, bea: true}, keep = {sword: 1, bow: 0}
  const of = owner => [...rows.values()].filter(r => r.owner === owner).map(({id, def}) => ({id, def}))
  const stall = (kind, town) => ({trade: kind, sells: ['sword', 'bow', 'relic'], goods: of((kind === 'shop' ? 'stock:' : 'fence:') + town), gold: gold['town:' + town],
    spare: def => of('stock:' + town).filter(g => g.def === def).length - (keep[def] ?? 0)})
  const customer = who => ({goods: of(who), gold: gold[who], room: room[who]})
  const list = (kind, town, who) => trade.lines(defs, stall(kind, town), customer(who))
  const strike = (kind, town, who, what, side, shown) => {
    const before = JSON.stringify([[...rows.values()].map(r => ({...r, id: String(r.id)})), gold])
    const d = trade.deal(defs, stall(kind, town), customer(who), what, side, shown)
    if (typeof d === 'string') { assert.equal(JSON.stringify([[...rows.values()].map(r => ({...r, id: String(r.id)})), gold]), before); return d }
    const row = rows.get(d.id); assert.equal(row.def, d.def)
    assert.equal(row.owner, d.side === 'sell' ? who : (kind === 'shop' ? 'stock:' : 'fence:') + town, 'it is theirs to hand over')
    row.owner = d.side === 'sell' ? 'fence:' + town : who
    gold[who] += d.side === 'sell' ? d.gold : -d.gold; gold['town:' + town] -= d.side === 'sell' ? d.gold : -d.gold
    for (const g of Object.values(gold)) assert.ok(g >= 0, 'nobody owes')
    return d
  }
  return {rows, gold, room, keep, list, strike, all: () => Object.values(gold).reduce((a, b) => a + b, 0)}
}

{ // A shop sells down to what the jobs need and no further, and buys nothing.
  const m = market(), sum = m.all()
  assert.deepEqual(m.list('shop', 'ember', 'ada'), [{what: 'sword', side: 'buy', gold: 100, have: 1, why: ''}, {what: 'bow', side: 'buy', gold: 30, have: 0, why: 'none'}],
    'what it is out of says so, and what has no price is not there')
  assert.equal(m.strike('shop', 'ember', 'ada', 'sword', 'buy', 100).id, 1n, 'the oldest first')
  assert.equal(m.strike('shop', 'ember', 'bea', 'sword', 'buy', 100), 'none', 'the last is somebody’s job')
  assert.equal(m.strike('shop', 'ember', 'ada', 'sword#3', 'sell', 25), 'no such thing', 'a shop buys nothing')
  assert.equal(m.strike('shop', 'ember', 'ada', 'relic', 'buy', 0), 'no such thing')
  assert.equal(m.all(), sum); assert.deepEqual([m.gold.ada, m.gold['town:ember']], [100, 160])
}
{ // What refuses leaves everything as it was: strike checks.
  const m = market()
  m.gold.ada = 99; assert.equal(m.strike('shop', 'ember', 'ada', 'sword', 'buy', 100), 'short of gold')
  m.gold.ada = 100; m.room.ada = false; assert.equal(m.strike('shop', 'ember', 'ada', 'sword', 'buy', 100), 'no room')
  m.room.ada = true; assert.equal(m.strike('shop', 'ember', 'ada', 'sword', 'buy', 90), 'price changed')
  for (const bad of [NaN, 100.5, Infinity, '100']) assert.equal(m.strike('shop', 'ember', 'ada', 'sword', 'buy', bad), 'price changed')
  assert.equal(m.strike('shop', 'ember', 'ada', 'sword', 'buy', 120).gold, 100, 'never more than it is')
  for (const bad of ['', 'Sword', 'sword#', 'sword#01', 'sword#x', '__proto__', 'sword#99']) assert.equal(typeof m.strike('shop', 'ember', 'ada', bad, 'buy', 100), 'string')
}
{ // A fence: that very item, once, in that town and no other.
  const m = market(), sum = m.all()
  assert.deepEqual(m.list('fence', 'ember', 'ada').map(l => [l.what, l.side, l.gold, l.why]), [['sword#3', 'sell', 25, ''], ['boots#6', 'sell', 1, '']], 'anything with a price')
  assert.equal(m.strike('fence', 'ember', 'ada', 'sword#4', 'sell', 25), 'no such thing', 'what is not theirs')
  assert.equal(m.strike('fence', 'ember', 'ada', 'sword#3', 'sell', 25).id, 3n)
  assert.equal(m.strike('fence', 'ember', 'ada', 'sword#3', 'sell', 25), 'no such thing', 'once')
  assert.equal(m.strike('fence', 'ember', 'bea', 'sword#4', 'sell', 25).gold, 25)
  assert.deepEqual(m.list('fence', 'tide', 'ada').filter(l => l.side === 'buy'), [], 'another town has none of it')
  assert.deepEqual(m.list('fence', 'ember', 'ada').filter(l => l.side === 'buy').map(l => [l.what, l.gold]), [['sword#3', 75], ['sword#4', 75]])
  // Two go for one: the second finds it gone.
  assert.equal(m.strike('fence', 'ember', 'bea', 'sword#3', 'buy', 75).id, 3n)
  assert.equal(m.strike('fence', 'ember', 'ada', 'sword#3', 'buy', 75), 'none')
  assert.equal(m.rows.get(3n).owner, 'bea'); assert.equal(m.rows.size, 6); assert.equal(m.all(), sum)
  assert.equal(m.gold['town:ember'], 60 - 50 + 75)
  m.gold['town:ember'] = 24; assert.equal(m.strike('fence', 'ember', 'bea', 'sword#3', 'sell', 25), 'town short of gold')
}
{ // No round trip gains, from a shop or a fence.
  const m = market(); m.gold['town:ember'] = m.gold.ada = 1000
  for (let i = 0; i < 6; i++) {
    const had = m.gold.ada, d = m.strike(i ? 'fence' : 'shop', 'ember', 'ada', i ? 'sword#1' : 'sword', 'buy', 100)
    m.strike('fence', 'ember', 'ada', 'sword#' + d.id, 'sell', 25); assert.ok(m.gold.ada <= had - 50)
  }
  const full = {trade: 'fence', sells: [], goods: [], spare: () => 0, gold: 99, full: true}
  assert.equal(trade.deal(defs, full, {goods: [{id: 9n, def: 'sword'}], gold: 0, room: true}, 'sword#9', 'sell', 25), 'fence full')
}

// Masters.
const seat = {from: 'fighter', becomes: 'fighter-master', work: 'p1'}, who = (n, unit = 'fighter', work = 'p1', more = {}) => ({key: 'a/ember#' + n, unit, work, free: true, ...more})
const heir = people => masters.heir(seat, people)?.split('#')[1], pair = [who(10), who(9)]
assert.equal(heir(pair), '9', 'one place, one of them, who has been there longest'); assert.equal(heir([...pair].reverse()), heir(pair))
assert.equal(heir([who(10, 'fighter', 'p1', {going: 'fighter-master'}), who(9)]), undefined, 'somebody on the way has it')
assert.equal(heir([who(3, 'fighter-master', 'p1', {free: false}), who(9)]), undefined, 'a master who is out is still the master')
assert.equal(heir([who(3, 'fighter-master', 'p2'), who(9)]), '9', 'another building has its own')
assert.equal(heir([who(1, 'fighter', 'p3'), who(2, 'folk'), who(4, 'archer')]), undefined, 'of that job, from that building')
assert.equal(heir([who(9, 'fighter', 'p1', {free: false}), who(10)]), '10', 'who can\'t leaves it to another')
assert.equal(heir([who(9, 'fighter', 'p1', {going: 'guard'}), who(10)]), '10'); assert.equal(heir([]), undefined)

// Custodians.
const lies = (id, x) => ({id: BigInt(id), x, z: 0}), one = (key, x, more = {}) => ({key, x, z: 0, shun: [], ...more})
const goes = (c, l, room) => Object.fromEntries([...errands.fetches(c, l, room)].map(([k, v]) => [k, Number(v.id)]))
assert.deepEqual(goes([one('a', 0), one('b', 10)], [lies(1, 9), lies(2, 12)]), {a: 2, b: 1}, 'each something else, the nearest first')
assert.deepEqual(goes([one('a', 0), one('b', 10)], [lies(1, 9)]), {b: 1}, 'nobody goes for the same')
assert.deepEqual(goes([one('a', 0), one('b', 10, {shun: [1n]})], [lies(1, 9)]), {a: 1}, 'no way there: somebody else')
assert.deepEqual(goes([one('a', 0, {on: 1n})], [lies(1, 20), lies(2, 13)]), {a: 1}, 'they keep to what they are after')
assert.deepEqual(goes([one('a', 0, {on: 1n})], [lies(1, 20), lies(2, 11)]), {a: 2})
assert.deepEqual(goes([one('a', 0, {on: 1n})], [lies(2, 30)]), {a: 2}, 'gone: another'); assert.deepEqual(goes([one('a', 0)], []), {})
assert.deepEqual(goes([one('a', 0), one('b', 10)], [lies(1, 9), lies(2, 12)], 1), {b: 1}, 'room for one')
assert.deepEqual(goes([one('a', 0)], [lies(1, 9)], 0), {})
const raw = (id, x) => ({...lies(id, x), raw: 'wood'})
assert.deepEqual(goes([one('a', 0), one('b', 10)], [lies(1, 1), raw(2, 5), raw(3, 9)], 0), {a: 2, b: 3}, 'what goes into the stores takes no room')
assert.deepEqual(goes([one('a', 0), one('b', 10), one('c', 20)], [raw(1, 1), lies(2, 9), lies(3, 21)], 1), {a: 1, b: 2}, 'nor any of what there is')
assert.deepEqual([[0], [1], [2], [3], [3, {}], [1, {}], [0, {}]].map(a => errands.homeward(...a)), [false, true, true, true, true, false, false], 'home once full, or with nothing more to fetch')
fs.rmSync(out, {recursive: true})
console.log('PASS traders: a shop keeps what the jobs need, a fence hands back that very item, one master each, nobody fetches the same')
