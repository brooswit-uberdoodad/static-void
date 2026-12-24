// Coming down: on the ground, and on somebody (rules.fall; index.ts land,
// bodies.ts landedOn and landing, impact.ts fallDamage), through the module's
// real reducers on in-memory tables: two players and an NPC of each of two
// camps, on open ground and on a tower's floors.
//   1. how much a fall takes, for players and NPCs alike, and what slows it;
//   2. onto somebody, whoever the two are: they go down, and take the fall;
//   3. once a landing: not while standing there, nor going down with them, nor
//      for the ground straight after;
//   4. walking, sprinting or jumping into somebody, or up under them, is none;
//   5. several at once, the same way every time;
//   6. what a blow does: attacks and shields drop, the dead leave what they
//      had, and it is the lander's doing. A fall is nobody's;
//   7. somebody at a height that is out of date is put on the ground, and that is no
//      fall (a floor that breaks under somebody is one: towns-collapse.test.cjs);
//   8. a game without the rule is as it was;
//   9. how fast a drop on somebody's way brings them down (nav.ts dropSpeed),
//      and how a way is found that is worth it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/landing.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const world = __dirname, SAFE = 10, MOST = 8
function build(name, hooks) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'landing-' + name + '-'))
  fs.writeFileSync(path.join(out, 'rules.ts'), fs.readFileSync(path.join(world, 'fixtures/block-rules.ts'), 'utf8') + '\n' + hooks + '\n')
  const pack = JSON.parse(fs.readFileSync(path.join(world, 'fixtures/tower-world.json'), 'utf8'))
  const wave = wallrun => [{creature: wallrun ? 'runner' : 'fighter', equipment: 'sword', count: 1, health: 20, ...hooks.includes('feather') ? {skills: {feather: 3}} : {}, ...wallrun ? {wallrun} : {}}], far = {landmark: {min: 9, max: 14}, root: true, radius: 2, flatten: true}
  pack.structures.push({id: 10, name: 'ember-camp', ...far}, {id: 11, name: 'tide-camp', ...far})
  pack.camps = [{name: 'ember', structure: 'ember-camp', enemies: ['tide'], muster: [{x: 0, z: 0}], wave: wave(hooks.includes('wallrun') && 3), first: 1, every: 3600, cap: 1},
    {name: 'tide', structure: 'tide-camp', muster: [{x: 0, z: 0}], wave: wave(), first: 1, every: 3600, cap: 1}]
  fs.writeFileSync(path.join(out, 'World.json'), JSON.stringify(pack))
  require('./stage.cjs').stage(out, {rules: path.join(out, 'rules.ts'), world: path.join(out, 'World.json'), catalog: path.join(world, 'fixtures/tower-tiles.json')})
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'bodies'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  return require('./test-module.cjs')(out)
}

