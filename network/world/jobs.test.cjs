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
const program = ts.createProgram(['ledger', 'jobs', 'steps'].map(f => path.join(__dirname, f + '.ts')),
  {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out})
assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
program.emit()
const {RESOURCES, stock, plus, less, covers, pay, most, least, parts, total, sum, draw, noPrice} = require(out + '/ledger.js')
const {ROLES, inArms, isRole, noJob, offeredAt, openings, placesAt, posting, nearest, raises, employs, bedsKept, musters, unpaid, waitingFor} = require(out + '/jobs.js')
const {attainable} = require(out + '/steps.js')

// ---- What it owns ----
assert.deepEqual(RESOURCES, ['gold', 'wood', 'stone', 'ore', 'metal', 'gems', 'food', 'fiber', 'cloth'])
assert.deepEqual(stock({ore: 2}), {gold: 0, wood: 0, stone: 0, ore: 2, metal: 0, gems: 0, food: 0, fiber: 0, cloth: 0})
assert.deepEqual(parts({food: 3, gold: 1, wood: 0}), [['gold', 1], ['food', 3]])
assert.equal(total(plus({gold: 2, ore: 1}, {gold: 3}, 2)), 9)
assert.deepEqual(less({gold: 5, wood: 1}, {gold: 2, wood: 4}), stock({gold: 3}))
assert.deepEqual(most({gold: 1}, {gold: 4, food: 2}), stock({gold: 4, food: 2})); assert.deepEqual(least({gold: 1, ore: 9}, {gold: 4}), stock({gold: 1}))
assert.ok(covers({}, {}) && covers({gold: 5}, {gold: 5}) && !covers({gold: 5}, {gold: 5, metal: 1}) && !covers({gold: 5}, {gold: 5}, {gold: 1}))
// What is to be left counts for every resource, the ones the price has none of too.
assert.ok(!covers({gold: 10, food: 0}, {gold: 1}, {food: 5}) && !covers({gold: 10, food: 4}, {gold: 1}, {food: 5}) && covers({gold: 10, food: 5}, {gold: 1}, {food: 5}))
for (const r of RESOURCES) assert.ok(!covers({}, {}, {[r]: 1}) && covers({[r]: 1}, {}, {[r]: 1}) && !covers({[r]: 1}, {[r]: 1}, {[r]: 1}), r)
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
// Out of several places: the first of them first, whole or not at all, and nothing lost or made on the way.
assert.deepEqual(sum([]), stock()); assert.deepEqual(sum([{gold: 2}, {gold: 3, ore: 1}]), stock({gold: 5, ore: 1}))
assert.deepEqual(draw([{gold: 2, wood: 7}, {gold: 5}, {gold: 9}], {gold: 6, wood: 7}), [stock(), stock({gold: 1}), stock({gold: 9})])
assert.equal(draw([{gold: 2}, {wood: 5}], {gold: 3}), undefined); assert.equal(draw([], {gold: 1}), undefined); assert.deepEqual(draw([], {}), [])
let places = [0, 1, 2, 3].map(() => stock(Object.fromEntries(RESOURCES.map(r => [r, 150])))), drawn = 0, short = 0
for (let i = 0; i < 1000; i++) {
  const price = Object.fromEntries(RESOURCES.filter(() => roll(3)).map(r => [r, roll(12)])), was = JSON.stringify(places), left = draw(places, price)
  assert.equal(JSON.stringify(places), was, 'the places it is given stay as they are')
  assert.equal(!!left, covers(sum(places), price))
  if (!left) { short++; continue }
  assert.equal(left.length, places.length); assert.deepEqual(plus(sum(left), price), sum(places))
  for (const r of RESOURCES) assert.ok(left.every((p, j) => p[r] >= 0 && p[r] <= places[j][r]) && left.every((p, j) => p[r] === places[j][r] || left.slice(0, j).every(o => !o[r])), r)
  places = left; drawn++
}
assert.ok(drawn > 50 && short > 50)
assert.equal(noPrice({gold: 1, food: 0}), undefined)
for (const bad of [undefined, 3, [], {silver: 1}, {gold: 1.5}, {wood: -1}, {ore: 100001}]) assert.ok(noPrice(bad), JSON.stringify(bad))

