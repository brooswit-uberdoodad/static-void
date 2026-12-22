// A town forgives (towns.ts forgive): its anger at a player who killed one of its
// people ends by the server's clock once they stop, any blow at its people or its
// buildings meanwhile starts that time again, and each more they kill makes it
// longer. Leaving doesn't end it and an empty room doesn't hold it up. A grudge
// saved before the game said so gets its time too, and rival towns stay at war.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-forgive.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

let out
const build = forgive => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-forgive-'))
  require('./fixtures/towns.cjs')(out, pack => {
    const t = pack.towns
    t.order = ['hall', 'farm', 'barracks', 'farm']
    t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}; t.workers = 6; t.raid = {size: 4, first: 36000, for: 400}
    if (forgive) t.forgive = forgive
  })
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  return out
}
const testModule = require('./test-module.cjs'), sec = 1_000_000n
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}, player = 'player:' + who.toHexString()
let {api, client, timer, db} = testModule(build()), a = client(who), clock = sec, ticks = 0
const join = intent => { a.timestamp.microsSinceUnixEpoch = clock; api.joinRoom(a, {roomId: 'alpha', intent}) }
join('host')

const npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key), me = () => db.player.identity.find(who)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && (!kind || f.unit === n + '-' + kind))
const run = seconds => {
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s})
    if (me() && me().health < 20) db.player.identity.update({...me(), health: 20}) // this is about who, not how much
  }
}
/** So long later, with one look at the room then. */
const later = seconds => { clock += BigInt(Math.round(seconds * 1000)) * 1000n; run(0.1) }
const grudge = town => db.grudge.key.find('alpha/' + town + '/' + player), anger = town => db.anger.key.find('alpha/' + town + '/' + player)
const left = town => Number(anger(town).until - clock) / 1e6
const about = (is, want, why) => assert.ok(Math.abs(is - want) < 1.5, why + ': ' + is + ', not ' + want)

