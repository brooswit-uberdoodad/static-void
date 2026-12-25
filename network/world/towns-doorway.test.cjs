// A crowded doorway. A town's loads go into its hall, so everybody goes in and
// out by its one door, two cells wide. Nobody walks through anybody (bodies.ts),
// and still nobody is stuck there for good (townsfolk.ts heldUp, manners.ts):
//   1. eight at once, four in with full loads and four out, past somebody who
//      stands in half of the door: all of them get by;
//   2. the whole door stood in: those with a load they can't bring in build
//      meanwhile, and bring it in once the door is free again;
//   3. a hall with a second door: they take that way;
//   4. somebody left half over the edge beside some stairs: they find their way down;
//   5. a soldier with a foe right in the door, as near as two bodies come: they
//      hit them, and their next foe behind the wall beside it as well;
//   6. two who meet over one step of a stair with room for one: one goes back off
//      it, the other gets by, and both go on;
//   7. three at the head of a stair with room for one, the lowest over its top
//      step: whatever way each is bound and whoever came to town first, they are
//      off it within half a minute, on their own feet.
//   8. somebody at rest on the one step out of a door, with others beside them, and
//      one inside bound past the jamb: the one at rest leaves that step, and the
//      other is out within seconds.
//   9. somebody over the top step of a stair, held up by the edge of the landing, which
//      somebody else has: down they go;
//  10. somebody who came down on somebody's head, with one more in the way they would slip
//      off by: they get off it by another side.
// Every tick nobody is nearer to anybody on their floor than two bodies are.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-doorway.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const said = []

