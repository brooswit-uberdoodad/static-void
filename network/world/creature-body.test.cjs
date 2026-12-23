// The room's one creature has a body like anybody's (index.ts creatureBody):
// between cells and at a height, walked, stood on, thrown and dropped by the same
// steps as players and NPCs. The module's real reducers on in-memory tables: two
// players, an NPC of each of two camps and the creature, on open ground with walls
// put up on it. Being thrown is knockback.test.cjs, its hits and counter creature.test.cjs.
//   1. it walks a cell a turn to the middle of the next, up to somebody and no further;
//   2. it is as wide as a body, not a cell, and there is room over its head and on it;
//   3. a fall, from every height, takes what it takes from an NPC;
//   4. landings on somebody, either way round, are what they are between two fighters;
//   5. a floor that breaks under it, and a game without camps or towns, where it is down at once;
//   6. a room saved before it had a body: the same place, health, revision, hit and
//      target, and nothing written until it moves;
//   7. what clients read: its row as ever, and its body beside the NPCs';
//   8. a new creature has nothing of the last one's.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/creature-body.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, WALL = 601, SAFE = 10, MOST = 8, X = -10, Z = 3, KEY = 'creature:alpha'
function build(name, camped) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'creature-body-' + name + '-'))
  fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') + `\nexport const fall = {safe:${SAFE}, damage:${MOST}};\n`)
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  if (camped) {
    const wave = [{creature: 'fighter', equipment: 'sword', count: 1, health: 20}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
    pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
    pack.camps = ['ember', 'tide'].map(name => ({name, structure: name + '-camp', muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1}))
  }
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
  require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(world, 'fixtures/tower-tiles.json')})
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  const m = require('./test-module.cjs')(out)
  const {api, client, timer, db, survey, walk, rolls} = m, {characterOf, hitCharacter} = api.inside, {cellOf, BODY, TICK_MICROS} = walk
  const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
  const tabs = {A: client(id('A')), B: client(id('B'))}
  const g = {...m, tabs, clock: 0n, cellOf, BODY}
  const stamp = () => { for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch = g.clock }
  const run = (name, reducer) => { const row = db[name].roomId.find('alpha'); if (row) reducer(timer(g.clock), {clock: row}) }
  g.tick = () => { g.clock += TICK_MICROS; stamp(); run('campClock', api.campTurn); run('attackClock', api.attackTurn); run('shotClock', api.shotTurn) }
  g.turn = () => { g.clock += 1_000_000n; stamp(); assert.ok(db.entityClock.roomId.find('alpha')); run('entityClock', api.entityTurn) }
  api.joinRoom(tabs.A, {roomId: 'alpha', intent: 'host'}); api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'})
  const seed = survey.seedFor('alpha', db.room.roomId.find('alpha')?.seedIndex ?? 0)
  const load = who => { for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
    db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))}) }
  const player = name => {
    const who = id(name), me = () => db.player.identity.find(who)
    return {name, key: 'player:' + who.toHexString(), body: () => db.motion.identity.find(who), health: () => me().health,
      walk: (mx = 0, mz = 0, act = 0) => api.stepIntent(tabs[name], {sequence: db.motion.identity.find(who).sequence + 1, mx, mz, act}),
      set(at, health = 20) {
        const cell = {x: cellOf(at.x), z: cellOf(at.z)}
        db.player.identity.update({...me(), ...cell, health})
        db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
        db.motion.identity.update({...this.body(), y: 0, vy: 0, crouch: false, grip: 0, ...at}); load(who)
      }}
  }
  const npc = camp => {
    const row = [...db.campUnit.iter()].find(u => u.camp === camp)?.key; assert.ok(row, camp + ' sent its fighter')
    return {name: camp, key: 'npc:' + row, body: () => db.npcBody.key.find(row), health: () => db.npc.key.find(row)?.health ?? 0,
      set(at, health = 20) {
        db.npc.key.update({...db.npc.key.find(row), x: cellOf(at.x), z: cellOf(at.z), health})
        db.npcBody.key.update({...db.npcBody.key.find(row), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...at})
      }}
  }
  const slime = g.slime = () => db.entity.roomId.find('alpha')
  const C = g.C = {name: 'the creature', key: KEY, body: () => db.entityBody.roomId.find('alpha') ?? {x: slime().x, z: slime().z, y: 0, vy: 0, crouch: false, grip: 0}, health: () => slime().health,
    set(at, health = 20) {
      db.entity.roomId.update({...slime(), x: cellOf(at.x), z: cellOf(at.z), health})
      db.entityBody.roomId.delete('alpha'); db.entityBody.insert({roomId: 'alpha', y: 0, vy: 0, crouch: false, grip: 0, ...at})
    }}
  g.A = player('A'); g.B = player('B')
  if (camped) { for (let i = 0; i < 24; i++) g.tick(); g.E = npc('ember'); g.T = npc('tide') }
  const all = [g.A, g.B, ...camped ? [g.E, g.T] : [], C]
  g.state = c => { const s = db.hitState.key.find(c.key); return s && s.until > g.clock ? s.state : 'normal' }
  g.at = c => ({x: c.body().x, z: c.body().z})
  /** Everybody where given or far off, unhurt, with nothing going on. */
  g.place = (...spots) => {
    g.clock += 60_000_000n; stamp(); rolls.length = 0
    for (const t of ['hitState', 'hitForce', 'grudge', 'toppled', 'attack']) for (const row of [...db[t].iter()]) db[t].key.delete(row.key)
    db.reaction.roomId.delete('alpha')
    // It stops when the creature dies, which a test here makes good.
    if (!db.entityClock.roomId.find('alpha')) db.entityClock.insert({roomId: 'alpha', scheduledId: 0n, scheduledAt: undefined})
    all.forEach((c, i) => c.set({x: X + 4 * i - 8, z: Z + 9}))
    for (const [c, spot, health] of spots) c.set({x: X, z: Z, ...spot}, health)
  }
  /** Loose in the air from here: the camps' clock has it, or, a player, their own ticks. */
  g.loose = (c, who = '') => { c.set({...g.at(c), y: c.body().y, vy: -1 / 4096}, c.health()); if (!c.walk) db.toppled.insert({key: c.key, roomId: 'alpha', who}) }
  g.fallen = c => { for (let i = 0; i < 80 && c.body().vy; i++) { g.tick(); if (c.walk) c.walk() } assert.equal(c.body().vy, 0, c.name + ' is down') }
  g.hit = (c, force, from) => { const now = {...timer(g.clock)}; return hitCharacter(now, characterOf(now, c.key), 0, {walkable: () => true}, {who: '', impact: force, cause: 'swing', weapon: 'sword', from}) }
  // Walls of our own, three cubes each, on the open ground west of the start.
  const untouched = new Map(), AREA = {minX: X - 7, maxX: X + 9, minZ: Z - 7, maxZ: Z + 12}
  g.walls = tiles => {
    for (const [key, payload] of untouched) db.chunk.key.update({...db.chunk.key.find(key), payload})
    for (let cx = Math.floor(AREA.minX / survey.size); cx <= Math.floor(AREA.maxX / survey.size); cx++) for (let cz = Math.floor(AREA.minZ / survey.size); cz <= Math.floor(AREA.maxZ / survey.size); cz++) {
      const row = db.chunk.key.find('alpha:' + cx + ':' + cz)
      if (!untouched.has(row.key)) untouched.set(row.key, row.payload)
      const chunk = JSON.parse(untouched.get(row.key))
      if (tiles.length) {
        chunk.regions.push({name: 'yard', kind: 'tower', ...AREA, base: 0, storeys: 4, storeyHeight: 3})
        chunk.cubes = [...chunk.cubes ?? [], ...tiles.filter(([x, z]) => Math.floor(x / survey.size) === cx && Math.floor(z / survey.size) === cz).map(([x, z, y = 0]) => ({id: WALL, x, y, z, turns: 0}))]
      }
      db.chunk.key.update({...row, payload: JSON.stringify(chunk)})
    }
  }
  g.place()
  return g
}
const w = build('camps', true), {A, B, E, T, C, db, api, place, walls, at, state, BODY, cellOf} = w
const notes = [], near = (a, b, what) => assert.ok(Math.abs(a - b) < 1 / 64, what + ': ' + a + ', not ' + b), lost = c => 20 - c.health()
const dead = c => [c, {x: X - 6, z: Z - 6}, 0]
const revision = () => w.slime().revision