function room({api, client, timer, db, survey, walk, rolls, rules, impact}) {
  const {perform, characterOf, sceneOf} = api.inside, {TICK_MICROS, cellOf} = walk
  const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
  const tabs = {A: client(id('A')), B: client(id('B'))}
  let clock = 1_000_000n
  const stamp = () => { for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch = clock }
  stamp()
  const now = () => timer(clock)
  const tick = (camps = false) => {
    clock += TICK_MICROS; stamp()
    for (const [name, reducer] of [...camps ? [['campClock', api.campTurn]] : [], ['attackClock', api.attackTurn], ['shotClock', api.shotTurn]]) {
      const row = db[name].roomId.find('alpha')
      if (row) reducer(now(), {clock: row})
    }
  }
  api.joinRoom(tabs.A, {roomId: 'alpha', intent: 'host'})
  api.joinRoom(tabs.B, {roomId: 'alpha', intent: 'join'})
  const load = who => {
    const seed = survey.seedFor('alpha', db.room.roomId.find('alpha')?.seedIndex ?? 0)
    for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
      db.chunk.insert({key: c.key, roomId: 'alpha', payload: JSON.stringify(survey.materialize('alpha', seed, c.cx, c.cz))})
  }
  const shared = {
    state() { const s = db.hitState.key.find(this.key); return s && s.until > clock ? s.state : 'normal' },
    hit() { return db.hitState.key.find(this.key) },
    // On to a tick's end, with these keys.
    go(...input) { this.walk(...input); return this.body() },
  }
  const player = name => {
    const who = id(name), me = () => db.player.identity.find(who)
    return {...shared, name, who, tab: tabs[name], key: 'player:' + who.toHexString(), me, body: () => db.motion.identity.find(who), health: () => me().health,
      walk: (mx = 0, mz = 0, act = 0) => api.stepIntent(tabs[name], {sequence: db.motion.identity.find(who).sequence + 1, mx, mz, act}),
      set(at, health = 20) {
        const cell = {x: cellOf(at.x), z: cellOf(at.z)}
        db.player.identity.update({...me(), ...cell, health})
        db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n, nextStep: 0n})
        db.motion.identity.update({...this.body(), y: 0, vy: 0, crouch: false, grip: 0, ...at}); load(who)
      }}
  }
  for (let i = 0; i < 24; i++) tick(true)
  const npc = camp => {
    const row = [...db.campUnit.iter()].find(u => u.camp === camp)?.key
    assert.ok(row, camp + ' sent its fighter')
    return {...shared, name: camp, key: 'npc:' + row, row, body: () => db.npcBody.key.find(row), health: () => db.npc.key.find(row)?.health ?? 0,
      walk(mx = 0, mz = 0, bits = 0) { perform(now(), characterOf(now(), this.key), {act: 'walk', mx, mz, bits}) },
      set(at, health = 20) {
        db.npc.key.update({...db.npc.key.find(row), x: cellOf(at.x), z: cellOf(at.z), health})
        db.npcBody.key.update({...db.npcBody.key.find(row), y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...at})
      }}
  }
  const A = player('A'), B = player('B'), E = npc('ember'), T = npc('tide'), all = [A, B, E, T]
  /** Everybody where given or out of the way, on their feet, unhurt, with nothing going on. */
  const place = spots => {
    for (const s of [...db.hitState.iter()]) db.hitState.key.delete(s.key)
    for (const g of [...db.grudge.iter()]) db.grudge.key.delete(g.key)
    for (const t of ['wallrun', 'walljump', 'feather', 'sprint', 'rush']) for (const r of [...db[t].iter()]) db[t].key.delete(r.key)
    all.forEach((c, i) => c.set({x: 40 + 3 * i, z: 40}))
    for (const [c, at] of spots) c.set(at)
  }
  /** c comes down with nothing pressed, or what each gives, until it stands or rests on somebody. */
  const drop = (c, each = () => [], most = 200) => {
    let fast = 0
    for (let i = 0; i < most; i++) {
      const {vy} = c.body(); fast = -vy
      tick(); c.walk(...each(i))
      const n = c.body()
      if (n.vy === 0 || (vy < -1.5 && n.vy === -1 / 4096)) return {fast, ticks: i + 1}
    }
    assert.fail(c.name + ' never comes down')
  }
  return {api, db, tabs, tick, now, rolls, walk, A, B, E, T, all, place, drop,
    seen: rules.seen, impact, scene: () => sceneOf(now(), 'alpha', true), character: c => characterOf(now(), c.key)}
}

const fallHook = `export const fall = {safe:${SAFE}, damage:${MOST}};`
const r = room(build('on', fallHook + '\nexport const wallrun = {playerSeconds:3};\nexport const skills = {feather:3};\nexport const sweep = {windupMicros:600_000n};'))
const {A, B, E, T, all, place, drop, tick, db, walk, rolls, impact} = r
const {JUMP, DUCK, SPRINT, HOLD, GRAVITY, TICK_SECONDS, JUMP_SPEED, FALL_SPEED} = walk
const rule = impact.checkFall({safe: SAFE, damage: MOST}, -FALL_SPEED), takes = speed => impact.fallDamage(rule, speed)
// The open ground west of the start, clear of the creature's row and the items.
const X = -6, Z = 3, notes = []
// Anybody may ask what a fall takes.
assert.deepEqual(r.api.fallRulesView(r.tabs.B), [rule])

