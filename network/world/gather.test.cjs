// Anybody with a backpack gathers what a town's workers do (townsfolk.ts work,
// index.ts gatherIntent): the same trees, mines and deposits, by the same stroke.
//   1. What a game's data may say of what is carried by the unit.
//   2. A stroke at each kind: from beside it only, as much as a worker takes,
//      into the backpack, and into no town's stock.
//   3. A player and a worker at the same one: what one takes the other finds
//      gone, to the last unit, in either order and in the same moment.
//   4. No room: nothing comes off. Little room: just that much.
//   5. A tree goes down to its stump, by strokes and by swings; ore stays gone,
//      berries grow again.
//   6. Stacks are items: put down, picked up by somebody else, put together,
//      carried away and back, and never one unit more or less.
//   7. A town goes on by what is left: its workers fetch no more than that.
//   8. A room saved before any of this: everything in it is as it was.
//   9. A game that has no such items: no stroke, and a swing fells as it did.
//  10. What a stroke is for (aim.ts), in the room itself: across a corner, of
//      two, ahead and not behind, on this side of a wall and on one's own
//      floor. What a client would say it is, out of the chunks it was sent, is
//      each time what had less in it afterwards; written down for the client's
//      own copy of the rule (tools/world/AimCheck.cs).
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/gather.test.cjs [CASES]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), {line} = require('./fixtures/aim-cases.cjs')
const KINDS = ['gold', 'wood', 'stone', 'ore', 'gems', 'food'], MOST = 50, PLACES = 8
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "$&\n" + KINDS.map(r => `  ${r}: {resource:'${r}', stack:${MOST}},`).join('\n'))
  .replace('twoHandedEquipment?:string,', "$& resource?:string, stack?:number,")
const game = {gather: true, coast: true, change: p => { p.towns.raid = {size: 2, first: 100000, for: 120} }}
const on = homes({...game, ruled}), off = homes(game), {towns} = on, bite = towns.bite
const {RESOURCES} = require(on.out + '/check/ledger.js')

// ---- 1. The data ----
{
  const {checkStacks} = require(on.out + '/check/stacks.js'), {items} = require(on.out + '/check/rules.js')
  checkStacks(items)
  assert.throws(() => checkStacks({...items, more: {resource: 'wood', stack: 5}}), /Two kinds of item are wood/)
}

