// A place is kept only for a building that can go up there. Rooms with names on two floors of a plain rectangle may
// find no layout for the seed a lot gives them, so that is asked before the lot is taken, whatever its plan has; the
// same layout goes up afterwards. The plans here are small and tight on purpose: about one seed in four comes to nothing.
'use strict'
const assert = require('node:assert/strict'), homes = require('./fixtures/homes.cjs')

const floor = (...rooms) => ({groups: ['room', 'stair'], frame: 'house', rooms})
const plan = (...levels) => ({tileset: 'town', width: 3, depth: 2, border: 'solid', roof: true, links: ['stairs', 'spiral'], levels, openings: [{level: 0, side: 2, socket: 'entry', name: 'door'}]})
const TIGHT = plan(floor('granary', 'stores'), floor('bunks', 'chamber')), NEVER = plan(floor('granary', 'stores', 'tools'), floor('bunks', 'chamber', 'armory'))
const options = {gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, natural: true, stations: true}
const stage = homes({...options, change: p => { const t = p.towns
  Object.assign(t.structures, {tight: TIGHT, never: NEVER}); t.buildings.mill = {structure: 'tight'}; t.buildings.vault = {structure: 'never'}
  t.order.splice(1, 0, 'vault', 'mill'); t.start.built = 1
}}), {towns, NATURAL, load} = stage
for (const s of [TIGHT, NEVER]) assert.ok(!s.basement && !s.levels.some(l => l.footprints) && !towns.compactStructures, 'nothing but named rooms on two floors')

/** The towns of a world, the first with its hall. */
function begun({load}, seed, index = 0) {
  const c = load('country'), raw = load('survey').townsOf(seed), h = (x, z) => c.groundAt('alpha', seed, x, z), hall = c.hallFor('alpha', seed, raw[index])
  const bare = c.settle('alpha', seed, raw[index], [hall]), under = c.underPlan(c.raiseLot('alpha', seed, raw[index], hall).cubes)
  const withLots = lots => c.withOutposts(bare, [hall, ...lots], n => n === c.hallAt(hall.n) ? under : undefined, h), here = withLots([])
  return {c, hall, here, withLots, all: raw.map((t, i) => i === index ? here : c.settle('alpha', seed, t, [])), root: c.rootAt('alpha', seed, here)}
}

// ---- 1. Every lot that is chosen can be built on ----
{
  let lots = 0; const at = NATURAL.flatMap(seed => [0, 1].map(index => ({seed, ...begun(stage, seed, index)})))
  for (const {seed, c, here, withLots, all, root} of at) {
    // Three of them, one after the other along the same roads.
    for (let n = 0, laid = [], now = here; n < 3; n++) {
      const rows = c.chooseLot('alpha', seed, now, all.map(t => t === here ? now : t), root, 'mill')
      if (!rows) break // it gave up after as many layouts as a search may try: later, along other roads, it looks again
      now = withLots(laid = [...laid, ...rows]); lots++
      const raised = c.raiseLot('alpha', seed, now, rows.at(-1))
      assert.ok(raised?.cubes.length, 'and it can go up there')
      assert.deepEqual(c.raiseLot('alpha', seed, now, rows.at(-1)), raised, 'the same every time')
    }
  }
  assert.ok(lots >= 10, 'there is a place for nearly all: ' + lots)
  // One of them has no layout anywhere: there is no lot for it, and nobody minds.
  for (const {seed, c, here, all, root} of at) assert.equal(c.chooseLot('alpha', seed, here, all, root, 'vault'), undefined)
  const t = load('towns'), sv = load('survey'), none = Array.from({length: 40}, (_, seed) => t.raise(sv.towns, 0, {kind: 'building', name: 'mill', structure: 'tight', seed, tx: 0, tz: 0, turns: 0, door: t.doorway(TIGHT)}, sv.shapeOf, true)).filter(r => !r).length
  assert.ok(none > 4 && none < 20, 'the plan is as tight as it is meant to be: ' + none)
  console.log('PASS ' + lots + ' lots of a plan that has no layout for ' + none + ' of 40 seeds, all of them built on; none for the one that never has')
}

// ---- What stands already ----
// Blocks that carry little: most barracks here would lose some. One that a save has goes on as it was begun, a new lot isn't taken.
{
  const weak = homes({...options, change: p => { for (const b of Object.values(p.towns.blocks)) b.strength = 3 }}), t = weak.load('towns'), m = weak.load('mason'), {finish} = weak.load('seeking')
  const {towns: def, shapeOf} = weak.load('survey'), plan = def.structures.barracks, door = t.doorway(plan), openings = plan.openings.map((o, i) => i ? o : {...o, at: door})
  let not = 0
  for (let seed = 0; seed < 8; seed++) {
    const work = {kind: 'building', name: 'barracks', structure: 'barracks', seed, tx: 0, tz: 0, turns: 0, door}, first = m.blueprint(def.tilesets.town, {...plan, openings}, seed, shapeOf, 64)
    const order = cubes => cubes.map(c => [c.x, c.y, c.z, c.id, c.turns].join()).sort(), stands = t.supportsBlueprint(def, 0, first, shapeOf)
    assert.equal(finish(t.seekingStands(def, 0, work, shapeOf)), stands); if (!stands) not++
    assert.deepEqual(order(t.raise(def, 0, work, shapeOf, true).cubes), order(first.cubes), 'block for block what it always was')
  }
  assert.ok(not > 2 && not < 8, 'some of each: ' + not)
  console.log('PASS ' + not + ' of 8 barracks that would lose blocks get no new lot, and any begun before stay block for block')
}