// ---- Who does what ----
assert.ok(isRole('guard') && !isRole('toString') && !isRole('king'))
assert.deepEqual(Object.keys(ROLES).filter(inArms), ['guard', 'militia', 'soldier', 'rider', 'pilot', 'escort', 'healer'])
assert.deepEqual(Object.keys(ROLES).filter(r => ROLES[r].fights && ROLES[r].raids), ['soldier', 'rider', 'pilot', 'escort'], 'guards and militia stay at home')
assert.deepEqual(Object.keys(ROLES).filter(r => ROLES[r].fights && !ROLES[r].raids), ['guard', 'militia'], 'and hold it')
// Gold for all three; metal for guards and soldiers, whichever they are; clubs for militia, and never metal.
for (const role of ['guard', 'soldier']) {
  assert.equal(noJob({role, cost: {gold: 1, metal: 1}}), undefined)
  assert.match(noJob({role, cost: {gold: 5, wood: 5}}), /some metal/); assert.match(noJob({role, cost: {metal: 1}}), /some gold/)
}
assert.equal(noJob({role: 'militia', cost: {gold: 1, wood: 1}}), undefined); assert.match(noJob({role: 'militia', cost: {wood: 1}}), /some gold/)
assert.match(noJob({role: 'militia', cost: {gold: 1}}), /some wood/); assert.match(noJob({role: 'militia', cost: {gold: 1, wood: 1, metal: 1}}), /no metal/)
assert.equal(noJob({role: 'worker', cost: {}}), undefined)
const jobs = [
  {creature: 'folk', role: 'folk', at: 'home', cost: {food: 10}, seconds: 5},
  {creature: 'worker', role: 'worker', at: 'hall', cost: {}, seconds: 2},
  {creature: 'club', role: 'militia', at: 'muster', cost: {gold: 2, wood: 10}, seconds: 4, places: 2},
  {creature: 'guard', role: 'guard', at: 'watch', cost: {gold: 5, metal: 2}, seconds: 4, places: 1},
  {creature: 'sword', role: 'soldier', at: 'barracks', needs: ['smeltery'], cost: {gold: 5, metal: 4}, seconds: 8, share: 2},
  {creature: 'bow', role: 'soldier', at: 'barracks', cost: {gold: 5, wood: 5, metal: 1}, seconds: 8}]
for (const j of jobs) assert.equal(noJob(j), undefined, j.creature)
const town = ({has = {}, count = {}, town = {}, war = {}, hands = 2, workers = 6} = {}) => ({jobs, stands: b => has[b] ?? 0, met: b => !!has[b],
  count: c => count[c] ?? 0, workers, hands, purse: {town, war}})
const names = (t, at) => openings(town(t), at).map(j => j.creature)
const all = {hall: 1, home: 1, muster: 1, watch: 1, barracks: 1, smeltery: 1}, rich = {gold: 100, wood: 100, metal: 100}
assert.deepEqual(names({has: all, war: rich}, 'home'), [], 'nobody takes up having no job')
assert.deepEqual(names({has: all, war: rich}, 'muster'), [], 'the first hands come before anybody in arms')
assert.deepEqual(names({has: all, war: rich}, 'hall'), ['worker'])
assert.deepEqual(names({has: {...all, hall: 0}, war: rich}, 'hall'), [], 'and nobody offers a job in ruins')
// Gold and wood pay for a club long before there is any metal. Guards and soldiers wait for it.
const woods = {has: {...all, smeltery: 0}, count: {worker: 2}, war: {gold: 20, wood: 20}}
assert.deepEqual(names(woods, 'muster'), ['club']); assert.deepEqual(names(woods, 'barracks'), []); assert.deepEqual(names(woods, 'watch'), [])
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