// ---- 1. Walking ----
{
  walls([]); place([C, {}], [A, {x: X + 5}], dead(B))
  for (let i = 1; i <= 4; i++) {
    const was = revision(); w.turn()
    near(C.body().x, X + i, 'a cell a turn'); near(C.body().z, Z, 'straight on')
    assert.deepEqual([w.slime().x, w.slime().z, revision()], [X + i, Z, was + 1], 'and its row says so')
  }
  const {x} = C.body(), was = revision(); w.turn(); w.turn()
  assert.deepEqual([C.body().x, revision()], [x, was], 'next to them it stays')
  // Somebody halfway in its way: it goes up to them, and into nobody.
  place([C, {}], [A, {x: X + 5}], dead(B), [E, {x: X + 1.4, z: Z + 0.2}])
  for (let i = 0; i < 3; i++) { w.turn(); assert.ok(Math.hypot(at(C).x - at(E).x, at(C).z - at(E).z) >= 0.6 - 1e-9, 'not into them') }
  // Out of somebody it was saved on top of, as an NPC is.
  place([C, {}], [A, {x: X + 5}], dead(B), [E, {x: X + 0.1}]); w.turn()
  assert.ok(Math.hypot(at(C).x - at(E).x, at(C).z - at(E).z) > 0.1, 'it gets clear')
  // A wall is as solid as ever.
  walls([[X + 1, Z]]); place([C, {}], [A, {x: X + 5}], dead(B))
  for (let i = 0; i < 6; i++) { w.turn(); assert.ok(Math.max(Math.abs(at(C).x - X - 1), Math.abs(at(C).z - Z)) >= 0.8 - 1 / 1024, 'not in the wall') }
  walls([])
  notes.push('it walks a cell a turn as before, up to bodies and round nobody')
}

