// Raising the fallen (towns.ts calls with fallen): who calls that way, a healer
// or a soldier, has one come up only right by where somebody fell near them a
// short while ago, with a living foe about and nothing between. Each who fell
// is good for one, and nobody who was called rises again.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-raise.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const LONG = 10, SHORT = 4, STAYS = 20
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-raise-'))
require('./fixtures/towns.cjs')(out, pack => {
  const t = pack.towns, soldier = t.towns[0].units[1]
  t.order = ['hall', 'farm', 'barracks', 'farm']
  t.start = {gold: 3000, wood: 3000, built: 6, workers: 6}
  t.workers = 6; t.raid = {size: 4, first: 3600, for: 400}
  t.towns[0].units = [{...t.towns[0].units[0], health: 20},
    {...soldier, creature: 'ember-binder', health: 20, equipment: 'bow', calls: {creature: 'ember-shade', most: 1, fallen: SHORT}},
    {...soldier, creature: 'ember-mender', role: 'healer', equipment: 'staff', health: 20, calls: {creature: 'ember-shade', most: 2, fallen: LONG}}]
  t.towns[0].called = [{creature: 'ember-shade', equipment: 'sword', health: 2, stays: STAYS}]
}, source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'staff'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'staff') return {speed:16, range:8, mends:2, cooldownMicros:1_000_000n};\n  if (player.equipment === 'bow')"))
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out), {sceneOf, characterOf} = api.inside
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
const a = client(who); let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && npc(f)?.health && (!kind || f.unit === n + '-' + kind))
const run = (seconds, camps, each) => {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = camps && db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); each?.() }
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const s = db.shotClock.roomId.find('alpha'); if (s) api.shotTurn(timer(clock), {clock: s})
  }
}
const shades = () => folk('ember', 'shade'), marks = () => [...db.training.iter()].filter(r => r.unit.startsWith('fell:'))
const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, true, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }
const all = () => folk('ember', 'mender').length && folk('ember', 'binder').length && folk('tide', 'fighter').length
until(all, 400, 'some of each')
{ // ---- Out with a raid, by themselves: one comes up where somebody fell, and only there ----
  run(60, true); assert.equal(shades().length, 0, 'nobody rises in peace'); db.town.key.update({...db.town.key.find('alpha/ember'), raidAt: clock})
  const seen = new Map(), fell = new Map()
  const s = until(() => new Set(seen.values()).size > 1 && seen.size > 2, 1200, 'both kinds raise some', () => {
    for (const f of shades()) if (!seen.has(f.key)) {
      const by = db.training.key.find('alpha/ember/called/' + f.key.split('#')[1]).unit.slice('called:'.length), b = body(f)
      assert.ok([...fell.values()].some(([x, z]) => Math.hypot(x - b.x, z - b.z) < 2.2), 'where somebody fell'); assert.ok(f.raid); seen.set(f.key, db.folk.key.find(by).unit)
    }
    for (const r of marks()) fell.set(r.key + r.until, r.unit.slice('fell:'.length).split(',').map(Number))
  })
  console.log(seen.size, 'raised out of', fell.size, 'fallen,', s, 's into the raid')
  db.town.key.update({...db.town.key.find('alpha/ember'), raidUntil: clock, raidAt: clock + 9_000_000_000n}); until(() => all() && !shades().length, 400, 'peace again')
}
const [mender] = folk('ember', 'mender'), [binder] = folk('ember', 'binder'), [friend, near] = folk('ember', 'worker'), [foe] = folk('tide', 'fighter')
const cast = [mender, binder, friend, near, foe]; assert.ok(cast.every(Boolean));

