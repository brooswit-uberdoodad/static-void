// A town with raiders at its doors, and after them (folk.quiet, wages and digs, townsfolk.ts):
//   1. What a world pack may say of them.
//   2. Everybody has fallen and a raider stands by the hall and by every home:
//      nobody is raised or comes out to them, nobody is taken on to work, and
//      not a bite nor a coin of what the town kept by is gone.
//   3. Who had eaten before the raiders came waits, and comes out after them,
//      paid for once. Then the town raises the next, takes them on for the pay
//      it kept by, and works again. Nobody comes for nothing.
//   4. The same raiders before a pack that says nothing of it: people come out
//      to them, as ever.
//   5. What it builds leaves the pay it keeps by: for as many as its pack says,
//      and without a word for one.
//   6. Not enough left to pay even one: those who wait dig for it, bring it
//      home, and the first of them is paid with that. Before a pack that says
//      nothing of it they stand there, and nobody ever works again. A town that
//      keeps by pay raises no more of them until it can pay those it has.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-beset.test.cjs
'use strict'
const assert = require('node:assert/strict')
const NEAR = 20, WAGES = 4
const stage = (kept, dear) => require('./fixtures/homes.cjs')({metal: 400, change: p => {
  p.towns.order = ['hall', 'farm', 'house', 'farm', 'barracks']; p.towns.raid.first = 36_000
  p.towns.start = {...p.towns.start, gold: 2000, wood: 1000, built: 5, workers: 4}
  p.towns.folk.meals = 8
  // Everything it builds with is paid in gold.
  if (dear) for (const b of Object.values(p.towns.blocks)) { b.gold = 1; delete b.wood }
  if (kept) Object.assign(p.towns.folk, {quiet: NEAR, wages: WAGES, digs: true})
}})

