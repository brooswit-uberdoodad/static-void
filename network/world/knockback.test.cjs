// Being thrown (impact.ts, knockback.ts): how far every force throws, and what
// comes of a throw that something is in the way of, through the module's own
// functions on in-memory tables: two players, an NPC of each of two camps and the
// room's creature, on open ground with walls put up on it.
//   1. tiers 1 to 6 over open ground, whoever is hit;
//   2. hit again, before and after it recovers;
//   3. a hard wall: as far as it goes, and the rest is harm;
//   4. onto somebody, through a crowd, and a crowd with a wall behind it;
//   5. off an edge, against a step up, up stairs' worth of ground, on a wall's face;
//   6. the creature, thrown, in the way and over an edge, as anybody;
//   7. the dead, those on their own spot, and a game without odds;
//   8. anybody anywhere, among walls: nobody in anything, nothing gained.
// Through a town's walls: towns-knockback.test.cjs.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/knockback.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, out = fs.mkdtempSync(path.join(os.tmpdir(), 'knockback-')), POST = 20, CUBE = 605, WALL = 601
fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') + '\nexport const fall = {safe:10, damage:8};\n')
{
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = [{creature: 'fighter', equipment: 'sword', count: 1, health: 20}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
  pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
  pack.camps = ['ember', 'tide'].map(name => ({name, structure: name + '-camp', muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1}))
  pack.camps[0].enemies = ['tide']
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
  require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(world, 'fixtures/tower-tiles.json')})
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
}
const {api, client, timer, db, survey, walk, rolls, rules, impact} = require('./test-module.cjs')(out)
const {characterOf, hitCharacter, sceneOf, perform} = api.inside, {TICK_MICROS, cellOf, RADIUS} = walk, {CLEAR} = require(out + '/check/bodies.js')
const {harmOf} = impact, near = (a, b, why, by = 1 / 1024) => assert.ok(Math.abs(a - b) <= by, why + ': ' + a + ', not ' + b)

const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
const tabs = {A: client(id('A')), B: client(id('B'))}, GROUND = {walkable: () => true}
let clock = 1_000_000n
const stamp = () => { for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch = clock }
stamp()
const tick = () => {
  clock += TICK_MICROS; stamp()
  for (const [name, reducer] of [['campClock', api.campTurn], ['attackClock', api.attackTurn], ['shotClock', api.shotTurn]]) {
    const row = db[name].roomId.find('alpha')
    if (row) reducer(timer(clock), {clock: row})
  }
}
api.joinRoom(tabs.A, {roomId: 'alpha', intent: 'host'}); api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'})
const seed = survey.seedFor('alpha', db.room.roomId.find('alpha')?.seedIndex ?? 0)
const load = who => { for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
  db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))}) }
const player = name => {
  const who = id(name), me = () => db.player.identity.find(who)
  return {name, key: 'player:' + who.toHexString(), me, body: () => db.motion.identity.find(who), health: () => me().health,
    walk: (mx = 0, mz = 0, act = 0) => api.stepIntent(tabs[name], {sequence: db.motion.identity.find(who).sequence + 1, mx, mz, act}),
    set(at, health = 20) {
      const cell = {x: cellOf(at.x), z: cellOf(at.z)}
      db.player.identity.update({...me(), ...cell, health})
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
      db.motion.identity.update({...this.body(), y: 0, vy: 0, crouch: false, grip: 0, ...at}); load(who)
    }}
}
for (let i = 0; i < 24; i++) tick()
const npc = camp => {
  const row = [...db.campUnit.iter()].find(u => u.camp === camp)?.key
  assert.ok(row, camp + ' sent its fighter')
  return {name: camp, key: 'npc:' + row, row, body: () => db.npcBody.key.find(row), health: () => db.npc.key.find(row)?.health ?? 0,
    walk(mx = 0, mz = 0, bits = 0) { perform(timer(clock), characterOf(timer(clock), this.key), {act: 'walk', mx, mz, bits}) },
    set(at, health = 20) {
      db.npc.key.update({...db.npc.key.find(row), x: cellOf(at.x), z: cellOf(at.z), health})
      db.npcBody.key.update({...db.npcBody.key.find(row), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...at})
    }}
}
const slime = () => db.entity.roomId.find('alpha')
const creatureBody = () => { const b = db.entityBody.roomId.find('alpha'), {x, z} = slime(); return b && cellOf(b.x) === x && cellOf(b.z) === z ? b : {roomId: 'alpha', x, z, y: 0, vy: 0, crouch: false, grip: 0} }
const C = {name: 'creature', key: 'creature:alpha', body: creatureBody, health: () => slime().health,
  set(at, health = 20) {
    db.entity.roomId.update({...slime(), x: cellOf(at.x), z: cellOf(at.z), health})
    db.entityBody.roomId.delete('alpha'); db.entityBody.insert({roomId: 'alpha', y: 0, vy: 0, crouch: false, grip: 0, ...at})
  }}
