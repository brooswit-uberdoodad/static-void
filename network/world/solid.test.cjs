// Nobody stands in anybody (bodies.ts), through the module's real reducers on
// in-memory tables: two players and an NPC of each of two camps, on open ground.
//   1. walking or sprinting into somebody stops at contact, whoever the two are:
//      two players, a player and an NPC either way round, two NPCs;
//   2. one a cell at a time (moveIntent) is refused a cell somebody is in;
//   3. a hit pushes nobody into anybody;
//   4. joining, coming back, getting up again and going on to the next world
//      put a player beside whoever is there;
//   5. the dead are nobody's obstacle, and somebody back up among others is;
//   6. people a room was saved with on one spot walk out of each other, and
//      never through anybody else;
//   7. with no room left nobody is put on anybody: a camp's next member stays
//      home until there is, and who joins is told no.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/solid.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, out = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-')), SPEED = 6
fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') +
  '\nexport const sprint = {speed:' + SPEED + ', recoveryMicros:350_000n};\n')
{
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = [{creature: 'fighter', equipment: 'sword', count: 1, health: 20}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
  pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
  pack.camps = [{name: 'ember', structure: 'ember-camp', enemies: ['tide'], muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1},
    {name: 'tide', structure: 'tide-camp', muster: [{x: 0, z: 0}], wave, first: 1, every: 3600, cap: 1}]
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
}
require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(world, 'fixtures/tower-tiles.json')})
{
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
}
const {api, client, timer, db, survey, walk, rolls} = require('./test-module.cjs')(out)
const {CLEAR} = require(out + '/check/bodies.js')
const {SPRINT, JUMP, DUCK, STEP, TICK_SECONDS, TICK_MICROS, cellOf} = walk
const {perform, characterOf} = api.inside

const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
const tabs = {A: client(id('A')), B: client(id('B'))}
let clock = 1_000_000n
const stamp = () => { for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch = clock }
stamp()
const tick = (camps = false) => {
  clock += TICK_MICROS; stamp()
  for (const [name, reducer] of [...camps ? [['campClock', api.campTurn]] : [], ['attackClock', api.attackTurn], ['shotClock', api.shotTurn]]) {
    const row = db[name].roomId.find('alpha')
    if (row) reducer(timer(clock), {clock: row})
  }
}
api.joinRoom(tabs.A, {roomId: 'alpha', intent: 'host'})
api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'})
const load = who => {
  const seed = survey.seedFor('alpha', db.room.roomId.find('alpha')?.seedIndex ?? 0)
  for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
    db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))})
}
const player = name => {
  const who = id(name), me = () => db.player.identity.find(who)
  const p = {name, who, key: 'player:' + who.toHexString(), me, body: () => db.motion.identity.find(who), living: () => me()?.health > 0,
    walk: (mx, mz, act = 0) => api.stepIntent(tabs[name], {sequence: p.body().sequence + 1, mx, mz, act}),
    set(at, health = 20) {
      const cell = {x: cellOf(at.x), z: cellOf(at.z)}
      db.player.identity.update({...me(), ...cell, health})
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
      db.motion.identity.update({...p.body(), y: 0, vy: 0, crouch: false, grip: 0, ...at}); load(who)
    }}
  return p
}
for (let i = 0; i < 24; i++) tick(true)
const npc = camp => {
  const row = [...db.campUnit.iter()].find(u => u.camp === camp)?.key
  assert.ok(row, camp + ' sent its fighter')
  const n = {name: camp, key: 'npc:' + row, row, body: () => db.npcBody.key.find(row), living: () => db.npc.key.find(row).health > 0,
    walk: (mx, mz, bits = 0) => perform(timer(clock), characterOf(timer(clock), n.key), {act: 'walk', mx, mz, bits}),
    set(at, health = 20) {
      db.npc.key.update({...db.npc.key.find(row), x: cellOf(at.x), z: cellOf(at.z), health})
      db.npcBody.key.update({...db.npcBody.key.find(row), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...at})
    }}
  return n
}
const A = player('A'), B = player('B'), E = npc('ember'), T = npc('tide'), all = [A, B, E, T]
const apart = (p, q) => { const a = p.body(), b = q.body(); return Math.hypot(a.x - b.x, a.z - b.z) }
// Nobody in anybody, but for those who were already and only get out of it.
const near = new Map()
const check = (what, first = false) => {
  for (const p of all) for (const q of all) if (p.key < q.key) {
    const a = p.body(), b = q.body(), d = apart(p, q), pair = p.key + q.key
    const beside = p.living() && q.living() && a.y < b.y + walk.heightOf(b) - 1 / 1024 && b.y < a.y + walk.heightOf(a) - 1 / 1024
    if (beside && d < CLEAR && !first) assert.ok(d >= (near.get(pair) ?? CLEAR), what + ': ' + p.name + ' in ' + q.name + ', ' + d)
    near.set(pair, beside ? d : undefined)
  }
}
const place = (...spots) => { all.forEach((c, i) => c.set(spots[i] ?? {x: 40 + 3 * i, z: 40})); near.clear(); check('', true) }
// The open ground west of the start, clear of the creature's row and the items.
const X = -6, Z = 3
const notes = []

