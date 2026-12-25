// What a shop always has a place for (towns.ts wares `staple`, making.ts `todays`, townsfolk.ts counter): among more kinds than there is
// room for the staples take no turns, only the others do; one it is out of stays in the list, and says why.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-staples.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
/** The lines a shop shows, out of trade.ts itself. */
function tradeOf() {
  const ts = require('typescript'), read = f => { const m = {exports: {}}; new Function('module', 'exports', 'require', ts.transpileModule(require('node:fs').readFileSync(__dirname + '/' + f + '.ts', 'utf8'),
    {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText)(m, m.exports, name => read(name.slice(2))); return m.exports }
  return read('trade')
}
const ROOM = 'alpha', T = 'ember', KEY = ROOM + '/' + T, DAY = 86_400_000_000n, LIST = 60, SHELF = 10
const ware = (name, from, target, staple) => ({name, from, items: {[name]: 1}, seconds: 12, station: ['desk'], target, ...staple && {staple}})
const charms = Array.from({length: LIST}, (_, i) => ware('charm-' + i, {wood: 5 + i % 7}, 2))
// Two of them are made of wood; one takes gems, and no town here has enough of those.
const staples = [ware('draught', {wood: 6}, 3, true), ware('dart', {wood: 9}, 2, true), ware('halo', {wood: 4, gems: 7}, 1, true)], NAMES = staples.map(r => r.name)
const priced = s => s.replace("  bow: {hand:'two', equipment:'bow'},", "$&\n" + [...charms, ...staples].map(o => `  '${o.name}': {slots:['chest'], price:20},\n`).join(''))
  .replace('impact?:number, block?:boolean', 'impact?:number, price?:number, block?:boolean')
const stageOf = wares => homes({coast: true, gather: true, stations: true, ruled: priced, change: pack => {
  const t = pack.towns
  t.raid = {size: 3, first: 36_000, for: 500}
  t.start = {...t.start, gold: 1500, wood: 1500, food: 1500, gems: 1}
  t.order = ['hall', 'farm', 'house']; t.buildings.house.homes = 10
  t.deposits = t.deposits.filter(d => d.resource !== 'gems') // one to begin with and no more to be had
  t.buildings.hall.wares = structuredClone(wares); t.buildings.hall.shelf = SHELF
  t.tilesets.town.tiles.find(o => o.room === 'council').stations[2].kind = 'counter'
  for (const town of t.towns) { delete town.studies; town.units.push({creature: town.name + '-keeper', role: 'shopkeeper', at: 'hall', cost: {gold: 40}, seconds: 5, equipment: '', health: 3, places: 1, station: ['counter'], pace: 0.8}) }
}})
const stage = stageOf([...charms, ...staples]), old = stageOf(charms)

// ---- What the data may say ----
{
  stage.check(stage.towns)
  const no = (edit, why) => { const t = structuredClone(stage.towns); edit(t.buildings.hall); assert.throws(() => stage.check(t), why) }
  no(b => { b.shelf = 5; for (const r of b.wares) r.target = Math.min(r.target, 3) }, /hall has staples for 6 pieces and a shelf for 5/)
  no(b => { for (const r of b.wares.slice(0, 5)) r.staple = true }, /hall has staples for 16 pieces and a shelf for 10/)
  no(b => { delete b.shelf; for (const r of b.wares.slice(0, 13)) r.staple = true }, /hall has staples for 32 pieces and a shelf for 24/)
  for (const staple of ['yes', 1, null]) no(b => { b.wares[0].staple = staple }, /charm-0 staple must be true or false/)
  const full = structuredClone(stage.towns); for (const r of full.buildings.hall.wares.slice(0, 2)) r.staple = true; stage.check(full) // ten for ten
}

// ---- Which of them ----
{
  const {todays, nextWare} = stage.load('making'), all = [...charms, ...staples], names = l => l.map(r => r.name), on = (day, l = all, shelf = SHELF) => names(todays(l, 'a', day, shelf))
  const seen = new Set()
  for (let day = 0; day < 200; day++) {
    assert.deepEqual(on(day).slice(0, 3), NAMES, 'every day'); assert.equal(on(day).length, 5, 'and two kinds in the four places left')
    assert.deepEqual(on(day).slice(3), on(day, charms, 4), 'the same ones a list without staples has for so much room'); for (const n of on(day)) seen.add(n)
  }
  assert.equal(seen.size, LIST + 3, 'each of the others has its day')
  assert.deepEqual(on(1, all, 6), NAMES, 'no room for others'); assert.equal(on(1, all.slice(-5)).length, 5, 'a list there is room for is all made')
  const lies = ['charm-90', 'charm-91'], known = [...charms, ...Array.from({length: 9}, (_, i) => ware('charm-9' + i, {wood: 1}, 1)), ...staples]
  const next = (there, can = () => true, l = known) => nextWare(l, there, 'a', 1, can, SHELF)?.name
  assert.equal(next([]), 'draught', 'before the others, of what there is none of'); assert.equal(next(['draught']), 'dart')
  const other = next(NAMES); assert.ok(other.startsWith('charm-'), 'then one of the others, there being none of it')
  // Leftovers fill all that is left, or in a room from before there were staples the whole of it.
  const four = [...lies, 'charm-92', 'charm-93'], ten = Array(SHELF).fill('charm-90')
  for (const there of [four, ten, [...ten, ...ten]]) {
    let now = [...there]; for (let name; (name = next(now));) { assert.ok(NAMES.includes(name), 'no room for another ' + name); now.push(name) }
    assert.deepEqual(now.slice(there.length).sort(), ['dart', 'dart', 'draught', 'draught', 'draught', 'halo'])
  }
  assert.equal(next(['draught', 'draught', 'draught', 'dart', 'dart', 'halo', ...four.slice(1)]).startsWith('charm-'), true, 'one sold, and there is room for another')
  assert.ok(next([], r => !r.staple).startsWith('charm-'), 'the others don’t wait for one there is nothing for')
}

// ---- In a town ----
const at = w => {
  const {db, host} = w, {stockOf, piecesOf} = w.holdings, known = new Set([...charms, ...staples].map(r => r.name))
  const hall = () => w.works(T, 'hall')[0]?.key
  const o = {shelf: () => piecesOf(host, stockOf(KEY)).filter(i => i.slot === hall() && known.has(i.def)), of: def => o.shelf().filter(i => i.def === def),
    tails: () => o.shelf().filter(i => !NAMES.includes(i.def)), crafts: () => [...db.craft.iter()].filter(c => c.work === hall()),
    keeper: () => w.people(T, 'shopkeeper').find(f => db.station.key.find(f.key)?.kind === 'counter'),
    sell: def => { const all = o.of(def); assert.ok(all.length, def); for (const i of all) db.item.id.delete(i.id) },
    stall: () => w.api.inside.people.counter(host, o.keeper().key).stand}
  return o
}
const {lines, deal} = tradeOf(), defs = Object.fromEntries([...charms, ...staples].map(r => [r.name, {price: 20}]))
const shown = o => Object.fromEntries(lines(defs, o.stall(), {goods: [], gold: 1000, room: true}).map(l => [l.what, l.why || l.have]))
const w = stage.open(ROOM), o = at(w)
const look = () => { w.books(); assert.ok(o.crafts().length <= 1, 'one at a time'); assert.ok(o.tails().length <= 4, 'the others keep to what the staples leave'); for (const r of staples) assert.ok(o.of(r.name).length <= r.target) }
const full = () => o.of('draught').length === 3 && o.of('dart').length === 2 && o.tails().length === 4
w.until('its shelf is full but for what there are no gems for', 90 * 60, full, look)
w.until('a shopkeeper', 20 * 60, () => !!o.keeper(), look)
{
  const list = shown(o); assert.deepEqual([list.draught, list.dart, list.halo], [3, 2, 'waits for gems'])
  assert.deepEqual(Object.keys(list).filter(n => n.startsWith('charm-')).sort(), [...new Set(o.tails().map(i => i.def))].sort(), 'none of the others it has none of')
}
// Day after day the staples are made again and what is left of the others stays.
for (let i = 0; i < 4; i++) {
  const lies = o.tails().map(p => p.id).sort().join(); w.clock += DAY
  o.sell(i % 2 ? 'dart' : 'draught'); w.until('made again on day ' + i, 40 * 60, full, look); assert.equal(o.tails().map(p => p.id).sort().join(), lies, 'nothing of yesterday’s is taken away')
}
// Sold out: it says so, then that it is being made, then there it is.
{
  const said = new Set(); o.sell('dart'); assert.equal(shown(o).dart, 'none')
  w.until('another', 40 * 60, () => o.of('dart').length > 0, () => { look(); if (o.keeper() && !o.of('dart').length) { const why = shown(o).dart, busy = o.crafts().some(c => c.recipe === 'dart' && c.paid); assert.equal(why, busy ? 'being made' : 'none'); said.add(why) } })
  assert.deepEqual([...said].sort(), ['being made', 'none']); assert.equal(shown(o).dart, 1)
}
// None of the wood to spare: that is what it waits for, with whatever else it takes that isn't there.
{
  const {db} = w, poor = () => { const row = db.town.key.find(KEY), need = [...db.townNeed.iter()].find(r => r.town === KEY && r.resource === 'wood'); db.town.key.update({...row, wood: Math.min(row.wood, Math.max(need.keep, need.need - row.warWood) + 3)}) }
  w.until('nothing on the bench', 20 * 60, () => !o.crafts().length, look)
  w.lose(() => { o.sell('draught'); poor() }); const list = shown(o); assert.deepEqual([list.draught, list.halo], ['waits for wood', 'waits for wood and gems'])
  assert.equal(deal(defs, o.stall(), {goods: [], gold: 1000, room: true}, 'draught', 'buy', 20), 'waits for wood', 'and so does whoever asks for it all the same')
}

// ---- A room from before there were any ----
{
  const v = old.open(ROOM), p = at(v); v.until('a shelf full of the others', 90 * 60, () => p.tails().length === SHELF, v.books); v.until('a shopkeeper', 20 * 60, () => !!p.keeper(), v.books)
  assert.ok(Object.keys(shown(p)).every(n => !NAMES.includes(n)))
  const lies = p.tails().map(i => i.id).sort().join(), n = stage.open(ROOM, {from: v}), q = at(n)
  assert.equal(q.tails().map(i => i.id).sort().join(), lies, 'all kept'); assert.deepEqual([shown(q).draught, shown(q).halo], ['none', 'waits for gems'], 'and the new ones are listed')
  n.until('the staples too', 60 * 60, () => q.of('draught').length === 3 && q.of('dart').length === 2, n.books); assert.equal(q.tails().map(i => i.id).sort().join(), lies, 'beside what lay there')
}
console.log('PASS towns-staples: three always have their place among ' + (LIST + 3) + ' kinds, day after day; one sold out says so, that it is being made or what it waits for; a saved room keeps what it had')