// At an outpost: in the order its places are listed, each up to its number, once the town has its hands, and paid for.
{
  const out = {hired: {creature: 'worker', role: 'worker', at: 'hall', cost: {gold: 5}, seconds: 4}, club: {creature: 'club', role: 'militia', at: 'muster', cost: {wood: 10}, seconds: 4, needs: ['muster']}}
  const go = (there, {hands = 2, town = {gold: 5}, war = {wood: 10}, met = () => true} = {}) => posting({jobs: Object.values(out), stands: () => 1, met, workers: 6, hands: 2,
    count: c => c === 'worker' ? hands : 0, purse: {town, war}}, {worker: 2, club: 1}, c => there[c] ?? 0)?.creature
  assert.deepEqual([go({}), go({worker: 1}), go({worker: 2}), go({worker: 2, club: 1})], ['worker', 'worker', 'club', undefined])
  assert.equal(go({}, {hands: 1}), undefined, 'not before the town has its hands')
  assert.equal(go({}, {town: {}}), 'club', 'who can be paid'); assert.equal(go({worker: 2}, {war: {}}), undefined)
  assert.equal(go({worker: 2}, {met: () => false}), undefined, 'nor without what the job needs')
}

// Which of those it still has nobody for, up to the last who deals there: they come after the ones listed before them. None where nobody does.
{
  const jobs = ['worker', 'militia', 'fence', 'custodian', 'guard', 'soldier'].map(role => ({creature: role, role, at: 'hall', cost: {gold: 5}, seconds: 4}))
  const short = (places, there = {}, takes = () => true) => waitingFor(jobs, places, c => there[c] ?? 0, takes)
  assert.deepEqual([short({fence: 1, custodian: 1}), short({fence: 1, custodian: 1}, {fence: 1}), short({fence: 1, custodian: 1}, {fence: 1, custodian: 1})], [2, 1, 0])
  assert.deepEqual([short({worker: 2, militia: 1, fence: 1, custodian: 1, guard: 3}), short({worker: 2, militia: 1, fence: 1, custodian: 1}, {worker: 2, custodian: 1})], [5, 2], 'and whoever comes before them')
  assert.deepEqual([short({worker: 2, militia: 1}), short({worker: 2, fence: 1}, {fence: 1})], [0, 0], 'nobody there deals, or they have come already')
  assert.deepEqual([short({fence: 1}, {fence: 3}), short({smith: 2, fence: 1}), short({worker: 2, fence: 1, custodian: 1}, {}, j => j.role !== 'worker')], [0, 1, 2], 'nor for a job the town has not, or nobody without one can take')
}

// Who is put off for now: nobody is taken on for that, nothing is put by for it, and those who hold a place don't wait their turn behind it; the rest do as ever.
{
  const job = (role, more = {}) => ({creature: role, role, at: 'hall', cost: {gold: 5}, seconds: 4, ...more}), all = [job('worker'), job('soldier'), job('healer', {needs: []}), job('militia', {places: 4}), job('guard', {places: 2})]
  const hiring = (counts, later, war = {gold: 50}) => ({jobs: all, stands: () => 1, met: () => true, hands: 2, workers: 4, count: c => counts[c] ?? 0, purse: {town: {gold: 50}, war}, later})
  const go = (...a) => openings(hiring(...a), 'hall').map(j => j.creature), off = c => c === 'soldier'
  assert.ok(go({worker: 4, healer: 1, militia: 1, guard: 1}).includes('soldier')); assert.ok(!go({worker: 4, healer: 1, militia: 1, guard: 1}, off).includes('soldier'))
  assert.deepEqual(go({worker: 4, healer: 3, militia: 1, guard: 1}).filter(c => c !== 'soldier'), [], 'behind a soldier the others wait')
  assert.deepEqual(go({worker: 4, healer: 3, militia: 1, guard: 1}, off), ['militia', 'guard'], 'but not behind one who is put off')
  assert.deepEqual(go({worker: 1, healer: 3, militia: 1, guard: 1}, off)[0], 'worker', 'its hands come first'); assert.deepEqual(go({worker: 4, healer: 1, militia: 1, guard: 1}, () => false), go({worker: 4, healer: 1, militia: 1, guard: 1}))
  assert.deepEqual([unpaid(hiring({worker: 4}, undefined, {})).map(j => j.creature).includes('soldier'), unpaid(hiring({worker: 4}, off, {})).map(j => j.creature).includes('soldier')], [true, false])
}

