// Riders, pilots and their escorts (jobs.ts, escorts.ts): jobs like any other, that
// grown townsfolk learn at the building that has them. The works makes an engine, and
// takes on a pilot for it and two who look after whoever has a job there; the stable two
// riders and one such. Every tick the books of both towns are done (fixtures/homes.cjs).
//   hired    Each comes by their job as anybody does, at their price, no more than it has places for.
//   raid     It is made of those who march, no sooner or later for the escorts, who go when theirs goes,
//            keep near and out from under the feet of the one from their own building, and go
//            for whoever comes near that one, not for others farther off.
//   lost     Theirs falls, or there is no way to them: another at the same building. Nobody left: home.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-escorts.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')

const kinds = {steed: {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true, regard: 10},
  engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'lobber', braced: true}}
const jobs = n => [
  {creature: n + '-rider', role: 'rider', at: 'stable', cost: {gold: 70, metal: 10}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, places: 2, rides: {ridable: 'steed', cost: {gold: 100, wood: 20}, seconds: 20}},
  {creature: n + '-pilot', role: 'pilot', at: 'works', cost: {gold: 90, metal: 10}, seconds: 8, equipment: 'sword', health: 5, rest: 1, places: 1, rides: {ridable: 'engine', cost: {gold: 150, wood: 60, metal: 30}, seconds: 30}},
  {creature: n + '-escort', role: 'escort', at: 'works', cost: {gold: 50, metal: 20}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, places: 2}]
const change = pack => {
  const t = pack.towns
  pack.ridables = {kinds}
  t.buildings.stable = {structure: 'farm', needs: ['farm'], jobs: {'ember-escort': 1}}; t.buildings.works = {structure: 'farm', needs: ['farm']}
  t.order = ['hall', 'farm', 'barracks', 'house', 'stable', 'works', 'farm', 'house']
  Object.assign(t.start, {gold: 4000, wood: 3000, food: 400, built: 8}); t.folk.start = 12
  t.raid = {size: 3, first: 36_000, for: 500}
  t.towns[0].units = [...t.towns[0].units.slice(0, 2), ...jobs('ember')]
  t.towns[1].units = t.towns[1].units.slice(0, 3)
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  lobber: {hand:'two', equipment:'lobber'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'lobber') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:3_000_000n, windupMicros:900_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:2, burst:1}};'
const {towns: def, check, open, out} = homes({metal: 600, change, ruled}); check(def)
// Each rides what its job is about, or nothing at all; an escort has to have somebody to go with.
const wrong = (kind, but, why) => { const d = structuredClone(def); Object.assign(d.towns[0].units.find(u => u.creature === 'ember-' + kind), but); assert.throws(() => check(d), why, kind) }
const rides = kind => def.towns[0].units.find(u => u.creature === 'ember-' + kind).rides
wrong('rider', {rides: rides('pilot')}, /a mount: a ridable without a weapon/); wrong('pilot', {rides: rides('rider')}, /a machine: a ridable with a weapon/)
wrong('rider', {rides: undefined}, /rides must name/); wrong('pilot', {rides: undefined}, /rides must name/)
wrong('escort', {places: undefined}, /places/); wrong('escort', {rides: rides('rider')}, /ember-escort/)
{ const d = structuredClone(def), t = d.towns[0]; d.buildings.stable.jobs = {}; t.units = t.units.filter(u => u.creature !== 'ember-pilot'); assert.throws(() => check(d), /somebody else has a job/) }

