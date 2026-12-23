// What people of a town do who have no job (jobs.ts folk wanders and shelters, townsfolk.ts wander and shelter):
//   rules    What a world pack may say of it, and the way out of danger by itself (manners.ts refuge).
//   wander   They go about, from one building that stands to another: each is seen at several, at none of them before
//            the door or where somebody else is. With no word of it in the pack they wait where they always did.
//   job      A job comes free: one of them has it at once, is off at once, and learns it at a place of their own.
//   outpost  They go round a building at an outpost, too, and a job at home still reaches whoever is out there.
//   danger   A foe stands near: whoever sees it runs to the guard, by a way that is not past it, and stays by him. He is
//            moved, and they go after him; he falls, and they go to somebody else in arms; with nobody left, away from
//            it. It is gone, and they go about as before.
//   raid     The same with foes who come for them by themselves.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-idle.test.cjs [rules|wander|job|outpost|danger|raid]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const cell = v => Math.floor(v + 0.5), far = (a, b) => Math.max(Math.abs(cell(a.x) - cell(b.x)), Math.abs(cell(a.z) - cell(b.z))), off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
/** A town with fewer jobs than people: two workers, two of the militia and a guard, and the rest have nothing to do. */
const staged = (folk, more = {}) => homes({metal: 400, stations: true, ...more, change: p => {
  p.towns.raid = {size: 2, first: 36_000, for: 60}; p.towns.workers = 2
  Object.assign(p.towns.folk, {start: 9, hands: 2, ...folk}); Object.assign(p.towns.start, {gold: 3000, wood: 3000, food: 600, built: 14})
  for (const t of p.towns.towns) { for (const u of t.units) if (u.role === 'soldier') u.cost = {gold: 10, metal: 9000} // more than it ever has
    else if (u.at === 'barracks') { u.at = 'hall'; u.places = u.role === 'guard' ? 1 : 2 } }
  p.towns.buildings.hall.jobs = {}
  more.change?.(p)
}})
const bodyOf = (w, key) => w.db.npcBody.key.find(key), rowOf = (w, key) => w.db.folk.key.find(key)
const called = (w, key) => w.db.hiring.key.find(key), idle = (w, n) => w.people(n, 'folk').filter(f => !called(w, f.key))
/** The buildings of a town that stand, as the ground each is on. */
function buildingsOf(w, towns, name) {
  const {site, plan} = w.sites.find(s => s.name === name)
  return w.works(name).filter(k => k.finished && k.index < 1000 && k.name !== 'road' && k.name !== 'ring').map(k => {
    const {tx, tz, turns, structure, front} = plan.works[k.index], s = towns.structures[structure], size = towns.tilesets[s.tileset].tileSize, odd = turns & 1
    const x = site.x + tx * size, z = site.z + tz * size
    return {key: k.key, minX: x, minZ: z, maxX: x + (odd ? s.depth : s.width) * size - 1, maxZ: z + (odd ? s.width : s.depth) * size - 1, door: {x: site.x + front.x, z: site.z + front.z}}
  })
}
const cornersOf = b => [b.minX, b.maxX].flatMap(x => [b.minZ, b.maxZ].map(z => ({x, z})))
const settledIn = (w, names) => w.until('everybody a town has work for has it', 900, () => names.every(n => w.people(n, 'worker').length >= 2 && w.people(n, 'militia').length >= 2 && w.people(n, 'guard').length >= 1 && idle(w, n).length >= 3), w.books)