// Another building that offers some of a job as well, as many from each of those; and nobody while what they would ride is still to be made.
{
  const guard = {creature: 'guard', role: 'guard', at: 'watch', cost: {gold: 5, metal: 2}, seconds: 4, places: 2, also: {hall: 1}}
  const go = (at, {has = {watch: 1, hall: 1}, total = 0, here = 0, lacks} = {}) => openings({jobs: [jobs[1], guard], stands: b => has[b] ?? 0, met: () => true, hands: 2, workers: 2,
    count: c => c === 'worker' ? 2 : total, here: () => here, ...lacks && {lacks}, purse: {town: rich, war: rich}}, at).map(j => j.creature)
  assert.deepEqual([placesAt(guard, 'watch'), placesAt(guard, 'hall'), placesAt(guard, 'barracks'), offeredAt(guard)], [2, 1, 0, ['watch', 'hall']])
  assert.deepEqual([go('watch'), go('hall'), go('barracks')], [['guard'], ['guard'], []])
  assert.deepEqual(go('hall', {has: {hall: 1}}), ['guard'], 'without the building it is trained at')
  assert.deepEqual([go('hall', {total: 1, here: 1}), go('watch', {total: 1, here: 0})], [[], ['guard']], 'one at the hall, and the others elsewhere')
  assert.deepEqual([go('watch', {total: 3, here: 1}), go('watch', {has: {watch: 2, hall: 1}, total: 3, here: 1})], [[], ['guard']])
  assert.deepEqual([go('hall', {lacks: () => ({gold: 30})}), go('hall', {lacks: () => undefined})], [[], ['guard']], 'nor before what it takes stands ready')
}

