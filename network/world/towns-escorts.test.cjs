// Riders, pilots and their escorts (jobs.ts, escorts.ts): jobs like any other, that
// grown townsfolk learn at the building that has them. The works makes an engine, and
// takes on a pilot for it and two who look after whoever has a job there; the stable two
// riders and one such. Every tick the books of both towns are done (fixtures/homes.cjs).
//   hired    Each comes by their job as anybody does, at their price, no more than it has places for.
//   raid     It is made of those who march, no sooner or later for the escorts, who go when theirs goes,
//            keep near and out from under the feet of the one from their own building, and go
//            for whoever comes near that one, not for others farther off.
//   step     Each has a turn right after theirs, whichever second and number it began on, so it is as far from them all
//            through a second. A turn a second, all along: none missed and none too many, also when theirs falls, is off
//            its mount, stays behind or is another now.
//   lost     Theirs dies while they are out: off the raid and back to town, before they go with anybody else, also
//            another of the same building who is out and near; whoever is in sight is left alone, who is at them is
//            not, and then it is on home. There they are given somebody as ever. No way to theirs: another.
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
const learnt = new Set(), turns = new Map(), moved = {shift: 0, of: 0}
/** Every escort has its turn each second: later by a fifth of another at most when it is given somebody else, or theirs has moved. */
const beat = () => {
  for (const f of folk('escort')) {
    const was = turns.get(f.key), at = now(f).nextAt; turns.set(f.key, at)
    if (!(db.npc.key.find(f.key)?.health > 0)) continue
    assert.ok(w.clock <= at + 100_000n, 'none missed, whatever became of theirs')
    // Near a player they have every look, and asked out of somebody's way one at once, as anybody does.
    if (was === undefined || at === was || at <= w.clock || db.watched.key.find(f.key) || db.hiring.key.find(f.key)) continue
    const step = at - was; moved.of++; if (step > 1_000_000n) moved.shift++
    // Who finds no way to somebody rests longer before the next look, as anybody does.
    assert.ok(step >= 1_000_000n && (step <= 1_200_000n || now(f).shun), 'and none too many or too few: ' + step)
  }
}
const look = () => {
  w.books(); beat()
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
// While the party still gathers at the gate they come from wherever in town they were; from there on they keep by.
const gaps = []; let foe
w.until('the first stone', 500, () => [...db.projectile.iter()].some(p => db.shotBy.id.find(p.id)?.who === 'npc:' + pilot.key), () => {
  look(); if (now(pilot).job !== 'gate') for (const k of mine) if (body({key: k})) gaps.push(off({key: k}, pilot))
})
assert.ok(gaps.length > 1000, 'a way of some length: ' + gaps.length)
gaps.sort((a, b) => a - b)
const share = d => gaps.filter(g => g <= d).length / gaps.length
console.log('on the way: nearest', gaps[0].toFixed(1), 'half within', gaps[gaps.length >> 1].toFixed(1), 'farthest', gaps[gaps.length - 1].toFixed(1), 'cells')
assert.ok(share(8) > 0.9, 'they keep by the pilot: ' + share(8)); assert.ok(gaps[0] >= 0.9 && gaps[Math.floor(gaps.length / 20)] > 1.3, 'and out from under their feet')
const up = k => db.npc.key.find(k)?.health > 0
assert.ok(now(pilot).raid && up(pilot.key) && mine.some(up), 'there, though somebody may have fallen on the way')

// ---- In step ----
// Whatever tenth of a second either of them has its turn on: a moment later the escort's comes in the same look as the pilot's, and so
// nobody sees it nearer in one part of a second than in another.
{
  const phase = f => now(f).nextAt % 1_000_000n
  for (let n = 0n; n < 10n; n++) {
    const k = {key: mine[Number(n) % 2]}; if (!up(k.key)) continue
    for (const f of [k, pilot]) db.folk.key.update({...now(f), nextAt: now(f).nextAt + (f === k ? n : 3n) * 100_000n})
    turns.delete(k.key); w.run(6.5, look)
    if (up(k.key) && up(pilot.key)) assert.equal(phase(k), phase(pilot), n + ' tenths apart')
  }
}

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
// Somebody of the other town, kept alive and at that place from somebody, on every tick.
const rival = () => [...db.folk.iter()].find(f => f.town.endsWith('/tide') && armed(f.unit) && db.npc.key.find(f.key)?.health > 0)
const keep = (one, f, dx, dz) => { if (!body(f)) return; const n = db.npc.key.find(one.key), b = body(f)
  db.npc.key.update({...n, health: 60}); db.npcBody.key.update({...body(one), x: b.x + dx, z: b.z + dz, y: b.y, vy: 0, grip: 0, readyAt: w.clock + 9_000_000n}); if (db.route.key.find(one.key)) db.route.key.delete(one.key) }
// Whatever else is about, this is not how it ends for them.
const hale = (...them) => { for (const f of them) { const n = db.npc.key.find(f.key); if (n) db.npc.key.update({...n, health: 60}) } }
const after = (k, one) => !!db.folk.key.find(k)?.foe.includes(one.key)
{
  const left = mine.filter(up), k = left[0], one = rival(), way = [10, 0]
  assert.ok(k && one && now({key: k}).raid, 'out with the pilot still')
  for (const f of [...db.folk.iter()]) if (f.town.endsWith('/tide') && f.key !== one.key && armed(f.unit)) w.kill(f) // nobody else to be about
  w.kill(pilot)
  // Nobody left at the works to go with: off the raid in the next look, whoever is in sight.
  const lives = () => hale({key: k})
  const apart = () => { lives(); keep(one, {key: k}, ...way); look(); assert.ok(!after(k, one), 'nobody ten cells off is a foe of theirs') }
  w.until('nobody left at the works to go with: off the raid', 3, () => left.every(k => !db.folk.key.find(k)?.raid || !up(k)), apart)
  const hall = body(folk('worker')[0] ?? w.people('ember', 'worker')[0]), far = () => Math.hypot(body({key: k}).x - hall.x, body({key: k}).z - hall.z), from = far()
  w.run(20, apart)
  assert.ok(up(k) && !now({key: k}).raid); assert.ok(from < 40 || far() < from - 10, 'on the way home: ' + from + ' to ' + far())
  // But one who gets at them has a fight, and then it is on home.
  w.until('who is at them is their foe', 10, () => after(k, one), () => { lives(); keep(one, {key: k}, 2, 0); look() })
  w.until('and no longer once farther off', 5, () => !after(k, one), () => { lives(); keep(one, {key: k}, ...way); look() })
  { const was = far(); w.run(20, apart); assert.ok(up(k) && !now({key: k}).raid && (was < 40 || far() < was - 10), 'and on home: ' + was + ' to ' + far()) }
  console.log('their pilot fell: off the raid,', from.toFixed(0), 'cells from home and', far().toFixed(0), 'after a while, with a foe in sight')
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
  const own = [...db.ridable.iter()].find(r => r.keeper === 'npc:' + lost.key), hold = () => { look(); db.npcBody.key.update({...body(lost), x: top.x, z: top.z, y: high + 1, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(lost.key), x: top.x, z: top.z}) }
  // They have no turn of their own up there: the escort's comes right after it, and would see them where that took them.
  const still = seconds => db.folk.key.update({...now(lost), nextAt: now(lost).nextAt + BigInt(seconds) * 1_000_000n})
  w.lose(() => { db.riding.key.delete('npc:' + lost.key); if (own.rider) db.ridable.key.update({...own, rider: ''}); db.route.key.delete(lost.key); hold(); still(200) })
  w.until('no way to that one: with the other', 90, () => wardOf(guard) === other.key, hold)
  assert.ok(db.npc.key.find(lost.key).health > 0 && db.station.key.find(lost.key), 'who still has their job')
  console.log('no way to one rider: with the other')
  still(-200)
  db.town.key.update({...w.town('ember'), raidUntil: w.clock})
  w.until('home, all of them, each by theirs', 500, () => folk('escort').every(f => !now(f).raid && (!wardOf(f) || off(f, folk('pilot').concat(folk('rider')).find(r => r.key === wardOf(f))) < 8)), look)
}

// ---- Theirs falls, and there is another ----
{
  w.until('two riders and theirs, all well', 900, () => folk('rider').length === 2 && at('stable').length === 1, look)
  const guard = at('stable')[0], riders = folk('rider'), hall = body(w.people('ember', 'worker')[0]), raid = (f, is) => db.folk.key.update({...now(f), raid: is})
  w.until('home', 200, () => !now(guard).raid && riders.every(f => !now(f).raid), look)
  call()
  w.until('out, all three', 60, () => [guard, ...riders].every(f => now(f)?.raid), look)
  // Who is out comes before who only could be, whichever of the two that is.
  for (const [out, stays] of [riders, [...riders].reverse()]) {
    raid(stays, false); raid(out, true)
    w.until('with the one who is out', 30, () => wardOf(guard) === out.key && now(guard).raid, look)
  }
  for (const f of riders) raid(f, true)
  w.until('well on the way', 300, () => Math.hypot(body(guard).x - hall.x, body(guard).z - hall.z) > 110 && riders.some(f => f.key === wardOf(guard)), () => { hale(guard, ...riders); look() })
  const first = riders.find(f => f.key === wardOf(guard)), second = riders.find(f => f !== first), one = rival()
  assert.ok(one, 'one of theirs')
  // The other rider is right there, out and well, and one of the other town's in plain sight, ten cells off.
  const well = () => hale(guard, second)
  const home = () => { const s = w.sites.find(s => s.name === 'ember').site, b = body(guard); return b.x >= s.x && b.z >= s.z && b.x < s.x + s.size && b.z < s.z + s.size }
  const apart = dist => () => { well(); keep(one, guard, dist, 0); look() }
  const alone = () => { if (!home()) assert.ok(!now(guard).raid && !wardOf(guard) && !db.minding.key.find(guard.key), 'with nobody else before they are home') }
  { const b = body(guard); w.lose(() => { db.npcBody.key.update({...body(second), x: b.x + 3, z: b.z, y: b.y, vy: 0, grip: 0}); if (db.route.key.find(second.key)) db.route.key.delete(second.key) }) }
  assert.ok(!home() && db.minding.key.find(guard.key).who === 'npc:' + first.key)
  w.kill(first)
  w.until('off the raid', 3, () => !now(guard).raid, apart(10))
  assert.ok(now(second).raid && off(guard, second) < 14, 'though the other one is there, and out: ' + off(guard, second))
  const back = () => Math.hypot(body(guard).x - hall.x, body(guard).z - hall.z), from = back(), quiet = () => { apart(10)(); alone(); assert.ok(!after(guard.key, one), 'not after somebody ten cells off') }
  w.run(5, quiet); assert.ok(back() < from - 3, 'on the way back: ' + from + ' to ' + back())
  // At once with one who is at them, and on home when they are off.
  w.until('who is at them is their foe', 10, () => after(guard.key, one), () => { apart(2)(); alone() })
  w.until('and no longer once farther off', 5, () => !after(guard.key, one), () => { apart(10)(); alone() })
  w.until('back in town', 300, () => home(), quiet)
  w.kill(one)
  w.until('and given somebody there, as ever', 60, () => !!db.minding.key.find(guard.key), () => { well(); look() })
  assert.equal(db.minding.key.find(guard.key).who, 'npc:' + second.key)
  console.log('their rider fell', from.toFixed(0), 'cells from home, the other one by them: home first, and with that one from there')
}
assert.ok(moved.of > 1000 && moved.shift < moved.of / 20, 'a turn a second: ' + JSON.stringify(moved))
console.log('books kept on', w.ledger.ticks, 'ticks; made', JSON.stringify(w.ledger.made), 'learnt', w.ledger.learnt)