/** A room, and one or more who play in it. */
function play(stage, room, from) {
  const w = stage.open(room, from && {from}), {db, api} = w, {perform, characterOf, sceneOf} = api.inside
  const other = name => { const c = w.client({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}); c.timestamp.microsSinceUnixEpoch = w.clock; api.joinRoom(c, {roomId: room, intent: 'join'}); return c }
  const me = from ? undefined : w.host
  if (!from) w.run(1)
  const names = w.sites.map(s => s.name), site = n => w.sites.find(s => s.name === n)
  const person = c => {
    const who = c.sender, hex = who.toHexString(), row = () => db.player.identity.find(who)
    const mine = () => [...db.item.iter()].filter(i => i.owner === hex)
    const p = {c, row, mine, key: 'player:' + hex,
      stand(x, z) {
        const cell = {x: Math.round(x), z: Math.round(z)}
        db.explorer.identity.update({...db.explorer.identity.find(who), ...cell})
        for (const c of w.survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: room, payload: w.survey.materialize(room, w.seed, c.cx, c.cz)})
        db.player.identity.update({...row(), ...cell, health: 20}); db.motion.identity.update({...db.motion.identity.find(who), x, z, y: 0, vy: 0})
        p.ready()
      },
      ready() { db.explorer.identity.update({...db.explorer.identity.find(who), readyAt: 0n, downUntil: 0n}); c.timestamp.microsSinceUnixEpoch = w.clock },
      /** A stroke that way, rested. */
      stroke(ax = 1, az = 0) { p.ready(); api.gatherIntent(c, {sequence: row().actionSeq + 1, ax, az}) },
      has(r) { return mine().filter(i => i.def === r).reduce((n, i) => n + db.stack.id.find(i.id).amount, 0) },
      all: () => Object.fromEntries(KINDS.map(r => [r, p.has(r)]).filter(([, n]) => n)),
      empty() { for (const i of mine()) { db.item.id.delete(i.id); db.stack?.id.delete(i.id) } }}
    return p
  }
  const act = (f, task) => { db.npcBody.key.update({...db.npcBody.key.find(f.key), readyAt: 0n}); return perform(w.host, characterOf(w.host, 'npc:' + f.key), {act: 'work', task}, sceneOf(w.host, room, true)) }
  const put = (f, x, z) => db.npcBody.key.update({...db.npcBody.key.find(f.key), x, z, y: 0, vy: 0})
  const lie = (n, what) => site(n).deposits.filter(d => towns.deposits[d.kind].resource === what)
  const leftAt = (n, d) => db.growth.key.find(room + '/' + n + '/deposit/' + d.x + ',' + d.z)?.left ?? towns.deposits[d.kind].each
  const load = f => ({gold: db.folk.key.find(f.key).gold, wood: db.folk.key.find(f.key).wood, ...db.burden.key.find(f.key)?.amount && {[db.burden.key.find(f.key).resource]: db.burden.key.find(f.key).amount}})
  /** A tree by itself, with room beside it, the nearest to a town's mine. */
  const tree = (skip = 0) => {
    const {tree} = sceneOf(w.host, room, true), {x, z} = site(names[0]).site.mine
    for (let r = 4; r < 160; r++) for (let dx = -r; dx <= r; dx++) for (const dz of Math.abs(dx) === r ? Array.from({length: 2 * r + 1}, (_, i) => i - r) : [-r, r])
      if (tree(x + dx, z + dz) && ![-1, 0, 1].some(i => [-1, 0, 1].some(j => (i || j) && tree(x + dx + i, z + dz + j))) && !skip--) return {x: x + dx, z: z + dz}
    assert.fail('no tree')
  }
  const wood = at => [...db.felling.iter()].find(t => t.x === at.x && t.z === at.z)?.left ?? towns.wood.each
  /** What a swing does that meets nobody before a tree one cell that way. */
  const swing = (key, t) => {
    const scene = sceneOf(w.host, room, true)
    api.inside.people.struck(w.host, room, {key, faction: 'player', sparing: false}, {x: t.x + 1, z: t.z}, {x: -1, z: 0}, [scene.world.floor(t.x + 1, t.z) + 1], 2, scene)
  }
  /** Every stack is on an item that is of units, in the same place, and of no more than fit. */
  const intact = () => {
    const ids = new Set([...db.item.iter()].filter(i => KINDS.includes(i.def)).map(i => i.id))
    for (const s of db.stack.iter()) { const i = db.item.id.find(s.id); assert.ok(i && ids.delete(s.id), 'of an item'); assert.equal(s.roomId, i.roomId); assert.ok(s.amount > 0 && s.amount <= MOST, 'of ' + s.amount) }
    assert.equal(ids.size, 0, 'and every one has its row')
  }
  return Object.assign(w, {a: me && person(me), other: name => person(other(name)), act, put, lie, leftAt, load, tree, wood, swing, intact, names, site})
}

const w = play(on, 'alpha'), {a, db, api} = w, [n, other] = w.names, [f] = w.people(n)
const stocks = () => JSON.stringify(w.names.map(w.stores)), before = stocks()