// Whoever lacks something a club doesn't cost holds nobody with a club back: they come up to their places, no further.
{
  const club = {creature: 'club', role: 'militia', at: 'muster', cost: {wood: 10}, seconds: 4, places: 4}
  const metal = (role, at, cost) => ({creature: role, role, at, cost, seconds: 8})
  const open = (jobs, clubs, war, at = 'muster', more = {}) => openings({jobs, stands: () => 1, met: () => true, hands: 2, workers: 6,
    count: c => ({worker: 2, club: clubs, ...more})[c] ?? 0, purse: {town: {}, war}}, at).map(j => j.creature)
  const worker = jobs[1], town = [worker, club, metal('soldier', 'barracks', {metal: 5})]
  assert.deepEqual(open(town, 1, {wood: 20, metal: 0}), ['club'], 'a soldier nobody has metal for')
  // As a game pack has it, gold in every price: with a guard, a soldier and both, and with less gold than either costs.
  const paid = {...club, cost: {gold: 2, wood: 10}}
  const guard = metal('guard', 'watch', {gold: 10, metal: 2}), soldier = metal('soldier', 'barracks', {gold: 10, metal: 5})
  for (const others of [[guard], [soldier], [guard, soldier]]) for (const gold of [2, 9, 50]) for (const metal of [0, 1]) for (const n of [0, 1, 2, 3]) {
    const all = [worker, paid, ...others], war = {gold, wood: 10, metal}
    assert.deepEqual(open(all, n, war), ['club'], `${n} clubs beside ${others.map(j => j.role)}, ${gold} gold and ${metal} metal`)
    assert.deepEqual([...open(all, n, war, 'watch'), ...open(all, n, war, 'barracks')], [], 'no guard and no soldier without metal')
  }
  const all = [worker, paid, guard, soldier]
  assert.deepEqual(open(all, 4, {gold: 50, wood: 50}), [], 'as many as there are places')
  assert.deepEqual(open(all, 1, {gold: 1, wood: 50}), [], 'and paid for')
  // What they both cost is still saved up for whoever the town has fewest of, and so is all of it once there is metal.
  assert.deepEqual(open(all, 1, {gold: 9, wood: 50, metal: 9}), [], 'gold put by for a guard')
  assert.deepEqual(open(all, 1, {gold: 50, wood: 50, metal: 9}), []); assert.deepEqual(open(all, 1, {gold: 50, wood: 50, metal: 9}, 'watch'), ['guard'])
  assert.deepEqual(open(all, 1, {gold: 9, wood: 50, metal: 9}, 'muster', {guard: 1, soldier: 1}), ['club'], 'and evenly again after that')
  // A healer needs gems and there are none, so the soldiers are at their share and wait for one. Clubs and guards wait for
  // neither: they come up to their places. With gems, all is saved up for the healer again.
  {
    const healer = metal('healer', 'chapel', {gold: 14, gems: 1}), posted = {...guard, places: 3}, all = [worker, paid, posted, soldier, healer]
    const war = {gold: 50, wood: 50, metal: 9}, count = {guard: 2, soldier: 1}
    assert.deepEqual(open(all, 2, war, 'barracks', count), [], 'no soldier ahead of the healer')
    assert.deepEqual([open(all, 2, war, 'muster', count), open(all, 2, war, 'watch', count)], [['club'], ['guard']], 'clubs and guards go on')
    assert.deepEqual([open(all, 4, war, 'muster', count), open(all, 2, war, 'watch', {...count, guard: 3})], [[], []], 'up to their places')
    assert.deepEqual([open(all, 2, {...war, gems: 1}, 'muster', count), open(all, 2, {...war, gems: 1}, 'chapel', count)], [[], ['healer']], 'the healer first')
    assert.deepEqual(open(all, 2, war, 'muster', {guard: 2}), [], 'and a soldier the town can have first')
  }
  // With no number of places there is only their share to stop them, and it does. Workers don't wait for them then.
  const {places, ...any} = paid
  assert.deepEqual(open([worker, any, soldier], 0, {gold: 50, wood: 50}), ['club']); assert.deepEqual(open([worker, any, soldier], 1, {gold: 50, wood: 50}), [])
  assert.deepEqual(open([worker, any, soldier], 1, {gold: 50, wood: 50}, 'hall'), ['worker'])
}

const folk = [{key: 'b', x: 3, z: 4}, {key: 'a', x: -3, z: 4}, {key: 'c', x: 40, z: 0}]
assert.equal(nearest(folk, {x: 0, z: 0}, 5).key, 'a'); assert.equal(nearest(folk, {x: 38, z: 0}, 5).key, 'c'); assert.equal(nearest(folk, {x: 0, z: 0}, 4), undefined)

const home = {start: 1, hands: 2, near: 60, idle: 1}, raised = t => raises(jobs[0], {beds: 4, jobs: Infinity, living: 1, idle: 0, workers: 1, food: {food: 10}, ...t}, home)
assert.ok(raised({})); assert.ok(!raised({food: {food: 9}})); assert.ok(!raised({living: 4}), 'no bed'); assert.ok(!raised({idle: 1}))
assert.ok(!raised({workers: 2, food: {food: 19}}) && raised({workers: 2, food: {food: 20}}), 'the next one\'s food is kept by')
assert.ok(raised({living: 0, workers: 0}), 'and brings an empty town back')
assert.ok(raised({jobs: 2}) && !raised({jobs: 1}) && !raised({jobs: 1, living: 3}) && !raised({living: 4, jobs: 9}), 'nor more than there are jobs, nor beds')

