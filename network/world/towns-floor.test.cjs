// The floor of a town building's ground storey: blocks of its blueprint like
// any floor upstairs, in the town's paint, paid for, broken and mended alike.
// And a town saved when only what stood on it was a block (its ground floor was
// drawn, not built) gets it on the next turn: every block keeps the state it
// had by what and where it is, nobody pays for a floor that was there, and the
// plan is the one a new building has.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-floor.test.cjs
'use strict'
const assert = require('node:assert/strict')

const TIDE = 705, SECTION = 128
const stage = require('./fixtures/homes.cjs')({metal: 160, change: p => {
  p.towns.towns[1].paint = {...p.towns.towns[1].paint, [p.towns.tilesets.town.floor]: TIDE}
}})
const FLOOR = stage.towns.tilesets.town.floor
const {Fabric, packBlocks, unpackBlocks} = require(stage.out + '/check/masonry.js'), {flood} = require(stage.out + '/check/nav.js')
const text = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x)
const dump = (db, ...tables) => tables.map(t => [...db[t].iter()].map(text).sort())
/** A work as saved: its blocks, how many blows each takes, and what each is now. */
const read = (db, key) => {
  const plan = db.townPlan.key.find(key), blocks = unpackBlocks(plan.blocks)
  let state = ''
  for (let s = 0; s * SECTION < blocks.length; s++) state = state.padEnd(s * SECTION, '0') + (db.townBlocks.key.find(key + '/' + s)?.state ?? '')
  return {blocks, full: plan.full, state: state.padEnd(blocks.length, '0'), site: db.townSite.key.find(key), row: db.townWork.key.find(key)}
}
const buildings = db => [...db.townWork.iter()].filter(w => w.name !== 'road' && w.total)
const isGround = (db, w) => { const base = Math.min(...w.blocks.map(b => b.y)); return b => b.y === base && [FLOOR, TIDE].includes(b.id) }
const at = b => [b.id, b.x, b.y, b.z, b.turns].join()
/** Write what is read above back, whole. */
function save(db, w, blocks, full, state) {
  const key = w.row.key, n = blocks.length, count = f => [...state].filter(f).length
  db.townPlan.key.update({...db.townPlan.key.find(key), blocks: packBlocks(blocks), full})
  for (const s of [...db.townBlocks.iter()]) if (s.work === key) db.townBlocks.key.delete(s.key)
  const sections = Math.ceil(n / SECTION)
  // A section nothing stands in has no row, as a building going up has it.
  for (let s = 0; s < sections; s++) { const part = state.slice(s * SECTION, (s + 1) * SECTION)
    if (/[^0]/.test(part)) db.townBlocks.insert({key: key + '/' + s, roomId: w.row.roomId, work: key, section: s, state: part}) }
  db.townSite.key.update({...w.site, sections})
  db.townWork.key.update({...w.row, total: n, missing: count(c => c === '0'), hurt: [...state].filter((c, i) => c !== '0' && c !== full[i]).length, stamp: w.row.stamp + 1n})
}

// ---- 1. A new town ----
const old = stage.open('alpha'), {db} = old
const begun = w => !w.finished && w.missing && w.missing < w.total * .7
old.until('a building stands and another is half built', 30 * 60, () => old.clock > 300_000_000n && buildings(db).some(w => w.finished) && buildings(db).some(begun), old.books)
const price = id => stage.towns.blocks[id] ?? stage.towns.blocks[FLOOR]
let slabs = 0
for (const row of buildings(db)) {
  const w = read(db, row.key), ground = isGround(db, w), {minX, maxX, minZ, maxZ} = w.site, n = (maxX - minX + 1) * (maxZ - minZ + 1)
  const floor = w.blocks.filter(ground), id = row.town.endsWith('tide') ? TIDE : FLOOR
  assert.equal(floor.length, n, row.key + ' has a floor all over the ground'); assert.equal(new Set(floor.map(b => b.x + ',' + b.z)).size, n)
  assert.ok(floor.every(b => b.id === id && b.x >= minX && b.x <= maxX && b.z >= minZ && b.z <= maxZ))
  assert.ok(w.blocks.slice(0, n).every(ground), 'and it goes down first')
  assert.ok([...w.full.slice(0, n)].every(c => parseInt(c, 36) === price(FLOOR).hits), 'as hard as any floor')
  slabs += n
}
assert.ok(buildings(db).some(w => w.finished) && buildings(db).some(begun), 'some stand, and some are half built')