// ---- 2. A stroke at each ----
{
  for (const what of ['stone', 'ore', 'gems', 'food']) for (const town of w.names) {
    const d = w.lie(town, what)[0], {each} = towns.deposits[d.kind], left = w.leftAt(town, d)
    a.stand(d.x + 3, d.z); a.stroke(-1, 0); assert.equal(w.leftAt(town, d), left, 'not from afar')
    const had = a.has(what)
    a.stand(d.x + 1, d.z); a.stroke(-1, 0)
    assert.equal(a.has(what) - had, Math.min(bite, each), 'any town\'s ' + what)
    assert.equal(left - w.leftAt(town, d), a.has(what) - had, 'what comes off is what is carried')
  }
  const {mine} = w.site(n).site, {ore} = w.town(n)
  a.stand(mine.x + 2, mine.z); a.stroke(-1, 0)
  assert.deepEqual([a.has('gold'), ore - w.town(n).ore], [bite, bite])
  a.empty(); const t = w.tree(); a.stand(t.x + 1, t.z); a.stroke(-1, 0)
  assert.deepEqual([a.has('wood'), w.wood(t)], [bite, towns.wood.each - bite])
  // It takes its time, as it does a worker.
  api.gatherIntent(a.c, {sequence: a.row().actionSeq + 1, ax: -1, az: 0}); assert.equal(a.has('wood'), bite, 'one stroke at a time')
  // High up, or in the middle of a fall, nothing is in reach.
  a.ready(); db.motion.identity.update({...db.motion.identity.find(a.c.sender), y: 6}); api.gatherIntent(a.c, {sequence: a.row().actionSeq + 1, ax: -1, az: 0}); assert.equal(a.has('wood'), bite)
  assert.equal(stocks(), before, 'no town has any more or less for it')
  w.intact(); a.empty()
}

// ---- 3. Both at once ----
for (const first of [true, false]) {
  const d = w.lie(n, 'ore')[first ? 1 : 2], each = w.leftAt(n, d), task = {on: 'deposit', x: d.x, z: d.z}
  a.stand(d.x + 1, d.z); w.put(f, d.x - 0.9, d.z)
  const both = [() => a.stroke(-1, 0), () => w.act(f, task)]; if (!first) both.reverse()
  let got = 0
  for (let i = 0; i < 30; i++) {
    both.forEach(go => go())
    const theirs = db.burden.key.find(f.key)?.amount ?? 0
    assert.equal(got + a.has('ore') + theirs + w.leftAt(n, d), each, 'every unit is somewhere, once')
    got += a.has('ore') + theirs; a.empty(); db.burden.key.delete(f.key)
  }
  assert.deepEqual([got, w.leftAt(n, d)], [each, 0], 'dug out between them')
  a.stroke(-1, 0); w.act(f, task); assert.deepEqual([a.has('ore'), db.burden.key.find(f.key)?.amount ?? 0], [0, 0], 'and nothing after that for either')
}
{
  const t = w.tree(1), task = {on: 'tree', ...t}
  a.stand(t.x + 1, t.z); w.put(f, t.x - 1, t.z)
  let got = 0
  for (let i = 0; i < 20; i++) { a.stroke(-1, 0); w.act(f, task); got += a.has('wood') + w.load(f).wood; a.empty(); db.folk.key.update({...db.folk.key.find(f.key), wood: 0}) }
  assert.deepEqual([got, w.wood(t)], [towns.wood.each, 0], 'a tree too')
  const scene = api.inside.sceneOf(w.host, 'alpha', true)
  assert.ok(!scene.tree(t.x, t.z) && scene.columns(t.x, t.z), 'its stump is there for everybody')
}

// ---- 4. No room, little room ----
{
  const d = w.lie(n, 'stone')[0], left = w.leftAt(n, d)
  a.stand(d.x + 1, d.z)
  for (let i = 0; i < 200 && a.has('stone') < MOST * PLACES; i++) a.stroke(-1, 0)
  assert.equal(a.has('stone'), MOST * PLACES); assert.equal(left - w.leftAt(n, d), MOST * PLACES, 'the last stroke took what fitted and no more')
  const was = w.leftAt(n, d); a.stroke(-1, 0)
  assert.deepEqual([a.has('stone'), w.leftAt(n, d)], [MOST * PLACES, was], 'no room, no stroke')
  const t = w.tree(2), tw = w.wood(t); a.stand(t.x + 1, t.z); a.stroke(-1, 0); assert.deepEqual([a.has('wood'), w.wood(t)], [0, tw], 'of nothing else either')
  w.intact(); a.empty()
}