// How many a town has jobs for: by its buildings, up to the workers it keeps, and at its outposts.
{
  const of = (creature, role, at, more = {}) => ({creature, role, at, cost: {}, seconds: 1, ...more}), none = of('none', 'folk', 'hall')
  const hand = of('hand', 'worker', 'hall'), club = of('club', 'militia', 'yard', {places: 3, also: {hall: 2}}), guard = of('guard', 'guard', 'post', {places: 2, needs: ['yard']})
  const by = (jobs, stands, more = {}, have = []) => { const town = {offered: (_, b) => stands[b] ?? 0, met: b => !!stands[b], workers: 4, hands: 0, posts: 0, places: {}, ...more}; return employs(jobs, town, attainable(jobs, town, 'none'), have) }
  assert.equal(by([none], {hall: 1}), 0, 'nobody is needed to have no job')
  assert.equal(by([none, hand], {hall: 1}), 4); assert.equal(by([none, hand], {}), 0, 'nor where no building stands')
  assert.equal(by([none, hand, club], {hall: 1}), 4 + 2); assert.equal(by([none, hand, club], {hall: 1, yard: 2}), 4 + 2 + 6)
  assert.equal(by([none, hand, guard], {hall: 1, post: 1}), 4, 'what a job needs has to stand'); assert.equal(by([none, hand, guard], {hall: 1, post: 1, yard: 1}), 4 + 2)
  assert.equal(by([hand, of('mason', 'worker', 'hall', {places: 2})], {hall: 1}), 4, 'workers of whatever kind up to the most there are'); assert.equal(by([of('mason', 'worker', 'hall', {places: 2})], {hall: 1}), 2)
  // One more for the master of a trade, and none for that of those who ride.
  const rider = of('rider', 'rider', 'stable', {places: 2, mounts: true})
  assert.equal(by([club, of('club-master', 'militia', 'yard', {places: 1, master: 'club', from: ['club']})], {yard: 2}), 6 + 2); assert.equal(by([rider, of('rider-master', 'rider', 'stable', {places: 1, master: 'rider', from: ['rider']})], {stable: 1}), 2)
  // An outpost's are besides those, more workers too.
  const places = {hand: 2, guard: 1, club: 1}
  assert.equal(by([hand, club, guard], {hall: 1}, {posts: 2, places}), 4 + 2 + 2 * 3, 'a guard needs a yard there as well'); assert.equal(by([hand, club, guard], {hall: 1, yard: 1}, {posts: 1, places}), 4 + 2 + 3 + 4)
  // A job with no number of places has no end, once it is there to have.
  const any = of('sword', 'soldier', 'barracks'); assert.equal(by([hand, any], {hall: 1}), 4); assert.equal(by([hand, any], {hall: 1, barracks: 1}), Infinity)
  // Places nobody can ever come to are no work: the last militia member never goes to be a guard, so with one place for militia there are no guards.
  const pair = of('hand', 'worker', 'hall', {places: 2}), lone = places => of('club', 'militia', 'yard', {places}), up = (more = {}) => of('guard', 'guard', 'post', {places: 3, from: ['club'], ...more})
  const all = {hall: 1, yard: 1, post: 1, shop: 1}
  assert.equal(by([pair, lone(1), up()], all, {hands: 2}), 2 + 1, 'nor anybody for them'); assert.equal(by([pair, lone(2), up()], all, {hands: 2}), 2 + 2 + 3, 'with two, one goes and another follows, again and again')
  assert.equal(by([pair, lone(1), up()], {...all, yard: 2}, {hands: 2}), 2 + 2 + 3, 'also where they are at two buildings'); assert.equal(by([pair, lone(1), up()], {hall: 1, post: 1}, {hands: 2}), 2, 'and none with no militia at all')
  assert.equal(by([pair, lone(1), up(), of('knight', 'soldier', 'shop', {from: ['guard'], places: 4})], all, {hands: 2}), 3, 'nor whoever would come from a guard')
  assert.equal(by([pair, lone(2), up(), of('knight', 'soldier', 'shop', {from: ['guard'], places: 4})], all, {hands: 2}), 2 + 2 + 3 + 4)
  assert.equal(by([pair, lone(2), up(), of('captain', 'guard', 'post', {from: ['guard'], places: 4})], all, {hands: 2}), 2 + 2 + 3, 'nobody goes further twice at one kind of building')
  assert.equal(by([pair, lone(2), up(), of('captain', 'guard', 'post', {from: ['guard', 'club'], places: 4})], all, {hands: 2}), 2 + 2 + 3 + 4, 'but straight from the militia they can')
  assert.equal(by([pair, lone(1), of('club-master', 'militia', 'yard', {places: 1, master: 'club', from: ['club']})], all, {hands: 2}), 2 + 1 + 1, 'the last of a trade may be its master')
  assert.equal(by([pair, of('smith', 'militia', 'yard', {from: ['hand'], places: 2})], all, {hands: 2}), 2, 'workers a town cannot do without stay'); assert.equal(by([pair, of('smith', 'militia', 'yard', {from: ['hand'], places: 2})], all, {hands: 1}), 2 + 2)
  assert.equal(by([pair, lone(1)], all, {hands: 3}), 2, 'and with places for too few of those nobody does anything else')
  const keeper = of('keeper', 'shopkeeper', 'shop', {places: 1}); assert.equal(by([pair, keeper], all, {hands: 2}), 2, 'nobody keeps a shop with nobody in arms to run to'); assert.equal(by([keeper, pair, lone(1)], all, {hands: 2}), 2 + 1 + 1)
  // Who has such a job already has it besides those there are to fill: a guard of before, and still one for the militia.
  const has = (...of) => of.map(creature => ({creature, out: false})); assert.equal(by([none, pair, lone(1), up()], all, {hands: 2}, has('hand', 'hand', 'guard')), 3 + 1); assert.equal(by([none, pair, lone(2), up()], all, {hands: 2}, has('guard', 'club', 'none')), 2 + 2 + 3, 'and one there is a place for is one of those')
  assert.equal(by([none, pair, lone(1), up()], all, {hands: 2, posts: 1, places: {club: 1, guard: 1}}, [{creature: 'guard', out: true}]), 2 + 1 + 3 + 1 + 1)
  // Out there only those of that very outpost go further, and who is at one counts among those who have the job.
  assert.equal(by([pair, lone(1), up()], {hall: 1}, {hands: 2, posts: 1, places: {guard: 1}}), 2); assert.equal(by([pair, lone(1), up()], {hall: 1}, {hands: 2, posts: 1, places: {club: 1, guard: 1}}), 2 + 1)
  assert.equal(by([pair, lone(1), up()], {hall: 1}, {hands: 2, posts: 1, places: {club: 2, guard: 1}}), 2 + 3); assert.equal(by([pair, lone(1), up()], all, {hands: 2, posts: 1, places: {club: 1}}), 2 + 1 + 3 + 1)
}

