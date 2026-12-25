// What a town makes and keeps by (goods.ts), what it makes next (making.ts), and how somebody goes from one job
// to another (steps.ts), with no town.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/goods.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'goods-'))
const program = ts.createProgram(['goods', 'steps', 'making'].map(f => path.join(__dirname, f + '.ts')),
  {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out})
assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
program.emit()
const {pieces, floorOf, targetOf, spareOf, maySell, shortOf, setFrom, wantedFor, noRecipe} = require(out + '/goods.js')
const {advanced, sources, may, spares, noSteps} = require(out + '/steps.js')
const {lacksOf, takes, stuffShort} = require(out + '/making.js'), {stock} = require(out + '/ledger.js')
fs.rmSync(out, {recursive: true, force: true})

// ---- Floor and target ----
assert.deepEqual(pieces({left: 'knife', right: 'knife', body: 'coat'}), {knife: 2, coat: 1})
assert.deepEqual([0, 1, 2, 3, 4].map(targetOf), [0, 2, 3, 5, 6]) // one place: 1 and 2, two: 2 and 3, three: 3 and 5
const sword = {hand: 'sword', body: 'coat'}, katana = {hand: 'katana', body: 'coat'}, bow = {hand: 'bow', body: 'coat'}, knives = {left: 'knife', right: 'knife'}
// Three jobs at the same three places want three coats, and not nine: only one of them is learnt at each.
assert.deepEqual(floorOf([{points: 3, sets: [sword, katana, bow, knives]}]), {sword: 3, katana: 3, bow: 3, coat: 3, knife: 6})
// Two buildings are places of their own.
assert.deepEqual(floorOf([{points: 1, sets: [sword]}, {points: 1, sets: [bow]}, {points: 0, sets: [knives]}]), {sword: 1, bow: 1, coat: 2, knife: 0})

// ---- What a shop may sell: a smithy with one place ----
const one = held => ({held, aside: 0, floor: 1})
assert.deepEqual([0, 1, 2, 3].map(n => spareOf(one(n))), [0, 0, 1, 2])
// Two in stock: one sale and one who takes the job, whichever comes first.
let shelf = one(2)
assert.ok(maySell(shelf)); shelf = {...shelf, held: 1}; assert.ok(!maySell(shelf)); assert.ok(setFrom([{hand: 'plate'}], () => shelf.held))
shelf = {held: 1, aside: 1, floor: 1}
assert.ok(maySell(shelf)); assert.ok(!maySell({...shelf, held: 0}))
// One in stock: it is for the job, and never for sale. Nor are two at once when only one is spare.
assert.ok(!maySell(one(1)) && setFrom([{hand: 'plate'}], () => 1))
assert.ok(!maySell(one(2), 2) && maySell(one(3), 2) && !maySell(one(9), 0) && !maySell(one(9), .5) && !maySell(one(9), -1))
assert.deepEqual([shortOf(one(0), 0), shortOf(one(0), 1), shortOf(one(1), 1), shortOf(one(3), 0), shortOf({held: 0, floor: 0}, 0)], [2, 1, 0, 0, 0])

// ---- What somebody is fitted out with ----
const has = c => item => c[item] ?? 0
assert.equal(setFrom([sword, katana], has({sword: 1, katana: 1, coat: 1})), sword)
assert.equal(setFrom([sword, katana], has({katana: 1, coat: 1})), katana)
assert.equal(setFrom([sword, katana], has({sword: 1, katana: 1})), undefined) // whole, or not at all
assert.equal(setFrom([knives], has({knife: 1})), undefined)
assert.deepEqual(setFrom([sword], has({}), []), {})
assert.deepEqual(setFrom([sword], has({coat: 1}), []), {body: 'coat'})
assert.equal(setFrom([sword], has({coat: 1}), ['hand']), undefined)
assert.deepEqual(setFrom([sword], has({sword: 1}), ['hand']), {hand: 'sword'})
// What they have on needs no second one, and isn't given again. Anything else in its place doesn't count.
assert.deepEqual(setFrom([sword], has({sword: 1}), undefined, {body: 'coat', feet: 'boots'}), {hand: 'sword'})
assert.equal(setFrom([sword], has({coat: 1}), undefined, {body: 'coat'}), undefined)
assert.equal(setFrom([sword], has({sword: 1}), undefined, {body: 'rags'}), undefined)
assert.deepEqual(setFrom([sword, katana], has({katana: 1}), undefined, {body: 'coat'}), {hand: 'katana'})
assert.deepEqual(setFrom([sword], has({}), ['hand'], {hand: 'sword'}), {})
assert.deepEqual(setFrom([knives], has({knife: 1}), []), {left: 'knife'})