// ---- 5. Down to the stump, by swings; what grows again ----
{
  const t = w.tree(3), swing = who => w.swing(who, t)
  a.stand(t.x + 1, t.z); swing(a.key)
  const cut = towns.wood.each - w.wood(t)
  assert.ok(cut > 0 && a.has('wood') === cut, 'whoever fells it has the wood')
  for (let i = 0; i < 20; i++) swing(a.key)
  assert.deepEqual([a.has('wood'), w.wood(t)], [towns.wood.each, 0]); a.empty()
  const ore = w.lie(n, 'ore')[1], bush = w.lie(n, 'food')[1], {each, again} = towns.deposits[bush.kind]
  a.stand(bush.x + 1, bush.z); for (let i = 0; i < 9; i++) a.stroke(-1, 0)
  assert.deepEqual([a.has('food'), w.leftAt(n, bush)], [each, 0], 'picked bare')
  const now = w.clock; w.clock += BigInt(again) * 1_000_000n
  a.stroke(-1, 0); assert.equal(a.has('food'), each + Math.min(bite, each), 'and grown again')
  a.stand(ore.x + 1, ore.z); a.stroke(-1, 0); assert.equal(a.has('ore'), 0, 'ore does not')
  w.clock = now; a.empty()
}

// ---- 6. Stacks are items ----
{
  const b = w.other('B')
  const d = w.lie(n, 'stone')[1], count = () => [...db.stack.iter()].reduce((s, r) => s + r.amount, 0)
  a.stand(d.x + 1, d.z); b.stand(d.x + 1, d.z)
  while (a.has('stone') < 70) a.stroke(-1, 0)
  const all = count(), slots = () => a.mine().map(i => [i.slot, db.stack.id.find(i.id).amount]).sort()
  assert.equal(all, a.has('stone')); assert.equal(slots()[0][1], MOST)
  assert.equal(api.myStacks(a.c).length, 2); assert.equal(api.myStacks(b.c).length, 0, 'what somebody carries is theirs to know')
  const [full, part] = [...a.mine()].sort((p, q) => db.stack.id.find(q.id).amount - db.stack.id.find(p.id).amount)
  api.dropItem(a.c, {itemId: full.id}); assert.equal(a.has('stone'), all - MOST); assert.equal(api.stacksInMyRoom(b.c).length, 1, 'on the ground for all to see')
  api.pickUp(b.c, {itemId: full.id}); api.pickUp(a.c, {itemId: full.id})
  assert.deepEqual([b.has('stone'), a.has('stone')], [MOST, all - MOST], 'one of them has it')
  // Two of the same put together, and what doesn't fit stays.
  const told = () => db.gear.key.find('player:c0ffeeA').seq; let heard = told()
  api.dropItem(b.c, {itemId: b.mine()[0].id}); api.pickUp(a.c, {itemId: full.id}); assert.equal(told(), ++heard, 'one gear change for it'); assert.equal(a.has('stone'), all); assert.equal(count(), all)
  api.dropItem(a.c, {itemId: a.mine().find(i => db.stack.id.find(i.id).amount === MOST).id})
  const room = PLACES * MOST; while (a.has('stone') < room - 10) a.stroke(-1, 0)
  const total = count(), fits = room - a.has('stone'), lying = [...db.item.iter()].find(i => i.def === 'stone' && !i.owner)
  heard = told(); api.pickUp(a.c, {itemId: lying.id}); assert.equal(told(), ++heard, 'and for what of it there was room for'); assert.equal(a.has('stone'), room); assert.equal(db.stack.id.find(lying.id)?.amount ?? 0, MOST - fits); assert.equal(count(), total)
  a.empty(); api.pickUp(a.c, {itemId: lying.id}); a.stand(d.x + 1, d.z); if (a.has('stone') === 0) a.stroke(-1, 0)
  // Somewhere else and back.
  a.stroke(-1, 0); const had = a.has('stone'); assert.ok(had > 0)
  const [one] = a.mine(); api.moveItem(a.c, {itemId: one.id, to: 'pack:5'}); assert.equal(db.item.id.find(one.id).slot, 'pack:5'); assert.equal(a.has('stone'), had)
  db.item.insert({id: 0n, roomId: 'alpha', def: 'stone', owner: 'c0ffeeA', slot: 'pack:6', scope: 'pack:c0ffeeA', x: 0, z: 0})
  const two = a.mine().find(i => i.slot === 'pack:6'); db.stack.insert({id: two.id, roomId: 'alpha', amount: 5})
  heard = told(); api.moveItem(a.c, {itemId: two.id, to: 'pack:5'}); assert.equal(told(), ++heard); assert.equal(a.has('stone'), had + 5, 'put on the other')
  w.intact()
  api.leaveRoom?.(a.c, {}); w.intact()
}

