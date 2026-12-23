// Outposts in a room (country.ts, townsfolk.ts expand): towns that build small halls
// outside their walls, staff them, bring things to them and hold them.
//   1. Both towns on both coast worlds, from their first second: each picks a place by
//      itself, pays for its ground and every block, begins with no road near it, lays one
//      from it afterwards, and fills its jobs from its own people. Every tick all seven
//      resources are accounted for (fixtures/homes.cjs), and nobody's feet jump at one.
//   2. The same load from the same spot, in the same room with the outpost and without
//      it: how long it takes to put down, once, in its own town's stores.
//   3. A doorway built shut: on to the next store that can be reached.
//   4. In ruins it takes nothing, and those posted there put it up again at its price.
//   5. Somebody at work down among its footings is walled in there: out by themselves, and it is finished.
//   6. A raid goes for one, and does it harm.
//   7. A room saved by a game without outposts keeps all it has, and gets them, whose
//      blocks all hold each other up from the first to the last (support.ts).
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-outposts.test.cjs [alpha|beta]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), raid = p => { p.towns.raid = {size: 2, first: 3600, for: 200} }
const {towns, check, open, out} = homes({gather: true, coast: true, outposts: true, change: raid})
// The same, where no block stands with nothing to hold it up.
const weighty = p => { raid(p); for (const [id, b] of Object.entries(p.towns.blocks)) Object.assign(b, {strength: 6}, +id >= 710 && +id <= 719 ? {bears: false} : {}) }
const {groundAt, hallAt, roadAt, unpackWay} = require(out + '/check/country.js'), {SECTION, packBlocks, unpackBlocks} = require(out + '/check/masonry.js')
const {spanOf} = require(out + '/check/survey.js'), rules = towns.outposts, notes = [], off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
check(towns)
const cell = v => Math.floor(v + 0.5)
const seconds = w => Number(w.clock / 1_000_000n)
const rowsOf = (w, name) => [...w.db.outpost.iter()].filter(o => o.town === w.room + '/' + name).sort((a, b) => a.n - b.n)
const workOf = (w, name, index) => w.db.townWork.key.find(w.room + '/' + name + '/' + index)
const postedAt = (w, name, n) => w.people(name).filter(f => w.db.posted.key.find(f.key)?.work === w.room + '/' + name + '/' + hallAt(n))
const loadOf = (w, key) => { const f = w.db.folk.key.find(key), b = w.db.burden.key.find(key); return f.gold ? ['gold', f.gold] : f.wood ? ['wood', f.wood] : b?.amount ? [b.resource, b.amount] : undefined }