for (let i = 0; i < 400 && !(folk('tide', 'fighter').length > 1 && folk('ember', 'fighter').length); i++) run(1)
const here = {x: Math.round(db.motion.identity.find(who).x), z: Math.round(db.motion.identity.find(who).z)}
const arm = () => {
  const id = db.item.insert({id: 0n, roomId: 'alpha', def: 'sword', owner: '', slot: '', scope: 'alpha', ...here}).id
  api.pickUp(a, {itemId: id}); api.moveItem(a, {itemId: id, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
}
arm()
const put = (f, x, z, y = 0) => db.npcBody.key.update({...body(f), x, z, y, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n})
const mind = (f, at) => db.folk.key.update({...db.folk.key.find(f.key), nextAt: at, foe: '', shun: '', job: '', at: '', leg: 0})
const never = 9_000_000_000_000n
const away = () => { for (const f of [...db.folk.iter()]) if (body(f)) { put(f, here.x + 200, here.z + 200); mind(f, never) } }
const swing = () => { api.windUp(a, {sequence: me().actionSeq + 1, ax: 0, az: 1_000_000, strafe: 0}); api.cancelAttack(a); run(1.5) }
/** The player's sword reaches one of a town's people, who has so much health and stands still for it. */
const blow = (town, health) => {
  away(); const f = folk(town)[0]; assert.ok(f, 'somebody left in ' + town)
  put(f, here.x, here.z + 1); db.npc.key.update({...npc(f), health}); const was = npc(f).health; swing()
  assert.ok((npc(f)?.health ?? 0) < was, 'the blow landed')
  return f
}
/** Whom a soldier of a town goes after, with this one beside them. */
const goesFor = (town, other) => {
  away(); const f = folk(town, 'fighter')[0]; assert.ok(f)
  if (other) put(other, here.x + 4, here.z + 5)
  put(f, here.x + 4, here.z + 4); mind(f, clock); db.npc.key.update({...npc(f), health: 40}); run(0.4)
  const {foe} = db.folk.key.find(f.key); away(); return foe
}

// ---- A game that says nothing: a killing is held against them for good ----
blow('tide', 20); assert.equal(db.grudge.count(), 0, 'a wound alone turns nobody')
blow('tide', 1); assert.ok(grudge('tide')); assert.equal(db.anger.count(), 0)
later(86_400); assert.ok(grudge('tide'), 'a day later'); assert.equal(goesFor('tide'), player)

// ---- The next version of the game forgives: what was saved gets its time ----
api.leave(a)
;({api, client, timer, db} = testModule(build({after: 20, most: 60}), db)); a = client(who); join('resume'); run(0.1)
assert.ok(grudge('tide')); about(left('tide'), 20, 'from the first look on'); assert.equal(anger('tide').times, 1)
if (!me().drawn) api.setDrawn(a, {drawn: true})

// ---- It runs out by itself, and they are left alone again ----
assert.equal(goesFor('tide'), player); assert.equal(goesFor('ember'), '', 'no quarrel of ember\'s')
later(left('tide') - 1); assert.ok(grudge('tide'), 'not before its time')
later(1.1); assert.ok(!grudge('tide')); assert.equal(goesFor('tide'), '', 'and nobody goes after them any more')
assert.equal(goesFor('tide', folk('ember', 'worker')[0]), 'npc:' + folk('ember', 'worker')[0].key, 'only after those of the town they are at war with')

// ---- Remembered as long again: another killing in that time counts for more ----
about(left('tide'), 20, 'remembered')
blow('tide', 20); assert.ok(!grudge('tide'), 'a wound alone starts nothing now either')
blow('tide', 1); assert.ok(grudge('tide')); assert.equal(anger('tide').times, 2); about(left('tide'), 40, 'twice as long')

// ---- Whatever else they do to it starts the time again ----
later(30); about(left('tide'), 9, 'running out')
blow('ember', 20); assert.ok(left('tide') < 9, 'a blow at somebody else\'s people is no matter')
blow('tide', 20); about(left('tide'), 40, 'a wound'); assert.equal(anger('tide').times, 2)
later(30)
{ // Its walls: from a place on the floor before one.
  away(); const {world, over} = api.inside.sceneOf(a, 'alpha', true), m = db.motion.identity.find(who)
  const {site: {x, z, size, base}} = require(path.join(out, 'check/survey.js')).townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(s => s.name === 'tide')
  const chest = base + 1, free = (i, k) => [0.2, 1, 1.7].every(h => !world.solid(i, base + h, k)); let o
  for (let i = x + 2; i < x + size - 2 && !o; i++) for (let k = z + 3; k < z + size - 2 && !o; k++)
    if (over.blockAt(i, chest, k) && over.blockAt(i, base + 0.6, k) && free(i, k - 1) && free(i, k - 2)) o = {x: i, z: k - 1}
  assert.ok(o, 'a wall to stand before')
  const stand = (at, y) => { db.player.identity.update({...me(), x: at.x, z: at.z}); db.motion.identity.update({...db.motion.identity.find(who), x: at.x, z: at.z, y, vy: 0}) }
  const worn = () => [...db.townWork.iter()].filter(w => w.town === 'alpha/tide').map(w => JSON.stringify(w, (_, v) => typeof v === 'bigint' ? String(v) : v)).join()
  const was = worn(); stand(o, base); swing(); assert.notEqual(worn(), was, 'a block of it took the blow')
  about(left('tide'), 40, 'a blow at its walls'); stand(here, m.y)
}

// ---- Longer each time, and no longer than the most ----
for (const [times, seconds] of [[3, 60], [3, 60]]) { blow('tide', 1); assert.equal(anger('tide').times, times); about(left('tide'), seconds, 'the ' + times + 'rd') }

// ---- Nobody is forgiven for leaving: not in an empty room, nor once their place in it is given up ----
api.leave(a); assert.equal(db.campClock.count(), 0, 'nobody there'); clock += 30n * sec; join('resume'); run(0.1)
assert.ok(grudge('tide')); about(left('tide'), 28, 'the clock went on meanwhile')
api.leave(a); clock += 40n * sec; join('resume'); run(0.1); assert.ok(!grudge('tide'), 'and it ends with nobody there to see'); assert.ok(anger('tide'))
later(60); assert.ok(!anger('tide'), 'in the end it is forgotten')
blow('tide', 1); assert.equal(anger('tide').times, 1); about(left('tide'), 20, 'as the first time')
const other = client({name: 'B', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeB' }}); other.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(other, {roomId: 'alpha', intent: 'join'}); api.leave(a); db.lastTile.identity.delete(who); run(5)
api.leave(other); assert.ok(grudge('tide'), 'though nobody could tell they were ever there')
other.timestamp.microsSinceUnixEpoch = clock; api.joinRoom(other, {roomId: 'alpha', intent: 'resume'}); later(40)
assert.deepEqual([db.grudge.count(), db.anger.count()], [0, 0], 'over for them too in its time'); api.leave(other)

// ---- A fresh world knows nothing of it, and bad numbers are refused ----
join('host'); assert.deepEqual([db.grudge.count(), db.anger.count()], [0, 0])
db.grudge.insert({key: 'alpha/tide/' + player, roomId: 'alpha', faction: 'tide', who: player}); run(0.1); assert.equal(db.anger.count(), 1); api.leave(a); join('host'); assert.deepEqual([db.grudge.count(), db.anger.count()], [0, 0])
for (const bad of [{}, {after: 0, most: 5}, {after: 10, most: 5}, {after: 1.5, most: 5}, {after: 5}, 5])
  assert.throws(() => testModule(build(bad)), /forgive/, JSON.stringify(bad))
console.log('PASS towns forgive: 20 s after the last blow, 40 and 60 for more killings, a wound or a blow at a wall starting it again, by the server\'s clock with nobody there too, saved grudges as well; for good where the game says nothing, and rival towns still at war')