// ---- 1. Onto the ground ----
{
  const table = []
  for (const c of all) {
    place([[c, {x: X, z: Z}]])
    // An ordinary jump, and one running.
    for (const mx of [0, 1000]) { c.go(mx, 0, JUMP); assert.ok(c.body().vy > 0); const {fast} = drop(c, () => [mx, 0]); assert.ok(fast > 1 && fast <= JUMP_SPEED, 'a jump lands no faster than it left') }
    assert.equal(c.health(), 20); assert.equal(c.hit(), undefined, 'and does nothing')
    // Higher and higher: never less, nothing up to the safe speed, most at the fastest.
    let was = 0; const row = []
    for (let y = 1; y <= 16; y++) {
      place([[c, {x: X, z: Z, y, vy: -1 / 4096}]])
      const {fast} = drop(c), lost = 20 - c.health()
      assert.equal(lost, takes(fast), c.name + ' from ' + y); assert.ok(lost >= was); assert.equal(lost > 0, fast > SAFE + 0.5 * (20 - SAFE) / MOST)
      assert.equal(c.body().y, 0); was = lost; row.push(lost)
      for (let i = 0; i < 30; i++) { tick(); c.walk() }
      assert.equal(20 - c.health(), lost, 'once')
    }
    assert.equal(row.at(-1), MOST); table.push(row)
  }
  for (const row of table) assert.deepEqual(row, table[0], 'players and NPCs alike')
  notes.push('a fall takes ' + table[0].join(' ') + ' from 1 to 16 cubes up')
  // What slows the fall makes it hurt less, whatever it is: feathering all the way down, or only for the first of it.
  for (const c of all) {
    const [free, some, held] = [0, 12, 99].map(ticks => { place([[c, {x: X, z: Z, y: 8, vy: -1 / 4096}]]); return [drop(c, i => [0, 0, i < ticks ? HOLD : 0]).fast, 20 - c.health()] })
    for (const [fast, lost] of [free, some, held]) assert.equal(lost, takes(fast), c.name)
    assert.ok(held[0] < some[0] && some[0] < free[0] && held[1] < some[1] && some[1] < free[1], JSON.stringify([held, some, free]))
    // A jump feathered all the way, higher and longer than another, is as safe.
    place([[c, {x: X, z: Z}]]); c.go(0, 0, JUMP | HOLD); assert.ok(drop(c, () => [0, 0, HOLD]).fast <= JUMP_SPEED); assert.equal(c.health(), 20)
  }
  // Sliding down a wall, the tower's west side, against falling past it. Only
  // who has the time for it can: tide's fighter hasn't.
  const beside = {x: -19 + 0.5 - walk.RADIUS, z: -28, y: 8, vy: -1 / 4096}
  for (const [c, slides] of [[A, true], [E, true], [T, false]]) {
    const past = keys => {
      place([[c, beside]]); if (c.row) db.npcBody.key.update({...c.body(), equipment: ''})
      return [drop(c, () => [0, 0, keys]).fast, 20 - c.health()]
    }
    const [fell, whole] = past(0), [slid, less] = past(SPRINT)
    assert.equal(whole, takes(fell)); assert.equal(less, takes(slid)); assert.ok(whole > 0)
    if (slides) assert.ok(slid < fell && less < whole, JSON.stringify([slid, fell, less, whole])); else assert.deepEqual([slid, less], [fell, whole])
  }
  notes.push('a slower fall and a slide down a wall take less')
}

