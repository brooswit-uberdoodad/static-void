// The first day of a town, with plans that don't always have a layout: one is tried a turn, for the hall too, so no turn
// of the server waits for them all. A lot from a save that nothing can go up on is no work, and the town is founded as ever.
'use strict'
const assert = require('node:assert/strict'), homes = require('./fixtures/homes.cjs')

const floor = (...rooms) => ({groups: ['room', 'stair'], frame: 'house', rooms})
const plan = (width, depth, ...levels) => ({tileset: 'town', width, depth, border: 'solid', roof: true, links: ['stairs', 'spiral'], levels, openings: [{level: 0, side: 2, socket: 'entry', name: 'door'}]})
const NEVER = plan(3, 2, floor('granary', 'stores', 'tools'), floor('bunks', 'chamber', 'armory')), TIGHT = plan(2, 3, floor('council', 'stores'), floor('bunks', 'chamber'))
const stageOf = change => homes({gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, natural: true, stations: true, change: p => change(p.towns)})
/** How many turns its hall takes to find, with one layout at most in each, and where it is. */
function searched({load}, seed, raw) {
  const {some} = load('seeking'), search = load('country').seekingHall('alpha', seed, raw)
  let turns = 0, tries = 0, found
  const counted = {next: () => { const s = search.next(); if (!s.done && s.value < 0) tries++; return s }}
  while (!found) { const before = tries; found = some(counted, 12000); turns++; assert.ok(tries - before <= 1, 'one layout a turn') }
  return {turns, tries, hall: found.value}
}

// ---- A hall that can go up nowhere ----
{
  const stage = stageOf(t => { t.structures.never = NEVER; t.buildings.hall.structure = 'never' }), {load, NATURAL} = stage, sv = load('survey'), w = stage.open('alpha')
  // The room goes first: whatever one asks of a world, all the rest of the server knows.
  w.run(125)
  assert.equal([...w.db.lot.iter()].length + [...w.db.townWork.iter()].length + [...w.db.folk.iter()].length, 0, 'there is no such town')
  for (const seed of NATURAL) for (const raw of sv.townsOf(seed)) {
    if (seed === w.seed) { assert.equal(searched(stage, seed, raw).tries, 0, 'the room has asked already, all of it'); continue }
    const {tries, hall} = searched(stage, seed, raw)
    assert.equal(hall, undefined); assert.ok(tries > 64 && tries <= 1201, 'more than one place was tried, and no more than so many: ' + tries)
    assert.equal(searched(stage, seed, raw).tries, 0, 'and it is asked once')
  }
  console.log('PASS a hall that has no layout anywhere: one is tried a turn, then there is no such town')
}

// ---- The first place has none, the next one does ----
{
  const change = t => { t.structures.tight = TIGHT; t.buildings.hall.structure = 'tight' }, stage = stageOf(change), asked = new Map(), {load, NATURAL} = stage, c = load('country'), sv = load('survey')
  let moved = 0
  for (const seed of NATURAL) for (const raw of sv.townsOf(seed)) {
    const first = c.settle('alpha', seed, raw, []).site, search = searched(stage, seed, raw), {tries, hall} = search
    asked.set(seed + raw.name, search)
    assert.ok(hall && c.raiseLot('alpha', seed, raw, hall)?.cubes.length, 'it goes up where it was found')
    assert.equal(c.hallFor('alpha', seed, raw), hall); if (hall.doorX !== first.x || hall.doorZ !== first.z) { moved++; assert.ok(tries > 64) }
    assert.equal(c.settle('alpha', seed, raw, []), c.settle('alpha', seed, raw, [hall]), 'from then on the town lies there')
  }
  assert.ok(moved, 'one of them had none at its first place')
  // In a room of a server that knows of none of that yet.
  const w = stageOf(change).open('alpha'), {seed, sites} = w, fresh = sites.map(raw => asked.get(seed + raw.name)), at = {}
  w.until('both begin', 200, () => sites.every(s => w.town(s.name)?.born), () => { w.books(); for (const s of sites) if (w.works(s.name, 'hall').length) at[s.name] ??= Number(w.clock) / 1e6 - 1 })
  sites.forEach((s, i) => {
    assert.ok(at[s.name] >= (fresh[i].turns - 2) * 0.1, s.name + "'s hall was not laid out in fewer turns than it takes: " + at[s.name] + ' s for ' + fresh[i].turns)
    const lot = [...w.db.lot.iter()].find(l => l.town === 'alpha/' + s.name && l.name === 'hall'); assert.deepEqual([lot.x, lot.z], [fresh[i].hall.x, fresh[i].hall.z])
  })
  console.log('PASS halls after ' + fresh.map(f => f.tries).join(' and ') + ' layouts, one a turn, ' + moved + ' of them not at the first place; both towns begin')
}