// How many beds it keeps from its shopkeepers, what everybody else there may have need of, and from the others it takes on out of what is over.
{
  const of = (creature, role, at, more = {}) => ({creature, role, at, cost: {}, seconds: 1, ...more}), none = of('none', 'folk', 'hall')
  const hand = of('hand', 'worker', 'hall'), club = of('club', 'militia', 'yard', {places: 3, also: {hall: 2}}), sword = of('sword', 'soldier', 'yard'), shop = of('shop', 'shopkeeper', 'hall', {places: 1})
  const fence = of('fence', 'fence', 'hall', {places: 1}), sweep = of('sweep', 'custodian', 'hall', {places: 1}), all = [hand, club, sword, shop, fence, sweep]
  const by = (jobs, stands, more = {}, has = {}, from = 'shops') => {
    const town = {offered: (_, b) => stands[b] ?? 0, met: b => !!stands[b], workers: 4, hands: 0, posts: 0, places: {}, ...more}, own = [none, ...jobs]
    return bedsKept(from, own, town, attainable(own, town, 'none'), 5, c => has[c] ?? 0)
  }
  assert.equal(by([shop], {hall: 1}), 0, 'none for those without a job, nor for the shopkeepers themselves')
  assert.equal(by([hand, shop], {hall: 1}), 4, 'one for each worker it keeps'); assert.equal(by([of('mason', 'worker', 'hall', {places: 2}), shop], {hall: 1}), 2, 'and no more than there are places')
  assert.equal(by([hand, club, shop], {hall: 1}), 4 + 2, 'who holds it'); assert.equal(by([hand, club, shop], {hall: 1, yard: 2}), 4 + 2 + 6)
  assert.equal(by([hand, club, fence, sweep, shop], {hall: 1}), 4 + 2 + 2, 'its fence and its custodian')
  assert.equal(by([hand, sword, shop], {hall: 1}), 4 + 5, 'as many as go on a raid, before there is a yard too'); assert.equal(by([hand, sword, shop], {hall: 1}, {}, {sword: 9}), 4 + 5, 'however many there are')
  assert.equal(by(all, {hall: 1, yard: 1}), 4 + 2 + 3 + 2 + 5)
  assert.equal(by([hand, of('guard', 'guard', 'yard', {places: 2, needs: ['post']}), shop], {hall: 1, yard: 1}), 4, 'nobody for what it can\'t have yet')
  const watch = of('watch', 'guard', 'hall'); assert.equal(by([hand, watch, shop], {hall: 1}, {}, {watch: 3}), 4 + 3, 'and where a job says no number, those who have it')
  assert.equal(by(all, {hall: 1}, {posts: 2, places: {hand: 2, club: 1}}), 4 + 2 + 2 + 5 + 2 * 3, 'and all its outposts have places for')
  // The places of an outpost are written down for every town at once: of those it keeps beds for its own people's only.
  const far = towns => ({posts: 1, places: Object.fromEntries(towns.flatMap(t => [[t + 'hand', 2], [t + 'club', 1], [t + 'fence', 1]]))})
  assert.equal(by(all, {hall: 1}, far([''])), 4 + 2 + 2 + 5 + 4); assert.equal(by(all, {hall: 1}, far(['', 'red ', 'blue ', 'green '])), 4 + 2 + 2 + 5 + 4, 'and none for three other towns\'')
  assert.equal(by([hand, club, of('guard', 'guard', 'yard', {from: ['club'], places: 2}), shop], {hall: 1, yard: 1}, {posts: 1, places: {guard: 2}}), 4 + 5 + 2, 'nor for whom nobody there can become')
  assert.equal(by(all, {hall: 1, yard: 1}, far(['', 'red ']), {hand: 3}, 'deals'), 3 + 2 + 3 + 5, 'from its fence and its custodian, for the workers it has, not those it may still take on, for whoever holds it and for a raid')
  assert.equal(by(all, {hall: 1, yard: 1}, far(['']), {}, 'works'), 2 + 3 + 2 + 5, 'and from its workers, for who holds it, for those two and for who goes on a raid'); assert.equal(by([hand, club, shop], {hall: 1}, {}, {}, 'works'), 2, 'where there is a raid to go on')
  // A raid takes places for as many as go on one, in jobs somebody there can come to.
  const may = (jobs, home, stands = {hall: 1}) => musters(jobs, {offered: (_, b) => stands[b] ?? 0}, new Set(home), 5), few = of('pike', 'soldier', 'hall', {places: 3}), more = of('bow', 'soldier', 'yard', {places: 2})
  assert.ok(may([hand, sword], ['hand', 'sword'], {yard: 1}) && !may([hand, sword], ['hand'], {yard: 1}) && !may([hand, club], ['hand', 'club'], {hall: 1, yard: 1}), 'only who goes on one counts, and only if anybody can become it')
  assert.ok(!may([few, more], ['pike', 'bow']) && may([few, more], ['pike', 'bow'], {hall: 1, yard: 1}) && !may([few, more], ['pike'], {hall: 1, yard: 1}) && may([few], ['pike'], {hall: 2}), 'all their places together')
}

fs.rmSync(out, {recursive: true, force: true})
console.log('PASS jobs and ledger: ' + paid + ' payments whole, ' + refused + ' refused; ' + Object.keys(ROLES).length + ' kinds of job')