// ---- 2. The same town, saved before ----
// Its buildings without those blocks, some of what is left hurt and some gone.
const before = new Map(), fresh = new Map(), had = new Map()
old.lose(() => {
  for (const row of buildings(db)) {
    const w = read(db, row.key), ground = isGround(db, w), keep = w.blocks.map((b, i) => i).filter(i => !ground(w.blocks[i]))
    let state = keep.map(i => w.state[i])
    const up = state.map((c, i) => i).filter(i => state[i] !== '0')
    up.forEach((i, k) => { if (k % 7 === 3) state[i] = '1'; if (k % 11 === 5) state[i] = '0' })
    fresh.set(row.key, db.townPlan.key.find(row.key).blocks)
    save(db, w, keep.map(i => w.blocks[i]), keep.map(i => w.full[i]).join(''), state.join(''))
    had.set(row.key, read(db, row.key)); before.set(row.key, new Map(had.get(row.key).blocks.map((b, i) => [at(b), had.get(row.key).state[i]])))
  }
})
// One look, with nobody acting yet.
for (const t of ['folk', 'town']) for (const r of [...db[t].iter()]) db[t].key.update({...r, nextAt: old.clock + 60_000_000n})
const others = ['town', 'townStock', 'folk', 'npc', 'npcBody', 'training', 'hiring', 'felling', 'growth', 'burden', 'route'], kept = dump(db, ...others), roads = [...db.townWork.iter()].filter(w => w.name === 'road').map(w => text(read(db, w.key)))
const now = stage.open('alpha', {from: old})
now.run(0.5)
assert.deepEqual(dump(now.db, ...others), kept, 'stores, people, jobs, trees and orders are as they were: nothing is paid')
assert.deepEqual([...now.db.townWork.iter()].filter(w => w.name === 'road').map(w => text(read(now.db, w.key))), roads, 'and so are the roads')
let halfway = 0, whole = 0, hurt = 0, gone = 0
for (const [key, states] of before) {
  const w = read(now.db, key), was = had.get(key), ground = isGround(now.db, w)
  assert.equal(now.db.townPlan.key.find(key).blocks, fresh.get(key), key + ' is laid out as a new one is')
  assert.equal(w.full.length, w.blocks.length)
  w.blocks.forEach((b, i) => { if (ground(b)) return
    assert.equal(w.state[i], states.get(at(b)), key + ' keeps ' + at(b)); if (w.state[i] === '0') gone++; else if (w.state[i] !== w.full[i]) hurt++ })
  const n = w.blocks.filter(ground).length, down = w.blocks.filter((b, i) => ground(b) && w.state[i] !== '0').length
  assert.ok(w.blocks.every((b, i) => !ground(b) || w.state[i] === '0' || w.state[i] === w.full[i]), 'what lies of it is whole')
  assert.equal(down, was.row.finished ? n : Math.min(n, Math.floor(4 * n * (was.row.total - was.row.missing) / was.row.total)), key + ' has as much of it as was drawn')
  if (down === n) whole++; else halfway++
  assert.deepEqual([w.row.total, w.row.missing, w.row.hurt, w.row.finished], [was.row.total + n, was.row.missing + n - down, was.row.hurt, was.row.finished])
  assert.equal(w.site.sections, Math.ceil(w.blocks.length / SECTION))
  // Whoever could get about in it still can, by the same doors, steps and ladders, their feet as high.
  const catalog = new Map(stage.catalog.definitions.map(d => [d.id, d]))
  const walk = q => { const f = new Fabric(q.blocks, Uint8Array.from(q.full, c => parseInt(c, 36)), now.survey.spanOf)
    ;[...q.state].forEach((c, i) => f.set(i, parseInt(c, 36)))
    const base = Math.min(...q.blocks.map(b => b.y)), {minX, maxX, minZ, maxZ} = q.site
    return flood({solid: () => false, columns: (x, z) => ({base, spans: f.spansAt(x, z)})}, {x: minX - 2, z: minZ - 2, y: base},
      {inside: (x, z) => x >= minX - 3 && x <= maxX + 3 && z >= minZ - 3 && z <= maxZ + 3}).map(p => p.x + ',' + p.z + ',' + p.y).sort() }
  assert.ok(catalog.size && walk(w).length > 50); assert.deepEqual(walk(w), walk(was), key + ' is walked as it was')
}
assert.ok(halfway && whole && hurt && gone, [halfway, whole, hurt, gone].join())
// Once: another server finds nothing to do.
const all = ['townWork', 'townPlan', 'townSite', 'townBlocks'], done = dump(now.db, ...all)
const again = stage.open('alpha', {from: now})
again.run(0.5)
assert.deepEqual(dump(again.db, ...all), done, 'a second look changes nothing')

// ---- 3. On from there, every block at its price ----
const w = again, own = w.db
for (const t of ['folk', 'town']) for (const r of [...own[t].iter()]) own[t].key.update({...r, nextAt: w.clock})
w.run(1) // everything is mended before the next is begun
const [home] = buildings(own).filter(k => k.finished && k.name === 'hall')
w.until('the hall is whole again', 30 * 60, () => { const k = own.townWork.key.find(home.key); return !k.missing && !k.hurt }, w.books)
const hall = read(own, home.key), base = Math.min(...hall.blocks.map(b => b.y))
const downstairs = hall.blocks.findIndex(b => b.y === base && b.id === FLOOR && !hall.blocks.some(q => q !== b && q.x === b.x && q.z === b.z && q.y <= base + 1))
const upstairs = hall.blocks.findIndex(b => b.y === base + stage.towns.tilesets.town.storeyHeight && b.id === FLOOR && !hall.blocks.some(q => q.x === b.x && q.z === b.z && (q.y === b.y && q !== b || q.y === b.y + 1)))
assert.ok(downstairs >= 0 && upstairs >= 0)
assert.deepEqual(price(hall.blocks[downstairs].id), price(hall.blocks[upstairs].id))
for (const [what, i] of [['on the ground', downstairs], ['upstairs', upstairs]]) for (const [how, left] of [['is laid again', '0'], ['is mended', '1']]) {
  w.lose(() => { const h = read(own, home.key), s = [...h.state]; s[i] = left; save(own, h, h.blocks, h.full, s.join('')) })
  const state = () => read(own, home.key).state[i], paid = w.ledger.blocks
  assert.equal(state(), left)
  w.until('a tile ' + what + ' ' + how, 10 * 60, () => state() === hall.full[i], w.books)
  assert.ok(w.ledger.blocks > paid, 'and paid for')
}
for (const [key] of before) if (!had.get(key).row.finished) w.until(key + ' is finished', 40 * 60, () => own.townWork.key.find(key).finished, w.books)
console.log(`PASS floors: ${slabs} tiles of floor on the ground under ${before.size} buildings; ${whole} saved with all of it, ${halfway} with some, ${hurt} hurt and ${gone} missing blocks kept; a tile on the ground and one upstairs laid again and mended at the same price; ${w.ledger.blocks} blocks and ${w.ledger.ticks} ticks on the books`)