// ---- 2. In the way ----
{
  // A player and an NPC stop where they stop at each other.
  const upTo = o => { place([A, {x: X - 2}], [o, {}]); for (let i = 0; i < 30; i++) { w.tick(); A.walk(1000, 0) } return at(A).x }
  assert.equal(upTo(C), upTo(E)); near(upTo(C), X - 0.6, 'up against it')
  // Past its shoulder, in its own cell: that was solid from edge to edge.
  place([A, {x: X - 2, z: Z + 0.65}], [C, {}]); for (let i = 0; i < 20; i++) { w.tick(); A.walk(1000, 0) }
  assert.ok(at(A).x > X + 1, 'by it, through its cell')
  // Over its head, and onto it.
  const over = o => { place([A, {x: X - 1, y: BODY + 0.4, vy: 3}], [o, {}]); const ys = []; for (let i = 0; i < 12; i++) { w.tick(); A.walk(1000, 0); ys.push([at(A).x, A.body().y]) } return ys }
  assert.deepEqual(over(C), over(E)); assert.ok(at(A).x > X, 'on over it')
  const on = o => { place([A, {y: BODY, vy: 0}], [o, {}]); w.tick(); A.walk(); return [A.body().y, A.body().vy] }
  assert.deepEqual(on(C), on(E)); near(on(C)[0], BODY, 'stood on its head')
  // From up there it is under them, not next to them: a step brings them down beside it.
  assert.equal(at(C).x, X)
  notes.push('as wide as a body, with room over it and on it')
}