/** One town with nobody left, a raider at each door, and then without them. */
function siege(staged) {
  const w = staged.open('alpha'), {db} = w, [ember, tide] = w.sites.map(s => s.name), notes = {}
  const price = role => w.defOf(ember).units.find(u => u.role === role).cost
  const born = () => w.town(ember).born, homes = () => w.works(ember).filter(k => staged.towns.buildings[k.name]?.homes)
  const coming = () => [...db.training.iter()].filter(o => o.town.endsWith('/' + ember))
  const lost = () => w.lose(() => { for (const f of w.people(ember)) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) })
  w.run(1, w.books)
  w.until('it has food laid by', 40 * 60, () => w.stores(ember).food >= 7 * price('folk').food && w.people(ember, 'worker').length > 2, w.books)

  // Raiders who stay: held by their homes' doors, whatever they would rather do.
  let raiders = []
  const {site, plan} = w.sites[0], doors = homes().map(h => plan.works[h.index].front).map(p => ({x: site.x + p.x, z: site.z + p.z, y: site.base}))
  const hold = () => raiders.forEach((f, i) => { const at = doors[i % doors.length]
    db.npc.key.update({...db.npc.key.find(f.key), health: 500, x: Math.round(at.x), z: Math.round(at.z)})
    db.npcBody.key.update({...db.npcBody.key.find(f.key), x: at.x, z: at.z, y: at.y, vy: 0, grip: 0})
    db.folk.key.update({...db.folk.key.find(f.key), nextAt: w.clock + 900_000_000n}) })
  const look = () => { hold(); w.books() }
  const armed = () => w.people(tide).filter(f => !['folk', 'worker'].includes(w.unit(tide, f.unit).role))
  w.until('the rival has people in arms', 40 * 60, () => armed().length >= 2, w.books)
  // One is on the way at the hall as they come: it has eaten.
  lost()
  w.until('the next one has eaten', 60, () => coming().length > 0, w.books)
  const paid = coming().length
  raiders = armed().slice(0, 2); hold()
  let was = born(), has = w.stores(ember)
  w.run(4 * 60, look)
  notes.out = born() - was; notes.food = has.food - w.stores(ember).food; notes.gold = has.gold - w.stores(ember).gold
  notes.waits = coming().length === paid
  if (!staged.towns.folk.quiet) return notes

  assert.deepEqual([notes.out, notes.food, notes.gold, notes.waits], [0, 0, 0, true], 'they stay where they are, and so does what they would cost')
  // The raiders are gone.
  const goes = raiders; raiders = []
  w.lose(() => { for (const f of goes) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) })
  has = w.stores(ember)
  w.until('who had eaten comes out', 30, () => born() === was + paid, w.books)
  w.until('and the town works again', 5 * 60, () => w.people(ember, 'worker').length >= 2, w.books)
  notes.back = born() - was

  return {...notes, ...digs(w, staged)}
}
/** How little gold a town comes down to with a farm to put up again, not counting whom it takes on. */
function builds(staged) {
  const w = staged.open('alpha'), {db} = w, ember = (w.run(1, w.books), w.sites[0].name), pay = w.defOf(ember).units.find(u => u.role === 'worker').cost.gold
  w.until('four work', 10 * 60, () => w.people(ember, 'worker').length >= 4, w.books)
  w.raze(w.works(ember, 'farm')[0])
  // The mine is empty, and nothing is left for war.
  w.lose(() => db.town.key.update({...w.town(ember), gold: 8 * pay, warGold: 0, wood: 5000, ore: 0}))
  const {blocks} = w.ledger, paid = new Map()
  let least = Infinity
  w.run(8 * 60, () => { w.books()
    for (const o of db.hiring.iter()) if (o.until && o.town.endsWith('/' + ember)) paid.set(o.key, w.unit(ember, o.unit).cost.gold)
    least = Math.min(least, w.town(ember).gold + [...paid.values()].reduce((n, gold) => n + gold, 0)) })
  assert.ok(w.ledger.blocks > blocks, 'it builds')
  return least / pay
}
/** Nobody at work, not a coin, food enough, and people waiting: what becomes of them. */
function digs(w, staged, minutes = 10) {
  const {db} = w, ember = (w.run(1, w.books), w.sites[0].name), pay = w.defOf(ember).units.find(u => u.role === 'worker').cost.gold
  const working = () => w.people(ember, 'worker').length, waiting = () => w.people(ember, 'folk').length
  w.until('somebody waits', 10 * 60, () => waiting() > 0, w.books)
  w.lose(() => {
    for (const f of w.people(ember)) if (w.unit(ember, f.unit).role !== 'folk') db.npc.key.update({...db.npc.key.find(f.key), health: 0})
    for (const o of [...db.hiring.iter()]) if (o.town.endsWith('/' + ember)) db.hiring.key.delete(o.key)
    db.town.key.update({...w.town(ember), gold: 0, warGold: 0})
  })
  w.lose(() => { const t = w.town(ember), key = t.key + '/stock/food', of = db.townStock.key
    if (of.find(key)) of.update({...of.find(key), amount: 300}); else db.townStock.insert({key, roomId: t.roomId, town: t.key, resource: 'food', amount: 300, war: 0}) })
  // Everybody the town has paid the food for, here or on the way.
  const eaten = () => w.town(ember).born + [...db.training.iter()].filter(o => o.town.endsWith('/' + ember)).length
  const ore = w.town(ember).ore, before = eaten()
  let more = 0, coin = false
  w.run(minutes * 60, () => { w.books(); coin ||= w.town(ember).gold > 0; if (!coin) more = eaten() - before; return working() > 0 })
  return {worked: working(), dug: ore - w.town(ember).ore, pay, more}
}
const kept = stage(true), {towns, check} = kept
check(towns)
for (const [name, low, high] of [['quiet', 1, 100], ['wages', 1, 30]]) {
  const bad = v => { const t = JSON.parse(JSON.stringify(towns)); t.folk[name] = v; return () => check(t) }
  bad(low)(); bad(high)()
  for (const no of [low - 1, high + 1, 4.5, '8', null]) assert.throws(bad(no), new RegExp(`folk ${name} must be`))
}
for (const no of [1, 'yes', null]) assert.throws(() => check({...towns, folk: {...towns.folk, digs: no}}), /folk digs must be/)
const bare = stage(), shut = siege(kept), open = siege(bare), idle = digs(bare.open('alpha'), bare), poor = digs(kept.open('alpha'), kept)
assert.ok(open.out > 1 && open.food > 0, 'without a word they come out to the raiders: ' + open.out)
const [keeps, one] = [builds(stage(true, true)), builds(stage(false, true))]
assert.ok(one >= 1 && keeps >= WAGES && keeps - one === WAGES - 1, `${WAGES - 1} more workers' pay is left alone than without a word: ${keeps}, ${one}`)
assert.ok(shut.worked && shut.dug >= shut.pay, 'they dig for the first one\'s pay: ' + JSON.stringify(shut))
assert.ok(poor.worked && poor.more === 0 && idle.more > 0, `nobody more to feed before there is pay for them: ${poor.more}, ${idle.more}`)
assert.deepEqual([idle.worked, idle.dug], [0, 0], 'without a word nobody ever works again')
console.log(`PASS towns-beset: ${JSON.stringify(shut)}, without a word ${JSON.stringify(open)}`)