const at = db.motion.identity.find(a.sender), here = {x: Math.round(at.x), z: Math.round(at.z) + 6}
const put = (f, x, z, y = 0) => { db.npcBody.key.update({...body(f), x, z, y, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n}); db.npc.key.update({...npc(f), x: Math.round(x), z: Math.round(z)}) }
/** So far from where they fall. */
const place = (f, dx, dz, health = 20) => { put(f, here.x + dx, here.z + dz); db.npc.key.update({...npc(f), health}) }
const does = (f, intent) => { db.npcBody.key.update({...body(f), readyAt: 0n}); api.inside.perform(a, characterOf(a, 'npc:' + f.key), intent, sceneOf(a, 'alpha', true)) }
/** One of them falls there, by a foe's blow from the side. */
const falls = (f = friend, x = here.x, z = here.z, y = 0) => {
  put(f, x, z, y); db.npc.key.update({...npc(f), health: 1}); put(foe, x + 1, z, y); does(foe, {act: 'swing', ax: -1000, az: 0}); run(0.3); assert.equal(npc(f).health, 0, 'fallen')
}
/** Asked for outright: who comes, or nobody. */
const ask = f => { const had = new Set(shades().map(o => o.key)); does(f, {act: 'work', task: {on: 'call'}}); return shades().filter(o => !had.has(o.key)) }
const off = (o, x = here.x, z = here.z) => Math.hypot(body(o).x - x, body(o).z - z)
const away = () => { for (const f of db.folk.iter()) if (!cast.some(c => c.key === f.key)) put(f, here.x + 200, here.z + 200) }
/** Nobody called, nobody fallen, and everybody well and out of the way. */
const clear = () => { for (const r of [...db.training.iter()]) if (/^(fell|called):/.test(r.unit)) db.training.key.delete(r.key); for (const o of shades()) db.npc.key.update({...npc(o), health: 0}); away(); for (const f of cast) if (npc(f)) place(f, 60, 60) }