// ---- A save from before the town begins, with lots nothing can go up on ----
// Once with more of its order left than it begins with, and once with nothing left to look for instead.
for (const short of [false, true]) {
  const stage = stageOf(t => { t.structures.never = NEVER; t.buildings.vault = {structure: 'never'}; t.order.push('vault'); if (short) { t.order = ['hall', 'farm', 'vault']; t.start.built = 6 } else t.start.built = 4 }), w = stage.open('alpha'), c = stage.load('country')
  const who = w.sites[0].name, key = 'alpha/' + who, lots = () => [...w.db.lot.iter()].filter(l => l.town === key)
  w.until('its hall stands and nobody is there yet', 60, () => w.works(who).length === 1)
  assert.ok(!w.town(who).born)
  // One where the hall is, for a place with real ground; and one of another size than its building has now.
  const hall = lots()[0], n = hall.n + 40, vault = {width: 18, depth: 12}, x = hall.x + 60, z = hall.z
  const row = (n, name, off = 0) => { const lot = {...hall, key: key + '/' + c.hallAt(n), n, name, x, z, minX: x - vault.width / 2 + off, minZ: z - vault.depth / 2, maxX: x + vault.width / 2 - 1 + off, maxZ: z + vault.depth / 2 - 1}
    const near = {x: x + (hall.doorX - hall.x) , z: z + 6}; return {...lot, doorX: near.x, doorZ: near.z} }
  const bad = row(n, 'vault')
  // Its door as that plan has it: the one place along its front that its lot is known by.
  for (let i = bad.minX; i <= bad.maxX && !c.structureAt(bad); i += 0.5) bad.doorX = i
  assert.equal(c.structureAt(bad), 'never', 'a lot as that building would have it'); assert.equal(c.raiseLot('alpha', w.seed, w.sites[0], bad), undefined)
  const odd = row(n + 1, 'farm', 1); assert.equal(c.raiseLot('alpha', w.seed, w.sites[0], odd), undefined)
  const old = stage.open('alpha', {from: w}), stood = old.works(who)[0], blocks = old.db.townPlan.key.find(stood.key).blocks
  for (const lot of [bad, odd]) old.db.lot.insert(lot)
  const real = () => { for (const k of old.works(who)) assert.ok(k.total && old.db.townPlan.key.find(k.key).blocks.length, 'no work without a block: ' + k.name) }
  old.until('it is founded', 120, () => old.sites.every(s => old.town(s.name).born) && old.people(who).length > 0, real)
  assert.ok(old.works(who).length > 1, 'with more than its hall'); assert.ok(!old.works(who, 'vault').length)
  for (const lot of [bad, odd]) assert.deepEqual(old.db.lot.key.find(lot.key), lot, 'they stay as they were kept')
  assert.equal(old.db.townPlan.key.find(stood.key).blocks, blocks); assert.equal(old.db.townWork.key.find(stood.key).missing, 0)
  old.run(60, () => { real(); old.books() })
  console.log('PASS lots of an older save that nothing can go up on: no phantom works, and the town is founded with ' + old.works(who).length + ' real ones')
}