// ---- What asking takes ----
// Each try for a layout takes a turn, and so does the first: for a large plan one alone may take most of a second. Only one floor
// of a few tiles, laid out in no time, has its first in the same turn, so what follows comes when it always did.
{
  const t = load('towns'), {towns: def, shapeOf} = load('survey'), {blueprint} = load('mason'), at = {}
  const shed = {...def.structures.farm, levels: def.structures.farm.levels.map(l => ({...l, rooms: ['granary', 'stores']}))}, wide = {...def.structures.farm, width: 3}
  Object.assign(def.structures, {shed, wide})
  for (const structure of ['farm', 'shed', 'wide', 'barracks', 'tight', 'never']) for (let seed = 100; seed < 112; seed++) {
    const plan = def.structures[structure], door = t.doorway(plan), openings = plan.openings.map((o, i) => i ? o : {...o, at: door})
    let tries = 1, turns = 0, step; while (tries <= 64 && !blueprint(def.tilesets.town, {...plan, openings}, seed, shapeOf, tries)) tries++
    const asked = t.seekingStands(def, 0, {kind: 'building', name: structure, structure, seed, tx: 0, tz: 0, turns: 0, door}, shapeOf)
    while (!(step = asked.next()).done) { assert.equal(step.value, -3000); turns++ }
    const slight = plan.levels.length === 1 && plan.width * plan.depth <= 4, found = tries <= 64
    assert.equal(step.value, found); assert.equal(turns, !found ? 64 : slight ? tries - 1 : tries, structure + ' ' + seed); (at[structure] ??= []).push(found ? tries : 0)
  }
  assert.ok(at.farm.every(n => n === 1), 'a farm is there at once'); assert.ok(at.shed.some(n => n !== 1) && at.wide.every(n => n) && at.tight.some(n => n > 1) && at.never.every(n => !n), 'some of each: ' + JSON.stringify(at))
  console.log('PASS every try for a layout takes a turn, but for the first of one floor of a few tiles')
}

// ---- 2. A town goes on without what there is no place for, and nothing is spent on it ----
{
  const w = stage.open('alpha'), who = w.sites[0].name, key = 'alpha/' + who, lots = () => [...w.db.lot.iter()].filter(l => l.town === key)
  w.run(1); w.lose(() => w.db.town.key.update({...w.town(who), gold: 5000, wood: 5000}))
  w.until('a mill and a farm begun', 1500, () => ['mill', 'farm'].every(name => w.works(who, name).length), () => { w.books(); for (const k of w.works(who)) if (!k.finished) w.raise(k); w.books() })
  assert.ok(!lots().some(l => l.name === 'vault') && !w.works(who, 'vault').length, 'no place kept for it'); assert.ok(w.works(who, 'mill')[0].total > 0, 'a building of real blocks')
  console.log('PASS a real town skips the one that has no layout, and builds the mill and a farm; every coin accounted for')

  // A save may hold a place that was kept before anybody asked. It stays as it is, and the town goes on.
  const c = load('country'), old = stage.open('alpha', {from: w}), first = lots().find(l => l.name === 'mill'), before = old.works(who).map(k => k.key)
  const n = Math.max(...lots().map(l => l.n)) + 1, bad = {...first, key: key + '/' + c.hallAt(n), n, name: 'vault', way: first.way}
  old.lose(() => old.db.lot.insert(bad))
  old.until('two more works', 1500, () => old.works(who).filter(k => !before.includes(k.key)).length >= 2, () => { old.books(); for (const k of old.works(who)) if (!k.finished) old.raise(k); old.books() })
  assert.deepEqual(old.db.lot.key.find(bad.key), bad); assert.ok(!old.works(who, 'vault').length); assert.ok(before.every(k => old.db.townWork.key.find(k)), 'and nothing of it is gone')
  console.log('PASS a place kept in an older save for one with no layout is passed over, and stops nobody')
}

// ---- 3. The hall itself, and an outpost ----
{
  const tight = homes({...options, change: p => { const t = p.towns; Object.assign(t.structures, {hold: plan(floor('council', 'stores'), floor('chamber', 'council')), tight: TIGHT}); t.buildings.hall.structure = 'hold'; t.buildings.outpost.structure = 'tight'; t.outposts.plot = 18 }})
  let posts = 0
  for (const seed of tight.NATURAL) for (const index of [0, 1]) {
    const {c, hall, here, all} = begun(tight, seed, index); assert.ok(hall)
    const mid = o => ({x: o.site.x + o.site.size / 2, z: o.site.z + o.site.size / 2}), door = o => ({x: o.site.x + o.plan.muster.x, z: o.site.z + o.plan.muster.z})
    const all4 = all.map(o => ({faction: o.name, ...mid(o), door: door(o), hall: true, stands: true})), land = () => c.landFor('alpha', seed, here, all)
    for (const [wants, room] of [[here.deposits.map(d => ({what: 'stone', spots: [{x: d.x, z: d.z}], need: 1})), false], [[], {names: ['farm'], all}]]) {
      const found = c.chooseOutpost('alpha', seed, here, all4, wants, land(), [], room)
      if (found) { posts++; assert.ok(found.raised.cubes.length) }
    }
  }
  assert.ok(posts > 2, 'outposts were found: ' + posts)
  console.log('PASS every hall and ' + posts + ' outposts of such a plan stand where one can go up')
}