function town(name, change) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-doorway-' + name + '-'))
  require('./fixtures/towns.cjs')(out, pack => {
    const t = pack.towns
    t.order = ['hall', 'farm', 'barracks', 'farm', 'farm']
    t.start = {gold: 9000, wood: 9000, built: 4, workers: 8}; t.workers = 8; t.raid = {size: 20, first: 3600, for: 60}
    for (const town of t.towns) for (const u of town.units) { u.health = 40; if (u.role === 'soldier') u.cost = {gold: 90000} }
    change?.(pack)
  })
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'bodies'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  const {api, client, timer, db} = require('./test-module.cjs')(out), {unpackBlocks} = require(out + '/check/masonry.js'), {CLEAR} = require(out + '/check/bodies.js')
  const tabs = ['A', 'B', 'C', 'D'].map(n => client({name: n, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + n }})), [a] = tabs
  let clock = 1_000_000n, ticks = 0
  const stamp = () => { for (const p of tabs) p.timestamp.microsSinceUnixEpoch = clock }
  stamp()
  tabs.forEach((p, i) => api.joinRoom(p, {roomId: 'alpha', intent: i ? 'join' : 'host'}))
  const npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key), folkOf = f => db.folk.key.find(f.key)
  const folk = (n, kind) => [...db.folk.iter()].filter(f => f.unit === n + '-' + kind && npc(f)?.health)

  // Nobody in anybody, all over the room, but for those who already are.
  function check() {
    const cells = new Map(), all = []
    for (const n of db.npc.iter()) { const b = n.health && db.npcBody.key.find(n.key); if (b) all.push({who: n.key, ...b}) }
    for (const p of db.player.iter()) { const b = p.health && db.motion.identity.find(p.identity); if (b) all.push({...b, who: 'player ' + p.identity.name}) }
    for (const b of all) {
      const x = Math.round(b.x), z = Math.round(b.z)
      for (let i = x - 1; i <= x + 1; i++) for (let j = z - 1; j <= z + 1; j++) for (const o of cells.get(i + ',' + j) ?? []) {
        if (Math.abs(o.y - b.y) >= 0.89) continue
        const d = Math.hypot(o.x - b.x, o.z - b.z)
        assert.ok(d >= CLEAR, o.who + ' in ' + b.who + ' at ' + [b.x, b.z, b.y] + ': ' + d)
      }
      const cell = x + ',' + z; if (!cells.has(cell)) cells.set(cell, []); cells.get(cell).push(b)
    }
  }
  const run = (seconds, done = () => false) => {
    let i = 0
    for (; i < seconds * 20 && !done(); i++) {
      clock += 50_000n; stamp()
      const {roomId} = {roomId: 'alpha'}
      if (++ticks % 2 === 0) api.campTurn(timer(clock), {clock: db.campClock.roomId.find(roomId)})
      const attack = db.attackClock.roomId.find(roomId); if (attack) api.attackTurn(timer(clock), {clock: attack})
      const shot = db.shotClock.roomId.find(roomId); if (shot) api.shotTurn(timer(clock), {clock: shot})
      check()
    }
    return i / 20
  }
  for (let i = 0; i < 60 && !(folk('ember', 'worker').length === 8 && folk('tide', 'worker').length); i++) run(1)
  const hall = [...db.townWork.iter()].find(w => w.town === 'alpha/ember' && w.name === 'hall')
  assert.ok(hall?.finished, 'a hall to go into')

  // Its doors: where its outer wall is open at the ground, and the way in from there.
  const {solid, floor} = api.inside.sceneOf(a, 'alpha', true).world
  const blocks = unpackBlocks(db.townPlan.key.find(hall.key).blocks), base = Math.min(...blocks.map(b => b.y))
  const xs = blocks.map(b => b.x), zs = blocks.map(b => b.z), [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  const doors = []
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue
    const y = floor(x, z); if (solid(x, y + 0.5, z) || solid(x, y + 1.5, z) || y > base + 1.5) continue
    const dx = x === x0 ? 1 : x === x1 ? -1 : 0, dz = z === z0 ? 1 : z === z1 ? -1 : 0, beside = doors.find(d => d.some(c => Math.abs(c.x - x) + Math.abs(c.z - z) === 1))
    if (beside) beside.push({x, z, y, dx, dz}); else doors.push([{x, z, y, dx, dz}])
  }
  const inHall = b => b.x > x0 && b.x < x1 && b.z > z0 && b.z < z1
  // k cells into the hall from a cell of a door, or out of it.
  const from = (c, k) => { const x = c.x + k * c.dx, z = c.z + k * c.dz; return {x, z, y: floor(x, z)} }

  const free = (f, change = {}) => {
    if (db.route.key.find(f.key)) db.route.key.delete(f.key)
    db.folk.key.update({...folkOf(f), nextAt: clock, foe: '', shun: '', job: '', at: '', leg: 0, tries: 0, gold: 0, wood: 0, ...change})
  }
  const put = (f, at, change) => {
    db.npcBody.key.update({...body(f), ...at, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n})
    db.npc.key.update({...npc(f), x: Math.round(at.x), z: Math.round(at.z), health: 40}); free(f, change)
  }
  // A player who just stands somewhere, as one does who is reading something.
  const stand = (i, at) => {
    const who = tabs[i].sender, x = Math.round(at.x), z = Math.round(at.z)
    db.player.identity.update({...db.player.identity.find(who), x, z}); db.explorer.identity.update({...db.explorer.identity.find(who), x, z})
    db.motion.identity.update({...db.motion.identity.find(who), y: 0, vy: 0, crouch: false, grip: 0, ...at})
  }
  tabs.forEach((_, i) => stand(i, {x: 300 + 2 * i, z: 300}))
  return {api, db, folk, npc, body, folkOf, run, put, free, stand, doors, from, inHall, CLEAR, solid, floor, box: [x0, x1, z0, z1], client: a, nav: require(out + '/check/nav.js'), now: () => clock}
}