const parts = {
  rules() {
    const {towns, check, out} = staged({wanders: true, shelters: true}); check(towns)
    for (const no of [1, 'yes', null]) {
      assert.throws(() => check({...towns, folk: {...towns.folk, wanders: no}}), /folk wanders must be/)
      assert.throws(() => check({...towns, folk: {...towns.folk, shelters: no}}), /folk shelters must be/)
    }
    const {refuge, dread, offFrom} = require(out + '/check/manners.js')
    // Open ground with a wall across it that has one way through, by the threat.
    const wall = (x, z) => z === 6 && Math.abs(x) <= 12 && x !== 0, ground = {columns: () => undefined, solid: (x, z) => Math.abs(x) > 40 || Math.abs(z) > 40 || wall(x, z)}
    const from = {x: 0, z: 0, y: 0}, foe = {x: 0, z: 6}, path = refuge(ground, from, [foe], 14)
    assert.ok(path?.length, 'there is a way'); const end = path.at(-1)
    assert.ok(offFrom([foe], end) >= 14 && path.every(l => offFrom([foe], l) >= 4), 'off it, and never by it')
    assert.equal(dread([foe], from)(0, 5), Infinity); assert.equal(dread([foe], from)(0, -20), 0)
    assert.deepEqual(refuge(ground, {x: 0, z: -20, y: 0}, [foe], 14), [], 'far enough as it is')
    // Shut in, they go to the far end of what there is.
    const pen = {columns: () => undefined, solid: (x, z) => x < 0 || x > 9 || z < 0 || z > 2}
    const last = refuge(pen, {x: 5, z: 1, y: 0}, [{x: 0, z: 1}], 14).at(-1)
    assert.ok(last.x >= 8, 'as far as it goes: ' + JSON.stringify(last))
    // One right by is no reason to stand still.
    assert.ok(refuge(ground, from, [{x: 1, z: 0}], 10)?.length)
    return 'off a threat by a way that is not past it'
  },
  wander() {
    const {towns, open} = staged({wanders: true}), w = open('alpha'), n = w.sites[0].name
    settledIn(w, [n])
    const all = buildingsOf(w, towns, n), who = idle(w, n).map(f => f.key), seen = new Map(who.map(k => [k, new Set()])), walked = new Map(who.map(k => [k, 0])), last = new Map()
    let lingers = 0
    const look = () => { w.books()
      const still = []
      for (const key of who) {
        const f = rowOf(w, key), b = bodyOf(w, key); if (!f || !b) continue
        if (last.has(key)) walked.set(key, walked.get(key) + off(last.get(key), b)); last.set(key, {x: b.x, z: b.z})
        if (f.job !== 'linger') continue
        lingers++; still.push(b)
        assert.ok(all.every(o => far(o.door, b) > 2), key + ' is not before a door: ' + JSON.stringify([f, b, all.map(o => o.door)], (_, v) => typeof v === 'bigint' ? Number(v) : v))
        assert.ok(all.every(o => !(b.x > o.minX + 0.6 && b.x < o.maxX - 0.6 && b.z > o.minZ + 0.6 && b.z < o.maxZ - 0.6)), key + ' is outside')
        for (const o of all) if (cornersOf(o).some(c => far(c, b) <= 4)) seen.get(key).add(o.key)
      }
      for (const [i, a] of still.entries()) for (const b of still.slice(i + 1)) assert.ok(cell(a.x) !== cell(b.x) || cell(a.z) !== cell(b.z), 'nobody where somebody is')
    }
    w.run(240, look)
    const many = [...seen.values()].map(s => s.size)
    assert.ok(many.every(m => m >= 3), 'each of them is at several buildings: ' + many); assert.ok([...walked.values()].every(d => d > 60), 'on foot: ' + [...walked.values()].map(Math.round))
    // A game that says nothing of it has them wait.
    const quiet = staged({}).open('alpha'), m = quiet.sites[0].name; settledIn(quiet, [m])
    quiet.run(60, () => { for (const f of idle(quiet, m)) assert.ok(!/stroll|linger/.test(f.job + f.at)) })
    return who.length + ' without a job at ' + many + ' of ' + all.length + ' buildings in 240 s, ' + [...walked.values()].map(Math.round) + ' cells'
  },
  job() {
    const {open} = staged({wanders: true}), w = open('alpha'), n = w.sites[0].name, took = []
    settledIn(w, [n]); w.run(40, w.books)
    for (const role of ['militia', 'worker', 'guard']) {
      w.run(20, w.books)
      const out = idle(w, n).filter(f => /stroll|linger/.test(rowOf(w, f.key).job + rowOf(w, f.key).at)).map(f => f.key); assert.ok(out.length >= 1, 'they are out')
      const before = new Set(w.people(n, role).map(f => f.key)), [gone] = before; w.kill({key: gone})
      let hired, from = w.clock, left
      w.until('somebody has the job', 60, () => { hired ??= [...w.db.hiring.iter()].find(h => w.unit(n, h.unit)?.role === role && h.town.endsWith('/' + n))?.key
        if (hired && left === undefined && !/stroll|linger/.test(rowOf(w, hired).job + rowOf(w, hired).at)) left = w.clock
        return left !== undefined }, w.books)
      const place = w.db.station.key.find(hired); assert.ok(place && w.unit(n, place.unit).role === role, 'with a place kept for them')
      w.until('and learns it', 240, () => w.unit(n, rowOf(w, hired).unit).role === role, () => { w.books(); assert.ok(!/stroll|linger/.test(rowOf(w, hired).job + rowOf(w, hired).at), 'they go for nothing else'); const h = called(w, hired), s = w.db.station.key.find(hired)
        if (h?.until && s?.kind) { const spot = JSON.parse(w.db.townPlan.key.find(s.work).spots).filter(p => p.name === 'station:' + s.kind)[s.n], b = bodyOf(w, hired); assert.ok(far(spot, b) <= 1, 'inside, at their place') } })
      assert.ok(Number(left - from) <= 12e6, role + ' is taken up at once: ' + Number(left - from) / 1e6 + ' s'); took.push(role + ' ' + Number(left - from) / 1e6 + ' s')
    }
    return 'off to a job after ' + took.join(', ')
  },
  outpost() {
    const {open, out} = homes({gather: true, coast: true, outposts: true, change: p => { p.towns.raid = {size: 2, first: 36000, for: 200}; p.towns.folk.wanders = true; p.towns.folk.hands = 2; p.towns.workers = 4; for (const t of p.towns.towns) for (const u of t.units) if (u.places) u.places = 1 }})
    const {hallAt, roadAt} = require(out + '/check/country.js'), w = open('beta'), {db} = w
    w.until('an outpost', 2600, () => [...db.outpost.iter()].some(o => db.townWork.key.find(o.town + '/' + roadAt(o.n))?.finished && db.townWork.key.find(o.town + '/' + hallAt(o.n))?.finished && idle(w, o.town.split('/')[1]).length), w.books)
    const o = [...db.outpost.iter()].find(o => db.townWork.key.find(o.town + '/' + roadAt(o.n))?.finished && idle(w, o.town.split('/')[1]).length), n = o.town.split('/')[1]
    let who
    w.until('somebody with nothing to do goes there', 1500, () => { who = idle(w, n).find(f => rowOf(w, f.key).job === 'linger' && far({x: Math.min(Math.max(bodyOf(w, f.key).x, o.minX), o.maxX), z: Math.min(Math.max(bodyOf(w, f.key).z, o.minZ), o.maxZ)}, bodyOf(w, f.key)) <= 4); return !!who }, w.books)
    const b = bodyOf(w, who.key); assert.ok(!(b.x > o.minX + 2 && b.x < o.maxX - 2 && b.z > o.minZ + 2 && b.z < o.maxZ - 2), 'outside it')
    // Everybody else is spoken for: a job at home is theirs.
    w.lose(() => { for (const f of idle(w, n)) if (f.key !== who.key) db.npc.key.update({...db.npc.key.find(f.key), health: 0}); const [one] = w.people(n, 'worker'); db.npc.key.update({...db.npc.key.find(one.key), health: 0}) })
    w.until('and hears of a job from there', 120, () => !!called(w, who.key), w.books)
    return 'at an outpost ' + Math.round(off(o, w.sites.find(s => s.name === n).site)) + ' cells off, and back for a job'
  },
  danger() {
    const {towns, open} = staged({wanders: true, shelters: true}), w = open('alpha'), {db} = w, [n, other] = w.sites.map(s => s.name), {site} = w.sites[0]
    settledIn(w, [n, other]); w.run(15, w.books)
    const foe = w.people(other, 'militia')[0].key, armed = [...w.people(n, 'guard'), ...w.people(n, 'militia')].map(f => f.key), [guard, second] = armed, me = idle(w, n)[0].key
    // Everybody in arms stands where the test has them, and so does the foe; whoever else has nothing to do is out of the way.
    const at = new Map(), put = (key, p) => { db.npcBody.key.update({...bodyOf(w, key), x: p.x, z: p.z, y: site.base, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(key), x: p.x, z: p.z}) }
    const hold = () => { for (const [key, p] of at) if (db.npc.key.find(key)?.health) { put(key, p); db.npc.key.update({...db.npc.key.find(key), health: 500}); db.folk.key.update({...rowOf(w, key), nextAt: w.clock + 900_000_000n}) }
      for (const f of [...w.people(n, 'militia'), ...w.people(n, 'guard')]) if (!armed.includes(f.key)) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) }
    w.lose(() => { for (const f of idle(w, n)) if (f.key !== me) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) })
    // On open ground in the town: them, a foe a little way off, and the guard on the other side.
    const all = buildingsOf(w, towns, n), road = []
    for (let x = site.x + 14; x < site.x + site.size - 14; x++) for (let z = site.z + 14; z < site.z + site.size - 14; z++) if (all.every(o => x < o.minX - 1 || x > o.maxX + 1 || z < o.minZ - 1 || z > o.maxZ + 1)) road.push({x, z})
    const pick = (what, ok) => { const c = road.filter(ok); assert.ok(c.length, 'room for ' + what); return c[c.length >> 1] }
    const notes = [], here = () => bodyOf(w, me), stands = key => bodyOf(w, key), job = () => rowOf(w, me).job, near = () => off(here(), stands(foe)), between = (d, a, b) => d > a && d < b
    const mine = pick('them', c => off(c, {x: site.x + site.size / 2, z: site.z + site.size / 2}) < 16), threat = pick('a foe', c => between(off(c, mine), 10, 12)), his = pick('the guard', c => between(off(c, mine), 16, 28) && off(c, threat) > off(c, mine) + 6)
    for (const key of armed.slice(1)) at.set(key, pick('the rest', c => off(c, threat) > 32 && off(c, mine) > 32 && off(c, his) > 32 && ![...at.values()].some(o => off(o, c) < 3)))
    at.set(foe, threat); at.set(guard, his); w.lose(() => { hold(); put(me, mine); db.folk.key.update({...rowOf(w, me), job: '', at: '', nextAt: w.clock}) })
    /** The foe comes nearer, from where it is, on the side of them that is away from whoever looks after them. */
    const comes = key => at.set(foe, pick('it to come nearer', c => between(off(c, here()), 9, 12) && off(c, stands(key)) > off(here(), stands(key)) + 4))
    const reaches = (what, key, long) => { let least = near(); const from = near(), t = w.clock
      w.until(what, long, () => job() === 'shelter' && off(here(), stands(key)) <= 6 && near() >= 5, () => { hold(); w.books(); least = Math.min(least, near()) })
      assert.ok(least >= Math.min(from, 5) - 1.5, what + ', never past it: ' + least + ' of ' + from); notes.push(Number(w.clock - t) / 1e6 + ' s')
      comes(key); w.run(8, () => { hold(); w.books(); assert.ok(off(here(), stands(key)) <= 7 && off(here(), stands(key)) >= 0.7 && near() >= 5, 'and stays by him') }) }
    reaches('they run to the guard', guard, 25)
    const next = what => pick(what, c => between(off(c, here()), 14, 26) && off(c, stands(foe)) > off(c, here()) + 4)
    at.set(guard, next('him to go to')); reaches('they go after him', guard, 40)
    // He falls, with somebody else in arms not far.
    at.set(second, next('one more')); w.kill({key: guard}); reaches('and to somebody else in arms', second, 40)
    // Nobody is left: away from it, wherever that is, and not on the spot.
    w.lose(() => { for (const key of armed) if (db.npc.key.find(key)?.health) db.npc.key.update({...db.npc.key.find(key), health: 0}) })
    at.set(foe, pick('it', c => between(off(c, here()), 8, 10))); hold(); const was = {...here()}, had = near()
    w.until('with nobody left they get away from it', 20, () => near() >= 13, () => { hold(); w.books() }); assert.ok(off(was, here()) > 3)
    // It is gone: they go on with what they were at.
    at.delete(foe); const home = w.sites[1].site; w.lose(() => { db.npcBody.key.update({...bodyOf(w, foe), x: home.x + 60, z: home.z + 60, y: home.base}); db.npc.key.update({...db.npc.key.find(foe), x: home.x + 60, z: home.z + 60}) })
    w.until('and go on as before', 30, () => job() !== 'shelter' && (!!called(w, me) || /stroll|linger/.test(job() + rowOf(w, me).at)), () => { hold(); w.books() })
    return 'by the guard after ' + notes.join(', ') + '; alone, from ' + had.toFixed(1) + ' to 13 cells off it'
  },
  raid() {
    const run = shelters => {
      const {open} = staged({wanders: true, ...shelters && {shelters: true}}), w = open('alpha'), {db} = w, [n, other] = w.sites.map(s => s.name), {site, plan} = w.sites[0]
      settledIn(w, [n, other]); w.run(5, w.books)
      const door = plan.works[0].front, gate = {x: site.x + door.x, z: site.z + door.z}, foes = w.people(other, 'militia').map(f => f.key), who = idle(w, n).map(f => f.key), ran = new Set(), by = new Set()
      w.lose(() => { foes.forEach((key, i) => { const p = {x: gate.x + i, z: gate.z}; db.npcBody.key.update({...bodyOf(w, key), ...p, y: site.base, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(key), ...p, health: 12}); db.folk.key.update({...rowOf(w, key), unit: other + '-fighter', raid: true, job: '', at: '', nextAt: w.clock}) })
        db.town.key.update({...w.town(other), raidUntil: w.clock + 36_000_000_000n}) })
      w.run(60, () => { w.books(); const armed = [...w.people(n, 'guard'), ...w.people(n, 'militia')]
        for (const key of who) if (rowOf(w, key)?.job === 'shelter') { ran.add(key); if (armed.some(f => bodyOf(w, f.key) && off(bodyOf(w, f.key), bodyOf(w, key)) <= 7)) by.add(key) } })
      const alive = who.filter(key => db.npc.key.find(key)?.health).length
      w.until('it is over, and nobody hides any more', 240, () => { for (const key of foes) if (db.npc.key.find(key)?.health) w.kill({key}); return who.every(key => rowOf(w, key)?.job !== 'shelter') }, w.books)
      return {who: who.length, ran: ran.size, by: by.size, alive}
    }
    const with_ = run(true), without = run(false)
    assert.equal(without.ran, 0, 'only where the pack says so'); assert.ok(with_.ran >= 1 && with_.by >= 1, 'whoever sees them runs to somebody in arms: ' + JSON.stringify(with_)); assert.ok(with_.alive >= without.alive)
    return JSON.stringify(with_) + ', without a word ' + JSON.stringify(without)
  },
}
for (const [name, run] of Object.entries(parts)) if (!process.argv[2] || process.argv[2] === name) console.log('PASS towns-idle ' + name + ': ' + run())