const A = player('A'), B = player('B'), E = npc('ember'), T = npc('tide'), all = [A, B, E, T, C]
const stateOf = c => { const s = db.hitState.key.find(c.key); return s && s.until > clock ? s.state : 'normal' }, at = c => ({x: c.body().x, z: c.body().z})

// Tiles of our own on the open ground west of the start.
const X = -10, Z = 3, untouched = new Map()
const AREA = {minX: X - 7, maxX: X + 9, minZ: Z - 7, maxZ: Z + 12}
/** Posts stand on the ground, and a tower's blocks, [tile, x, z, y], in a tower's region of open floor. */
function build(tiles) {
  for (const [key, payload] of untouched) db.chunk.key.update({...db.chunk.key.find(key), payload})
  const blocks = tiles.filter(([tile]) => tile !== POST)
  for (let cx = Math.floor(AREA.minX / survey.size); cx <= Math.floor(AREA.maxX / survey.size); cx++) for (let cz = Math.floor(AREA.minZ / survey.size); cz <= Math.floor(AREA.maxZ / survey.size); cz++) {
    const row = db.chunk.key.find('alpha:' + cx + ':' + cz), mine = ([, x, z]) => Math.floor(x / survey.size) === cx && Math.floor(z / survey.size) === cz
    if (!untouched.has(row.key)) untouched.set(row.key, row.payload)
    const chunk = JSON.parse(untouched.get(row.key))
    chunk.tiles.push(...tiles.filter(t => t[0] === POST && mine(t)).map(([id, x, z]) => ({id, x, z, turns: 0})))
    if (blocks.length) {
      chunk.regions.push({name: 'yard', kind: 'tower', ...AREA, base: 0, storeys: 4, storeyHeight: 3})
      chunk.cubes = [...chunk.cubes ?? [], ...blocks.filter(mine).map(([id, x, z, y = 0]) => ({id, x, y, z, turns: 0}))]
    }
    db.chunk.key.update({...row, payload: JSON.stringify(chunk)})
  }
}
/** Everybody where given or out of the way, on their feet, unhurt, with nothing going on; and a new call to the server. */
let now
function place(...spots) {
  clock += 60_000_000n; stamp(); rolls.length = 0
  for (const t of ['hitState', 'hitForce', 'grudge', 'toppled']) for (const row of [...db[t].iter()]) db[t].key.delete(row.key)
  all.forEach((c, i) => c.set({x: X + 4 * i - 8, z: Z + 9}))
  for (const [c, spot, health] of spots) c.set({x: X, z: Z, ...spot}, health)
  now = {...timer(clock)}
}
/** A hit with some Impact and nothing rolled, so of that force. */
const hit = (c, force, {from, who = '', damage = 0, way = 1, ...more} = {}) => { const p = at(c)
  return hitCharacter(now, characterOf(now, c.key), damage, GROUND, {who, impact: force, cause: 'swing', weapon: 'sword', from: from ?? {x: p.x - way, z: p.z}, ...more}) }
const lost = c => 20 - c.health(), notes = []

