// A block laid where somebody's lost mount stands (index.ts lift, townsfolk.ts laying), in a room and by a real
// worker's stroke. How tall a mount is, is what it is when it walks: a seat no higher than anybody's head makes it
// no shorter than anybody.
//   1. At the bottom of a hole, under what is too low for all of it but not for its seat: it isn't lifted into that.
//      What is over it comes down first, and it comes up with the block after.
//   2. With just enough room over it, it comes up at once and nothing comes down.
//   3. One whose seat is higher than anybody's head: nothing is laid into the top of it either.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-lift.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const kind = seat => ({pace: 1.5, seat, tall: Math.min(2.9, seat + 1), health: 8, rider: 75, skittish: true, regard: 10})
const {towns, out, open} = homes({change: p => { p.ridables = {kinds: {steed: kind(1.4), giraffe: kind(2.2)}}; p.towns.start = {gold: 9000, wood: 9000, built: 2, workers: 3}; p.towns.raid.first = 3600 }})
const {packBlocks} = require(out + '/check/masonry.js'), {spanOf} = require(out + '/check/survey.js'), TALL = 1.8
const w = open('alpha'), {db, api} = w; w.run(2)
for (const t of ['folk', 'town']) for (const r of [...db[t].iter()]) db[t].key.update({...r, nextAt: w.clock + 9_000_000_000n})
const work = w.works('ember', 'hall')[0].key, worker = w.people('ember', 'worker')[0], site = db.townSite.key.find(work)
const {base} = w.sites.find(t => t.name === 'ember').site, x = (site.minX + site.maxX) >> 1, z = (site.minZ + site.maxZ) >> 1
const cube = 700, slab = 702   // a whole cell, and a quarter of one, down from the bottom of its cell

/** Only these stand of it, the first of them still to be laid, with one of a kind in its cell. */
function set(cells, name) {
  const blocks = cells.map(([id, dx, y, dz]) => ({id, x: x + dx, y: base + y, z: z + dz, turns: 0})), hits = blocks.map(b => towns.blocks[b.id].hits.toString(36))
  w.lose(() => {
    db.townPlan.key.update({...db.townPlan.key.find(work), blocks: packBlocks(blocks), full: hits.join('')})
    for (const b of [...db.townBlocks.iter()]) if (b.work === work) db.townBlocks.key.delete(b.key)
    db.townBlocks.insert({key: work + '/0', roomId: 'alpha', work, section: 0, state: '0' + hits.slice(1).join('')})
    db.townSite.key.update({...db.townSite.key.find(work), sections: 1})
    const row = db.townWork.key.find(work); db.townWork.key.update({...row, total: blocks.length, missing: 1, hurt: 0, finished: true, stamp: row.stamp + 1n})
  })
  db.ridable.key.delete('alpha/lost')
  db.ridable.insert({key: 'alpha/lost', roomId: 'alpha', kind: name, faction: '', home: '', parked: false, keeper: '', rider: '', x, z, y: base, vy: 0, crouch: false, grip: 0, fx: 0, fz: 1,
    spotX: x, spotZ: z, health: 8, owed: 0, readyAt: 0n, downUntil: 0n, fears: '', placed: -1, until: 0n, revision: 0})
  return blocks
}
const steed = () => db.ridable.key.find('alpha/lost'), stands = i => db.townBlocks.key.find(work + '/0').state[i] !== '0', paid = () => w.town('ember').wood + w.town('ember').gold
function stroke(i) {
  db.npcBody.key.update({...db.npcBody.key.find(worker.key), x: x + 2, z, y: base, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n})
  w.clock += 100_000n; const ctx = w.timer(w.clock)
  api.inside.perform(ctx, api.inside.characterOf(ctx, 'npc:' + worker.key), {act: 'work', task: {on: 'block', work, block: i}})
}
/** None of it in anything that stands. */
const clear = (blocks, tall) => blocks.every((b, i) => { const s = spanOf(b), r = steed()
  return !stands(i) || Math.abs(b.x - r.x) >= 0.79 || Math.abs(b.z - r.z) >= 0.79 || s.lo >= r.y + tall - 1e-6 || s.hi <= r.y + 1e-6 })
/** One stroke after another, as long as each only pushes it about within its hole; nowhere is it in anything. */
function strokes(blocks, tall) {
  const state = () => db.townBlocks.key.find(work + '/0').state, was = state()
  for (let n = 0; n < 12 && state() === was; n++) { stroke(0); assert.ok(clear(blocks, tall), 'in none of it') }
}
const round = [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([i, j]) => [[cube, i, 0, j], [cube, i, 1, j]])

let blocks = set([[cube, 0, 0, 0], ...round, [slab, 0, 3, 0]], 'steed'); const top = blocks.length - 1, before = paid()
assert.ok(spanOf(blocks[top]).lo - spanOf(blocks[0]).hi > 1.4 && spanOf(blocks[top]).lo - spanOf(blocks[0]).hi < TALL)
strokes(blocks, TALL)
assert.ok(!stands(0) && !stands(top) && steed().y === base && paid() === before, 'what is over it comes down first, and nothing is laid or paid for yet')
strokes(blocks, TALL)
assert.ok(stands(0) && steed().y === spanOf(blocks[0]).hi && paid() < before, 'then it comes up with the block')

blocks = set([[cube, 0, 0, 0], ...round, [cube, 0, 3, 0]], 'steed'); strokes(blocks, TALL)
assert.ok(stands(0) && stands(top) && steed().y === spanOf(blocks[0]).hi, 'room enough')

blocks = set([[cube, 0, 2, 0], [cube, 5, 2, 0]], 'giraffe'); strokes(blocks, 2.2)
assert.ok(stands(0), 'and once it is out of there, it is laid')
console.log('PASS towns lift: a low ceiling comes down before one is lifted, room enough is used, and nothing is laid into a tall one')
