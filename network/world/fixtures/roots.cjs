// Roots (country.ts rootAt), without a room: a town's hall or an outpost of its own, the roads
// that start there and the buildings along them, and all that must be so of any of it, whichever root it is at.
// There is one of everything here for both: whatever is true of the roads of an outpost is true of a town's.
//   const {posted, rooted} = require('./fixtures/roots.cjs')(homes, room)
//   posted(seed, here, all, wants)   an outpost where a town would put one: {row, raised, site}, or undefined
//   rooted(seed, here, all, rows)    a town with those: grow(name, post?, aside?, square?) adds a building at a root, held to everything below; aside: rows with ground of theirs that it keeps off,
//                                  square: where it has to be, such as inside the town's wall
'use strict'
const assert = require('node:assert/strict')

module.exports = ({towns, out}, room = 'alpha') => {
  const load = name => require(out + '/check/' + name + '.js')
  const c = load('country'), {gradeAt, landChunk, shapeOf, terrainPaintOf, size, spanOf} = load('survey'), {findPath, standAt} = load('nav'), {NONE, Support} = load('support'), streets = load('streets')
  const {SLAB, INPUT_SCALE, STEP, cellOf, climb} = load('walk'), {LEVEL, SIDES} = load('grades'), {some} = load('seeking')
  const key = o => o.x + ',' + o.z, cellAt = k => { const [x, z] = k.split(',').map(Number); return {x, z} }, ground = seed => (x, z) => c.groundAt(room, seed, x, z)
  const slowly = seeking => { for (;;) { const found = some(seeking, 700); if (found) return found.value } }

  /** How high the ground is anywhere, as it is drawn: each square between four cells in two triangles, split from its first corner to the far one. */
  const drawn = (h, x, z) => {
    const x0 = Math.floor(x), z0 = Math.floor(z), a = x - x0, b = z - z0, o = h(x0, z0), far = h(x0 + 1, z0 + 1)
    return a >= b ? o + (h(x0 + 1, z0) - o) * a + (far - h(x0 + 1, z0)) * b : o + (h(x0, z0 + 1) - o) * b + (far - h(x0, z0 + 1)) * a
  }
  /** The lowest and highest of it under one cell. Half a cell apart is every corner those triangles have there. */
  const under = (h, x, z) => { const all = [-0.5, 0, 0.5].flatMap(i => [-0.5, 0, 0.5].map(j => drawn(h, x + i, z + j))); return {low: Math.min(...all), high: Math.max(...all)} }
  /** What a work has over each cell, as townsfolk.ts keeps it. */
  const lows = cubes => c.underPlan(cubes)
  const cellarDepth = row => { const plan = towns.structures[c.structureAt(row)]; return plan?.basement ? plan.basement.height ?? towns.tilesets[plan.tileset].storeyHeight : 0 }
  /** Every block with a price, and what a town paints it as. */
  const priced = new Set(Object.keys(towns.blocks).flatMap(id => [+id, ...towns.towns.map(t => t.paint?.[id])]))
  /** What stands in one place: every block has a price, none is in another, all have a way down to the ground, and what is lowest
   * over a cell stands on the ground at its lowest there, corners and edges too, or in it. */
  function solid(seed, here, works, base, before = new Set()) {
    const h = ground(seed), spans = new Map(), pieces = new Map(), cellars = new Map()
    // Only a real authored, below-grade full-lot cellar may go below native footing.
    // Rows are carried into held() as well as the initial hall/wall checks.
    for (const {row} of works) {
      const name = row && c.structureAt(row), plan = name && towns.structures[name];
      if (!plan?.basement || streets.isStreet(row.name)) continue;
      const floor = row.base - (plan.basement.height ?? towns.tilesets[plan.tileset].storeyHeight);
      const front=row.doorZ>row.maxZ?0:row.doorX>row.maxX?1:row.doorZ<row.minZ?2:3, turned=front & 1, tile=towns.tilesets[plan.tileset].tileSize;
      const wide=(turned?plan.depth:plan.width)*tile, long=(turned?plan.width:plan.depth)*tile;
      // The outpost reserves a square plot larger than some authored halls.
      // Its building sits against the door-facing edge, centered crosswise,
      // as in the engine's lie(); the unused apron is not a cellar.
      const x0=front===1?row.maxX+1-wide:front===3?row.minX:row.x-(wide>>1), z0=front===0?row.maxZ+1-long:front===2?row.minZ:row.z-(long>>1);
      assert(x0>=row.minX && z0>=row.minZ && x0+wide-1<=row.maxX && z0+long-1<=row.maxZ, 'cellar inside its reserved lot');
      for (let x=x0;x<x0+wide;x++) for(let z=z0;z<z0+long;z++) {
        const k = key({x,z}); assert(!cellars.has(k), 'cellar footprints cannot overlap'); cellars.set(k, floor);
      }
    }
    for (const o of works.flatMap(w => w.cubes)) {
      assert.ok(priced.has(o.id), 'a block with a price: ' + o.id)
      if (terrainPaintOf(o.id)) { assert.equal(o.y,Math.round(h(o.x,o.z)),'paint is on native ground'); continue }
      const span = spanOf(o), list = spans.get(key(o)) ?? []
      if (span.hi - span.lo >= 0.5) for (const s of list) assert.ok(s.hi - s.lo < 0.5 || s.hi <= span.lo + 1e-6 || s.lo >= span.hi - 1e-6, 'none in another: ' + JSON.stringify([o, s]))
      spans.set(key(o), [...list, span]); pieces.set(key(o), [...pieces.get(key(o)) ?? [], {x: o.x, z: o.z, lo: span.lo, hi: span.hi, strength: 6, bears: true, there: true}])
    }
    let feet = 0
    if (towns.grades) for (const [k, list] of spans) {
      if (before.has(k) && !cellars.has(k)) continue // laid by the rules of its time
      const {x, z} = cellAt(k), {low} = under(h, x, z), foot = Math.min(...list.map(s => s.lo))
      assert.ok(foot <= low + 1e-6, 'down to the lowest ground under it: ' + (foot - low) + ' over it at ' + k)
      const floor = cellars.get(k)
      if (floor !== undefined) {
        // The cellar floor is the authored plane, regardless of terrain height.
        // Only its ordinary slab thickness may extend farther down. If native
        // ground lies below that plane, normal bearing foundation is allowed.
        assert.ok(list.some(s => s.hi === floor && s.lo === floor - SLAB), 'exact cellar floor at ' + k + ': ' + floor)
        assert.ok(foot >= Math.min(Math.floor(low + 1e-6), floor - SLAB) - 1e-6, 'no extra excavation below the cellar at ' + k)
        cellars.delete(k)
      } else feet += foot < low - 1
    }
    assert.equal(feet, 0, 'and none further down outside an authored cellar'); assert.equal(cellars.size, 0, 'every authored cellar cell has its exact floor')
    const support = new Support((x, z) => pieces.get(x + ',' + z) ?? [], (x, z) => base(x, z) ?? here.site.base)
    for (const list of pieces.values()) for (const p of list) assert.ok(support.cost(p) < NONE, 'every block of it has a way down to the ground')
    return spans
  }
  /** Where somebody in a cell has their feet: on what is there, half way up a stair, or on the ground. */
  const stands = (town, spans, {x, z}) => { const list = spans.get(x + ',' + z); return list ? standAt({solid: () => false, columns: () => ({base: town.raised(x, z), spans: list})}, x, z, town.paved(x, z) === Infinity ? Math.max(...list.map(s => (s.lo + s.hi) / 2)) : town.paved(x, z) ?? 0) : 0 }
  /** Somebody on foot, a tick at a time, straight at each cell of a way: how many ticks. Never more than a step up or down in one. */
  function walked(seed, way, from, spans, town) {
    const h = ground(seed), land = (x, z) => landChunk(room, seed, Math.floor(x / size), Math.floor(z / size))
    const on = {solid: (x, z) => land(x, z).solid.has(x + ',' + z), slopes: (x, z) => gradeAt(land(x, z).surface, x, z), columns: (x, z) => { const s = spans.get(x + ',' + z); return s && {base: town.raised(x, z), spans: s} }}
    const feetAt = m => on.columns(cellOf(m.x), cellOf(m.z)) ? m.y : drawn(h, m.x, m.z) + m.y
    let me = {...from}, was = feetAt(me), ticks = 0
    for (const n of way) for (let i = 0; ; i++) {
      const x = n.x - me.x, z = n.z - me.z, far = Math.hypot(x, z)
      if (far < 0.05) break
      assert.ok(i < 40, 'nothing in the way at ' + key(n))
      me = climb(me.x, me.z, me.y, x / far * INPUT_SCALE, z / far * INPUT_SCALE, on.solid, on.columns, undefined, Math.min(far, STEP), on.slopes)
      const feet = feetAt(me); assert.ok(Math.abs(feet - was) <= (towns.grades ? 0.37 : 0.45), // where a road just lies on the ground, as near as that is level
         'no jump up or down: ' + JSON.stringify({seed, was, feet, me, n}))
      was = feet; ticks++
    }
    return ticks
  }

  function posted(seed, here, all, wants) {
    const posts = all.map(t => ({faction: t.name, x: t.site.x + t.site.size / 2, z: t.site.z + t.site.size / 2, door: {x: t.site.x + t.plan.muster.x, z: t.site.z + t.plan.muster.z}, hall: true, stands: true}))
    const found = c.chooseOutpost(room, seed, here, posts, wants, c.landFor(room, seed, here, all), [])
    if (found) assert.deepEqual(slowly(c.seekingOutpost(room, seed, here, posts, wants, c.landFor(room, seed, here, all), [])), found, 'the same a little at a time')
    return found
  }

  /** A town with what stands outside it, everything built. */
  function rooted(seed, here, all, had = []) {
    const h = ground(seed), works = had.map(o => ({row: o.row, cubes: o.raised.cubes, spots: o.raised.spots, road: o.road?.cubes}))
    const town = () => {
      const blocks = new Map(works.flatMap(w => [...w.cubes ? [[c.hallAt(w.row.n), lows(w.cubes)]] : [], ...w.road ? [[c.roadAt(w.row.n), lows(w.road)]] : []]))
      return c.withOutposts(here, works.map(w => w.row), work => blocks.get(work), h)
    }
    const tally = {lots: 0, roads: 0, paths: 0, stairs: 0, fences: 0, footing: 0, raisedUp: 0, ticks: 0, far: 0}
    const rootOf = post => c.rootAt(room, seed, town(), post && c.outpostsOf(town()).find(o => o.n === post.n))
    const others = now => all.map(t => t === here ? now : t)

    function grow(name, post, aside = [], square = undefined) {
      const now = town(), whole = rootOf(post), old = [...works]
      if (!whole) return undefined
      const root = square ? {...whole, near: (x, z) => whole.near(x, z) && x >= square.x && z >= square.z && x < square.x + square.size && z < square.z + square.size} : whole
      const rows = c.chooseLot(room, seed, now, others(now), root, name, aside)
      if (!rows) return undefined
      assert.deepEqual(slowly(c.seekingLot(room, seed, now, others(now), root, name, aside)), rows, 'the same a little at a time')
      // ---- What is planned: a way first, and at the end of it the building ----
      const lot = rows.at(-1), laid = rows.slice(0, -1), first = Math.max(c.LOT, ...old.filter(w => w.row.name).map(w => w.row.n + 1))
      assert.equal(lot.name, name); assert.deepEqual(rows.map(r => r.n), rows.map((_, i) => first + i)); assert.ok(rows.every(r => r.post === (post ? post.n : c.HALL)), 'all at its own root')
      const pieces = laid.map(r => ({row: r, p: c.pieceOf(r)})); assert.ok(pieces.every(({p}) => p), 'only pieces before it')
      for (const {row: r, p} of pieces) {
        const {size: wide} = c.streetRules()[p.kind]
        assert.deepEqual([r.maxX - r.minX, r.maxZ - r.minZ, p.rows.length], [wide - 1, wide - 1, wide], 'square'); assert.equal(streets.packPiece(p), r.way)
        assert.ok(root.near(r.x, r.z) || p.kind === 'path', 'near its root')
        tally[p.kind + 's']++; tally.stairs += [...p.rows].filter(x => x === '+' || x === '-').length
      }
      const last = pieces.at(-1).p, end = streets.rowsOf(last).at(-1); assert.equal(last.kind, 'path', 'it fronts a path')
      assert.ok(end.some(o => o.x === lot.doorX && o.z === lot.doorZ), 'whose end is before its door'); assert.equal(streets.endOf(last), Math.max(...end.map(o => o.y)))
      assert.ok(root.near(lot.x, lot.z), 'near its root'); if (post) { assert.ok(Math.hypot(lot.x - post.x, lot.z - post.z) <= towns.outposts.grows.near); tally.far = Math.max(tally.far, Math.hypot(lot.x - post.x, lot.z - post.z)) }
      // Every piece leads on from one that is planned before it, or from the root, on the level where they meet.
      const paved = new Map() // of the root's own, with the cells a road from before there were pieces has
      for (const o of now.outposts ?? []) if (o.post === root.n || o.n === root.n && o.name === undefined) {
        const p = c.pieceOf(o); for (const q of p ? streets.rowsOf(p).flat() : (o.road ?? []).map(q => ({...q, y: q.top}))) paved.set(key(q), {...q,native:!!p&&streets.painted(p)})
      }
      const starts = new Set(root.starts.map(s => key(s)))
      const flat = q => q.up === undefined && !q.stair
      for (const {p} of pieces) {
        const cells = streets.rowsOf(p), [near] = cells, [dx, dz] = SIDES[p.d]
        const from = near.map(q => paved.get((q.x - dx) + ',' + (q.z - dz))), joins = from.every(q => q && (streets.painted(p) ? q.native || Math.abs(q.y-h(q.x,q.z))<=LEVEL : flat(q) ? q.y === p.y : true)) && (streets.painted(p) || from.every(q => q.y === from[0].y))
        assert.ok(joins || starts.has(key(p)) || near.some(q => paved.has(key(q))), 'it leads on from there: ' + JSON.stringify(p))
        for (const q of cells.flat()) paved.set(key(q), {...q,native:streets.painted(p)})
      }
      // Clear of all else: with a gap to every building, and on no road.
      const {gap} = towns.outposts.grows, on = (r, by, q) => q.x >= r.minX - by && q.x <= r.maxX + by && q.z >= r.minZ - by && q.z <= r.maxZ + by
      for (const {row: r, cubes} of old) if (r.name === c.RING || r.name === undefined) assert.ok(!cubes.some(q => on(lot, gap, q)), 'clear of the ' + (r.name ?? 'outpost') + ' as it stands')
      else for (let x = lot.minX; x <= lot.maxX; x++) for (let z = lot.minZ; z <= lot.maxZ; z++) assert.ok(!on(r, streets.isStreet(r.name) ? 0 : gap, {x, z}), 'clear of ' + (r.name ?? 'the outpost'))
      for (const {p} of pieces) for (const q of streets.rowsOf(p).flat()) {
        assert.ok(!on(lot,0,q) && !old.filter(w => !streets.isStreet(w.row.name)).some(w=>w.row.name===undefined ? w.cubes.some(c=>key(c)===key(q)) : on(w.row,0,q)), 'no road through a building')
      }
      // ---- What goes up: the same whatever stands by then ----
      for (const r of rows) works.push({row: r})
      const plan = town()
      for (const w of works.slice(old.length)) {
        let made; try { made = c.raiseLot(room, seed, plan, w.row); } catch (error) { console.error("UNBUILDABLE LOT", JSON.stringify({seed,town:here.name,row:w.row})); throw error; } assert.ok(made, w.row.name); w.cubes = made.cubes; w.spots = made.spots
      }
      for (const w of works.slice(old.length)) assert.deepEqual(c.raiseLot(room, seed, town(), w.row).cubes, w.cubes, 'the same with all of it up')
      const done = town(), spans = held(done); tally.lots++
      // The building over all the ground under it, no higher than it must be, on footing no deeper than the game allows.
      const {cubes, spots} = works.at(-1), inside = q => on(lot, 0, q), cells = new Set(cubes.filter(inside).map(key))
      const top = Math.max(...[...cells].map(k => under(h, cellAt(k).x, cellAt(k).z).high))
      if (towns.grades) {
        assert.ok(lot.base >= top - 1e-6 && lot.base < top + 1, 'over the highest ground under it, and no higher: ' + [lot.base, top])
        const feet = [...cells].map(k => lot.base - Math.min(...cubes.filter(q => key(q) === k).map(q => q.y))); assert.ok(Math.max(...feet) <= Math.max(towns.grades.deep, cellarDepth(lot)))
        tally.footing += feet.reduce((a, b) => a + b, 0); tally.raisedUp += feet.some(n => n > 0)
      }
      assert.ok(spots.length); assert.equal(c.baseOf(done, c.hallAt(lot.n)), lot.base); assert.equal(c.centreOf(done, c.hallAt(lot.n))?.n, post?.n)
      // ---- On foot: from the root to every door it has by now, along the roads and no other way, and in, and back ----
      const doors = (post ? [root.door] : root.starts).map(({x, z}) => ({x, z, y: stands(done, spans, {x, z})}))
      // A town's are each from one of its gates: between those are its own streets.
      const roads = new Set([...paved.keys(), ...doors.map(key), ...works.filter(w => w.road).flatMap(w => c.unpackWay(w.row.way)).map(key)]) // one from before may have gaps
      for (const w of works.filter(w => w.row.post === root.n && w.row.name !== c.RING && !streets.isStreet(w.row.name))) { // into its wall it is over the ground
        const r = w.row, at = {x: r.doorX, z: r.doorZ, y: stands(done, spans, {x: r.doorX, z: r.doorZ})}, store = w.spots.find(s => s.y === r.base) ?? w.spots[0], stairs = new Set([key(at), ...w.cubes.map(key)])
        const lies = o => (x, z) => o.has(x + ',' + z), legs = [[doors, [at], lies(roads)], [[at], [store], lies(stairs)], [[store], [at], lies(stairs)], [[at], doors, lies(roads)]]
        for (const [from, to, inside] of w.row === lot ? legs : legs.slice(0, 1)) {
          const land = (x, z) => landChunk(room, seed, Math.floor(x / size), Math.floor(z / size))
          const on = {solid: (x, z) => land(x, z).solid.has(x + ',' + z), slopes: (x, z) => gradeAt(land(x, z).surface, x, z),
            columns: (x, z) => { const s = spans.get(x + ',' + z); return s && {base: done.raised(x, z), spans: s} }, drops: () => Infinity}
          let start = from[0]; const way = from.map(o => { const w = findPath(on, o, to, {inside, hands: false}); if (w) start = o; return w }).find(Boolean)
          assert.ok(way?.every(n => n.move === 'walk'), 'a way on foot: ' + JSON.stringify({seed, town: here.name, root: root.n, from, to}))
          if (w.row === lot) tally.ticks += walked(seed, way, start, spans, done)
        }
      }
      return rows
    }
    /** All of it at once, and its fences. */
    function held(now) {
      const spans = solid(seed, here, works.flatMap(w => [{row: w.row, cubes: w.cubes}, ...w.road ? [{cubes: w.road}] : []]), now.raised, new Set(works.filter(w => w.road).flatMap(w => [...w.cubes, ...w.road]).map(key))), rules = c.streetRules()
      const pieces = works.flatMap(w => { const p = c.pieceOf(w.row); return p ? [{p, w}] : [] }), roads = new Set(pieces.flatMap(({p}) => streets.rowsOf(p).flat().map(key)))
      // Nobody lays two roads over each other: each cell has one surface.
      // Where one that was there by then goes on to: up to the building it was laid out with. A later road may well end before a fence.
      const upTo = new Map(), ahead = w => { const end = works.findIndex((o, i) => i > works.indexOf(w) && !streets.isStreet(o.row.name)); assert.ok(end > 0); return upTo.get(end) ?? upTo.set(end, streets.overOf(rules, pieces.filter(o => works.indexOf(o.w) <= end).map(({p}) => p))).get(end) }
      const doors = works.filter(w => !streets.isStreet(w.row.name)).map(({row: r}) => r)
      tally.fences = 0
      for (const {p, w} of pieces) {
        const own = new Set(streets.rowsOf(p).flat().map(key)), beside = w.cubes.filter(q => !own.has(key(q))), edges = streets.edgesOf(rules, p)
        assert.deepEqual(new Set(beside.map(key)), new Set(edges.map(key)), 'nothing of it but itself and its fences'); assert.equal(new Set(edges.map(key)).size, edges.length)
        assert.ok(edges.every(e => p.rows.replace(/[=p]/g, '') === '' && e.y === p.y), 'none along stairs')
        if (streets.painted(p)) assert(w.cubes.filter(q=>own.has(key(q))).every(q=>terrainPaintOf(q.id)), 'native streets own no solid road slabs, ramps or footings')
        for (const e of edges) {
          const y=streets.painted(p)?Math.ceil(h(e.x,e.z)):e.y, list = beside.filter(q => key(q) === key(e) && q.y >= y); assert.ok(e.fence.tall === 1 || e.fence.tall === 2)
          assert.deepEqual(list.map(q => [q.id, q.y]), Array.from({length: e.fence.tall}, (_, i) => [towns.towns[here.index].paint?.[e.fence.block] ?? e.fence.block, y + i]), 'as tall as it says, and of what it says')
          assert.ok(!roads.has(key(e)) && !ahead(w)(e.x, e.z), 'on no road, nor where one goes on to')
          for (const r of doors) assert.ok(Math.max(Math.abs(e.x - r.doorX), Math.abs(e.z - r.doorZ)) > 1, 'before nobody\'s door')
          for (const s of [undefined, ...c.outpostsOf(now)]) if (s || towns.outposts.grows?.hall) for (const {x, z} of (c.rootAt(room, seed, now, s)?.starts ?? []).slice(0, s ? 1 : undefined)) // not along one from before
            assert.ok(!(e.x >= x && e.z >= z && e.x < x + rules.road.size && e.z < z + rules.road.size), 'nor where the roads of a root start')
        }
        tally.fences += edges.length
      }
      return spans
    }
    return {works, town, grow, held: () => held(town()), rootOf, tally}
  }
  return {posted, rooted, solid, stands, walked, lows, under, drawn, ground, load, slowly, SLAB, LEVEL}
}