// ---- 1. Every tier over open ground ----
{
  const shows = ['normal', 'flinch', 'stagger', 'knockdown', 'knockdown', 'knockdown', 'knockdown']
  for (const c of all) for (let force = 0; force <= 6; force++) {
    const cells = Math.max(0, force - 1)
    place([c, {}]); const jump = c.body().jump
    hit(c, force)
    assert.deepEqual([at(c), stateOf(c), lost(c)], [{x: X + cells, z: Z}, shows[force], 0], c.name + ', force ' + force)
    if (jump !== undefined) assert.equal(c.body().jump, cells ? jump + 1 : jump, 'told once that it is somewhere else')
    assert.equal(db.hitForce.count(), force > 3 ? 1 : 0)
    // Each way along the grid.
    for (const [dx, dz] of [[-1, 0], [0, 1], [0, -1]]) {
      place([c, {}]); hit(c, force, {from: {x: X - dx, z: Z - dz}})
      assert.deepEqual(at(c), {x: X + dx * cells, z: Z + dz * cells}, c.name + ', force ' + force + ', ' + [dx, dz])
    }
  }
  // What it rolled and the attack's Impact, together.
  for (const [r, base] of [[0.1, 3], [0.3, 2], [0.7, 1], [0.95, 0]]) for (const more of [0, 1, 2, 3]) for (const c of [B, E]) {
    place([c, {}]); rolls.push(r); hit(c, more, {damage: 1}); assert.equal(c.body().x, X + Math.max(0, base + more - 1), [r, more].join())
  }
  // An odd spot on the grid is as good as any.
  place([B, {x: X + 0.37, z: Z - 0.21}]); hit(B, 4); near(B.body().x, X + 3.37, 'three cells'); near(B.body().z, Z - 0.21, 'straight')
  notes.push('forces 0 to 6 throw 0 0 1 2 3 4 5 cells, players, NPCs and the creature alike')
}

// ---- 2. Again ----
for (const c of all) {
  place([c, {}])
  const go = force => { hit(c, force); return [stateOf(c), at(c).x - X] }
  assert.deepEqual(go(1), ['flinch', 0]); assert.deepEqual(go(1), ['stagger', 1], 'a flinch on a flinch')
  assert.deepEqual(go(1), ['stagger', 1], 'one less than it is doing already does nothing')
  assert.deepEqual(go(2), ['knockdown', 3], 'a stagger on a stagger: down, two cells on')
  const {until, seq} = db.hitState.key.find(c.key)
  assert.deepEqual(go(2), ['knockdown', 3]); assert.deepEqual([db.hitState.key.find(c.key).until, db.hitState.key.find(c.key).seq], [until, seq], 'nor starts it over')
  assert.deepEqual(go(3), ['knockdown', 6], 'as hard again: a tier over')
  assert.deepEqual(go(4), ['knockdown', 10])
  clock = db.hitState.key.find(c.key).until; now = {...timer(clock)}
  assert.deepEqual(go(2), ['stagger', 11], 'recovered, it starts afresh')
}

// ---- 3. A hard wall ----
{
  // A wall of cubes two cells off: its face is at 1.5, so a body gets 1.2 along.
  const free = 1.5 - RADIUS
  for (const [tile, name] of [[WALL, 'a high wall'], [CUBE, 'one a cube high']]) {
    build([[tile, X + 2, Z]])
    for (const c of all) for (let force = 0; force <= 6; force++) {
      const cells = Math.max(0, force - 1), went = Math.min(cells, free)
      place([c, {}]); hit(c, force, {who: A.key === c.key ? B.key : A.key})
      near(at(c).x, X + went, c.name + ', force ' + force + ', at ' + name); assert.equal(at(c).z, Z); assert.equal(c.body().y, 0)
      assert.equal(lost(c), harmOf(cells - went), c.name + ', force ' + force + ': the rest is harm')
      assert.equal(stateOf(c), ['normal', 'flinch', 'stagger'][force] ?? 'knockdown')
      // What hurt it is the hit it came from: one reaction, not two.
      if (force) assert.deepEqual([db.hitState.key.find(c.key).cause, db.hitState.key.find(c.key).seq], ['swing', 1])
    }
  }
  // Right against it nothing is used up, and it is as hard as the throw.
  build([[WALL, X + 1, Z]])
  place([B, {x: X + free - 1}]); hit(B, 2); near(at(B).x, X + free - 1, 'nowhere to go'); assert.equal(lost(B), 1)
  // A post is met at its own face, and passed by where there is room.
  build([[POST, X + 2, Z]]); place([B, {}]); hit(B, 5); assert.ok(at(B).x < X + 2 - RADIUS && at(B).x > X + 1, 'at the post'); assert.equal(lost(B), harmOf(4 - (at(B).x - X)))
  place([B, {z: Z + 1}]); hit(B, 5); assert.deepEqual([at(B).x, lost(B)], [X + 4, 0], 'beside it')
  // It kills.
  build([[WALL, X + 1, Z]])
  place([T, {}, 2]); hit(T, 5, {who: A.key}); assert.equal(T.health(), 0); T.set({x: X, z: Z})
  notes.push('a hard wall takes what is left out of them')
}