// ---- 1. Into each other, walking and sprinting ----
{
  let n = 0
  for (const p of all) for (const q of all) if (p !== q) for (const [act, step] of [[0, STEP], [SPRINT, SPEED * TICK_SECONDS]]) {
    const spots = all.map(c => c === p ? {x: X, z: Z} : c === q ? {x: X + 2, z: Z} : undefined), what = p.name + ' into ' + q.name
    place(...spots)
    const there = q.body()
    for (let i = 0; i < 20; i++) { tick(); p.walk(1000, 0, act); check(what); if (!i) assert.ok(Math.abs(p.body().x - X - step) < 1 / 1024) }
    assert.ok(apart(p, q) < CLEAR + 0.01, what + ' comes right up to them: ' + apart(p, q))
    assert.deepEqual([q.body().x, q.body().z], [there.x, there.z], 'and moves them nowhere')
    // Both at once, head on and then a little to one side of each other.
    place(...spots); q.set({x: X + 2, z: Z + 0.25})
    for (let i = 0; i < 25; i++) { tick(); p.walk(1000, 0, act); check(what); q.walk(-1000, 0, act); check(what) }
    assert.ok(p.body().x > q.body().x + 1, what + ': the two pass each other')
    n++
  }
  notes.push(n + ' meetings of players and NPCs, walking and sprinting')
}
{
  // Over somebody who crouches, onto a head, and down off it again.
  place({x: X, z: Z}, {x: X + 1.5, z: Z})
  let top = 0
  for (let i = 0; i < 60; i++) { tick(); B.walk(0, 0, DUCK); A.walk(1000, 0, i ? 0 : JUMP); check('a jump'); top = Math.max(top, A.body().y) }
  assert.ok(top > 0.9 && A.body().x > X + 3 && !A.body().vy, 'over the crouching one and on')
  place({x: X, z: Z, y: 3, vy: -1}, {x: X, z: Z})
  for (let i = 0; i < 40; i++) { tick(); A.walk(0, 0, 0); check('a fall') }
  assert.ok(A.body().y === 0 && !A.body().vy && apart(A, B) >= CLEAR, 'nobody lives on a head')
}

// ---- 2. A cell at a time ----
{
  place({x: X, z: Z}, {x: X + 1, z: Z})
  const go = () => { clock += 200_000n; stamp(); api.moveIntent(tabs.A, {dx: 1, dy: 0}) }
  assert.throws(go, /Blocked cell/)
  B.set({x: X + 1, z: Z + 1}); go(); assert.equal(A.me().x, X + 1); check('a cell')
}

// ---- 3. Knocked back ----
{
  const hit = (...spots) => {
    place(...spots)
    const s = db.stance.identity.find(A.who)
    perform(timer(clock), characterOf(timer(clock), E.key), {act: 'swing', ax: 1_000_000, az: 0})
    rolls.push(0.3)
    for (let i = 0; i < 20 && db.npc.key.find(T.row).health === 20; i++) tick()
    check('a push'); rolls.length = 0
    assert.ok(db.npc.key.find(T.row).health < 20, 'the blow lands')
    return T.body().x
  }
  const e = {x: X, z: Z}, t = {x: X + 1, z: Z}
  assert.equal(hit(undefined, undefined, e, t), X + 2, 'a stagger pushes them back')
  for (let i = 0; i < 80; i++) tick()
  const back = hit(undefined, {x: X + 2, z: Z + 0.4}, e, t)
  assert.ok(back > X + 1.55 && apart(T, B) >= CLEAR && apart(T, B) < CLEAR + 1 / 1024, 'but no further than whoever is behind them')
  for (let i = 0; i < 80; i++) tick()
  notes.push('a blow throws nobody into anybody')
}