const w = open('alpha'), {db} = w
const folk = kind => w.people('ember').filter(f => f.unit === 'ember-' + kind), body = f => db.npcBody.key.find(f.key), workOf = f => db.station.key.find(f.key)?.work.split('/')[2]
const building = f => db.townWork.key.find(db.station.key.find(f.key).work).name, on = f => db.riding.key.find('npc:' + f.key)?.on
const off = (p, q) => Math.hypot(body(p).x - body(q).x, body(p).z - body(q).z), now = f => db.folk.key.find(f.key)
const at = name => folk('escort').filter(f => building(f) === name), wardOf = f => now(f).job === 'follow' ? now(f).at.split(',').slice(2).join().replace('npc:', '') : undefined
const learnt = new Set()
const look = () => {
  w.books()
  for (const h of db.hiring.iter()) if (h.until) learnt.add(h.key)
  for (const [unit, name, most] of [['rider', 'stable', 2], ['pilot', 'works', 1], ['escort', 'works', 2], ['escort', 'stable', 1]])
    assert.ok([...db.station.iter()].filter(r => r.unit === 'ember-' + unit && db.townWork.key.find(r.work).name === name).length <= most, 'no more than it has places for')
}

// ---- Hired ----
w.until('two riders, a pilot and three escorts', 1500, () => folk('rider').length === 2 && folk('pilot').length === 1 && folk('escort').length === 3, look)
w.run(40, look)
for (const f of [...folk('rider'), ...folk('pilot'), ...folk('escort')]) assert.ok(learnt.has(f.key), f.unit + ' learnt it as anybody does')
assert.deepEqual([at('works').length, at('stable').length], [2, 1]); assert.deepEqual(w.ledger.made, {steed: 2, engine: 1}, 'each made and paid for once')
assert.ok(folk('escort').every(f => !now(f).raid && !on(f)), 'at home, and on foot')
console.log('hired after', Number(w.clock / 1_000_000n), 's; they wait at', folk('escort').map(f => now(f).job).join())

// ---- Out with the pilot ----
const {fights} = require(out + '/check/jobs.js'), armed = u => fights(def.towns.flatMap(t => t.units).find(r => r.creature === u)?.role ?? 'worker')
const pilot = folk('pilot')[0], mine = at('works').map(f => f.key), call = () => { const t = w.town('ember'); db.town.key.update({...t, raidAt: w.clock, raidUntil: 0n}) }
call()
w.until('the raid is on', 5, () => w.town('ember').raidUntil > 0n, look)
w.until('the pilot is up and both of the works go along', 120, () => on(pilot) && mine.every(k => db.folk.key.find(k).raid && wardOf({key: k}) === pilot.key), look)
assert.ok(folk('rider').some(f => f.key === wardOf(at('stable')[0])) || now(at('stable')[0]).raid, 'the one at the stable with a rider')
const gaps = []; let foe
w.until('the first stone', 500, () => [...db.projectile.iter()].some(p => db.shotBy.id.find(p.id)?.who === 'npc:' + pilot.key), () => {
  look(); for (const k of mine) if (body({key: k})) gaps.push(off({key: k}, pilot))
})
gaps.sort((a, b) => a - b)
const share = d => gaps.filter(g => g <= d).length / gaps.length
console.log('on the way: nearest', gaps[0].toFixed(1), 'half within', gaps[gaps.length >> 1].toFixed(1), 'farthest', gaps[gaps.length - 1].toFixed(1), 'cells')
assert.ok(share(8) > 0.9, 'they keep by the pilot: ' + share(8)); assert.ok(gaps[0] >= 0.9 && gaps[Math.floor(gaps.length / 20)] > 1.3, 'and out from under their feet')
const up = k => db.npc.key.find(k)?.health > 0
assert.ok(now(pilot).raid && up(pilot.key) && mine.some(up), 'there, though somebody may have fallen on the way')