// ---- Recipes ----
const cloth = {name: 'cloth', from: {fiber: 10}, to: {cloth: 5}, seconds: 20, station: ['loom'], keep: 10}, coat = {name: 'coat', from: {cloth: 4}, items: {coat: 1}, seconds: 8, station: ['bench']}
const all = what => what !== 'gems'
assert.equal(noRecipe(cloth, all), undefined); assert.equal(noRecipe(coat, all), undefined)
for (const [change, why] of [[{from: {}}, /nothing/], [{to: undefined}, /either/], [{items: {coat: 1}}, /either/], [{from: {cloth: 1}}, /itself/], [{from: {gems: 1}}, /gems, which no town/],
  [{seconds: 0}, /seconds/], [{station: []}, /place/], [{name: 'A b'}, /name/], [{keep: -1}, /keeps/]]) assert.match(noRecipe({...cloth, ...change}, all), why)
assert.match(noRecipe({...coat, keep: 1}, all), /keeps/)
assert.match(noRecipe({...coat, items: {coat: 0}}, all), /1\.\.20/)
const wanted = wantedFor([coat.from, {gold: 30, cloth: 1}], [cloth, coat])
assert.deepEqual([wanted.cloth, wanted.gold, wanted.fiber], [15, 30, 0])

// ---- Who may take which job ----
const units = [
  {creature: 'folk', role: 'folk', at: 'hall'}, {creature: 'worker', role: 'worker', at: 'hall', kit: [{hand: 'axe', body: 'coat'}], least: []},
  {creature: 'keeper', role: 'shopkeeper', at: 'hall', from: ['worker']}, {creature: 'militia', role: 'militia', at: 'yard'}, {creature: 'guard', role: 'guard', at: 'post', from: ['militia'], cooldown: 60},
  {creature: 'fighter', role: 'soldier', at: 'barracks', kit: [sword]}, {creature: 'knight', role: 'soldier', at: 'smith', from: ['fighter'], cooldown: 300},
  {creature: 'veteran', role: 'soldier', at: 'school', from: ['fighter', 'knight'], cooldown: 300}, {creature: 'marshal', role: 'soldier', at: 'smith', from: ['veteran']},
  {creature: 'head', role: 'soldier', at: 'barracks', from: ['fighter'], master: 'fighter'}]
const unit = c => units.find(u => u.creature === c), can = (who, job, been = []) => may({creature: who, been}, unit(job), unit(job).at, 'folk')
assert.equal(noSteps(units), undefined)
assert.deepEqual(sources(unit('worker'), 'folk'), ['folk']); assert.ok(!advanced(unit('worker'), 'folk') && advanced(unit('guard'), 'folk'))
assert.ok(can('folk', 'worker') && can('worker', 'keeper') && !can('folk', 'keeper') && can('militia', 'guard') && !can('folk', 'guard') && can('fighter', 'knight') && !can('folk', 'knight'))
// Once at each kind of building: a second smithy is the same kind.
assert.ok(can('veteran', 'marshal', ['school']) && !can('veteran', 'marshal', ['smith', 'school']) && !can('knight', 'veteran', ['smith', 'school']) && can('knight', 'veteran', ['smith']))
for (const [change, why] of [[{from: ['nobody']}, /other units/], [{from: ['knight']}, /other units/], [{from: ['folk', 'fighter']}, /either/], [{from: ['marshal']}, /itself/], [{master: 'fighter'}, /same building/],
  [{kit: []}, /1\.\.8/], [{least: []}, /slots/], [{cooldown: 0}, /cooldown/]]) assert.match(noSteps(units.map(u => u.creature === 'knight' ? {...u, ...change} : u)), why)
assert.match(noSteps(units.map(u => u.creature === 'worker' ? {...u, cooldown: 5} : u)), /cooldown/)
{ // Nobody gets off for good; the master of those who ride stays up.
  const riders = [...units, {creature: 'rider', role: 'rider', at: 'stable'}, {creature: 'chief', role: 'rider', at: 'stable', from: ['rider'], master: 'rider'}]
  assert.equal(noSteps(riders), undefined); assert.match(noSteps([...riders, {creature: 'walker', role: 'soldier', at: 'stable', from: ['rider']}]), /nobody gets off/)
}

