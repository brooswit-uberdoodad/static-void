// Two foes on either side of a post, near enough to hit but for the post: a
// swing's arc meets it first and stops there (sweep.ts crescentRange). So
// nobody swings into it over and over (index.ts attackOn): a soldier steps up
// until their swing lands, no nearer than two bodies come (bodies.ts), and a
// worker goes on with their work.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-corner.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-corner-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}; t.workers = 6; t.raid = {size: 4, first: 3600, for: 400}
  for (const town of t.towns) for (const u of town.units) u.health = 40
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'bodies'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out)
const {CLEAR} = require(out + '/check/bodies.js')
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.unit === n + '-' + kind && npc(f)?.health)
const run = (seconds, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    if (++ticks % 2 === 0) api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s})
    each?.()
  }
}
for (let i = 0; i < 400 && !(folk('ember', 'fighter').length && folk('tide', 'worker').length); i++) run(1)
const [fighter] = folk('ember', 'fighter'), [worker] = folk('ember', 'worker'), [foe] = folk('tide', 'worker')
assert.ok(fighter && worker && foe, 'some of each')

// The corner of a building, with open floor round it on its two sides.
const {solid, floor} = api.inside.sceneOf(a, 'alpha', true).world
const wall = (x, z, y) => solid(x, y + 0.9, z) && solid(x, y + 1.5, z)
const open = (x, z, y) => Math.abs(floor(x, z) - y) < 0.1 && ![0.3, 0.9, 1.5].some(up => solid(x, y + up, z))
const corner = (x, z) => {
  const y = floor(x + 1, z + 1)
  if (!wall(x, z, y)) return false
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i || j) && !open(x + i, z + j, y)) return false
  return true
}
const home = body(fighter), cx = Math.round(home.x), cz = Math.round(home.z); let post
for (let r = 0; r < 60 && !post; r++) for (let i = -r; i <= r && !post; i++)
  post = [[cx + i, cz - r], [cx + i, cz + r], [cx - r, cz + i], [cx + r, cz + i]].filter(p => corner(...p)).map(([x, z]) => ({x, z, y: floor(x + 1, z + 1)}))[0]
assert.ok(post, 'the corner of something')

const put = (f, dx, dz) => {
  db.npcBody.key.update({...body(f), x: post.x + dx, z: post.z + dz, y: post.y, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n})
  db.npc.key.update({...npc(f), x: Math.round(post.x + dx), z: Math.round(post.z + dz), health: 40})
}
const wait = (f, until = clock + 9_000_000_000n) => db.folk.key.update({...db.folk.key.find(f.key), nextAt: until, foe: '', shun: '', job: '', at: '', leg: 0})
const away = keep => { for (const f of db.folk.iter()) if (!keep.some(k => k.key === f.key)) { if (body(f)) put(f, 300, 300); wait(f) } }
const from = [1, 0.2], to = [0.2, 1]

/** How often somebody has begun a swing in so many seconds, or until done() says so. */
const seen = (f, seconds, done = () => false) => {
  let n = 0, was = body(f).readyAt, i = 0
  for (; i < seconds * 20 && !done(); i++) { run(0.05); assert.ok(Math.hypot(body(f).x - body(foe).x, body(f).z - body(foe).z) >= CLEAR, 'two bodies'); const {readyAt} = body(f); if (readyAt > was) n++; was = readyAt }
  return {n, seconds: i / 20}
}

// ---- A soldier steps up, and their first swing lands ----
away([fighter, foe]); put(fighter, ...from); put(foe, ...to); wait(foe); wait(fighter, clock)
const hit = seen(fighter, 15, () => npc(foe).health < 40)
assert.ok(npc(foe).health < 40, 'the soldier reaches them past the corner')
assert.equal(hit.n, 1, 'with their first swing')

// ---- A worker leaves them be, and goes on with their work ----
away([worker, foe]); put(worker, ...from); put(foe, ...to); wait(foe); wait(worker, clock)
const none = seen(worker, 15, () => Math.hypot(body(worker).x - post.x - from[0], body(worker).z - post.z - from[1]) > 3)
assert.ok(none.seconds < 15 && !none.n, 'the worker walks on, with no swing into the corner: ' + JSON.stringify(none))

console.log('PASS towns corner: a soldier 1.1 cells from a foe round a corner steps up and lands their first swing after ' + hit.seconds.toFixed(1) + ' s; a worker there goes on with their work')