// ---- 2. Onto somebody ----
const over = (y, x = X, z = Z) => ({x, z, y, vy: -1 / 4096})
{
  let n = 0
  for (const p of all) for (const q of all) if (p !== q) {
    // From a little over a head up: safe for the lander on the ground, so nothing, and down all the same.
    for (const y of [2.3, 9]) {
      place([[p, over(y)], [q, {x: X + 0.2, z: Z}]])
      const {fast} = drop(p), what = p.name + ' onto ' + q.name + ' from ' + y
      assert.ok(Math.abs(p.body().y - 1.8) < 1 / 1024, what + ': it comes to rest on them')
      assert.equal(20 - q.health(), takes(fast), what); assert.equal(takes(fast) > 0, y === 9)
      assert.equal(q.state(), 'knockdown', what); assert.equal(q.hit().cause, 'landing')
      assert.equal(q.hit().by, p.row ? p.key : p.who.toHexString(), 'the lander did it')
      assert.deepEqual([p.health(), p.hit()], [20, undefined], what + ' costs the lander nothing')
      // 3. Once: slipping off, the ground after it, and them getting up again.
      const {seq} = q.hit(), left = q.health()
      let ground = false
      for (let i = 0; i < 120; i++) { tick(); p.walk(); ground ||= p.body().y === 0 && !p.body().vy; if (q.body().vy) q.walk() }
      assert.ok(ground, 'down off them'); assert.equal(q.state(), 'normal')
      assert.deepEqual([q.hit().seq, q.health(), p.health(), p.hit()], [seq, left, 20, undefined], what + ', once')
      n++
    }
  }
  notes.push(n + ' landings on somebody, players and NPCs: down each time, and what the fall took was theirs')
}

// ---- 3. Once a landing ----
{
  // Standing there while they lie, get up and crouch under: carried, no landing.
  for (const [p, q] of [[A, B], [A, E], [T, B], [E, T]]) {
    place([[p, over(9)], [q, {x: X, z: Z}]]); drop(p)
    const at = [q.hit().seq, q.health()]
    let stood = 0
    for (let i = 0; i < 30; i++) {
      tick(); const {x, z} = q.body()
      // Kept over the middle of them by hand, so it never gets off.
      ;(p.row ? db.npcBody.key : db.motion.identity).update({...p.body(), x, z}); p.walk(0, 0, 0)
      if (p.body().y > 0.5) stood++
    }
    assert.ok(stood > 5); assert.deepEqual([q.hit().seq, q.health()], at, 'standing there hits nobody')
  }
  // Up off a head and down on it again is another landing. They are down already: that goes on as it was.
  place([[A, over(9)], [E, {x: X, z: Z}]]); drop(A)
  const {seq, until} = E.hit(), left = E.health(), y = E.body().crouch ? 1 : 1.8
  A.set({x: X, z: Z, y: y + 6, vy: -1 / 4096}); const {fast} = drop(A)
  assert.ok(takes(fast) > 0); assert.deepEqual([left - E.health(), E.hit().until], [takes(fast), until], 'hurt again, and down no longer for it'); assert.equal(E.hit().seq, seq)
  // Off the edge of a head onto the ground right after: they took it, the ground is a small step.
  place([[A, over(12, X + 0.55)], [E, {x: X, z: Z}]]); drop(A); assert.ok(E.health() < 20)
  for (let i = 0; i < 40; i++) { tick(); A.walk(1000, 0) }
  assert.ok(!A.body().y && !A.body().vy); assert.deepEqual([A.health(), A.hit()], [20, undefined], 'no second charge from the ground')
  notes.push('no more for standing there, slipping off or the ground after it')
}