// ---- 4. Put somewhere ----
{
  // B leaves; the others gather where it stood and at the start.
  place({x: 0, z: 0}, {x: X, z: Z})
  api.leave(tabs.B); E.set({x: X, z: Z}); T.set({x: 0.6, z: 0.4}); near.clear()
  api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'resume'})
  check('back'); assert.ok(apart(B, E) >= CLEAR && apart(B, E) < 2, 'beside where it was')
  api.leave(tabs.B)
  api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'})
  check('joined'); assert.ok(Math.hypot(B.body().x, B.body().z) < 3, 'beside the start')
  // Up again at the start, with the start taken.
  B.set({x: X, z: Z}, 0); A.set({x: 0, z: 0})
  api.actionIntent(tabs.B, {sequence: B.me().actionSeq + 1, choice: 10})
  assert.ok(B.living()); near.clear(); check('up again'); assert.ok(Math.hypot(B.body().x, B.body().z) < 3)
  // And both to a new world.
  api.actionIntent(tabs.A, {sequence: A.me().actionSeq + 1, choice: 100})
  assert.equal(apart(A, B) >= CLEAR, true, 'side by side in the next world')
  load(A.who); load(B.who)
  notes.push('joining, resuming, recovering and the next world')
}
notes.push('the dead')
{
  // ---- 5. The dead ----
  const gone = npcs => npcs.every(n => db.npc.key.find(n.row))
  // The next world has its own people: these two are set by hand where they still are.
  if (!gone([E, T])) for (let i = 0; i < 24; i++) tick(true)
  const [e, t] = [npc('ember'), npc('tide')]
  all.splice(2, 2, e, t)
  place({x: X, z: Z}, {x: X + 1.5, z: Z}, {x: X + 3, z: Z})
  B.set({x: X + 1.5, z: Z}, 0); e.set({x: X + 3, z: Z}, 0)
  for (let i = 0; i < 30; i++) { tick(); A.walk(1000, 0) }
  assert.ok(Math.abs(A.body().x - X - 30 * STEP) < 0.05 && A.body().z === Z, 'straight over the fallen')
  // ---- 6. A room saved with people on one spot ----
  // A player walks out any way it likes, and past nobody else.
  for (const [mx, mz] of [[1000, 0], [-1000, 0], [0, 1000], [600, -600]]) {
    place({x: X, z: Z}, {x: X, z: Z}, {x: X + 2, z: Z})
    for (let i = 0; i < 12; i++) { tick(); A.walk(mx, mz); check('out of B') }
    assert.ok(apart(A, B) >= CLEAR, 'out of it')
  }
  // NPCs do by themselves: both camps' on one spot with a player, and none told to.
  place({x: X, z: Z}, {x: X + 1, z: Z}, {x: X, z: Z}, {x: X, z: Z})
  let i = 0
  const clear = () => all.every(p => all.every(q => p === q || apart(p, q) >= CLEAR))
  for (; i < 40 && !clear(); i++) { tick(true); check('out of each other') }
  assert.ok(clear(), 'all apart: ' + all.map(c => c.body().x + ',' + c.body().z).join(' '))
  notes.push('four saved on one spot apart in ' + (i * TICK_SECONDS).toFixed(1) + ' s')
}
{
  // ---- 7. No room ----
  const row = db.npc.key.find(all[2].row), seed = survey.seedFor('alpha', db.room.roomId.find('alpha')?.seedIndex ?? 0)
  const fill = (at, r) => {
    const keys = []
    for (let x = at.x - r; x <= at.x + r; x++) for (let z = at.z - r; z <= at.z + r; z++) {
      const key = 'filler ' + x + ',' + z; keys.push(key); db.npc.insert({...row, key, spawn: key, x, z, health: 20})
    }
    return () => keys.forEach(key => db.npc.key.delete(key))
  }
  const camp = () => db.camp.key.find('alpha/ember'), members = () => [...db.campUnit.iter()].filter(u => u.camp === 'ember' && db.npc.key.find(u.key)?.health)
  const {muster: [at]} = survey.campSites(seed).find(s => s.camp.name === 'ember'), due = () => { db.camp.key.update({...camp(), nextAt: clock}); tick(true); tick(true) }
  for (const u of members()) db.npc.key.update({...db.npc.key.find(u.key), health: 0})
  const away = fill(at, 4)
  due(); assert.ok(!members().length && camp().nextAt > clock, 'nobody comes out onto somebody')
  away(); due(); assert.equal(members().length, 1, 'and with room there the next wave does')
  api.leave(tabs.B)
  const clear = fill({x: 0, z: 0}, 30)
  assert.throws(() => api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'}), /Unavailable/)
  assert.ok(!db.player.identity.find(B.who), 'nobody joins onto somebody')
  // The host takes back what a refused call wrote.
  db.explorer.identity.delete(B.who); db.motion.identity.delete(B.who); db.pace.identity.delete(B.who); clear()
  api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'}); assert.ok(B.living(), 'with room again they do')
  notes.push('with no room a camp and a player wait')
}
console.log('PASS solid: ' + notes.join('; '))