// ---- 7. The town goes on, and 8. a room from before ----
{
  const was = play(off, 'beta'); was.run(40)
  const rows = t => JSON.stringify([...t.iter()], (_, v) => typeof v === 'bigint' ? v + 'n' : v), names = ['town', 'townWork', 'townBlocks', 'townStock', 'training', 'folk', 'felling', 'growth', 'burden', 'npc', 'item']
  const saved = Object.fromEntries(names.map(k => [k, rows(was.db[k])]))
  const now = play(on, 'beta', was)
  for (const k of names) assert.equal(rows(now.db[k]), saved[k], k + ' as it was')
  assert.equal(now.db.stack.count(), 0)
  const [m] = now.names, p = now.other('C'), d = now.lie(m, 'ore')[0]
  p.stand(d.x + 1, d.z); while (now.leftAt(m, d)) { p.empty(); p.stroke(-1, 0) }
  p.empty(); p.stand(d.x + 30, d.z)
  // From here on every unit in both towns is on the books again (fixtures/homes.cjs), with this one empty.
  now.run(120, now.books); assert.equal(now.leftAt(m, d), 0); assert.ok(now.ledger.ticks > 100)
}

// ---- 9. Without any such items ----
{
  const o = play(off, 'alpha'), t = o.tree(), p = o.a
  p.stand(t.x + 1, t.z); p.stroke(-1, 0); assert.equal(o.wood(t), towns.wood.each)
  o.swing(p.key, t)
  assert.equal(o.wood(t), towns.wood.each - bite, 'felled as before'); assert.equal(o.db.item.count(), p.mine().length + [...o.db.item.iter()].filter(i => i.owner !== 'c0ffeeA').length)
}