// ---- 4. Not from the side, nor from below ----
{
  for (const [p, q] of [[A, B], [A, E], [E, B], [E, T]]) {
    // Walking, sprinting, and jumping at them: the jump comes down against their side.
    for (const act of [0, SPRINT, JUMP]) for (const dz of [0, 0.3, 0.6]) {
      place([[p, {x: X, z: Z}], [q, {x: X + 2, z: Z + dz}]])
      for (let i = 0; i < 40; i++) { tick(); p.walk(1000, 0, act === JUMP && i % 20 ? 0 : act) }
      assert.deepEqual([q.health(), q.hit(), p.health(), p.hit()], [20, undefined, 20, undefined], p.name + ' against ' + q.name + ' ' + act)
    }
    // Falling fast right beside them, and pressing into them all the way down: the ground's, not theirs.
    place([[p, over(9)], [q, {x: X + 0.9, z: Z}]]); const {fast} = drop(p, () => [1000, 0])
    if (p.body().y) assert.fail('beside them'); assert.deepEqual([q.health(), q.hit(), 20 - p.health()], [20, undefined, takes(fast)], 'past them')
    // Up under somebody who stands on a head already.
    place([[p, {x: X, z: Z}], [q, {x: X, z: Z, y: 2.4, vy: -1 / 4096}]]); tick(); p.walk(0, 0, JUMP)
    assert.equal(q.hit(), undefined, 'a head from below hits nobody')
  }
  // On foot over somebody lying low, or stepped down onto: too slow to be a landing.
  place([[A, {x: X, z: Z, y: 1.9, vy: -1 / 4096}], [E, {x: X, z: Z}]]); for (let i = 0; i < 60; i++) { tick(); A.walk(1000, 0) }
  assert.deepEqual([E.health(), E.hit(), A.health()], [20, undefined, 20], 'nor a tenth of a cube onto a head')
  notes.push('nothing from the side or from below')
}

// ---- 5. Several at once ----
{
  const once = order => {
    // Two under one, as near as each other; and two onto one, each its own landing.
    place([[A, over(9)], [E, {x: X - 0.4, z: Z}], [T, {x: X + 0.4, z: Z}]]); const {fast} = drop(A)
    const first = [20 - E.health(), 20 - T.health(), E.state(), T.state(), A.health()]
    assert.equal(first[0] + first[1], takes(fast), 'one landing, on one of them'); assert.equal([first[2], first[3]].filter(s => s === 'knockdown').length, 1)
    place([[A, over(9, X - 0.4)], [B, over(9, X + 0.4)], [E, {x: X, z: Z}]])
    for (let i = 0; i < 60 && E.health() > 20 - 2 * takes(fast) && (A.body().vy || B.body().vy); i++) { tick(); for (const c of order) c.walk() }
    for (let i = 0; i < 60; i++) { tick(); for (const c of order) c.walk() }
    return [first, E.health(), A.health(), B.health(), E.hit().seq]
  }
  const one = once([A, B]); assert.deepEqual(once([A, B]), one, 'the same again')
  assert.ok(one[1] < 20 && one[2] + one[3] <= 40)
  // Two falling, one over the other: the lower one meets the ground, and the upper one them.
  place([[A, over(9)], [B, over(6.9)]])
  const alone = drop(B).fast; assert.equal(20 - B.health(), takes(alone)); const above = drop(A).fast
  assert.deepEqual([20 - B.health(), B.state(), A.health(), A.hit()], [takes(alone) + takes(above), 'knockdown', 20, undefined])
  notes.push('several at once the same way every time: ' + JSON.stringify(one))
}