// ---- 3. Falls ----
{
  const seen = []
  for (const y of [0.5, 1, 2, 3, 4, 6, 8, 9, 11]) {
    const fall = c => { place([c, {y}]); w.loose(c); w.fallen(c); assert.equal(c.body().y, 0); return [at(c), lost(c), state(c)] }
    const was = fall(E); assert.deepEqual(fall(C), was, 'from ' + y); assert.deepEqual(fall(A).slice(0, 2), was.slice(0, 2), 'a player from ' + y)
    seen.push(was[1])
  }
  assert.ok(seen[0] === 0 && seen.at(-1) > 0 && seen.every((n, i) => !i || n >= seen[i - 1]))
  // It does nothing else on its way down, and its turn doesn't walk it there.
  place([C, {y: 9}], [A, {x: X + 5}], dead(B)); w.loose(C); w.tick(); const mid = {...C.body()}; w.turn()
  assert.deepEqual(C.body(), mid); w.fallen(C); assert.equal(at(C).x, X)
  // To its death: it goes as any death of its does, and counts nobody.
  place([C, {y: 11}, 1]); w.loose(C); w.fallen(C); assert.equal(C.health(), 0)
  notes.push('falls from 0.5 to 11 cubes take ' + seen.join(' ') + ' off it, an NPC and a player alike')
}

// ---- 4. Landings ----
{
  let n = 0
  for (const y of [3, 6, 9]) {
    const land = (c, o) => { place([c, {y: y + BODY}], [o, {}]); w.loose(c); for (let i = 0; i < 80 && c.body().vy; i++) { w.tick(); if (c.walk) c.walk() } return [lost(c), lost(o), state(o), at(o)] }
    const two = land(E, T)
    assert.equal(two[2], 'knockdown'); assert.equal(two[0], 0)
    for (const o of [A, E, T]) {
      assert.deepEqual(land(C, o), two, 'the creature onto ' + o.name + ' from ' + y)
      assert.deepEqual(land(o, C), two, o.name + ' onto the creature from ' + y); n += 2
    }
  }
  // It is the lander's doing: the player who came down on it is whom it turns on.
  place([A, {y: 2.2 + BODY}], [C, {}], dead(B)); w.loose(A); w.fallen(A)
  assert.equal(state(C), 'knockdown'); assert.equal(db.reaction.roomId.find('alpha'), undefined, 'reeling, it forgets whom')
  notes.push(n + ' landings on it and by it, as between two fighters')
}

// ---- 5. Off an edge, with and without a clock to bring it down ----
{
  const wall = [0, 3, 6].flatMap(y => [[X, Z, y], [X + 1, Z, y]])
  walls(wall)
  // Where it goes is still the game's to say, by cells of open ground: up there it has none, and stays.
  place([C, {y: 9}], [A, {x: X + 5}], dead(B)); w.turn(); assert.deepEqual([at(C).x, C.body().y], [X, 9])
  place([C, {y: 9}]); w.hit(C, 5, {x: X - 1, z: Z}); assert.ok(C.body().vy < 0 && db.toppled.key.find(KEY)); w.fallen(C)
  const down = [at(C), C.body().y, lost(C)]; assert.equal(down[1], 0); assert.ok(down[2] > 0); assert.equal(db.toppled.key.find(KEY), undefined)
  walls([])
  const q = build('alone', false); q.walls(wall)
  assert.equal(q.db.campClock.roomId.find('alpha'), undefined)
  q.place([q.C, {y: 9}]); q.hit(q.C, 5, {x: X - 1, z: Z}); assert.deepEqual([q.at(q.C), q.C.body().y, 20 - q.C.health()], down, 'the same end of it, at once')
  notes.push('thrown off nine cubes it takes ' + down[2] + ', with a clock of the camps or none')
}

