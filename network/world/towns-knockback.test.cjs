// Being thrown (knockback.ts) at what a town built: its blocks take what is left
// of a throw as blows, one that breaks lets the rest of it through, and one that
// holds ends it; by the rules for everybody else's blows, put down to whoever did the
// throwing, with what leant on it coming down and the workers putting it back.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-knockback.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), notes = []
const strong = p => { p.towns.forgive = {after: 60, most: 600}; for (const b of Object.values(p.towns.blocks)) b.strength = 6 }
const on = homes({change: strong, ruled: source => source + '\nexport const fall = {safe:10, damage:8};'})
const {SECTION, packBlocks, unpackBlocks} = require(on.out + '/check/masonry.js'), {RADIUS} = require(on.out + '/check/walk.js')
const [STONE, WOOD, FLOOR] = [700, 701, on.towns.tilesets.town.floor], FREE = 0.5 + RADIUS
const near = (a, b, why, by = 1 / 512) => assert.ok(Math.abs(a - b) <= by, why + ': ' + a + ', not ' + b)

const w = on.open('alpha'), {db, api} = w, {inside} = api
w.run(3)
for (const t of ['folk', 'town']) for (const r of [...db[t].iter()]) db[t].key.update({...r, nextAt: w.clock + 9_000_000_000n})
const farm = w.works('ember', 'farm').find(k => k.finished), site = db.townSite.key.find(farm.key), base = w.sites.find(s => s.name === 'ember').site.base
const X = ((site.minX + site.maxX) >> 1) - 4, Z = (site.minZ + site.maxZ) >> 1
const ctx = () => ({...w.timer(w.clock), timestamp: {microsSinceUnixEpoch: w.clock}})

/** The plot with these on it: [id, x, y, z, hits?] from X, the ground and Z. */
let cubes
function replan(some) {
  // A tile of ground floor by it: a building without any is taken for one saved before there were floors.
  cubes = [[FLOOR, 4, 0, 4], ...some]
  const full = cubes.map(([id]) => on.towns.blocks[id].hits), state = cubes.map(([, , , , hits], i) => hits ?? full[i]), row = db.townWork.key.find(farm.key)
  w.lose(() => {
    db.townPlan.key.update({...db.townPlan.key.find(farm.key), blocks: packBlocks(cubes.map(([id, x, y, z]) => ({id, x: X + x, y: base + y, z: Z + z, turns: 0}))), full: full.map(n => n.toString(36)).join('')})
    for (const r of [...db.townBlocks.iter()]) if (r.work === farm.key) db.townBlocks.key.delete(r.key)
    for (let i = 0; i * SECTION < state.length; i++) db.townBlocks.insert({key: farm.key + '/' + i, roomId: 'alpha', work: farm.key, section: i, state: state.slice(i * SECTION, (i + 1) * SECTION).map(n => n.toString(36)).join('')})
    db.townSite.key.update({...site, sections: Math.ceil(state.length / SECTION)})
    db.townWork.key.update({...row, total: state.length, missing: 0, hurt: state.filter((n, i) => n < full[i]).length, stamp: row.stamp + 1n})
  })
}
const hits = () => { let s = ''; for (let i = 0; i * SECTION < cubes.length; i++) s += db.townBlocks.key.find(farm.key + '/' + i)?.state ?? ''; return [...s.padEnd(cubes.length, '0')].map(c => parseInt(c, 36)) }
/** What the blocks at x still stand, from the ground up. */
const at = (x, z = 0) => cubes.map((c, i) => [c, hits()[i]]).filter(([c]) => c[1] === x && c[3] === z).sort(([a], [b]) => a[2] - b[2]).map(([, h]) => h)