// ---- 6. As any blow ----
{
  const {api, tabs} = r, hex = A.who.toHexString()
  // B raises a shield, and swings: both go with a landing, from behind or in front.
  const give = (def, to) => { const it = db.item.insert({id: 0n, roomId: 'alpha', def, owner: '', slot: '', scope: 'alpha', x: X, z: Z}).id; api.pickUp(tabs.B, {itemId: it}); api.moveItem(tabs.B, {itemId: it, to}) }
  place([[B, {x: X, z: Z}]]); give('sword', 'kit0.mainHand'); give('shield', 'kit0.offHand'); api.setDrawn(tabs.B, {drawn: true})
  const stance = () => db.stance.identity.find(B.who)
  place([[B, {x: X, z: Z}], [T, over(2.3)]]); api.setGuard(tabs.B, {blocking: true, ax: 0, az: 1_000_000}); assert.ok(stance().blocking)
  drop(T); assert.deepEqual([stance().blocking, B.state(), B.health()], [false, 'knockdown', 20], 'a shield is no roof')
  place([[B, {x: X, z: Z}], [T, over(2.3)]]); r.api.windUp(tabs.B, {sequence: B.me().actionSeq + 1, ax: 0, az: 1_000_000, strafe: 0})
  const swing = () => db.attack.key.find(B.key)?.phase; assert.equal(swing(), 'release'); drop(T); assert.equal(swing(), 'cancel', 'a swing on its way is dropped'); api.setDrawn(tabs.B, {drawn: false})
  // Down, they go nowhere.
  const {x} = B.body(); tick(); B.walk(1000, 0); assert.equal(B.body().x, x)

  // A player's landing that kills: their side holds it against that player, and what they had lies there.
  const spoils = () => [...db.item.iter()].filter(i => !i.owner).length, was = spoils(), had = [...db.item.iter()].filter(i => i.owner === E.key).length
  place([[A, over(12)], [E, {x: X, z: Z}]]); E.set({x: X, z: Z}, 1); drop(A)
  assert.equal(E.health(), 0); assert.equal(A.health(), 20); assert.equal(spoils(), was + had, 'all of it, once')
  assert.deepEqual([...db.grudge.iter()].map(g => g.faction + '>' + g.who), ['ember>player:' + hex], 'the lander did it')
  // Through the dead, onto the ground.
  place([[A, over(9)]]); E.set({x: X, z: Z}, 0); { const {fast} = drop(A); assert.equal(A.body().y, 0); assert.equal(20 - A.health(), takes(fast)) }
  // An NPC's that kills a player.
  place([[T, over(12)], [B, {x: X, z: Z}]]); B.set({x: X, z: Z}, 1); drop(T); assert.equal(B.health(), 0); assert.equal(T.health(), 20); assert.equal(db.grudge.count(), 0)
  api.actionIntent(tabs.B, {sequence: B.me().actionSeq + 1, choice: 10}); assert.ok(B.health() > 0, 'and up again as ever')
  // A fall that kills is nobody's.
  place([]); T.set(over(14), 1); drop(T); assert.equal(T.health(), 0); assert.equal(db.grudge.count(), 0, 'a fall is nobody\'s doing')
  place([]); A.set(over(14), 1); drop(A); assert.equal(A.health(), 0)
  api.actionIntent(tabs.A, {sequence: A.me().actionSeq + 1, choice: 10}); assert.ok(A.health() > 0 && !A.body().vy)
  // A fall reacts as its odds say, and by nobody.
  place([[A, over(12)]]); r.seen.length = 0; rolls.push(0.1); drop(A)
  assert.deepEqual([A.state(), A.hit().cause, A.hit().by, A.hit().target], ['knockdown', 'fall', '', 'player'])
  assert.deepEqual([r.seen.length, r.seen[0].cause, r.seen[0].damage], [1, 'fall', 20 - A.health()]); rolls.length = 0
  notes.push('attacks and shields drop; deaths, loot and quarrels are the lander\'s, a fall is nobody\'s')
}

// ---- 7. A height that is out of date ----
{
  for (const c of [A, T]) {
    // As a saved room may have them, or one whose land has changed: standing nine up on nothing, and nothing broken.
    place([[c, {x: 3, z: 3, y: 9}]]); tick(); c.walk()
    assert.deepEqual([c.body().y, c.body().vy, c.health(), c.hit()], [0, 0, 20, undefined], 'put on the ground, unhurt')
    // And onto somebody there, who isn't landed on.
    place([[E, {x: 3.2, z: 3}], [c, {x: 3, z: 3, y: 9}]]); tick(); c.walk()
    for (let i = 0; i < 60; i++) { tick(); c.walk() }
    assert.deepEqual([c.health(), E.health(), E.hit()], [20, 20, undefined])
  }
  notes.push('a height that is out of date hurts nobody')
}