// ---- Nobody goes further at the town's expense ----
const muster = {same: 5, workers: 5, hands: 4, holding: 3}
assert.ok(spares('worker', 'shopkeeper', muster) && !spares('worker', 'shopkeeper', {...muster, workers: 4}))
assert.ok(spares('soldier', 'soldier', muster) && !spares('soldier', 'soldier', {...muster, same: 1}))
// The last of a trade may be its master, which is the same work, but nothing else changes for them.
assert.ok(spares('pilot', 'pilot', {...muster, same: 1}, true) && !spares('worker', 'shopkeeper', {...muster, workers: 4}, true))
assert.ok(spares('militia', 'guard', {...muster, same: 2, holding: 1}) && !spares('militia', 'guard', {...muster, same: 1}))

// ---- What it makes next ----
{
  const on = (item, floor, held, aside = 0) => ({item, floor, held, aside}), first = item => ['axe', 'coat', 'sword'].indexOf(item), lacks = (shelves, making = {}) => lacksOf(shelves, making, first).map(l => [l.item, l.n, l.low])
  // Up to one and a half times what the places need, and not one more; what somebody can't do without comes first.
  assert.deepEqual(lacks([on('sword', 2, 2), on('coat', 2, 1), on('axe', 2, 3)]), [['coat', 2, true], ['sword', 1, false]])
  // What is put by for somebody who is to learn there does for what their place needs.
  assert.deepEqual(lacks([on('coat', 2, 1, 1)]).map(l => l[2]), [false])
  // What is being made counts, so that two workers don't both make the last one. Nothing is made for a building that keeps none.
  assert.deepEqual(lacks([on('coat', 2, 1)], {coat: 1}), [['coat', 1, false]])
  assert.deepEqual(lacks([on('coat', 2, 1), on('axe', 0, 0)], {coat: 2}), [])
  // Too few of two things alike: the one that comes first in the game. Each building's shelf by itself, whatever is on another's.
  assert.deepEqual(lacks([on('coat', 2, 0), on('axe', 2, 0)]).map(l => l[0]), ['axe', 'coat'])
  assert.deepEqual(lacks([on('coat', 2, 3), on('coat', 2, 0)]), [['coat', 3, true]])
  // Of those three, two are for whoever came now, and one less for each being made.
  assert.deepEqual([0, 1, 2].map(n => lacksOf([on('coat', 2, 3), on('coat', 2, 0)], {coat: n}, first).map(l => [l.n, l.low, l.now])), [[[3, true, 2]], [[2, true, 1]], [[1, false, 0]]])
  // What nobody could come for yet, a master's sword with nobody in that trade, waits for all that somebody could, however little there is of it.
  const come = has => lacksOf([on('sword', 1, 0), on('coat', 4, 3)], {}, first, item => item !== 'sword' || has).map(l => [l.item, l.n, l.low])
  assert.deepEqual([come(false), come(true)], [[['coat', 3, true], ['sword', 2, false]], [['sword', 2, true], ['coat', 3, true]]])

  const recipes = [{name: 'coat', from: {cloth: 5}, items: {coat: 1}, seconds: 9, station: ['bench']}, {name: 'sword', from: {metal: 60}, items: {sword: 1}, seconds: 9, station: ['bench']},
    {name: 'cloth', from: {fiber: 10}, to: {cloth: 5}, seconds: 9, station: ['loom'], keep: 10}], one = (item, n) => ({item, n, low: true, full: 0})
  const want = (lacks, has = {}, ahead = 40) => Object.fromEntries(Object.entries(takes(lacks, recipes, stock(has), ahead)).filter(([, n]) => n))
  // With no cloth at all it wants fiber: for the coat, and for the ten it keeps by.
  assert.deepEqual(want([one('coat', 1)]), {cloth: 15, fiber: 30})
  assert.deepEqual(want([one('coat', 1)], {cloth: 15}), {cloth: 15})
  // Forty coats are not all fetched for at once, but one piece that takes more than that is.
  assert.deepEqual(want([one('coat', 40)]), {cloth: 50, fiber: 100})
  assert.deepEqual(want([one('sword', 3)], {cloth: 10}), {cloth: 10, metal: 60})
  assert(stuffShort(recipes[2], stock({cloth: 15}), stock({cloth: 10})) && !stuffShort(recipes[2], stock({cloth: 15}), stock({cloth: 15})) && !stuffShort(recipes[0], stock({cloth: 15}), stock()))
}

console.log('PASS goods and steps: floors, sales either way round, sets whole or short, ' + units.length + ' kinds of job in order')