// ---- 6. A room from before ----
{
  place([A, {x: X + 5}], dead(B))
  const saved = {roomId: 'alpha', x: X, z: Z, health: 13, revision: 41}, reel = {key: KEY, roomId: 'alpha'}
  db.entity.roomId.update({...saved}); db.entityBody.roomId.delete('alpha')
  // Staggered back then, by the row as it was saved.
  w.hit(C, 3, {x: X - 1, z: Z}); const scar = {...db.hitState.key.find(KEY)}; assert.equal(state(C), 'knockdown')
  db.entity.roomId.update({...saved}); db.entityBody.roomId.delete('alpha')
  for (let i = 0; i < 5; i++) w.tick()
  w.turn(); assert.deepEqual(w.slime(), saved, 'nothing of it is written while it reels'); assert.equal(db.entityBody.roomId.find('alpha'), undefined)
  assert.deepEqual(db.hitState.key.find(KEY), scar, 'nor its hit')
  const c = api.inside.characterOf(w.timer(w.clock), KEY)
  assert.deepEqual([c.x, c.z, c.health, c.body], [X, Z, 13, {x: X, z: Z, y: 0, vy: 0, crouch: false, grip: 0}], 'on the middle of its cell')
  // Up again it goes on from there.
  w.clock += 10_000_000n; w.turn()
  assert.deepEqual({...w.slime()}, {...saved, x: X + 1, revision: 42}); near(C.body().x, X + 1, 'a cell on')
  // Its row moved without its body, as an older server does: the row has it.
  db.entity.roomId.update({...w.slime(), x: X + 3, z: Z + 1})
  assert.deepEqual(api.inside.characterOf(w.timer(w.clock), KEY).body, {x: X + 3, z: Z + 1, y: 0, vy: 0, crouch: false, grip: 0})
  // Set on somebody: that is kept too, and its swing comes.
  place([A, {x: X + 1}], dead(B)); db.entity.roomId.update({...saved}); db.entityBody.roomId.delete('alpha')
  db.reaction.insert({roomId: 'alpha', target: w.tabs.A.sender, armedAt: w.clock}); w.turn()
  assert.deepEqual([lost(A), w.slime()], [1, saved], 'it answers from where it was')
  notes.push('a room saved without its body keeps its place, health, revision, hit and target')
}

// ---- 7. What clients read ----
{
  place([C, {x: X + 0.25, y: 0}, 9], [A, {x: X + 4}], [B, {x: X + 6}])
  const motion = () => api.npcMotionInMyRoom(w.tabs.A).find(r => r.key === KEY), moves = () => api.npcMovesInMyRoom(w.tabs.A).find(r => r.key === KEY)
  const row = api.entityInMyRoom(w.tabs.A); assert.deepEqual([row].flat().map(e => [e.roomId, e.x, e.z, e.health]), [['alpha', X, Z, 9]])
  assert.deepEqual(motion(), {key: KEY, roomId: 'alpha', x: X + 0.25, z: Z, y: 0, faction: '', foe: '', fx: 0, fz: 1})
  assert.equal(moves(), undefined, 'nothing to say while it stands')
  C.set({x: X, z: Z, y: 5, vy: -3}); assert.deepEqual([motion().y, moves()], [5, {key: KEY, vy: -3, crouch: false, grip: 0}])
  C.set({x: X + 0.25, z: Z}, 0); assert.deepEqual([motion().x, moves()], [X + 0.25, undefined], 'dead it lies where it fell')
  // One saved without a body has its cell alone, until its first turn.
  C.set({x: X, z: Z}); db.entityBody.roomId.delete('alpha'); const was = {...w.slime()}; assert.equal(motion(), undefined)
  place([A, {x: X + 1}]); C.set({x: X, z: Z}, was.health); db.entityBody.roomId.delete('alpha'); w.turn()
  assert.deepEqual([motion().x, motion().y, w.slime()], [X, 0, was], 'its row stays as it was')
  notes.push('clients read its row as ever, and its body beside the NPCs')
}

// ---- 8. The next one ----
{
  place([C, {x: X + 0.3, y: 6}]); w.loose(C)
  // A new host's, over the old one's room.
  const {A: a, B: b} = w.tabs
  api.leave(b); api.leave(a); api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
  assert.deepEqual([db.entityBody.roomId.find('alpha'), db.toppled.key.find(KEY)], [undefined, undefined])
  assert.deepEqual(api.inside.characterOf(w.timer(w.clock), KEY).body, {x: w.slime().x, z: w.slime().z, y: 0, vy: 0, crouch: false, grip: 0})
  notes.push('a new one starts on the ground')
}
console.log('PASS creature body: ' + notes.join('; '))
