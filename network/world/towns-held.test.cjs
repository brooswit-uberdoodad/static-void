// Who a town keeps free for an outpost it is still building (townsfolk.ts employ, jobs.ts waitingFor).
//   waits   With metal for more fighters than it has beds, it stops at enough for a raid and keeps two without a job, for the
//           fence and the custodian of the outpost it has begun; its workers, militia and guards come up to their places
//           meanwhile, and nobody more is raised than it has beds for. Once the outpost stands, those two go there, and after
//           that its fighters come from whoever is free again.
//   off     The outpost is called off, or lies in ruins: with the price of a fighter there, one of the two becomes one at once.
//   hands   Its workers fall below what it needs: whoever is free does their work first.
//   saved   A room kept from before that, everybody with a job and every bed taken: nobody loses their job, nobody is raised
//           without a bed, and the first two to come after that are kept for the outpost.
//   pilot   Its pilot falls. Where the engine stands there still, or once the town has built another, somebody kept for the
//           outpost takes that place, and nobody else fights for the town meanwhile.
//   node network/world/towns-held.test.cjs [waits|off|hands|saved|pilot]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), RAID = 2
const change = p => {
  const t = p.towns, job = (n, role, gold) => ({creature: n + '-' + role, role, at: 'hall', cost: {gold}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8})
  t.raid = {size: RAID, first: 36_000, for: 60}; t.outposts.most = 1; Object.assign(t.folk, {start: 14})
  for (const b of Object.values(t.buildings)) if (b.homes) b.homes += 2
  Object.assign(t.start, {gold: 3000, wood: 6000, food: 900, metal: 100, built: 12})
  for (const o of t.towns) { o.units.push(job(o.name, 'fence', 30), job(o.name, 'custodian', 20)); t.outposts.jobs = {[o.name + '-custodian']: 1, [o.name + '-fence']: 1, ...t.outposts.jobs} }
}
const opts = {gather: true, coast: true, outposts: true, change}, {towns, check, open} = homes(opts)
check(towns)
const BEDS = towns.order.reduce((n, b) => n + (towns.buildings[b]?.homes ?? 0), 0), only = process.argv[2], OUT = /\/\d{4,}$/
const count = (w, n, role) => w.people(n, role).length, posts = (w, n) => [...w.db.outpost.iter()].filter(o => o.town === w.room + '/' + n), hallOf = (w, n) => w.works(n, 'outpost')[0]
const going = (w, n) => [...w.db.hiring.iter()].filter(r => r.town === w.room + '/' + n), free = (w, n) => w.people(n, 'folk').filter(f => !w.db.hiring.key.find(f.key))
const outThere = (w, n, role) => w.people(n, role).some(f => w.db.posted.key.find(f.key)?.work === hallOf(w, n)?.key)
/** How many fight for it, or are on their way to. */
const fighters = (w, n) => count(w, n, 'soldier') + going(w, n).filter(r => r.unit === n + '-fighter' && w.unit(n, w.db.folk.key.find(r.key)?.unit)?.role === 'folk').length
/** Whether it has the price of one more. */
const pays = (w, n) => Object.entries(w.unit(n, n + '-fighter').cost).every(([what, much]) => w.stores(n)[what] >= much)
const look = (w, n) => () => { w.books(); assert.ok(w.people(n).length <= BEDS, 'nobody without a bed') }
let begun
/** A room with its outpost begun, enough for a raid, and every bed taken. */
const waiting = () => begun ??= begin(open('alpha'))
function begin(w) {
  const n = w.sites[0].name
  w.until('an outpost is begun', 600, () => posts(w, n).length > 0, look(w, n))
  w.until('enough for a raid, and nobody more to come', 600, () => count(w, n, 'soldier') >= RAID && w.people(n).length === BEDS && !going(w, n).length, look(w, n))
  assert.ok(!hallOf(w, n).finished, 'long before the outpost stands')
  return {w, n}
}
const again = () => { const {w, n} = waiting(); return {w: open('alpha', {from: w}), n} }
const parts = {
  waits() {
    const {w, n} = again(), most = fighters(w, n), at = w.clock; let fewest = Infinity, could = false
    w.until('the outpost stands', 1200, () => hallOf(w, n).finished, () => { look(w, n)(); if (hallOf(w, n).finished) return; fewest = Math.min(fewest, free(w, n).length); could ||= pays(w, n); assert.ok(fighters(w, n) <= most, 'no more fighters') })
    assert.equal(fewest, 2, 'two without a job, all the while'); assert.deepEqual(['worker', 'militia', 'guard'].map(r => count(w, n, r)), [towns.workers, 4, 2], 'and the town has its own')
    assert.ok(could, 'though it could have paid for one more')
    const stood = Number(w.clock - at) / 1e6
    w.until('its fence and its custodian', 120, () => outThere(w, n, 'fence') && outThere(w, n, 'custodian'), look(w, n)); assert.deepEqual(['fence', 'custodian'].map(r => count(w, n, r)), [2, 2], 'one each, and one each at the hall')
    // And then nobody is kept: with a bed free, whoever is raised next takes up what there is to do.
    w.kill(w.people(n, 'soldier')[0]); w.kill(w.people(n, 'soldier')[0]); const left = fighters(w, n)
    w.until('fighters again', 300, () => fighters(w, n) > left && !free(w, n).length, look(w, n))
    return 'two kept for ' + Math.round(stood) + ' s with ' + most + ' fighters, and out there soon after it stood'
  },
  off() {
    // Until it could pay for one more: it has two without a job all the same.
    const held = again(), {n} = held; held.w.until('what a fighter costs', 600, () => pays(held.w, n), look(held.w, n)); assert.ok(free(held.w, n).length === 2 && !hallOf(held.w, n).finished)
    for (const how of ['called off', 'in ruins']) {
      const w = open('alpha', {from: held.w}), was = fighters(w, n), hall = hallOf(w, n), key = w.room + '/' + n + '/scout'
      if (how === 'in ruins') { w.raise(hall); w.raze(hall) }
      else w.lose(() => {
        for (const o of posts(w, n)) w.db.outpost.key.delete(o.key)
        w.db.townWork.key.delete(hall.key); w.db.townPlan.key.delete(hall.key); for (const s of [...w.db.townBlocks.iter()]) if (s.work === hall.key) w.db.townBlocks.key.delete(s.key)
        // It looks for another place only long after.
        const row = w.db.training.key.find(key); w.db.training.key.update({...row, until: w.clock + 36_000_000_000n})
      })
      w.until(how + ', and one of them is a fighter', 30, () => fighters(w, n) > was && free(w, n).length < 2, () => assert.ok(w.people(n).length <= BEDS))
    }
    return 'called off or in ruins, it keeps nobody'
  },
  hands() {
    const {w, n} = again(), lost = towns.workers - towns.folk.hands + 1; for (const f of w.people(n, 'worker').slice(0, lost)) w.kill(f)
    assert.equal(count(w, n, 'worker'), towns.folk.hands - 1); const was = fighters(w, n)
    w.until('its hands again', 60, () => count(w, n, 'worker') >= towns.folk.hands, () => { look(w, n)(); assert.ok(fighters(w, n) <= was) })
    w.until('all of them, and two free', 600, () => count(w, n, 'worker') === towns.workers && free(w, n).length === 2, () => { look(w, n)(); assert.ok(fighters(w, n) <= was) })
    return lost + ' workers lost and made up for first'
  },
  saved() {
    const before = again(), n = before.n
    // As it was before that: those two fight as well.
    before.w.lose(() => { for (const f of free(before.w, n)) before.w.db.folk.key.update({...f, unit: n + '-fighter'}) })
    const w = open('alpha', {from: before.w}), who = new Set(w.people(n).map(f => f.key + ' ' + f.unit)), same = () => w.people(n).filter(f => who.has(f.key + ' ' + f.unit)).length
    assert.equal(who.size, BEDS); w.run(60, () => { look(w, n)(); assert.equal(same(), BEDS, 'each with the job they had, and nobody more') })
    for (const f of w.people(n, 'soldier').slice(0, 2)) w.kill(f); const left = fighters(w, n); assert.ok(left >= RAID)
    w.until('two more, and kept', 300, () => free(w, n).length === 2, () => { look(w, n)(); assert.equal(fighters(w, n), left) })
    w.until('the outpost has its two', 1500, () => outThere(w, n, 'fence') && outThere(w, n, 'custodian'), () => { look(w, n)(); assert.ok(fighters(w, n) <= left || hallOf(w, n).finished) })
    assert.equal(same(), BEDS - 2, 'and everybody else has theirs still')
    return 'nobody sent away; the next two were kept'
  },
  pilot() {
    const cost = {gold: 60, wood: 30, metal: 10}, rides = homes({...opts, change: p => {
      change(p)
      p.ridables = {kinds: {engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'sword', braced: true}}}
      for (const o of p.towns.towns) o.units.push({creature: o.name + '-pilot', role: 'pilot', at: 'barracks', cost: {gold: 40, metal: 5}, seconds: 8, equipment: 'sword', health: 5, rest: 1, places: 1, rides: {ridable: 'engine', cost, seconds: 30}})
    }})
    rides.check(rides.towns)
    const before = begin(rides.open('alpha')), n = before.n, engines = w => [...w.db.ridable.iter()].filter(r => r.health && r.home.startsWith(w.room + '/' + n + '/'))
    before.w.until('its pilot, with an engine, and somebody free', 300, () => count(before.w, n, 'pilot') === 1 && !!engines(before.w)[0]?.keeper && free(before.w, n).length > 0)
    // The pilot falls, and what they rode is home, or is lost as well: then the town builds another, as it always has.
    const own = engines(before.w)[0]; before.w.kill(before.w.people(n, 'pilot')[0])
    const as = left => { const w = rides.open('alpha', {from: before.w}); w.lose(() => { w.db.ridable.key.delete(own.key); if (left) w.db.ridable.insert({...own, keeper: '', rider: '', parked: true}) }); return w }
    for (const left of [true, false]) {
      const w = as(left), was = fighters(w, n), took = () => going(w, n).some(r => r.unit === n + '-pilot'), kept = () => assert.equal(fighters(w, n), was, 'nobody else to fight')
      w.until('somebody on their way to be the pilot, with the engine ' + (left ? 'there' : 'lost'), left ? 30 : 60, took, () => { kept(); assert.ok(!took() || engines(w).length === 1, 'not before it stands there') })
      assert.ok(!hallOf(w, n).finished, 'before the outpost stands')
      w.until('and on it', 60, () => engines(w)[0].keeper === 'npc:' + w.people(n, 'pilot')[0]?.key, () => { if (!hallOf(w, n).finished) kept() }); assert.equal(engines(w).length, 1)
    }
    return 'one of those kept takes the place as soon as an engine stands there, and nobody else fights'
  },
}
for (const name of only ? [only] : Object.keys(parts)) console.log('PASS towns-held ' + name + ': ' + parts[name]())