// ---- 4. Onto somebody ----
{
  build([])
  // One stands two cells off: they meet after 1.4, and what is left throws the other one.
  const pairs = [[B, E], [E, B], [E, T], [A, B]]
  for (const [p, q] of pairs) for (let force = 2; force <= 6; force++) {
    const cells = force - 1, went = Math.min(cells, 2 - CLEAR), left = cells - went, harm = harmOf(left)
    place([p, {}], [q, {x: X + 2}]); hit(p, force)
    near(at(p).x, X + went, p.name + ' onto ' + q.name + ', force ' + force); near(at(q).x, X + 2 + (harm ? left : 0), 'and on')
    assert.deepEqual([lost(p), lost(q)], [harm, harm], 'both are hurt by it')
    assert.equal(stateOf(q), harm ? harm > 1 ? 'knockdown' : 'stagger' : 'normal')
    if (harm) assert.deepEqual([db.hitState.key.find(q.key).cause, db.hitState.key.find(p.key).cause], ['collision', 'swing'])
  }
  // Nothing is rolled for them: only the first hit asks the game.
  place([B, {}], [E, {x: X + 1}]); rules.seen.length = 0; rolls.push(0.95, 0, 0, 0); hit(B, 4, {damage: 1}); assert.deepEqual([rules.seen.length, rolls.length], [1, 3])

  // A row of three, a cell and a half between them: 5 cells through it, whoever stands where.
  const gap = 1.5, line = (order, cells, wall) => {
    build(wall === undefined ? [] : [[WALL, X + wall, Z]])
    place(...order.map((c, i) => [c, {x: X + gap * i}])); hit(order[0], cells + 1, {who: 'player:nobody'})
    return order.map((c, i) => [at(c).x - X - gap * i, lost(c), stateOf(c)])
  }
  const orders = [[B, E, T], [E, T, A], [T, A, E], [A, B, T]], open = line(orders[0], 5)
  for (const o of orders) { const got = line(o, 5); got.forEach(([went, ...rest], i) => { near(went, open[i][0], o[i].name + ' in its place'); assert.deepEqual(rest, open[i].slice(1)) }) }
  // 5 cells: 0.9 to the first, 0.9 more to the second, 3.2 for the last. It is never more than that together.
  near(open.reduce((sum, [went]) => sum + went, 0), 5, 'all of it, and no more', 1 / 256)
  ;[0.9, 0.9, 3.2].forEach((went, i) => near(open[i][0], went, 'the ' + i, 1 / 256))
  assert.deepEqual(open.map(([, harm]) => harm), [4, 4 + 3, 3], 'each is hurt by whom they ran into and who ran into them')
  assert.deepEqual(open.map(([, , state]) => state), ['knockdown', 'knockdown', 'knockdown'])

  // And a wall behind them, its face half a cell behind the last one's back.
  const [first, second, last] = line(orders[0], 5, 4)
  near(first[0], 0.9, 'as before', 1 / 256); near(second[0], 0.9, 'as before', 1 / 256); near(last[0], 4 - 0.5 - RADIUS - 3, 'up to the wall', 1 / 256)
  assert.deepEqual([first[1], second[1], last[1]], [4, 7, 3 + 3], 'and the wall takes the rest out of the last')
  for (const o of orders) line(o, 5, 4).forEach(([went, ...rest], i) => { near(went, [first, second, last][i][0], o[i].name); assert.deepEqual(rest, [first, second, last][i].slice(1)) })
  // All in a heap against it: nobody goes anywhere, and nobody is hurt more than twice.
  build([[WALL, X + 2, Z]]); place([B, {}], [E, {x: X + 0.6}], [T, {x: X + 1.2}]); hit(B, 5)
  ;[0, 0.6, 1.2].forEach((x, i) => near(at([B, E, T][i]).x, X + x, 'nowhere to go')); assert.deepEqual([B, E, T].map(lost), [4, 8, 8])
  // Half in the way is in the way; a body's width aside isn't.
  build([]); place([B, {}], [E, {x: X + 2, z: Z + 0.5}]); hit(B, 5); assert.ok(at(B).x < X + 2 && lost(E) > 0)
  place([B, {}], [E, {x: X + 2, z: Z + 0.61}]); hit(B, 5); assert.deepEqual([at(B).x, lost(E)], [X + 4, 0])
  // Somebody it kills is out of the way, but what was left went into them.
  place([B, {}], [E, {x: X + 1}, 2], [T, {x: X + 2}]); hit(B, 5, {who: A.key}); assert.deepEqual([E.health(), lost(T)], [0, 0]); near(at(B).x, X + 0.4, 'stopped there')
  // Whoever threw it is hurt like anybody else, and by nobody.
  place([B, {}], [A, {x: X + 1}]); hit(B, 5, {who: A.key, from: {x: X - 1, z: Z}}); assert.ok(lost(A) > 0); assert.equal(db.hitState.key.find(A.key).by, '')
  notes.push('5 cells through a row of three move them 0.9, 0.9 and 3.2, hurt them 4, 7 and 3, and with a wall behind them 6 for the last')
}