function play(room) {
  // ---- 1. From the first second ----
  const w = open(room), {db} = w, names = w.sites.map(s => s.name), begun = new Map(), stood = new Map(), waited = new Map(), looked = new Map(), feet = new Map(), put = {}
  let steepest = 0, watched = 0
  const {sceneOf} = w.api.inside
  const watch = () => {
    w.books()
    const rows = [...db.outpost.iter()]
    for (const o of rows) if (!begun.has(o.key)) {
      const name = o.town.split('/')[1], others = [...w.sites.map(s => ({faction: s.name, hall: true, x: s.site.x + s.site.size / 2, z: s.site.z + s.site.size / 2})), ...rows.filter(p => p !== o).map(p => ({...p, faction: p.town.split('/')[1]}))]
      begun.set(o.key, seconds(w))
      // The hall itself stands in the middle of its town, give or take a street.
      for (const p of others) assert.ok(off(p, o) >= rules.apart - (p.hall ? 24 : 0), o.key + ' is clear of ' + p.faction)
      assert.ok(others.some(p => p.faction === name && off(p, o) <= rules.far + (p.hall ? 24 : 0)), 'and in reach of its own')
      assert.ok(rowsOf(w, name).length <= rules.most)
      const roads = [...db.townPlan.iter()].filter(p => p.key.startsWith(o.town + '/') && db.townWork.key.find(p.key).name === 'road').flatMap(p => unpackBlocks(p.blocks))
      assert.ok(roads.every(c => Math.hypot(c.x - o.doorX, c.z - o.doorZ) > 25), 'no road leads there')
    }
    // Its road is begun soon after it stands, whoever is about.
    for (const o of rows) {
      const name = o.town.split('/')[1], hall = workOf(w, name, hallAt(o.n))
      if (hall?.finished && !stood.has(o.key)) stood.set(o.key, seconds(w))
      if (stood.has(o.key) && !waited.has(o.key) && workOf(w, name, roadAt(o.n))) waited.set(o.key, seconds(w) - stood.get(o.key))
    }
    // Land is searched for no sooner again than the game says, and never by two towns in one turn.
    for (const {name} of w.sites) {
      const row = db.training.key.find(room + '/' + name + '/scout'), was = looked.get(name)
      if (!row || was?.until === row.until) continue
      looked.set(name, {until: row.until, n: (was?.n ?? 0) + 1})
      if (was) assert.ok(row.until - was.until >= BigInt(rules.again) * 1_000_000n, name + ' looks again too soon')
    }
    // How high everybody's feet are who is at one: they go up no faster than a jump, or two steps along a slope.
    if (!rows.length) return
    let scene
    for (const f of db.folk.iter()) {
      const b = db.npcBody.key.find(f.key), o = b && rows.find(o => Math.max(Math.abs(b.x - o.x), Math.abs(b.z - o.z)) < 14)
      if (!o || !db.npc.key.find(f.key)?.health) { feet.delete(f.key); continue }
      scene ??= sceneOf(w.host, room, true)
      // A road is laid out under whoever is on its way (townsfolk.ts clear): theirs is still from the ground up until they move.
      const col = scene.columns(cell(b.x), cell(b.z)), y = col && b.y > col.base - 1.5 ? b.y : groundAt(room, w.seed, cell(b.x), cell(b.z)) + b.y, was = feet.get(f.key)
      if (was !== undefined && !b.vy) { steepest = Math.max(steepest, y - was); watched++ }
      feet.set(f.key, y)
    }
    for (const f of db.posted.iter()) {
      const now = loadOf(w, f.key), was = put[f.key], name = f.town.split('/')[1]
      if (was && !now && db.npc.key.find(f.key)?.health) {
        const b = db.npcBody.key.find(f.key), at = rows.find(o => cell(b.x) >= o.minX && cell(b.x) <= o.maxX && cell(b.z) >= o.minZ && cell(b.z) <= o.maxZ)
        if (at) { assert.equal(at.town, f.town); w.ledger['at ' + name] = (w.ledger['at ' + name] ?? 0) + 1 }
      }
      put[f.key] = now
    }
  }
  const jobs = Object.values(rules.jobs).length / names.length
  w.until('an outpost each, with its road and its people', 2600, () => names.every(n => {
    const at = i => workOf(w, n, i)?.finished
    return at(hallAt(0)) && at(roadAt(0)) && postedAt(w, n, 0).length >= jobs && w.ledger['at ' + n] >= 3
  }), watch)
  const took = seconds(w)
  for (const n of names) {
    const [o] = rowsOf(w, n), roles = postedAt(w, n, 0).map(f => w.unit(n, f.unit).role).sort()
    assert.deepEqual(roles, ['militia', 'worker']); assert.ok(postedAt(w, n, 0).every(f => w.ledger.fees.get(f.key) === 1), 'who learnt their job for its price')
    assert.ok(!workOf(w, n, hallAt(0)).missing)
    const road = unpackBlocks(db.townPlan.key.find(room + '/' + n + '/' + roadAt(0)).blocks)
    assert.ok(off(road[0], {x: o.doorX, z: o.doorZ}) < 12, 'its road goes out from its door')
    assert.deepEqual(unpackWay(o.way).at(-1), {x: o.doorX, z: o.doorZ})
  }
  assert.ok(watched > 1000 && steepest <= 1.5, 'nobody is lifted there: ' + steepest)
  assert.ok(waited.size >= names.length && Math.max(...waited.values()) <= 60, 'no road waits for people to be out of its way: ' + [...waited.values()])
  const looks = Math.max(...[...looked.values()].map(l => l.n))
  assert.ok(looks <= took / rules.again && looks < 12, 'few searches: ' + looks)

  // ---- 2. The same load, with it and without ----
  const again = change => { const v = open(room, {from: w}); v.lose(() => change?.(v)); return v }
  const razed = (v, name, n) => { v.raze(workOf(v, name, hallAt(n))) }
  /** Without its outposts, as if it had never begun any. */
  const hallOnly = v => { for (const o of [...v.db.outpost.iter()]) { v.db.outpost.key.delete(o.key); for (const i of [hallAt(o.n), roadAt(o.n)]) {
      const key = o.town + '/' + i
      for (const t of ['townWork', 'townPlan', 'townSite']) v.db[t].key.delete(key)
      for (const b of [...v.db.townBlocks.iter()]) if (b.work === key) v.db.townBlocks.key.delete(b.key) } }
    for (const p of [...v.db.posted.iter()]) v.db.posted.key.delete(p.key)
    for (const t of [...v.db.training.iter()]) if (t.key.endsWith('/scout')) v.db.training.key.update({...t, unit: 'scout:x:none', until: v.clock + 3_600_000_000n}) }
  /** Of all that grows or lies there for a town, what an outpost of its own is worth most to. */
  function worth(n) {
    const {trees, deposits, site} = w.sites.find(s => s.name === n), hall = {x: site.x + site.size / 2, z: site.z + site.size / 2}
    const all = [...trees.filter(t => off(t, site.mine) > 4).map(t => ({...t, what: 'wood'})), ...deposits.map(d => ({x: d.x, z: d.z, what: towns.deposits[d.kind].resource}))]
    const by = rowsOf(w, n).filter(o => workOf(w, n, hallAt(o.n)).finished && postedAt(w, n, o.n).length).flatMap(o => all.map(s => ({...s, o, less: off(s, hall) - off(s, {x: o.doorX, z: o.doorZ})})))
    return by.sort((p, q) => q.less - p.less)[0]
  }
  /** How long somebody takes to put a full load down who has it in hand at that spot. */
  function carry(v, name, key, spot, what) {
    const b = v.db.npcBody.key.find(key), f = v.db.folk.key.find(key)
    v.lose(() => {
      v.db.npcBody.key.update({...b, x: spot.x, z: spot.z, y: 0, vy: 0, grip: 0}); v.db.npc.key.update({...v.db.npc.key.find(key), x: spot.x, z: spot.z})
      v.db.folk.key.update({...f, job: '', at: '', tries: 0, leg: 0, gold: 0, wood: what === 'wood' ? towns.load : 0, nextAt: 0n}); v.db.route.key.delete(key)
      v.db.burden.key.delete(key)
      if (what !== 'wood') v.db.burden.insert({...[...w.db.burden.iter()][0], key, resource: what, amount: towns.load})
    })
    const from = seconds(v), start = v.clock, other = names.find(n => n !== name)
    v.until('a load of ' + what + ' put down', 300, () => !loadOf(v, key), v.books)
    const at = v.db.npcBody.key.find(key)
    // Whose it is, and that it went in once, is on the books, which would not add up otherwise.
    assert.ok(v.ledger.ticks > 0 && from <= seconds(v) && other)
    return {ticks: Number((v.clock - start) / 50_000n), at}
  }
  const times = []
  for (const n of names) {
    const {o, what, ...spot} = worth(n), worker = postedAt(w, n, o.n).find(f => w.unit(n, f.unit).role === 'worker'), scene = sceneOf(w.host, room, true), beside = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([x, z]) => ({x: spot.x + x, z: spot.z + z})).find(c => !scene.solid(c.x, c.z) && !scene.columns(c.x, c.z))
    const near = carry(again(), n, worker.key, beside, what), hall = carry(again(hallOnly), n, worker.key, beside, what)
    const inside = b => cell(b.x) >= o.minX && cell(b.x) <= o.maxX && cell(b.z) >= o.minZ && cell(b.z) <= o.maxZ
    assert.ok(inside(near.at) && !inside(hall.at)); assert.ok(near.ticks < hall.ticks, 'sooner by the outpost: ' + near.ticks + ' against ' + hall.ticks)
    times.push(n + ' with ' + what + ' ' + near.ticks + ' ticks, not ' + hall.ticks)

    // ---- 3. Its doorway built shut ----
    const shut = again(v => {
      const key = room + '/' + n + '/' + hallAt(o.n), plan = v.db.townPlan.key.find(key), all = unpackBlocks(plan.blocks), over = new Map(), more = []
      for (const b of all) { const k = b.x + ',' + b.z; over.set(k, [...over.get(k) ?? [], spanOf(b)]) }
      for (let x = o.minX; x <= o.maxX; x++) for (let z = o.minZ; z <= o.maxZ; z++) {
        const spans = over.get(x + ',' + z); if (!spans || [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, j]) => over.has((x + i) + ',' + (z + j)))) continue
        for (const y of [o.base, o.base + 1]) if (spans.every(s => s.hi <= y + 1e-6 || s.lo >= y + 1)) more.push({id: 700, x, y, z, turns: 0})
      }
      assert.ok(more.length >= 2, 'a doorway to fill')
      const blocks = [...all, ...more], full = plan.full + more.map(() => '5').join('')
      let state = ''; for (let s = 0; s * SECTION < all.length; s++) state += v.db.townBlocks.key.find(key + '/' + s).state
      state += more.map(() => '5').join('')
      for (let s = 0; s * SECTION < blocks.length; s++) { const part = {...v.db.townBlocks.key.find(key + '/0'), key: key + '/' + s, section: s, state: state.slice(s * SECTION, (s + 1) * SECTION)}
        if (v.db.townBlocks.key.find(part.key)) v.db.townBlocks.key.update(part); else v.db.townBlocks.insert(part) }
      v.db.townPlan.key.update({...plan, blocks: packBlocks(blocks), full}); const k = v.db.townWork.key.find(key); v.db.townWork.key.update({...k, total: blocks.length, stamp: k.stamp + 1n})
      for (const f of postedAt(v, n, o.n)) if (f.key !== worker.key) v.db.npc.key.update({...v.db.npc.key.find(f.key), health: 0})
    })
    const round = carry(shut, n, worker.key, beside, what)
    assert.ok(!inside(round.at) && off(round.at, o) > 25, 'not through a wall'); assert.ok(round.ticks < 2 * hall.ticks + 600, 'and on to the hall: ' + round.ticks)

    // ---- 4. In ruins ----
    const v = again(); razed(v, n, o.n)
    const home = carry(v, n, worker.key, beside, what); assert.ok(!inside(home.at), 'ruins take nothing')
    v.until('its own people put it up again', 1500, () => { const k = workOf(v, n, hallAt(o.n)); return k.finished && !k.missing }, v.books)
    assert.ok(inside(carry(v, n, worker.key, beside, what).at), 'and it takes loads once more')
  }

  // ---- 5. Walled in below it ----
  const v = again(), key = names.flatMap(n => rowsOf(w, n).slice(0, 1).map(o => ({n, o})))
    .map(({n, o}) => ({n, o, hole: under(o, unpackBlocks(w.db.townPlan.key.find(room + '/' + n + '/' + hallAt(o.n)).blocks))})).find(k => k.hole)
  assert.ok(key, 'a wall on its footings')
  const {n, o, hole} = key, id = room + '/' + n + '/' + hallAt(o.n), down = postedAt(v, n, o.n).find(f => v.unit(n, f.unit).role === 'worker'), [, at] = hole.cells
  v.lose(() => {
    const out = new Set(hole.out)
    for (const b of [...v.db.townBlocks.iter()]) if (b.work === id) v.db.townBlocks.key.update({...b, state: [...b.state].map((c, i) => out.has(b.section * SECTION + i) ? '0' : c).join('')})
    const k = v.db.townWork.key.find(id); v.db.townWork.key.update({...k, missing: out.size, stamp: k.stamp + 1n})
    v.db.npcBody.key.update({...v.db.npcBody.key.find(down.key), x: at.x, z: at.z, y: o.base - 1, vy: 0, grip: 0}); v.db.npc.key.update({...v.db.npc.key.find(down.key), x: at.x, z: at.z})
    v.db.folk.key.update({...v.db.folk.key.find(down.key), job: '', at: '', tries: 0, leg: 0, nextAt: 0n}); v.db.route.key.delete(down.key)
  })
  const since = seconds(v)
  v.until('they are out, and it is whole', 600, () => !v.db.townWork.key.find(id).missing && v.db.npcBody.key.find(down.key)?.y !== o.base - 1, v.books)
  assert.ok(v.db.npc.key.find(down.key).health, 'alive'); notes.push('out from under one and it whole after ' + (seconds(v) - since) + ' s')
  notes.push(room + ': an outpost each by ' + [...begun.values()].slice(0, 2).join(' and ') + ' s, staffed by ' + took + ' s; ' + times.join(', '))
  return w
}