const [N, M] = ['ember', 'tide'].map(t => w.people(t)[0])
for (const f of [...db.folk.iter()]) if (![N, M].includes(f)) w.lose(() => db.npc.key.update({...db.npc.key.find(f.key), health: 0}))
const B = w.client({name: 'B', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeB' }}); B.timestamp.microsSinceUnixEpoch = w.clock
api.joinRoom(B, {roomId: 'alpha', intent: 'join'})
const npc = (f, name) => ({name, key: 'npc:' + f.key, body: () => db.npcBody.key.find(f.key), health: () => db.npc.key.find(f.key)?.health ?? 0,
  set(p, health = 20) { db.npc.key.update({...db.npc.key.find(f.key), x: Math.round(p.x), z: Math.round(p.z), health}); db.npcBody.key.update({...db.npcBody.key.find(f.key), y: base, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, ...p}) }})
const player = c => ({name: c.sender.name, key: 'player:' + c.sender.toHexString(), body: () => db.motion.identity.find(c.sender), health: () => db.player.identity.find(c.sender).health,
  set(p, health = 20) { const cell = {x: Math.round(p.x), z: Math.round(p.z)}; db.player.identity.update({...db.player.identity.find(c.sender), ...cell, health}); db.explorer.identity.update({...db.explorer.identity.find(c.sender), ...cell, downUntil: 0n})
    db.motion.identity.update({...db.motion.identity.find(c.sender), y: base, vy: 0, crouch: false, grip: 0, ...p})
    for (const k of w.survey.windowFor(db.explorer.identity.find(c.sender))) if (!db.chunk.key.find(k.key)) db.chunk.insert({key: k.key, roomId: 'alpha', payload: JSON.stringify(w.survey.materialize('alpha', w.seed, k.cx, k.cz))}) }})
const A = player(w.host), P = player(B), E = npc(N, 'ember’s'), T = npc(M, 'tide’s'), all = [A, P, E, T]
const slime = {name: 'the creature', key: 'creature:alpha', body: () => { const e = db.entity.roomId.find('alpha'); return {x: e.x, z: e.z, y: base, vy: 0} }, health: () => db.entity.roomId.find('alpha').health,
  set(p, health = 20) { db.entity.roomId.update({...db.entity.roomId.find('alpha'), x: p.x, z: p.z, health}) }}
db.entity.insert({roomId: 'alpha', x: X - 14, z: Z - 12, health: 20, revision: 1})
const stateOf = c => { const s = db.hitState.key.find(c.key); return s && s.until > w.clock ? s.state : 'normal' }, lost = c => 20 - c.health()
/** These on the plot, and everybody where given or out of the way, unhurt. */
function stage(some, ...spots) {
  w.clock += 60_000_000n; w.rolls.length = 0; replan(some)
  for (const t of ['hitState', 'hitForce', 'grudge', 'toppled']) for (const r of [...db[t].iter()]) db[t].key.delete(r.key)
  slime.set({x: X - 14, z: Z - 12}); all.forEach((c, i) => c.set({x: X - 14 + 2 * i, z: Z - 14}))
  for (const [c, x, health, more] of spots) c.set({x: X + x, z: Z, ...more}, health)
}
/** Thrown some cells east, by whom. */
const fling = (c, cells, who = '') => { const x = ctx(), p = c.body(); return inside.hitCharacter(x, inside.characterOf(x, c.key), 0, {walkable: () => true}, {who, impact: cells + 1, cause: 'swing', weapon: 'sword', from: {x: p.x - 1, z: p.z}}) }
const post = (id, x, tall, ...left) => Array.from({length: tall}, (_, y) => [id, x, y, 0, ...left.length ? [left[y] ?? left[0]] : []])
const went = c => c.body().x - X

const thrown = [P, E, T]
// ---- 1. It holds ----
for (const c of [...thrown, slime]) {
  // Two cells off: 1.2 along, and 2.8 of 4 left, three blows of the five a stone takes. The creature goes one whole cell.
  stage(post(STONE, 2, 3), [c, 0]); fling(c, 4, A.key)
  const cells = c === slime ? 1 : 2 - FREE
  near(went(c), cells, c.name + ', up to it'); assert.equal(lost(c), 3); assert.equal(stateOf(c), 'knockdown')
  assert.deepEqual(at(2).slice().sort(), [2, 5, 5], 'one block has it all'); 
}
// ---- 2. It breaks ----
for (const c of [...thrown, slime]) {
  // One cube high, with one blow left in it: that comes off, and the rest of the way is free.
  const cells = c === slime ? 1 : 2 - FREE
  stage(post(WOOD, 2, 1, 1), [c, 0]); fling(c, 4, A.key)
  assert.deepEqual(at(2), [0]); assert.equal(lost(c), 3, 'hurt by what it hit it with')
  near(went(c), 3, c.name + ', through it, one cell short', 1 / 128)
  near(c.body().y, base, 'on the ground')
  // And on into the next, which holds: hurt again by what is left there.
  stage([...post(WOOD, 2, 1, 1), ...post(STONE, 4, 3)], [c, 0]); fling(c, 5, A.key)
  const second = c === slime ? 3 : 4 - FREE, left = 5 - 1 - second
  assert.deepEqual(at(2), [0]); near(went(c), second, c.name + ', up to the next', 1 / 128)
  assert.equal(lost(c), Math.floor(5 - cells + 0.5) + Math.floor(left + 0.5)); assert.equal(at(4).reduce((a, b) => a + b), 15 - Math.floor(left + 0.5))
}
// Not a blow more than there is: a new wooden one takes three, and holds against two.
stage(post(WOOD, 1, 1), [E, 0]); fling(E, 2, A.key); assert.deepEqual(at(1), [1]); near(went(E), 1 - FREE, 'held')
stage(post(WOOD, 1, 1), [E, 0]); fling(E, 5, A.key); assert.deepEqual(at(1), [0]); near(went(E), 2, 'three of five went into it', 1 / 128)
notes.push('a wall that holds has the rest of a throw as blows, one that breaks takes what it withstood off it')

// Two of them on each other, both in its way: the upper goes, and then the lower.
stage(post(WOOD, 2, 2, 1), [P, 0]); fling(P, 5, A.key); assert.deepEqual(at(2), [0, 0]); near(went(P), 3, 'two blows, two cells', 1 / 128); assert.equal(lost(P), 4, 'and hurt once by the two')

// ---- 3. What leant on it, and who stood on that ----
{
  // Planks two up on a post, a body on them, and planks beyond held by those.
  const deck = [...post(WOOD, 2, 2, 1), ...[2, 3, 4].map(x => [WOOD, x, 2, 0])]
  stage(deck, [E, 0], [P, 4, 20, {y: base + 3}]); fling(E, 5, A.key)
  assert.deepEqual([2, 3, 4].map(x => at(x)), [[0, 0, 0], [0], [0]], 'all of it down'); assert.ok(P.body().vy < 0, 'and who stood there with it')
  assert.equal(db.toppled.key.find(P.key).who, A.key, 'by whoever threw the one that broke it'); near(P.body().y, base + 3, 'from where it stood')
  // One thrown off the top of a wall goes over what is lower and falls beyond.
  stage(post(STONE, 0, 3), [E, 0, 20, {y: base + 3}]); fling(E, 3, A.key); near(went(E), 3, 'off it'); assert.ok(E.body().vy < 0); near(E.body().y, base + 3, 'still up'); assert.deepEqual([at(0), lost(E)], [[5, 5, 5], 0])
  for (let i = 0; i < 60 && E.body().vy; i++) w.run(0.05)
  near(E.body().y, base, 'down'); assert.equal(db.toppled.count(), 0)
}

// ---- 4. Through a crowd ----
for (const [c, d] of [[P, E], [E, P], [T, E]]) {
  // One onto another a cell and a half off, who has a wall behind them that gives, and open ground after that.
  stage(post(WOOD, 3, 1, 1), [c, 0], [d, 1.5]); fling(c, 5, A.key)
  const left = 5 - went(c), on_ = 3 - FREE - 1.5
  near(went(c), 0.9, c.name + ' to the other', 1 / 128); assert.deepEqual(at(3), [0], 'broken by the other')
  near(went(d), 1.5 + left - 1, d.name + ' on through it, less what it took', 1 / 64)
  assert.deepEqual([lost(c), lost(d)], [4, 4 + Math.floor(left - on_ + 0.5)])
  // And one that doesn't.
  stage(post(STONE, 3, 3), [c, 0], [d, 1.5]); fling(c, 5, A.key)
  near(went(d), 3 - FREE, 'held'); assert.deepEqual([lost(c), lost(d)], [4, 7]); assert.equal(at(3).reduce((a, b) => a + b), 15 - 3)
}
notes.push('the one behind goes through the wall behind them')

// ---- 5. Whose doing it is ----
{
  const anger = () => [...db.grudge.iter()].map(g => g.faction + ':' + g.who)
  const blows = (c, who) => { stage(post(STONE, 1, 1), [c, 0]); fling(c, 3, who); return 5 - at(1)[0] }
  // A player's do harm to any wall, an NPC's to its enemies' and not to its own, nor nobody's.
  assert.deepEqual([blows(T, A.key), blows(E, A.key), blows(E, T.key), blows(T, E.key), blows(T, '')], [3, 3, 3, 0, 0])
  // It stops them all the same.
  near(went(T), 1 - FREE, 'against it'); assert.equal(lost(T), 3)
  // Somebody it kills was killed by whoever threw them: into a wall, or somebody else into them.
  assert.deepEqual(anger(), [], 'nobody is killed so far')
  stage(post(STONE, 1, 1), [T, 0, 2]); fling(T, 3, A.key); assert.equal(T.health(), 0); assert.deepEqual(anger(), ['tide:' + A.key])
  stage([], [P, 0], [E, 1, 2]); fling(P, 3, A.key); assert.equal(E.health(), 0); assert.deepEqual(anger(), ['ember:' + A.key], 'not by who was thrown')
  // A town that is angry with them stays so for its walls as well.
  const until = () => db.anger.key.find([...db.anger.iter()].find(r => r.faction === 'ember').key).until
  for (const [c, who, more] of [[P, A.key, true], [A, P.key, false]]) {
    const row = {...[...db.grudge.iter()][0]}, was = until()
    stage(post(STONE, 1, 1), [c, 0]); db.grudge.insert(row); fling(c, 3, who); assert.equal(until() > was, more)
  }
}

// ---- 6. Upstairs in the hall the town built ----
{
  // A room of its upper floor four cells across, a wall of the hall's own east of it that
  // holds up nothing anybody walks on, the next room beyond, and clear ground under it all.
  const hall = w.works('ember', 'hall')[0], plan = unpackBlocks(db.townPlan.key.find(hall.key).blocks), key = i => hall.key + '/' + Math.floor(i / SECTION)
  const whole = [...db.townBlocks.iter()].filter(r => r.work === hall.key).map(r => ({...r})), storey = on.towns.tilesets.town.storeyHeight
  const spot = db.townSite.key.find(hall.key), low = Math.min(...plan.map(b => b.y)), find = (x, y, z, id) => plan.findIndex(b => b.x === x && b.y === y && b.z === z && b.id === id)
  // A tile of floor is thin, and lies under whatever stands in its place: a wall starts at the same height.
  const clear = (x, z, floor) => find(x, floor, z, FLOOR) >= 0 && !plan.some(b => b.x === x && b.z === z && b.id !== FLOOR && b.y >= floor && b.y < floor + 2)
  const lanes = []
  for (let z = spot.minZ + 1; z < spot.maxZ; z++) for (let x = spot.minX + 1; x + 8 < spot.maxX; x++) {
    const along = [0, 1, 2, 3, 5, 6, 7, 8]
    if (along.every(d => [-1, 0, 1].every(dz => clear(x + d, z + dz, low + storey))) && along.every(d => !d || clear(x + d, z, low)) && [0, 1].every(y => find(x + 4, low + storey + y, z, WOOD) >= 0)) lanes.push({x, z})
  }
  assert.ok(lanes.length, 'the hall has such a room'); const {x: L, z: lane} = lanes[0]
  const top = i => w.survey.spanOf(plan[i]).hi, UP = top(find(L, low + storey, lane, FLOOR)), DOWN = top(find(L + 1, low, lane, FLOOR))
  assert.ok(UP - DOWN > 2, 'one floor over the other')
  const state = i => parseInt(db.townBlocks.key.find(key(i)).state[i % SECTION], 36), wall = [0, 1].map(y => find(L + 4, low + storey + y, lane, WOOD))
  const states = () => plan.map((_, i) => state(i))
  /** The hall as built but for these, and everybody where given: [who, cells along, height, health]. */
  function upstairs(left, ...spots) {
    w.clock += 60_000_000n; w.rolls.length = 0
    w.lose(() => { for (const r of whole) db.townBlocks.key.update({...r}); for (const [i, n] of left) { const r = db.townBlocks.key.find(key(i)), s = [...r.state]; s[i % SECTION] = n.toString(36); db.townBlocks.key.update({...r, state: s.join('')}) }
      db.townWork.key.update({...hall, hurt: left.length, stamp: db.townWork.key.find(hall.key).stamp + 1n}) })
    for (const t of ['hitState', 'hitForce', 'grudge', 'toppled']) for (const r of [...db[t].iter()]) db[t].key.delete(r.key)
    slime.set({x: X - 14, z: Z - 12}); all.forEach((c, i) => c.set({x: X - 14 + 2 * i, z: Z - 14}))
    for (const [c, x, y, health] of spots) c.set({x: L + x, z: lane, y}, health)
  }
  const snap = c => JSON.stringify([c.body(), c.health(), stateOf(c), db.hitForce.key.find(c.key) ?? null], (_, v) => typeof v === 'bigint' ? String(v) : v), along = c => c.body().x - L
  for (const [c, d, under] of [[P, T, E], [E, T, P], [T, P, slime]]) {
    // Impact 2: one cell along, on the same floor, and nobody hurt, though somebody stands right where it goes, one floor down.
    upstairs([], [c, 1, UP], [under, 2, DOWN]); let was = snap(under); const built = states()
    inside.hitCharacter(ctx(), inside.characterOf(ctx(), c.key), 0, {walkable: () => true}, {who: A.key, impact: 2, cause: 'swing', weapon: 'sword', from: {x: L, z: lane}})
    assert.deepEqual([along(c), c.body().z, c.body().y, c.body().vy], [2, lane, UP, 0], c.name + ' one cell along, upstairs')
    assert.equal(stateOf(c), 'stagger'); assert.equal(lost(c), 0, 'and not hurt'); assert.equal(snap(under), was, under.name + ' knows nothing of it')
    assert.equal(db.toppled.count(), 0, 'nobody falls'); assert.deepEqual(states(), built)

    // Six cells at the wall two off, with one blow left in each of the two blocks a body meets: both go at
    // once, and the rest of the throw goes on through the gap into whoever is in the room beyond.
    upstairs(wall.map(i => [i, 1]), [c, 2, UP], [d, 5.5, UP], [under, 5, DOWN]); was = snap(under); const before = states()
    fling(c, 6, A.key)
    const up = 4 - FREE - 2, met = 5.5 - 2 * RADIUS - 2, rest = 6 - 2 - met
    assert.deepEqual(states().flatMap((h, i) => h === before[i] ? [] : [i]).sort(), [...wall].sort(), 'the two in its way, and no floor or roof with them')
    assert.deepEqual(wall.map(state), [0, 0]); near(along(c), 2 + met, c.name + ' up to the one beyond, in the same call', 1 / 64)
    near(c.body().y, UP, 'on the same floor'); assert.equal(c.body().vy, 0)
    assert.equal(lost(c), Math.floor(6 - up + 0.5) + Math.floor(rest + 0.5), 'hurt by the wall and by the other')
    assert.equal(lost(d), Math.floor(rest + 0.5)); near(along(d), 5.5 + rest, d.name + ' thrown on', 1 / 64); near(d.body().y, UP, 'on that floor too')
    assert.equal(snap(under), was, under.name + ', a floor down under it all, is untouched')
    // The blocks are gone for whoever comes next, at once.
    const {over} = inside.sceneOf(ctx(), 'alpha', true); for (const y of [0.5, 1.5]) assert.equal(over.blockAt(L + 4, UP + y, lane), undefined)
    // One that holds: nobody beyond it, or below, hears of it.
    upstairs([], [c, 2, UP], [d, 5.5, UP], [under, 5, DOWN]); was = [d, under].map(snap); fling(c, 3, A.key)
    near(along(c), 2 + up, 'held'); near(c.body().y, UP, 'upstairs'); assert.deepEqual([d, under].map(snap), was)
  }
  upstairs([])
  notes.push('upstairs in a hall the town built it stays on its floor, goes through a broken wall into the next room, and leaves whoever is below alone')
}

// ---- 7. The workers put it back ----
{
  stage(post(WOOD, 2, 2, 3), [P, 0], ); fling(P, 6, A.key)
  const row = () => db.townWork.key.find(farm.key)
  assert.ok(row().missing + row().hurt > 0, 'some of it gone or hurt'); assert.equal(row().missing, hits().filter(h => !h).length)
  P.set({x: X - 14, z: Z - 14}); slime.set({x: X - 14, z: Z - 12}, 0)
  for (const t of ['folk', 'town']) for (const r of [...db[t].iter()]) db[t].key.update({...r, nextAt: w.clock})
  for (const t of ['hitState', 'hitForce', 'grudge', 'anger']) for (const r of [...db[t].iter()]) db[t].key.delete(r.key)
  w.lose(() => db.town.key.update({...w.town('ember'), gold: 900, wood: 900}))
  w.until('whole again', 900, () => !row().missing && !row().hurt); assert.deepEqual(at(2), [3, 3])
  notes.push('put down to whoever threw them, and mended by the town')
}

console.log('PASS towns-knockback: ' + notes.join('; '))