{
  const T = town('one'), {folk, body, folkOf, run, put, stand, doors, from, inHall} = T
  assert.ok(doors.length === 1 && doors[0].length === 2, 'one door, two cells wide: ' + JSON.stringify(doors))
  const [door] = doors, workers = folk('ember', 'worker'), purse = n => T.db.town.key.update({...T.db.town.key.find('alpha/ember'), gold: n, wood: n})
  const [ins, outs] = [workers.slice(0, 4), workers.slice(4)]
  const crowd = () => {
    ins.forEach((f, i) => put(f, from(door[i % 2], -2 - (i >> 1)), {gold: 100}))
    outs.forEach((f, i) => put(f, from(door[i % 2], 2 + (i >> 1))))
  }

  // ---- 1. In and out at once, by half a door ----
  // Off to the side first, so that nobody is put into anybody.
  workers.forEach((f, i) => put(f, {x: 200 + 2 * i, z: 200, y: 0}))
  // Nothing to build with: those inside have to fetch some.
  stand(0, door[0]); crowd(); purse(0)
  const left = new Set(ins.map(f => f.key)), went = new Set(outs.map(f => f.key))
  const time = run(60, () => {
    purse(0) // what is brought in pays for nothing yet, or they go on building from inside
    for (const f of ins) if (!folkOf(f).gold) left.delete(f.key)
    for (const f of outs) if (!inHall(body(f))) went.delete(f.key)
    return !left.size && !went.size
  })
  assert.ok(!left.size && !went.size, 'all by within a minute, not yet: ' + JSON.stringify([...left, ...went].map(key => { const f = folkOf({key}), b = body({key}); return [key, f.job, f.at, b.x, b.z] })))
  said.push('four in with loads and four out through one cell of doorway in ' + time + ' s')

  // ---- 2. No way in at all ----
  purse(9000); stand(0, {x: 300, z: 300}); workers.forEach((f, i) => put(f, {x: 200 + 2 * i, z: 200, y: 0}))
  door.forEach((c, i) => stand(i, c))
  ins.forEach((f, i) => put(f, from(door[i % 2], -2 - (i >> 1)), {gold: 100}))
  const built = new Set(), total = () => [...T.db.townWork.iter()].filter(w => w.town === 'alpha/ember').reduce((n, w) => n + w.missing, 0), missing = total()
  run(90, () => { for (const f of ins) if (folkOf(f).job === 'block') built.add(f.key); return false })
  assert.ok(ins.every(f => folkOf(f).gold === 100), 'nobody gets in')
  assert.ok(built.size >= 3 && total() < missing, 'they build meanwhile: ' + built.size)
  door.forEach((c, i) => stand(i, {x: 300 + 2 * i, z: 300}))
  const again = run(90, () => ins.every(f => !folkOf(f).gold))
  assert.ok(ins.every(f => !folkOf(f).gold), 'in once it is free')
  said.push('with nobody let in they build ' + (missing - total()) + ' blocks, and are in ' + again + ' s after')

  // ---- 4. Pushed off the line ----
  // Beside stairs, half over them, as going round somebody can leave one: their
  // cell is the stairs' there and the floor they stand on is the next one's.
  const ground = T.api.inside.sceneOf(T.client, 'alpha', true), {standAt} = T.nav, [x0, x1, z0, z1] = T.box
  const edges = []
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (const {hi, ramp} of ground.columns(x, z)?.spans ?? []) {
    if (!ramp || standAt(ground, x, z, hi) !== undefined) continue
    for (const k of [-1, 1]) {
      const at = {x: x + k * 0.34 * Math.abs(ramp.dz) - 0.07 * ramp.dx, z: z + k * 0.34 * Math.abs(ramp.dx) - 0.07 * ramp.dz, y: hi}
      if (standAt(ground, x + k * Math.abs(ramp.dz), z + k * Math.abs(ramp.dx), hi) === hi) edges.push(at)
    }
  }
  assert.ok(edges.length, 'stairs with a floor beside them')
  workers.forEach((f, i) => put(f, {x: 200 + 2 * i, z: 200, y: 0}))
  put(workers[0], edges[0])
  const down = () => body(workers[0]).y < edges[0].y - 2 && folkOf(workers[0]).job
  const off = run(30, down)
  assert.ok(down(), 'down and at work again: ' + JSON.stringify([edges[0], body(workers[0]), folkOf(workers[0]).job], (_, v) => typeof v === 'bigint' ? '' + v : v))
  said.push('from the edge beside the stairs down in ' + off + ' s')

  // ---- 6. Two on one step ----
  // Somebody on their way up and somebody on their way down meet on a stair with room for one,
  // so near that both are over the same step. The way out behind the other is none: whoever came
  // to town second goes back by where they came from to a place off the stair, the other gets by
  // to where they were going, and whoever made way is at some work again. They don't both wait.
  const {findPath} = T.nav, floors = [], start = from(door[0], 2)
  for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) for (const {hi} of ground.columns(x, z)?.spans ?? []) if (hi > start.y + 3 && standAt(ground, x, z, hi) === hi) floors.push({x, z, y: hi})
  const up = findPath(ground, start, floors); assert.ok(up, 'a way upstairs')
  const n = up.findIndex((q, i) => {
    const p = up[i - 1], r = up[i + 1]; if (i < 2 || !up[i + 2]) return false
    const dx = q.x - p.x, dz = q.z - p.z, shut = k => standAt(ground, q.x + k * dz, q.z + k * dx, q.y) === undefined
    return Math.abs(dx) + Math.abs(dz) === 1 && r.x - q.x === dx && r.z - q.z === dz && p.y < q.y && q.y < r.y && shut(1) && shut(-1)
  })
  assert.ok(n > 0, 'a step with a wall on either side')
  const step = up[n], [dx, dz] = [step.x - up[n - 1].x, step.z - up[n - 1].z], top = up[up.length - 1]
  const at = (k, side) => ({x: step.x + k * dx + side * dz, z: step.z + k * dz + side * dx, y: step.y + k / 2})
  for (const [upper, lower] of [[workers[0], workers[1]], [workers[1], workers[0]]]) {
    workers.forEach((f, i) => put(f, {x: 200 + 2 * i, z: 200, y: 0}))
    const way = (f, goal, place) => {
      put(f, place, {job: 'gate'}); const legs = findPath(ground, {x: step.x, z: step.z, y: step.y}, [goal]).flatMap(l => [l.x, l.z, l.y, l.move])
      T.db.route.insert({key: f.key, roomId: 'alpha', legs: JSON.stringify(legs)})
    }
    way(upper, start, at(0.19, 0.2)); way(lower, top, at(-0.31, -0.16))
    const [first, second] = [upper, lower].sort((p, q) => p.key < q.key ? -1 : 1), goal = first === upper ? start : top
    const there = () => Math.hypot(body(first).x - goal.x, body(first).z - goal.z) < 1 && Math.abs(body(first).y - goal.y) < 0.6
    const which = second === lower ? 'the lower' : 'the upper', busy = () => ['block', 'mine', 'tree', 'store'].includes(folkOf(second).job) && folkOf(second).leg > 0
    let back, by = false, stayed = 0, still = 0
    const time = run(20, () => {
      const f = folkOf(second), b = body(second)
      if (f.job === 'aside' && !T.db.route.key.find(f.key)?.legs.slice(1, -1).split(',').slice(4 * f.leg).length) back = {...b}
      by ||= there(); still = f.job === 'aside' && folkOf(first).job === 'aside' ? still + 1 : 0; stayed = Math.max(stayed, still)
      return by && back && busy()
    })
    assert.ok(back, which + ' of two on a step goes back to a place off it')
    const off = Math.hypot(back.x - step.x, back.z - step.z)
    assert.ok(off > 1 && standAt(ground, Math.round(back.x), Math.round(back.z), back.y) !== undefined, which + ' stands well off it: ' + off)
    assert.ok(by, 'the other gets where they were going')
    assert.ok(busy(), which + ' is at some work again: ' + folkOf(second).job)
    assert.equal(stayed, 0, 'never both out of the way at once')
    said.push(which + ' of two on one step went back ' + off.toFixed(1) + ', and the other was by and both at something in ' + time + ' s')
  }

  // ---- 7. Three at the head of the stair ----
  // One on the step, one behind them and one before them over its lower edge, as near as bodies come.
  // Whoever has their feet over that edge is still on the step and finds a way from it.
  const on = (k, side) => ({x: step.x + k * dx + side * dz, z: step.z + k * dz + side * dx, y: step.y + Math.max(-0.5, Math.min(0.5, k))})
  const turns = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
  let slowest = 0, tried = 0
  for (const [i, goals] of [[start, null, top], [start, start, top], [start, top, start], [top, null, start]].entries()) for (const [j, order] of turns.entries()) {
    const trio = order.map(k => workers[k]), off = (i + j) % 2 ? 0.955 : 0.9
    // With a player in sight they take ten looks a second and otherwise one, each worth as long a walk.
    const near = i % 2 === 0, most = near ? 0.6 : 4.2; stand(0, near ? {x: step.x + 60, z: step.z} : {x: 300, z: 300})
    workers.forEach((f, k) => put(f, {x: 200 + 2 * k, z: 200, y: 0}))
    trio.forEach((f, k) => {
      const along = off + [0.514, 0, -0.514][k], goal = goals[k]
      put(f, on(along, k === 1 ? -0.17 : 0.17), goal ? {job: 'gate'} : {}); if (!goal) return
      const c = {x: Math.round(on(along, 0).x), z: Math.round(on(along, 0).z)}; c.y = standAt(ground, c.x, c.z, on(along, 0).y) ?? step.y
      T.db.route.insert({key: f.key, roomId: 'alpha', legs: JSON.stringify(findPath(ground, c, [goal]).flatMap(l => [l.x, l.z, l.y, l.move]))})
    })
    let was = trio.map(f => ({...body(f)}))
    const clear = () => trio.every(f => Math.hypot(body(f).x - step.x, body(f).z - step.z) > 2.5)
    const time = run(30, () => {
      const is = trio.map(f => ({...body(f)}))
      is.forEach((b, k) => assert.ok(Math.hypot(b.x - was[k].x, b.z - was[k].z) < most && Math.abs(b.y - was[k].y) < (near ? 1.1 : 4.1), 'on their own feet: ' + [was[k].x, was[k].z, was[k].y, 'to', b.x, b.z, b.y]))
      was = is; return clear()
    })
    assert.ok(clear(), 'three at the head of a stair are stuck: ' + JSON.stringify([i, order, trio.map(f => [folkOf(f).job, body(f).x, body(f).z, body(f).y])]))
    slowest = Math.max(slowest, time); tried++
  }
  stand(0, {x: 300, z: 300})
  said.push('three at the head of a stair, ' + tried + ' ways, all off it within ' + slowest + ' s')

  // ---- 9. Over the top step ----
  // The edge of the landing holds them up to a third of a cell over the stair, which is the one way they have.
  const last = up.findIndex((q, i) => i > n && up[i + 1] && q.y < up[i + 1].y && up[i + 1].y - q.y < 0.6 && standAt(ground, up[i + 1].x, up[i + 1].z, up[i + 1].y) === up[i + 1].y && !ground.columns(up[i + 1].x, up[i + 1].z).spans.some(s => s.ramp && Math.abs(s.hi - up[i + 1].y) < 1.1))
  assert.ok(last > 0, 'a stair with a landing')
  const head = up[last], landing = up[last + 1], [hx, hz] = [landing.x - head.x, landing.z - head.z], still = {nextAt: T.now() + 9_000_000_000n}
  const beside = []
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (standAt(ground, head.x + i, head.z + j, landing.y) === landing.y) beside.push({x: head.x + i, z: head.z + j, y: landing.y})
  let longest = 0
  for (const near of [true, false]) for (const k of [0.25, 0.35, 0.45]) {
    stand(0, near ? {x: head.x + 60, z: head.z} : {x: 300, z: 300})
    workers.forEach((f, i) => { put(f, {x: 200 + 2 * i, z: 200, y: 0}); T.db.folk.key.update({...folkOf(f), ...still}) })
    const [who, ...others] = workers; assert.ok(beside.length <= others.length)
    beside.forEach((p, i) => put(others[i], {...p, x: p.x + 0.15 * hx, z: p.z + 0.15 * hz}, still))
    put(who, {x: head.x + k * hx, z: head.z + k * hz, y: landing.y})
    const down = () => body(who).y < landing.y - 1.5, time = run(20, down)
    assert.ok(down(), 'stuck over the top step of a stair: ' + JSON.stringify([k, folkOf(who).job, folkOf(who).tries, body(who).x - head.x, body(who).z - head.z, body(who).y - landing.y]))
    longest = Math.max(longest, time)
  }
  said.push('from the edge of a taken landing down its stair within ' + longest + ' s')

  // ---- 10. On somebody's head ----
  const [low, high, by] = workers, spot = start; longest = 0
  for (const crouch of [false, true]) for (const near of [true, false]) {
    stand(0, near ? {x: spot.x + 60, z: spot.z} : {x: 300, z: 300})
    workers.forEach((f, i) => { put(f, {x: 200 + 2 * i, z: 200, y: 0}); T.db.folk.key.update({...folkOf(f), ...still}) })
    put(low, spot, still); T.db.npcBody.key.update({...body(low), crouch})
    put(by, {...spot, x: spot.x - 0.65}, still)
    const y = spot.y + (crouch ? 0.9 : 1.8) + 1 / 8192
    put(high, {x: spot.x - 1 / 64, z: spot.z, y}); T.db.npcBody.key.update({...body(high), vy: -1 / 4096})
    const off = () => body(high).y < y - 0.5, time = run(15, off)
    assert.ok(off(), 'still on their head: ' + JSON.stringify([crouch, near, body(high).x - spot.x, body(high).z - spot.z, body(high).y - spot.y]))
    longest = Math.max(longest, time)
  }
  stand(0, {x: 300, z: 300})
  said.push('off the head of somebody within ' + longest + ' s')
}
{
  const T = town('two', pack => {
    const t = pack.towns
    t.start.built = 7
    t.structures.hall.openings.push({...t.structures.hall.openings[0], side: 0, name: 'back'})
    const {tiles} = t.tilesets.town, front = tiles.find(t => t.name === 'entrance'), [north, east, south, west] = front.sockets
    tiles.push({...front, name: 'exit', sockets: [south, west, north, east]})
    for (const town of t.towns) for (const u of town.units) if (u.creature.startsWith('ember') && u.role === 'soldier') u.cost = {gold: 80}
  })
  const {folk, npc, body, folkOf, run, put, stand, doors, from, inHall, solid, floor} = T
  assert.ok(doors.length === 2 && doors.every(d => d.length === 2), 'a door on either side: ' + JSON.stringify(doors))
  const workers = folk('ember', 'worker')
  const aside = () => { [0, 1, 2, 3].forEach(i => stand(i, {x: 300 + 2 * i, z: 300})); workers.forEach((f, i) => put(f, {x: 200 + 2 * i, z: 200, y: 0})) }

  // ---- 3. Another way in ----
  for (const [shut, open] of [doors, [...doors].reverse()]) {
    aside(); shut.forEach((c, i) => stand(i, c))
    const four = workers.slice(0, 4), by = new Set()
    four.forEach((f, i) => put(f, from(shut[i % 2], -2 - (i >> 1)), {gold: 100}))
    const time = run(60, () => {
      for (const f of four) if (open.some(c => Math.hypot(c.x - body(f).x, c.z - body(f).z) < 0.8)) by.add(f.key)
      return four.every(f => !folkOf(f).gold)
    })
    assert.ok(four.every(f => !folkOf(f).gold), 'in by the other door')
    assert.equal(by.size, 4)
    said.push('round by the other door in ' + time + ' s')
  }

  // ---- 5. A foe in the door, and one behind its jamb ----
  aside(); T.db.town.key.update({...T.db.town.key.find('alpha/ember'), warGold: 2000, warWood: 2000})
  run(60, () => folk('ember', 'fighter').length)
  const [fighter] = folk('ember', 'fighter'), [foe] = folk('tide', 'worker'), [cell, mate] = doors[0]
  assert.ok(fighter, 'a soldier')
  const never = {nextAt: T.now() + 9_000_000_000n}
  for (const f of [...T.db.folk.iter()]) if (f.key !== fighter.key) T.db.folk.key.update({...folkOf(f), ...never})
  const side = {x: cell.x - mate.x, z: cell.z - mate.z} // from the one cell of the door to the other's jamb
  const behind = {x: cell.x + 0.65 * cell.dx + 0.9 * side.x, z: cell.z + 0.8 * cell.dz + 0.9 * side.z}
  for (const [what, at, start] of [['in the door', cell, from(cell, -3)], ['behind its jamb', {...behind, y: cell.y}, from(cell, -1)]]) {
    assert.ok(!solid(Math.round(at.x), at.y + 0.5, Math.round(at.z)), 'room ' + what)
    put(fighter, start, {nextAt: T.now()}); put(foe, at, never)
    let swings = 0, was = body(fighter).readyAt
    const time = run(20, () => { const {readyAt} = body(fighter); if (readyAt > was) swings++; was = readyAt; return npc(foe).health < 40 })
    const d = Math.hypot(body(fighter).x - body(foe).x, body(fighter).z - body(foe).z)
    assert.ok(npc(foe).health < 40 && d >= T.CLEAR, what + ': hit from where they stand')
    assert.equal(swings, 1, what + ': by the first swing')
    said.push('a foe ' + what + ' hit from ' + d.toFixed(2) + ' off after ' + time + ' s')
  }

  // ---- 8. On the doorstep ----
  // Whoever comes out goes past the jamb by that step: beside it is as near as they get to it while somebody
  // is on it, and the jamb is between there and the rest of their way. A soldier at rest there makes way, off that
  // step, and does not just wander off it some time.
  const broke = () => T.db.town.key.update({...T.db.town.key.find('alpha/ember'), gold: 0, wood: 0}) // or whoever comes out finds work inside
  let longest = 0
  for (const [cell, mate] of [doors[0], [...doors[0]].reverse()]) for (const near of [true, false]) {
    const side = {x: cell.x - mate.x, z: cell.z - mate.z}
    const spot = (k, s) => { const x = cell.x - k * cell.dx + s * side.x, z = cell.z - k * cell.dz + s * side.z; return {x, z, y: floor(Math.round(x), Math.round(z))} }
    aside(); put(foe, {x: 400, z: 400, y: 0}, never); stand(0, near ? {x: cell.x + 60, z: cell.z} : {x: 300, z: 300})
    const [who, ...rest] = workers, idle = {job: 'rest', nextAt: T.now() + 9_000_000_000n}
    for (const f of workers) T.db.folk.key.update({...folkOf(f), nextAt: idle.nextAt})
    put(fighter, spot(0.94, -0.05), idle); [[1, -1], [2, -1]].forEach(([k, s], n) => put(rest[n], spot(k, s), idle))
    broke(); put(who, spot(0.38, 0.17), {job: 'gate', tries: 4, legAt: T.now()})
    const path = [[0, 0], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4]].map(([k, s]) => spot(k, s))
    assert.ok(path.every(p => !solid(Math.round(p.x), p.y + 0.5, Math.round(p.z)) && Math.abs(p.y - path[0].y) < 0.6), 'a way past the jamb')
    T.db.route.insert({key: who.key, roomId: 'alpha', legs: JSON.stringify(path.flatMap(l => [l.x, l.z, l.y, 'walk']))})
    const past = () => (body(who).x - cell.x) * side.x + (body(who).z - cell.z) * side.z > 1.5
    const step = {...body(fighter)}
    let made = false
    const time = run(20, () => { broke(); made ||= folkOf(fighter).job === 'aside' && Math.hypot(body(fighter).x - step.x, body(fighter).z - step.z) > 0.7; return past() })
    assert.ok(made, 'whoever rests on the doorstep makes way')
    assert.ok(past(), 'out by the doorstep that somebody rests on: ' + JSON.stringify([who, fighter].map(f => [folkOf(f).job, body(f).x, body(f).z])))
    longest = Math.max(longest, time)
  }
  said.push('out past a soldier at rest on the doorstep within ' + longest + ' s')
}
console.log('PASS ' + said.join('; '))