/** Three cells in a row along a wall that goes on over them, and the blocks of its lowest course and its footing there. */
function under(o, blocks) {
  const at = new Map(); blocks.forEach((b, i) => { const k = b.x + ',' + b.z; at.set(k, [...at.get(k) ?? [], {...spanOf(b), i}]) })
  const low = (x, z) => (at.get(x + ',' + z) ?? []).filter(s => s.hi <= o.base + 1), tall = (x, z) => [o.base - 1, o.base, o.base + 1].every(y => (at.get(x + ',' + z) ?? []).some(s => s.lo === y && s.hi === y + 1))
  for (let x = o.minX + 2; x <= o.maxX - 2; x++) for (let z = o.minZ + 2; z <= o.maxZ - 2; z++) for (const [i, j] of [[1, 0], [0, 1]]) {
    const cells = [-1, 0, 1].map(k => ({x: x + k * i, z: z + k * j}))
    if (cells.every(c => tall(c.x, c.z) && low(c.x, c.z).every(s => s.lo >= o.base - 1)) && [-1, 1].every(k => low(x + k * j, z + k * i).length)) return {cells, out: cells.flatMap(c => low(c.x, c.z).map(s => s.i))}
  }
}

/** A raid that goes for an outpost: with the first one behind them, the next is for what stands outside. */
function raided(w) {
  const v = open(w.room, {from: w}), [a, b] = w.sites.map(s => s.name)
  v.lose(() => {
    for (const n of [a, b]) {
      const t = v.town(n); v.db.town.key.update({...t, gold: 3000, wood: 3000, raids: 1, raidAt: v.clock})
      const stock = [...v.db.townStock.iter()].find(s => s.town === t.key && s.resource === 'metal'); if (stock) v.db.townStock.key.update({...stock, amount: 600})
    }
  })
  let hurt
  v.until('a raid on an outpost', 1500, () => { hurt = [...v.db.townWork.iter()].find(k => k.index >= 1000 && k.name === rules.building && k.finished && (k.hurt || k.missing)); return !!hurt }, v.books)
  notes.push('a raid reached ' + hurt.key)
}

