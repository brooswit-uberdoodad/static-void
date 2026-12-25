// Whoever holds a town goes further too (steps.ts), and it is held all the while:
// militia with clubs become guards with swords, at the barracks, at the hall and at
// an outpost, and a guard an escort where there is somebody to look after. The jobs
// they leave are filled again from those without one, once there is a club for them.
//   room   No building ever has more people for a job than places for it, those on the way counted.
//   held   Whoever holds the town does so before, on the way and after: going further never takes one off the walls.
//   gear   As many clubs and swords as were made, whoever dies, is called off or lives on; what somebody
//          wore stays theirs, and the next one needs one of their own.
//   deals  One of those at the hall and one at each outpost who deal in what is left over, taken on like anybody.
//   lost   Dead on the way, or the building gone: the set is back, and somebody else has it.
//   again  Published with somebody on the way: they go on, for the one price and the one sword.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-posts.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const CLUB = 'staff', SWORD = 'sword', HAND = 'kit0.mainHand', T = 'ember'
const kinds = {engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'lobber', braced: true}}
const change = pack => {
  const t = pack.towns
  pack.ridables = {kinds}
  t.order = ['hall', 'farm', 'barracks', 'house', 'works', 'farm', 'house']
  t.buildings.works = {structure: 'farm', needs: ['farm']}
  // Made where neither town has a building: the only ones there are come from this test.
  t.buildings.forge = {structure: 'farm', recipes: [
    {name: SWORD, from: {metal: 10}, items: {[SWORD]: 1}, seconds: 10, station: ['bench']},
    {name: CLUB, from: {wood: 10}, items: {[CLUB]: 1}, seconds: 10, station: ['bench']}]}
  t.buildings.house.homes = 10
  Object.assign(t.start, {gold: 5000, wood: 3000, food: 1500, built: 7}); t.folk.start = 12
  t.raid = {size: 3, first: 36_000, for: 500}
  Object.assign(t.outposts.jobs, Object.fromEntries(t.towns.flatMap(o => [[o.name + '-guard', 1], [o.name + '-fence', 1]])))
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('militia'), {kit: [{[HAND]: CLUB}], places: 2})
    Object.assign(unit('guard'), {from: [n + '-militia'], kit: [{[HAND]: SWORD}], places: 1})
    town.units = town.units.filter(u => u.role !== 'soldier')
    town.units.push({creature: n + '-fence', role: 'fence', at: 'hall', cost: {gold: 30}, seconds: 6, equipment: '', health: 2, places: 1, station: ['desk', 'bench']},
      {creature: n + '-pilot', role: 'pilot', at: 'works', cost: {gold: 90, metal: 10}, seconds: 8, equipment: 'sword', health: 5, rest: 1, places: 1, station: ['bench'], rides: {ridable: 'engine', cost: {gold: 150, wood: 60, metal: 30}, seconds: 30}},
      {creature: n + '-escort', role: 'escort', at: 'works', from: [n + '-guard'], kit: [{[HAND]: SWORD}], cost: {gold: 50, metal: 5}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, places: 1, station: ['post']})
  }
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  lobber: {hand:'two', equipment:'lobber'},\n  staff: {hand:'two', equipment:'staff'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'lobber') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:3_000_000n, windupMicros:900_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:2, burst:1}};'
const {towns: def, check, open} = homes({metal: 600, coast: true, outposts: true, stations: true, change, ruled}); check(def)

let w = open('alpha'), {db, host} = w
const {made, countOf} = w.holdings, KEY = 'alpha/' + T
const unitOf = u => u.split('-').at(-1), of = kind => w.people(T).filter(f => unitOf(f.unit) === kind)
const going = kind => [...db.hiring.iter()].filter(r => r.town === KEY && unitOf(r.unit) === kind)
const workOf = key => db.townWork.key.find(key), first = name => w.works(T, name)[0]
const places = (name, kind) => name === 'outpost' ? def.outposts.jobs[T + '-' + kind] : name === 'hall' && HOLDS.includes(kind) ? def.buildings.hall.jobs[T + '-' + kind] : def.towns.find(o => o.name === T).units.find(u => u.creature === T + '-' + kind).places
const forged = {[CLUB]: 0, [SWORD]: 0}, ids = new Set(), HOLDS = ['militia', 'guard']
const forge = (what, n = 1, at = 'barracks') => { for (let i = 0; i < n; i++) { ids.add(made(w.host, 'alpha', KEY, what, first(at).key)); forged[what]++ } }
/** A club for every place for militia that nobody has, where it is: whoever goes further has theirs with them. */
const clubs = () => { for (const name of ['barracks', 'hall']) { const at = first(name).key; forge(CLUB, 2 - [...db.station.iter()].filter(s => s.work === at && unitOf(s.unit) === 'militia').length - [...db.item.iter()].filter(i => i.owner.startsWith('stock:') && i.slot === at && i.def === CLUB).length, name) } }
const holds = new Set(), reached = new Set()
const look = () => {
  w.books()
  const at = {}
  for (const r of db.station.iter()) if (r.work.startsWith(KEY + '/')) { const kind = unitOf(r.unit); if ([...HOLDS, 'escort', 'fence'].includes(kind)) at[r.work + ' ' + kind] = (at[r.work + ' ' + kind] ?? 0) + 1 }
  for (const [key, n] of Object.entries(at)) { const [work, kind] = key.split(' '); assert.ok(n <= places(workOf(work).name, kind), n + ' as ' + kind + ' at a ' + workOf(work).name) }
  for (const f of w.people(T)) {
    const kind = unitOf(f.unit)
    if (HOLDS.includes(kind)) holds.add(f.key); else assert.ok(!holds.has(f.key) || kind === 'escort', 'nobody who holds the town becomes ' + kind)
    if (kind === 'guard' && !db.hiring.key.find(f.key)) reached.add(workOf(db.station.key.find(f.key)?.work ?? '')?.name)
  }
  for (const id of ids) assert.ok(db.item.id.find(id), 'none is ever lost')
  for (const i of db.item.iter()) if (/^(stock|aside|fence):/.test(i.owner)) assert.ok(ids.has(i.id), 'and none is had that nobody made')
}