// ---- 5. Edges, steps and faces ----
{
  // On a wall three cubes high, two cells of it before the edge.
  const top = [[WALL, X, Z], [WALL, X + 1, Z]]
  build(top)
  const y = 3
  for (const c of all) {
    place([c, {y}]); hit(c, 2); assert.deepEqual([at(c).x, c.body().y, c.body().vy], [X + 1, y, 0], 'still on it'); assert.equal(db.toppled.count(), 0)
    place([c, {y}]); hit(c, 5, {who: A.key === c.key ? B.key : A.key})
    assert.equal(at(c).x, X + 4); assert.equal(c.body().y, y, 'out over the edge at its height'); assert.ok(c.body().vy < 0); assert.equal(lost(c), 0)
    assert.equal(db.toppled.key.find(c.key).who, A.key === c.key ? B.key : A.key)
    // Down it comes, as everybody does, down or not, and nobody walks it there.
    let last = y, ticks = 0
    while (c.body().vy) { tick(); assert.ok(++ticks < 40 && c.body().y <= last); last = c.body().y }
    assert.deepEqual([at(c).x, c.body().y, db.toppled.count()], [X + 4, 0, 0]); assert.ok(ticks > 3, 'not at once'); assert.equal(stateOf(c), 'knockdown')
  }
  // Over a gap between two of them: it doesn't drop into it on the way.
  build([...top, [WALL, X + 3, Z], [WALL, X + 4, Z], [WALL, X + 5, Z]]); place([B, {y}]); hit(B, 5); assert.deepEqual([at(B).x, B.body().y], [X + 4, y]); assert.equal(lost(B), 0)
  // One hanging on a wall's face, or in the air, is thrown off it and falls.
  build([[WALL, X + 1, Z]]); place([B, {x: X + 0.2, y: 1, vy: 0, grip: 6}]); hit(B, 4, {from: {x: X + 1, z: Z}}); near(at(B).x, X - 2.8, 'off the wall'); assert.ok(B.body().vy < 0 && !(B.body().grip >= 1 && B.body().grip !== walk.SPENT))
  place([B, {x: X - 3, y: 1, vy: 2}]); hit(B, 3, {way: -1}); assert.deepEqual([at(B).x, B.body().y, B.body().vy], [X - 5, 1, 2], 'and goes on rising')
  // Under somebody else's feet there is room.
  build([]); place([B, {}], [E, {x: X + 2, y: 2.5, vy: -1}]); hit(B, 4); assert.deepEqual([at(B).x, lost(E)], [X + 3, 0])
}