// ---- Somebody comes for the pilot ----
{
  const one = [...db.folk.iter()].find(f => f.town.endsWith('/tide') && armed(f.unit) && db.npc.key.find(f.key)?.health > 0), p = body(pilot), put = (f, dx) => { const b = body(f); db.npcBody.key.update({...b, x: Math.round(p.x) + dx, z: Math.round(p.z), y: p.y, vy: 0, grip: 0}); db.route.key.delete(f.key); db.folk.key.update({...now(f), job: '', at: '', leg: 0}) }
  assert.ok(one, 'they have somebody to send')
  w.lose(() => put(one, -5))
  w.until('an escort goes for whoever comes near the pilot', 20, () => mine.some(k => db.folk.key.find(k)?.foe.includes(one.key)), look)
  w.until('and sees them off', 60, () => !(db.npc.key.find(one.key)?.health > 0) || off(one, pilot) > 12, look)
  console.log('one came for the pilot and', db.npc.key.find(one.key)?.health > 0 ? 'was driven off' : 'fell')
}

// ---- Theirs falls ----
{
  const guard = at('stable')[0], [a, b] = folk('rider')
  if (guard && a && b) {
    w.until('the stable\'s escort is with a rider', 200, () => [a.key, b.key].includes(wardOf(guard)), look)
    const first = wardOf(guard) === a.key ? a : b, second = first === a ? b : a
    w.kill(first)
    w.until('another at the same building', 60, () => wardOf(guard) === second.key, look)
    console.log('their rider fell: with the other one now')
  }
  w.kill(pilot)
  w.until('nobody left at the works to go with: home', 30, () => mine.every(k => !db.folk.key.find(k)?.raid || !(db.npc.key.find(k)?.health > 0)), look)
  db.town.key.update({...w.town('ember'), raidUntil: w.clock})
  w.until('a new pilot, for a new engine', 900, () => folk('pilot').length === 1 && folk('escort').length === 3, look)
  assert.ok(w.ledger.made.engine >= 2 && learnt.has(folk('pilot')[0].key))
  console.log('a new pilot after', Number(w.clock / 1_000_000n), 's; made', JSON.stringify(w.ledger.made))
}

// ---- No way to one ----
{
  w.until('two riders again', 900, () => folk('rider').length === 2 && at('stable').length === 1, look); w.run(60, look)
  const next = folk('pilot')[0], both = at('works').map(f => f.key)
  call()
  w.until('they go with the new one', 200, () => on(next) && both.every(k => wardOf({key: k}) === next.key), look)
  const guard = at('stable')[0]
  w.until('and the stable\'s with a rider', 200, () => folk('rider').some(f => f.key === wardOf(guard)), look)
  const lost = folk('rider').find(f => f.key === wardOf(guard)), other = folk('rider').find(f => f.key !== lost.key)
  // Up on the hall's roof, on foot: nobody walks there.
  const blocks = require(out + '/check/masonry.js').unpackBlocks(db.townPlan.key.find(w.works('ember', 'hall')[0].key).blocks), high = Math.max(...blocks.map(b => b.y)), top = blocks.find(b => b.y === high)
  const own = [...db.ridable.iter()].find(r => r.keeper === 'npc:' + lost.key), hold = () => { look(); db.npcBody.key.update({...body(lost), x: top.x, z: top.z, y: high + 1, vy: 0, grip: 0}) }
  w.lose(() => { db.riding.key.delete('npc:' + lost.key); if (own.rider) db.ridable.key.update({...own, rider: ''}); db.route.key.delete(lost.key); hold() })
  w.until('no way to that one: with the other', 90, () => wardOf(guard) === other.key, hold)
  assert.ok(db.npc.key.find(lost.key).health > 0 && db.station.key.find(lost.key), 'who still has their job')
  console.log('no way to one rider: with the other')
  db.town.key.update({...w.town('ember'), raidUntil: w.clock})
  w.until('home, all of them, each by theirs', 500, () => folk('escort').every(f => !now(f).raid && (!wardOf(f) || off(f, folk('pilot').concat(folk('rider')).find(r => r.key === wardOf(f))) < 8)), look)
}
console.log('books kept on', w.ledger.ticks, 'ticks; made', JSON.stringify(w.ledger.made), 'learnt', w.ledger.learnt)
