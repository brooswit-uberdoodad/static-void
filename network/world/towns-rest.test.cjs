// The last blocks of a town's gate, and soldiers at rest right beside it who
// were edged a fifth of a cell over where those go. Nobody lays a block in
// somebody (townsfolk.ts wanted) and those at rest stay where they are, so
// unless they step back the gate is never finished, nor anything after it.
// Everything but those blocks is set down done, so this takes seconds.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-rest.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-rest-')), RADIUS = 0.3, BODY = 1.8
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks', 'farm', 'ring']; t.raid = {size: 20, first: 3600, for: 60}
  t.start = {gold: 9000, wood: 9000, built: 9, workers: 8} // up to the ring
  for (const town of t.towns) for (const u of town.units) if (u.role === 'soldier') u.cost = {gold: 80}
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'bodies'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out), {unpackBlocks, SECTION} = require(out + '/check/masonry.js')
const me = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
let clock = 1_000_000n
me.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(me, {roomId: 'alpha', intent: 'host'})
const run = (seconds, done) => {
  let i = 0
  for (; i < seconds * 10 && !done(); i++) { clock += 100_000n; api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')}) }
  return i / 10
}
const works = () => [...db.townWork.iter()].filter(w => w.town === 'alpha/ember'), blocksOf = w => unpackBlocks(db.townPlan.key.find(w.key).blocks)
const folkOf = f => db.folk.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const resting = () => [...db.folk.iter()].filter(f => f.unit === 'ember-fighter' && f.job === 'rest')
run(30, () => works().length)
db.town.key.update({...db.town.key.find('alpha/ember'), warGold: 2000, warWood: 2000})
run(400, () => works().some(w => w.name === 'ring' && !w.finished) && resting().length > 1)
const gate = works().find(w => w.name === 'ring' && !w.finished), blocks = blocksOf(gate), [one, two] = resting()
assert.ok(gate && two, 'a gate begun, and two at rest')

// Beside its foot, on the ground, with a fifth of a cell over it: in nobody else's way.
const {solid, floor} = api.inside.sceneOf(me, 'alpha', true).world
const plot = new Set(works().filter(w => w.missing).flatMap(blocksOf).map(b => b.x + ',' + b.z))
const beside = blocks.flatMap(b => [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([dx, dz]) => {
  const x = b.x + dx, z = b.z + dz, y = floor(x, z)
  if (b.y - y > 1.5 || b.y + 1 <= y || plot.has(x + ',' + z) || solid(x, y + 0.5, z) || solid(x, y + 1.5, z)) return []
  return [{x: x - 0.4 * dx, z: z - 0.4 * dz, y, near: Math.hypot(x - body(one).x, z - body(one).z)}]
})).sort((a, b) => a.near - b.near)
const first = beside[0], spots = [first, beside.find(o => Math.hypot(o.x - first.x, o.z - first.z) > 1.5)]
for (const n of [...db.npc.iter()]) if (n.key !== one.key && n.key !== two.key && folkOf(n)?.unit === 'ember-fighter') db.npc.key.update({...n, health: 0})
;[one, two].forEach((f, i) => {
  db.route.key.delete(f.key); db.folk.key.update({...folkOf(f), nextAt: clock, foe: '', at: '', leg: 0, tries: 0})
  db.npcBody.key.update({...body(f), x: spots[i].x, z: spots[i].z, y: spots[i].y, vy: 0, crouch: false, grip: 0})
  db.npc.key.update({...db.npc.key.find(f.key), x: Math.round(spots[i].x), z: Math.round(spots[i].z)})
})
const meets = b => spots.some(o => Math.abs(o.x - b.x) < 0.5 + RADIUS && Math.abs(o.z - b.z) < 0.5 + RADIUS && b.y < o.y + BODY && b.y + 1 > o.y)
const last = new Set(blocks.flatMap((b, i) => meets(b) ? [i] : [])), full = [...db.townPlan.key.find(gate.key).full]
assert.ok(last.size > 1 && last.size < 20, 'its last few blocks: ' + last.size)
for (const row of [...db.townBlocks.iter()].filter(b => b.work === gate.key)) db.townBlocks.key.delete(row.key)
for (let section = 0; section * SECTION < full.length; section++) db.townBlocks.insert({key: gate.key + '/' + section, roomId: 'alpha', work: gate.key, section,
  state: full.map((d, i) => last.has(i) ? '0' : d).slice(section * SECTION, (section + 1) * SECTION).join('')})
db.townWork.key.update({...gate, missing: last.size, hurt: 0, stamp: gate.stamp + 1n})

// Most of the workers are out at the mine by now, and come back first.
const time = run(150, () => db.townWork.key.find(gate.key).finished), left = db.townWork.key.find(gate.key)
assert.ok(left.finished, left.missing + ' of ' + last.size + ' blocks still missing, with ' + JSON.stringify([one, two].map(f => [folkOf(f).job, body(f).x, body(f).z])))
assert.ok([one, two].every(f => folkOf(f).job === 'rest'), 'and they rest on')
run(60, () => works().some(w => w.index > gate.index))
assert.ok(works().some(w => w.index > gate.index), 'and the next is begun')
console.log('PASS the last ' + last.size + ' blocks of a gate, two at rest half over them: up in ' + time + ' s, and the town goes on')