// ---- 6. The creature, as anybody ----
{
  build([])
  // Thrown onto somebody, and somebody onto it: to the letter what two fighters get.
  const story = (c, o, cells, force) => {
    place([c, {}], [o, {x: X + cells}]); hit(c, force)
    return [c, o].map(who => [at(who), who.body().y, lost(who), stateOf(who)])
  }
  for (const cells of [1, 1.3, 2, 2.75]) for (const force of [2, 3, 5]) {
    const two = story(E, T, cells, force)
    for (const c of [B, E]) {
      assert.deepEqual(story(C, c, cells, force), two, 'the creature onto ' + c.name)
      assert.deepEqual(story(c, C, cells, force), two, c.name + ' onto the creature')
    }
  }
  // Over an edge it falls, and is hurt by that as they are.
  const over = c => { build([0, 3, 6].flatMap(y => [[WALL, X, Z, y], [WALL, X + 1, Z, y]])); place([c, {y: 9}]); hit(c, 4); for (let i = 0; i < 40; i++) tick(); return [at(c), c.body().y, c.body().vy, lost(c)] }
  const fell = over(E); assert.equal(fell[1], 0); assert.ok(fell[3] > 0)
  assert.deepEqual(over(C), fell)
  notes.push('the creature is thrown, is in the way and falls as everybody else')
}

// ---- 7. Nobody, nowhere ----
{
  for (const c of all) { place([c, {}]); hit(c, 5, {from: at(c)}); assert.deepEqual(at(c), {x: X, z: Z}, 'from its own spot it goes no way'); assert.equal(stateOf(c), 'knockdown') }
  place([T, {}, 1]); hit(T, 5, {damage: 3}); assert.equal(db.hitState.key.find(T.key), undefined, 'a dead one is thrown nowhere'); T.set({x: X, z: Z})
}

// ---- 8. Anybody, anywhere ----
{
  let r = 12345
  const dice = n => { r = Math.imul(r ^ r >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return (r >>> 0) % n }
  let throws = 0, met = 0, walls = 0
  for (let round = 0; round < 40; round++) {
    const tiles = [], used = new Set()
    for (let i = 0; i < 9; i++) { const x = dice(9), z = dice(9), k = x + ',' + z; if (!used.has(k)) { used.add(k); tiles.push([[WALL, CUBE, POST][dice(3)], X + x - 4, Z + z - 4]) } }
    build(tiles)
    for (let n = 0; n < 6; n++) {
      const spots = []
      for (const c of all) for (let i = 0; i < 20; i++) {
        const p = {x: dice(2048) / 256, z: dice(2048) / 256}
        const free = (x, z) => ![-0.4, 0, 0.4].some(a => [-0.4, 0, 0.4].some(b => used.has(Math.round(x + a) + ',' + Math.round(z + b))))
        if (free(p.x, p.z) && spots.every(([o, q]) => Math.max(Math.abs(q.x - X + 4 - p.x), Math.abs(q.z - Z + 4 - p.z)) > CLEAR)) { spots.push([c, {x: X - 4 + p.x, z: Z - 4 + p.z}]); break }
      }
      const c = spots[dice(spots.length)][0], force = dice(9), [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][dice(4)]
      const go = () => { place(...spots); const p = at(c); hit(c, force, {from: {x: p.x - dx, z: p.z - dz}}); return JSON.stringify(all.map(o => [at(o), o.body().y, lost(o), stateOf(o)])) }
      const once = go(), scene = sceneOf(timer(clock), 'alpha', true)
      let went = 0
      for (const [o, from] of spots) {
        const p = at(o), along = (p.x - from.x) * dx + (p.z - from.z) * dz
        assert.ok(along >= 0 && Math.abs((p.x - from.x) * dz) + Math.abs((p.z - from.z) * dx) < 1e-9, 'only the way it was hit'); went += along
        assert.deepEqual([o.body().y, o.body().vy], [0, 0])
        const wide = 0.5 + RADIUS
        for (const [tile, x, z] of tiles) if (tile !== POST) assert.ok(Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) >= wide - 1 / 1024, o.name + ' in a wall')
        for (const [q] of spots) if (q !== o) assert.ok(Math.hypot(at(q).x - p.x, at(q).z - p.z) >= CLEAR - 1e-9, 'in somebody')
        if (lost(o)) met++
      }
      assert.ok(went <= Math.max(0, force - 1) + 1e-9, 'further than it was thrown: ' + went); assert.ok(scene)
      assert.equal(go(), once, 'the same every time'); throws++; if (lost(c) && spots.filter(([o]) => lost(o)).length === 1) walls++
    }
  }
  assert.ok(met > 60 && walls > 10, [met, walls].join())
  notes.push(`${throws} throws among walls and people, ${met} hurt: nobody in anything, nobody further than thrown, the same each time`)
}
console.log('PASS knockback: ' + notes.join('; '))