// ---- 8. Without the rule ----
{
  const off = room(build('off', ''))
  for (const c of [off.A, off.T]) { off.place([[c, over(14)]]); off.drop(c); assert.deepEqual([c.health(), c.hit()], [20, undefined]) }
  off.place([[off.A, over(14)], [off.E, {x: X, z: Z}]]); off.drop(off.A); assert.deepEqual([off.E.health(), off.E.hit(), off.A.health()], [20, undefined, 20])
  assert.deepEqual(off.api.fallRulesView(off.tabs.B), [])
  notes.push('nothing in a game without the rule')
  for (const bad of ['{safe:20}', '{safe:-1}', '{full:5}', '{damage:1.5}', '{curve:0}']) assert.throws(() => build('bad', 'export const fall = ' + bad + ';'), /fall\./, bad)
}

// ---- 9. Drops on the way ----
{
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'landing-nav-'))
  for (const f of ['walk', 'bodies', 'handholds', 'leaps', 'nav']) fs.writeFileSync(path.join(out, f + '.js'), ts.transpileModule(fs.readFileSync(path.join(world, f + '.ts'), 'utf8'),
    {compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}}).outputText)
  const {move} = require(out + '/walk.js'), {landing} = require(out + '/bodies.js'), {findPath, steer, dropSpeed} = require(out + '/nav.js'), solid = () => false
  for (let high = 1; high <= 8; high++) {
    const columns = x => ({base: 0, spans: x <= 0 ? [{lo: 0, hi: high}] : []}), path = findPath({columns, solid}, {x: -1, z: 0, y: high}, [{x: 3, z: 0, y: 0}])
    let w = {x: -1, z: 0, y: high, vy: 0, crouch: false, grip: 0}, at = 0, fast = 0
    for (let i = 0; i < 200 && at < path.length; i++) {
      const s = steer(w, path, at); at = s.at
      const n = move(w, s.mx, s.mz, s.act, solid, columns); fast = Math.max(fast, landing(w, n)); w = n
    }
    assert.equal(at, path.length, 'down ' + high)
    assert.ok(Math.abs(fast - dropSpeed(high)) < 0.01, 'down ' + high + ' at ' + fast + ', not ' + dropSpeed(high))
  }
  // Off a wall six high, or down the stair twenty cells along it: whichever costs less, and never a drop that costs everything.
  const wall = (x, z) => ({base: 0, spans: x <= 0 ? [{lo: 0, hi: 6}] : z >= 20 && z < 26 && x === 1 ? [{lo: 0, hi: 25 - z || 0.01}] : []})
  const way = (columns, drops) => findPath({columns, solid, drops}, {x: 0, z: 0, y: 6}, [{x: 3, z: 0, y: 0}])
  const deepest = path => path && path.reduce((d, l, i) => Math.max(d, l.move === 'drop' ? (path[i - 1]?.y ?? 6) - l.y : 0), 0)
  const costs = each => cubes => takes(dropSpeed(cubes)) * each
  assert.deepEqual([undefined, () => 0, costs(1), costs(40), cubes => cubes > 1 ? Infinity : 0].map(d => deepest(way(wall, d))), [6, 6, 6, 2, 1])
  // With no other way: a drop that costs much is taken, one that costs everything isn't.
  const bare = x => ({base: 0, spans: x <= 0 ? [{lo: 0, hi: 6}] : []}), ledge = (columns, drops) => findPath({columns, solid, drops}, {x: 0, z: 0, y: 6}, [{x: 3, z: 0, y: 0}], {budget: 3000})
  assert.deepEqual([costs(10), () => Infinity].map(d => deepest(ledge(bare, d))), [6, undefined])
  fs.rmSync(out, {recursive: true, force: true})
  notes.push('a way down is found by what the drops on it would take')
}
console.log('PASS landing: ' + notes.join('; '))