// ---- Without a club there are no militia, and so nobody else ----
w.run(60, look)
assert.equal(w.people(T).filter(f => HOLDS.includes(unitOf(f.unit))).length, 0, 'nobody holds it with bare hands')

// ---- Clubs for all the places in town ----
forge(CLUB, 2); forge(CLUB, 2, 'hall')
w.until('two at the barracks and two at the hall', 400, () => of('militia').length === 4, look)
assert.equal(countOf(host, w.holdings.stockOf(KEY))[CLUB], undefined, 'every club in somebody’s hand')

// ---- One goes further and keeps their club, and the next needs another ----
forge(SWORD)
w.until('a guard', 300, () => of('guard').length === 1, look)
const one = of('guard')[0]
assert.deepEqual([...db.item.iter()].filter(i => i.owner === 'npc:' + one.key).map(i => [i.def, i.slot]).sort(), [[CLUB, 'pack:7'], [SWORD, HAND]], 'with the club put away')
w.run(60, look); assert.deepEqual([of('militia').length, going('militia').length], [3, 0], 'and nobody takes it from them')
clubs()
w.until('and another with a club of their own', 400, () => of('militia').length === 4 && of('guard').length === 1, look)

// ---- Dead on the way ----
forge(SWORD, 1, 'hall') // the barracks have their guard
w.until('the next sets out', 120, () => going('guard').length === 1, look)
{
  const r = going('guard')[0], mine = [...db.item.iter()].filter(i => i.owner === 'aside:' + r.key).map(i => i.id)
  assert.equal(mine.length, 1); assert.equal(r.until, 0n)
  const gold = w.stores(T).gold
  w.kill({key: r.key})
  w.until('nobody goes for it in their name', 5, () => !db.hiring.key.find(r.key), look)
  assert.ok(!db.item.id.find(mine[0]).owner.startsWith('aside:' + r.key) && w.stores(T).gold >= gold - 40, 'the sword is anybody’s again')
  // The club they had lies where they fell: the town is one short until somebody makes another.
  w.until('somebody else has that very sword', 400, () => of('guard').some(f => db.item.id.find(mine[0]).owner === 'npc:' + f.key), look)
}

// ---- The building gone, with somebody on the way ----
{
  clubs()
  w.until('militia again', 400, () => of('militia').length >= 3, look)
  const taken = db.station.key.find(of('guard')[0].key).work
  w.kill(of('guard')[0])
  forge(SWORD, 1, 'hall')
  w.until('one more sets out', 200, () => going('guard').some(r => !r.until), look)
  const r = going('guard').find(r => !r.until), sword = [...db.item.iter()].find(i => i.owner === 'aside:' + r.key)
  w.raze(workOf(r.work))
  w.until('called off', 5, () => db.hiring.key.find(r.key)?.work !== r.work, look)
  assert.equal(unitOf(db.folk.key.find(r.key).unit), 'militia', 'and still militia'); assert.ok(taken)
  assert.notEqual(db.item.id.find(sword.id).slot, HAND)
  w.until('guards in the end all the same, once it stands or elsewhere', 1500, () => db.item.id.find(sword.id).owner.startsWith('npc:'), look)
}

// ---- An outpost is held in the same way ----
w.until('an outpost', 3000, () => !!first('outpost')?.finished, look)
forge(CLUB, 2, 'outpost'); forge(SWORD, 1, 'outpost')
w.until('a guard at an outpost, who was militia there', 1500, () => reached.has('outpost'), look)

w.until('and somebody there and at the hall who deals in what is left over', 900, () => of('fence').length >= 2, look)
assert.deepEqual(new Set(of('fence').map(f => workOf(db.station.key.find(f.key).work).name)), new Set(['hall', 'outpost']))

// ---- And a guard looks after a pilot ----
forge(CLUB, 1); forge(CLUB, 1, 'hall'); forge(SWORD, 1, 'works'); forge(SWORD); forge(SWORD, 1, 'hall')
w.until('an escort', 1500, () => of('escort').length === 1, look)
assert.ok(of('guard').length >= 1, 'with a guard left'); assert.equal(of('pilot').length, 1)

// ---- Published with somebody on the way ----
{ const f = of('guard')[0], at = workOf(db.station.key.find(f.key).work).name; w.kill(f); forge(SWORD, 1, at); forge(CLUB, 1, at) }
w.until('another sets out', 600, () => going('guard').length > 0, look)
{
  const r = {...going('guard')[0]}, sword = [...db.item.iter()].find(i => i.owner === 'aside:' + r.key)
  const again = open('alpha', {from: w}); w = again; ({db, host} = w)
  w.until('they have it after all', 600, () => unitOf(db.folk.key.find(r.key).unit) === 'guard', look)
  assert.equal(db.item.id.find(sword.id).owner, 'npc:' + r.key)
}
console.log(`PASS towns-posts: guards at ${[...reached].filter(Boolean).sort().join(', ')}; ${JSON.stringify(forged)} made and as many there, ${w.people(T).map(f => unitOf(f.unit)).sort().join(' ')}`)
