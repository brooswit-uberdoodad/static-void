// Room for a town's biggest buildings on land left as it is (towns.ts natural.first): their ground is found before
// anything else is laid out, and until they come nothing is put there.
//   1. What a pack may say of it, and that without it everything goes where it went.
//   2. Where they would go one after the other, with the way there: the same looked for a little at a time. Whatever comes before
//      them keeps off that, with its fences too, and then there is still a place for them, held to all that holds for any building (fixtures/roots.cjs).
//      Without it, one that comes last finds none in some of the same towns.
//   3. In a room: the big ones come once they are due, and every resource is accounted for on every tick.
//      Opened again half way it still has the room for them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-natural-room.test.cjs [land|alpha|beta]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), only = process.argv[2], notes = []
const BIG = ['manor', 'keep'], FIRST = [...BIG, 'barracks', 'smelter', 'house', 'farm'] // what a town can't do without, the biggest first
const given = first => ({gather: true, coast: true, outposts: true, grows: true, grades: true, fences: true, natural: true, hall: 2, change: p => {
  const t = p.towns
  t.raid = {size: 2, first: 36000, for: 200}
  for (const d of t.deposits) if (d.resource === 'stone') d.each = 5000 // the footings of a whole town take more of it
  t.buildings.manor = {structure: 'hall', needs: ['barracks']}; t.buildings.keep = {structure: 'barracks'}
  t.order = ['hall', 'farm', 'house', 'smelter', 'barracks', 'farm', 'house', 'farm', 'house', 'manor', 'keep', 'ring']
  if (first) t.natural.first = first
}})
const stage = homes(given(FIRST)), {towns, open, out, NATURAL} = stage
const load = name => require(out + '/check/' + name + '.js')
const c = load('country'), {townsOf} = load('survey'), {isStreet, edgesOf} = load('streets')
const own = towns.order.filter(name => name !== 'ring' && name !== 'hall')

function land() {
  for (const first of [[], ['hall'], ['ring'], ['tavern'], ['keep', 'keep'], 'keep'])
    assert.throws(() => stage.check({...towns, natural: {...towns.natural, first}}), /natural first must list/)
  stage.check({...towns, natural: {...towns.natural, first: ['keep', 'farm']}})
  const {rooted, ground, slowly} = require('./fixtures/roots.cjs')(stage)
  let lost = 0, fences = 0
  for (const seed of NATURAL) {
    const raw = townsOf(seed), all = raw.map(t => c.settle('alpha', seed, t, []))
    for (const [i, here] of all.entries()) {
      const hall = c.hallFor('alpha', seed, raw[i]), begun = () => rooted(seed, here, all, [{row: hall, raised: c.raiseLot('alpha', seed, here, hall)}])
      const plain = begun(); let without = 0; for (const name of own) if (plain.grow(name)) without++; else if (BIG.includes(name)) lost++
      const town = begun(), has = [], keep = left => {
        const now = town.town(), of = ['alpha', seed, now, all.map(t => t === here ? now : t), [c.rootAt('alpha', seed, now)], left], rows = c.roomFor(...of)
        assert.deepEqual(slowly(c.seekingRoom(...of)), rows, 'the same a little at a time'); return rows
      }
      let kept = keep(FIRST)
      const found = kept.map(rows => rows.at(-1).name)
      assert.deepEqual(found, FIRST.filter(n => found.includes(n))); assert.ok(BIG.every(n => found.includes(n)), here.name + ' of ' + seed + ' has room for both: ' + found)
      for (const name of own) {
        const others = kept.filter(rows => rows.at(-1).name !== name).flat()
        const rows = town.grow(name, undefined, others); if (rows) has.push(name)
        const lot = town.town().outposts.at(-1), on = (r, x, z) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ
        for (const r of others) for (let x = lot.minX; x <= lot.maxX; x++) for (let z = lot.minZ; z <= lot.maxZ; z++) assert.ok(!on(r, x, z), name + ' keeps off it')
        // A building asks for free ground round it, so no fence may take that either, nor stand before its door.
        for (const piece of (rows ?? []).slice(0, -1)) for (const e of edgesOf(c.streetRules(), c.pieceOf(piece))) for (const r of others) {
          if (c.pieceOf(r)) continue
          const {gap} = towns.outposts.grows; fences++
          assert.ok(e.x < r.minX - gap || e.x > r.maxX + gap || e.z < r.minZ - gap || e.z > r.maxZ + gap, 'no fence of the way to the ' + name + ' beside the ground kept for the ' + r.name)
          assert.ok(Math.max(Math.abs(e.x - r.doorX), Math.abs(e.z - r.doorZ)) > 1, 'nor before its door')
        }
        kept = kept.filter(rows => !has.includes(rows.at(-1).name))
      }
      town.held()
      for (const name of found) assert.ok(has.includes(name), here.name + ' of ' + seed + ' has its ' + name + ': ' + has)
      notes.push(here.name + ' of ' + seed + ' has ' + has.length + ' of ' + own.length + ' and room for ' + found.length + ' kinds, ' + without + ' without')
    }
  }
  assert.ok(fences, 'there are fences to look at')
  assert.ok(lost, 'and without it some would have no place'); notes.push(lost + ' of the big ones would have no place without')
}

function play(room) {
  let w = open(room)
  // How long a town that has built all it has laid out goes on without anything to build.
  const idle = new Map(), waits = [], watch = () => {
    w.books()
    for (const {name} of w.sites) {
      const now = Number(w.clock / 1_000_000n), busy = !w.works(name).length || w.works(name).some(k => !k.finished)
      if (!busy) { if (!idle.has(name)) idle.set(name, now) } else if (idle.has(name)) { waits.push(now - idle.get(name)); idle.delete(name) }
    }
  }
  const lots = name => [...w.db.lot.iter()].filter(l => l.town === room + '/' + name && !isStreet(l.name) && l.name !== 'hall').sort((a, b) => a.n - b.n).map(l => l.name)
  const some = name => lots(name).length >= 3 && !BIG.every(n => lots(name).includes(n))
  w.until('some of them', 12000, () => w.sites.some(s => some(s.name)), watch)
  const [{name}] = w.sites.filter(s => some(s.name)), was = lots(name)
  w = open(room, {from: w})
  w.until('both of the big ones up', 16000, () => w.works(name).filter(k => BIG.includes(k.name) && k.finished).length === 2, watch)
  const got = lots(name); assert.deepEqual(got.slice(0, was.length), was, 'and nothing is moved')
  notes.push(room + ': ' + name + ' built ' + got.join(' ') + ' by ' + Number(w.clock / 1_000_000n) + ' s, longest waits ' + waits.sort((a, b) => b - a).slice(0, 5))
}
for (const [name, run] of [['land', land], ['alpha', () => play('alpha')], ['beta', () => play('beta')]]) if (!only || only === name) run()
console.log('PASS towns natural room: ' + notes.join('; '))