// ---- 10. The hint and the stroke ----
let strokes = 0, hit = 0, empty = 0, hidden = 0
{
  const w = play(on, 'alpha'), {a, db, api, survey} = w, lines = [], [n] = w.names, {aimed, shut} = require(on.out + '/check/aim.js')
  const objects = new Map([...towns.wood.trees.map(id => [id, 1.6]), ...towns.deposits.map(d => [d.object, 1.6])])
  const mines = new Map(w.sites.map(s => [s.site.mine.x + ',' + s.site.mine.z, 2.6]))
  /** As StreamedWorld.TryObject goes about it: the tiles of the chunks this player was sent, less the stumps it was told of, on ground in floats. */
  const hint = (name, at, way) => {
    const mine = survey.windowFor(db.explorer.identity.find(a.c.sender)).map(c => JSON.parse(db.chunk.key.find(c.key).payload)), size = Math.sqrt(mine[0].heights.length) - 1
    const scene = api.inside.sceneOf(w.host, 'alpha', false), stumps = new Set(api.stumpsInMyWindow(a.c).map(s => s.x + ',' + s.z)), cells = {}
    const ground = (k, j) => { const c = mine.find(c => k >= c.cx * size && k < (c.cx + 1) * size && j >= c.cz * size && j < (c.cz + 1) * size); return Math.fround(c.heights[(j - c.cz * size) * (size + 1) + k - c.cx * size]) }
    const things = mine.flatMap(c => c.tiles).filter(t => !stumps.has(t.x + ',' + t.z)).map(t => ({x: t.x, z: t.z, reach: objects.get(t.id) ?? mines.get(t.x + ',' + t.z) ?? 0}))
      .filter(t => Math.max(Math.abs(t.x - at.x), Math.abs(t.z - at.z)) <= t.reach).map(t => ({...t, ground: scene.columns(t.x, t.z)?.base ?? ground(t.x, t.z)}))
    for (let k = Math.round(at.x) - 3; k <= Math.round(at.x) + 3; k++) for (let j = Math.round(at.z) - 3; j <= Math.round(at.z) + 3; j++) {
      const col = scene.columns(k, j); cells[k + ',' + j] = {ground: col ? col.base : ground(k, j), wall: scene.wall(k, j), ...col && {spans: col.spans}}
    }
    // Something else stands before what they would have been at.
    const open = aimed(things, at, ...way, () => false), best = aimed(things, at, ...way, (k, j, h) => { const c = cells[k + ',' + j]; return shut(c.spans && {base: c.ground, spans: c.spans}, c.ground, c.wall, h) })
    if (open !== best) hidden++
    lines.push(line(name, at, way, best, things, cells, 0))
    return things[best]
  }
  const all = () => new Map([...w.names.flatMap(t => [...w.sites.find(s => s.name === t).deposits.map(d => [d.x + ',' + d.z, w.leftAt(t, d)]), [w.site(t).site.mine.x + ',' + w.site(t).site.mine.z, w.town(t).ore]]),
    ...[...db.felling.iter()].map(t => [t.x + ',' + t.z, t.left])])
  /** A stroke that way from there; `want` is what it has to be at, or nothing. */
  const stroke = (name, x, z, way, want, y = 0) => {
    a.stand(x, z); db.motion.identity.update({...db.motion.identity.find(a.c.sender), y})
    const scene = api.inside.sceneOf(w.host, 'alpha', false), at = {x, z, feet: Math.fround(scene.columns(Math.round(x), Math.round(z)) ? y : scene.world.feet({x, z, y}))}
    const said = hint(name, at, way), was = all(); a.empty(); a.stroke(...way)
    const now = all(), less = [...now].filter(([k, left]) => left < (was.get(k) ?? towns.wood.each)).map(([k]) => k)
    // A client can't tell that one has nothing left: a stroke at it is a stroke at nothing, and at no other instead.
    const gets = said && was.get(said.x + ',' + said.z) !== 0
    assert.deepEqual(less, gets ? [said.x + ',' + said.z] : [], name + ': what it is at is what was said')
    if (want !== undefined) assert.deepEqual(less, want ? [want.x + ',' + want.z] : [], name)
    assert.equal(Object.values(a.all()).reduce((n, k) => n + k, 0) > 0, !!gets, name + ': and what comes off it is theirs')
    strokes++; if (gets) hit++; else if (said) empty++
  }
  const E = [1000000, 0], back = [-1000000, 0], over = [1000000, 1000000], free = [-1000000, -1000000]
  const t = w.tree(4), {mine} = w.site(n).site
  // Across a corner, as far as a side.
  stroke('diagonal', t.x - 1.5, t.z - 1.5, over, t)
  stroke('diagonal, from the other corner', t.x + 1.5, t.z + 1.5, free, t)
  stroke('diagonal and too far', t.x - 1.7, t.z - 1.5, over, null)
  stroke('behind', t.x - 1.5, t.z - 1.5, free, null)
  stroke('a mine, by its corner', mine.x - 2.5, mine.z - 2.5, over, mine)
  // Two about somebody: two trees with one free cell between them, wherever such stand.
  const {tree, columns} = api.inside.sceneOf(w.host, 'alpha', true), clear = (x, z) => !tree(x, z) && !columns(x, z)
  let two
  for (let r = 4; r < 160 && !two; r++) for (let dx = -r; dx <= r && !two; dx++) for (const dz of [-r, r]) {
    const x = t.x + dx, z = t.z + dz
    if (tree(x - 1, z) && tree(x + 1, z) && clear(x, z) && [-1, 0, 1].every(i => clear(x + i, z + 1) && clear(x + i, z - 1))) two = {x, z}
  }
  assert.ok(two, 'two trees with a cell between them')
  const west = {x: two.x - 1, z: two.z}, east = {x: two.x + 1, z: two.z}
  stroke('two, ahead', two.x, two.z, E, east); stroke('two, the other way', two.x, two.z, back, west)
  stroke('two, neither ahead', two.x, two.z, [0, 1000000], null)
  stroke('two, nearer the one behind', two.x - 0.4, two.z, E, east)
  stroke('two in a line', two.x - 1, two.z + 1, [400000, -1000000], west); stroke('two, as far from both', two.x, two.z + 0.5, [0, -1000000])
  stroke('high over it', t.x - 1, t.z, E, null, 6)
  // A long rock beside a tree that nobody gathers from, put into the very chunk both of them read: past it there is no tree.
  const t2 = w.tree(5), rock = on.catalog.definitions.find(d => d.solidHeight >= 2 && !d.halfZ && !d.shape && !objects.has(d.id)); assert.ok(rock, 'something solid')
  stroke('before there is a rock', t2.x - 1.6, t2.z, E, t2)
  const chunk = survey.windowFor(db.explorer.identity.find(a.c.sender)).map(c => db.chunk.key.find(c.key)).find(c => JSON.parse(c.payload).tiles.some(p => p.x === t2.x && p.z === t2.z)), made = JSON.parse(chunk.payload)
  made.tiles.push({id: rock.id, x: t2.x - 1, z: t2.z, turns: 1}); db.chunk.key.update({...chunk, payload: JSON.stringify(made)})
  stroke('past a rock', t2.x - 1.6, t2.z, E, null); assert.ok(hidden, 'only the rock is in the way')
  stroke('from its other side', t2.x + 1, t2.z, back, t2)
  const d = w.site(n).deposits[0]
  stroke('a deposit', d.x - 1, d.z, E, d)
  // Anywhere round every one of them, any way: whatever the client says.
  let k = 11; const roll = max => (k = Math.imul(k, 48271) % 0x7fffffff, Math.abs(k) % max)
  for (const at of [t, two, west, mine, ...w.sites.flatMap(s => [s.site.mine, ...s.deposits])]) for (let i = 0; i < 12; i++) {
    const x = at.x + (roll(401) - 200) / 100, z = at.z + (roll(401) - 200) / 100
    stroke('round ' + at.x + ',' + at.z + ' ' + i, x, z, [roll(2000001) - 1000000, roll(2) ? 1000000 : -1000000])
  }
  assert.ok(hit > 60 && strokes - hit > 60 && hidden && empty, hit + ' of ' + strokes + ', ' + empty + ' empty, ' + hidden + ' hidden')
  if (process.argv[2]) require('node:fs').writeFileSync(process.argv[2], lines.join('\n') + '\n')
}
console.log('PASS gather: six resources by the stroke a worker makes, the same one for both to the last unit; ' + RESOURCES.length + ' in the ledger, none of them touched; ' + strokes + ' strokes from anywhere, ' + hit + ' at something, all where a client says')