for (const [f, long, most] of [[mender, LONG, 2], [binder, SHORT, 1]]) {
  const set = () => { place(f, 0, -5); place(foe, 5, 0) }
  clear(); set(); assert.equal(ask(f).length, 0, 'nobody has fallen')
  falls(); set(); assert.equal(marks().length, 1); const [one] = ask(f)
  assert.ok(one && off(one) < 0.6, 'right where they fell'); assert.equal(marks().length, 0, 'used up'); assert.equal(body(f).readyAt > clock, true)
  assert.equal(db.training.key.find('alpha/ember/called/' + one.key.split('#')[1]).until, clock + BigInt(STAYS) * 1_000_000n)
  assert.equal(ask(f).length, 0, 'one for each who fell')
  // Whoever was called falls for good.
  falls(one); set(); assert.equal(marks().length, 0); assert.equal(ask(f).length, 0, 'not twice')
  // No more than they may, whoever has fallen since.
  for (let n = 1; n <= most; n++) { falls(); set(); assert.equal(ask(f).length, n < most ? 1 : 0) }
  // It has to be a short while ago, and near.
  clear(); falls(); run(long - 0.5); set(); assert.equal(ask(f).length, 1, 'in time'); clear(); falls(); run(long - 0.2); set(); assert.equal(ask(f).length, 0, 'too late')
  clear(); falls(); set(); place(f, 0, -8.2); assert.equal(ask(f).length, 0, 'too far'); place(f, 0, -7.8); assert.equal(ask(f).length, 1)
  // With a living foe about.
  clear(); falls(); set(); place(foe, 60, 60); assert.equal(ask(f).length, 0, 'nobody to raise them against'); place(foe, 5, 0, 0); assert.equal(ask(f).length, 0, 'nor against the dead'); place(foe, 5, 0); assert.equal(ask(f).length, 1)
  // Beside whoever stands there now; and the nearest first, whichever side they were on.
  clear(); falls(); set(); place(near, 0, 0); { const [o] = ask(f); assert.ok(off(o) >= 1 && off(o) < 1.6, 'on nobody') }
  clear(); falls(); falls(near, here.x + 2, here.z - 3); set(); { const [o] = ask(f); assert.ok(off(o, here.x + 2, here.z - 3) < 0.6); assert.equal(marks().length, 1) }
  // One who fell in a leap lies on the ground.
  clear(); falls(friend, here.x, here.z, 1.5); set(); { const [o] = ask(f); assert.ok(o && Math.abs(body(o).y) < 0.7) }
  // What happens in another room is nothing to them.
  clear(); falls(); db.training.key.update({...marks()[0], roomId: 'beta'}); set(); assert.equal(ask(f).length, 0, 'another room')
}
{ // Their enemies' dead do as well; a player's place is their own.
  clear(); place(foe, 0, 0, 1); place(near, 1, 0); does(near, {act: 'swing', ax: -1000, az: 0}); run(0.3)
  if (npc(foe).health) { db.npc.key.update({...npc(foe), health: 1}); put(binder, here.x, here.z - 4); does(binder, {act: 'shoot', ax: 0, ay: 0, az: 1000}); run(1) }
  assert.deepEqual([npc(foe).health, marks().length], [0, 1], 'a foe fallen')
  clear(); const day = {...db.campClock.roomId.find('alpha')}, p = db.player.identity.find(a.sender), m = db.motion.identity.find(a.sender), key = 'player:' + a.sender.toHexString()
  db.allegiance.insert({key, roomId: 'alpha', faction: 'ember'}); db.player.identity.update({...p, health: 1}); put(foe, m.x, m.z + 1); does(foe, {act: 'swing', ax: 0, az: -1000}); run(0.3)
  assert.deepEqual([db.player.identity.find(a.sender).health, marks().length], [0, 0], 'a player fallen'); db.player.identity.update({...db.player.identity.find(a.sender), health: p.health}); db.allegiance.key.delete(key)
  if (!db.campClock.roomId.find('alpha')) db.campClock.insert(day) // the camps wait for nobody again
}
{ // Not through a wall: against one of the hall's a block thick.
  const {world} = sceneOf(a, 'alpha', true), {site: {x, z, size, base}} = require(out + '/check/survey.js').townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(s => s.name === 'ember')
  const y = base, free = (i, k) => [0.2, 1, 1.7].every(h => !world.solid(i, y + h, k)); let o
  for (let i = x + 2; i < x + size - 2 && !o; i++) for (let k = z + 6; k < z + size - 2 && !o; k++)
    if ([0.2, 1, 1.7].every(h => [-3, -2, -1, 0, 1, 2, 3].every(d => world.solid(i + d, y + h, k))) && [-1, 0, 1].every(d => free(i + d, k + 1) && free(i + d, k + 2) && [1, 2, 3, 4].every(e => free(i + d, k - e)))) o = {x: i, z: k}
  assert.ok(o, 'a wall one block thick')
  const set = dz => { put(mender, o.x, o.z + dz, y); put(foe, o.x + 1, o.z + 2, y); }
  clear(); falls(friend, o.x, o.z + 2, y); set(-3); assert.equal(ask(mender).length, 0, 'nothing through a wall'); assert.equal(marks().length, 1)
  set(-3); put(foe, o.x + 1, o.z - 1, y); falls(near, o.x, o.z - 1, y); set(-3); const [r] = ask(mender); assert.ok(r && off(r, o.x, o.z - 1) < 1.6 && body(r).z < o.z, 'on their own side')
}
// ---- By themselves ----
const still = new Set([...db.folk.iter()].filter(f => f.key !== mender.key).map(f => f.key)), hold = on => { for (const f of [...db.folk.iter()]) if (still.has(f.key)) db.folk.key.update({...f, nextAt: on ? clock + 9_000_000_000n : clock}) }
{ // A healer raises them before anything else, and mends after.
  clear(); hold(true); const as = raid => db.folk.key.update({...db.folk.key.find(mender.key), raid, job: '', at: '', shun: ''}); as(true); // on the march, where a healer sees to whoever is near
  falls(); place(foe, 60, 60); place(mender, 0, -5); place(near, 0, -8, 10); run(2, true); assert.equal(shades().length, 0, 'no foe'); assert.ok(npc(near).health > 10, 'so they mend')
  place(near, 0, -8, 10); place(foe, 6, 0); put(mender, here.x, here.z - 5); let first; run(6, true, () => { first ??= shades().length ? npc(near).health : undefined })
  assert.equal(first, 10, 'first raised'); assert.ok(npc(near).health > 10, 'then mended'); assert.equal(marks().length, 0)
  assert.ok(!npc(friend), 'and who fell is gone themselves'); clear(); falls(near); place(foe, 60, 60); run(LONG - 1, true); const mark = () => marks().some(r => r.key === near.key + '/fell'); assert.ok(mark()); run(1.5, true); assert.ok(!mark(), 'forgotten in the end'); as(false); hold(false)
}
console.log('PASS raise')