/** A room of the game before it had outposts, on the day it gets them, and blocks that fall when nothing holds them. */
function saved(room) {
  const old = homes({gather: true, coast: true, change: raid}).open(room); old.run(1100, old.books)
  const w = homes({gather: true, coast: true, outposts: true, change: weighty}).open(room, {from: old}), keep = db => ({blocks: [...db.townBlocks.iter()].map(s => [s.key, s.state]), folk: [...db.folk.iter()].map(f => [f.key, f.unit, f.town]), works: [...db.townWork.iter()].map(k => [k.key, k.finished, k.total]),
    plans: [...db.townPlan.iter()].map(p => [p.key, p.blocks, p.full]), stumps: [...db.felling.iter()].map(f => [f.key, f.left])}), was = keep(w.db), had = w.sites.map(s => w.stores(s.name))
  w.run(0.1)
  assert.deepEqual(keep(w.db), was, 'all of it is kept'); assert.deepEqual(w.sites.map(s => w.stores(s.name)), had)
  w.until('outposts there too', 1500, () => w.sites.every(({name}) => workOf(w, name, hallAt(0))?.finished), () => {
    w.books(); assert.equal(w.db.townFall.count(), 0, 'and none of it falls')
    for (const [key, state] of was.blocks) if (!w.db.townBlocks.key.find(key)) assert.fail('no block of it is taken up: ' + key + state)
  })
  for (const [key, blocks, full] of was.plans) { const p = w.db.townPlan.key.find(key); assert.ok(p.blocks === blocks && p.full === full, 'laid as it was: ' + key) }
  const by = seconds(w); w.run(60, w.books); assert.equal(w.db.townFall.count(), 0)
  for (const {name} of w.sites) assert.ok(!workOf(w, name, hallAt(0)).missing)
  notes.push('a saved ' + room + ' has them by ' + by + ' s, and they stand by themselves')
}

const only = process.argv[2], rooms = ['alpha', 'beta'].filter(r => !only || r === only)
for (const room of rooms) { const w = play(room); if (room === rooms[0]) raided(w) }
saved(rooms[rooms.length - 1])
console.log('PASS outposts in a room: ' + notes.join('; '))
