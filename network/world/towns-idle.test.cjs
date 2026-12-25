// What people of a town do who have no job (jobs.ts folk wanders and shelters, townsfolk.ts wander and shelter):
//   rules    What a world pack may say of it, and the way out of danger by itself (manners.ts refuge).
//   wander   They go about, from one building that stands to another: each is seen at several, at none of them before
//            the door or where somebody else is. With no word of it in the pack they wait where they always did.
//   job      A job comes free: one of them has it at once, is off at once, and learns it at a place of their own.
//   outpost  They go round a building at an outpost, too, and a job at home still reaches whoever is out there.
//   begun    A town begins an outpost in the very turn its people look for somewhere to go: they go about the town as ever.
//   danger   A foe stands near: whoever sees it runs to the guard, by a way that is not past it, and stays by him. He is
//            moved, and they go after him; he falls, and they go to somebody else in arms; with nobody left, away from
//            it. It is gone, and they go about as before.
//   gate     Out before the wall, called for a job: in by the gate if that is clear, never by a foe who is in it; the job and
//            the place kept for them stay theirs.
//   deferred Others had all the looking there is that turn: nobody goes on toward the foe on the way they were on.
//   gait     They run, or walk at their fastest in a game without running, and stroll as they always did.
//   raid     The same with foes who come for them by themselves.
//   fists    With fists in the game (rules.ts fists): with a foe right at them and a guard to run to they run, and hit nobody;
//            shut in with it, they hit it, left and right in turn; let out, they run again. Where the pack has nobody run
//            they hit whoever is right at them, and follow nobody.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-idle.test.cjs [rules|wander|job|outpost|begun|danger|gate|deferred|gait|raid|fists]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const homes = require('./fixtures/homes.cjs')
const cell = v => Math.floor(v + 0.5), far = (a, b) => Math.max(Math.abs(cell(a.x) - cell(b.x)), Math.abs(cell(a.z) - cell(b.z))), off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
/** A town with fewer jobs than people: two workers, two of the militia and a guard, and the rest have nothing to do. */
const staged = ({ruled, ...folk}, more = {}) => homes({metal: 400, stations: true, ruled, ...more, change: p => {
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

/** One person of the first town with nothing to do, one foe and one guard, each where the test has them (at), with nobody else about. */
function alone(w, towns) {
  const {db} = w, [n, other] = w.sites.map(s => s.name), {site} = w.sites[0]; settledIn(w, [n, other]); w.run(5, w.books)
  const foe = w.people(other, 'militia')[0].key, guard = w.people(n, 'guard')[0].key, me = idle(w, n)[0].key, at = new Map(), all = buildingsOf(w, towns, n), open = []
  for (let x = site.x + 14; x < site.x + site.size - 14; x++) for (let z = site.z + 14; z < site.z + site.size - 14; z++) if (all.every(o => x < o.minX - 1 || x > o.maxX + 1 || z < o.minZ - 1 || z > o.maxZ + 1)) open.push({x, z})
  const put = (key, p) => { db.npcBody.key.update({...bodyOf(w, key), x: p.x, z: p.z, y: site.base, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(key), x: p.x, z: p.z}) }
  const hold = () => { for (const [key, p] of at) { put(key, p); db.npc.key.update({...db.npc.key.find(key), health: 500}); db.folk.key.update({...rowOf(w, key), nextAt: w.clock + 900_000_000n}) }
    for (const f of w.people(n, 'folk')) if (f.key !== me) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) }
  // Farther off than anybody sees or runs to.
  const farOff = {x: site.x + site.size / 2, z: site.z - 90}, others = w.people(n, 'militia').map(f => f.key); at.set(foe, farOff); at.set(guard, {...farOff, x: farOff.x + 30})
  others.forEach((key, i) => at.set(key, {x: farOff.x - 30 - 3 * i, z: farOff.z}))
  w.lose(hold); let claim
  const claims = () => { const h = called(w, me), s = db.station.key.find(me); return h && s && JSON.stringify([h, s], (_, v) => typeof v === 'bigint' ? '' : v) }
  return {me, foe, guard, at, put, hold, open, farOff, here: () => bodyOf(w, me), near: () => off(bodyOf(w, me), bodyOf(w, foe)),
    /** The town has a job for them, with a place kept. */
    calls() { const key = others.pop(); at.delete(key); w.kill({key}); w.until('they are called for a job', 90, () => !!claims() || undefined, () => { hold(); w.books() }); claim = claims() },
    kept: () => claim && assert.equal(claims(), claim, 'the job and the place stay theirs'),
    /** It is over: whoever was called for a job goes to it. */
    goes() { at.set(foe, farOff); at.set(guard, farOff); if (claim) { w.until('and they go and learn it', 240, () => w.unit(n, rowOf(w, me).unit).role !== 'folk', () => { hold(); w.books() }); claim = undefined } }}
}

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
    const {hallAt} = require(out + '/check/country.js'), w = open('beta'), {db} = w
    w.until('an outpost', 2600, () => [...db.outpost.iter()].some(o => db.townWork.key.find(o.town + '/' + hallAt(o.n))?.finished && idle(w, o.town.split('/')[1]).length), w.books)
    const o = [...db.outpost.iter()].find(o => db.townWork.key.find(o.town + '/' + hallAt(o.n))?.finished && idle(w, o.town.split('/')[1]).length), n = o.town.split('/')[1]
    let who
    w.until('somebody with nothing to do goes there', 1500, () => { who = idle(w, n).find(f => rowOf(w, f.key).job === 'linger' && far({x: Math.min(Math.max(bodyOf(w, f.key).x, o.minX), o.maxX), z: Math.min(Math.max(bodyOf(w, f.key).z, o.minZ), o.maxZ)}, bodyOf(w, f.key)) <= 4); return !!who }, w.books)
    const b = bodyOf(w, who.key); assert.ok(!(b.x > o.minX + 2 && b.x < o.maxX - 2 && b.z > o.minZ + 2 && b.z < o.maxZ - 2), 'outside it')
    // Everybody else is spoken for: a job at home is theirs.
    w.lose(() => { for (const f of idle(w, n)) if (f.key !== who.key) db.npc.key.update({...db.npc.key.find(f.key), health: 0}); const [one] = w.people(n, 'worker'); db.npc.key.update({...db.npc.key.find(one.key), health: 0}) })
    w.until('and hears of a job from there', 120, () => !!called(w, who.key), w.books)
    return 'at an outpost ' + Math.round(off(o, w.sites.find(s => s.name === n).site)) + ' cells off, and back for a job'
  },
  begun() {
    const {open} = staged({wanders: true}, {gather: true, coast: true, outposts: true}), w = open('beta'), {db} = w, known = new Set()
    // Until somebody has nothing to do, their town doesn't look for a place.
    const wait = () => { for (const {name: n} of w.sites) { const key = 'beta/' + n + '/scout', row = db.training.key.find(key), until = w.clock + (idle(w, n).length ? 0n : 3_600_000_000n)
      if (row) db.training.key.update({...row, until}); else db.training.insert({key, roomId: 'beta', town: 'beta/' + n, unit: 'scout:', until}) } }
    // Everybody with nothing to do looks for somewhere to go every turn, so also in the one it is begun.
    let o, before = new Map()
    wait(); w.until('an outpost is begun by a town with people about', 900, () => !!o, () => { w.books()
      for (const p of db.outpost.iter()) if (!known.has(p.key)) { known.add(p.key); const n = p.town.split('/')[1]; if (before.get(n) && idle(w, n).length) o = p }
      if (o) return
      wait()
      before = new Map(); for (const s of w.sites) for (const f of idle(w, s.name)) { db.route.key.delete(f.key); db.folk.key.update({...rowOf(w, f.key), job: '', at: '', leg: 0, tries: 0, nextAt: w.clock}); before.set(s.name, (before.get(s.name) ?? 0) + 1) } })
    const name = o.town.split('/')[1]
    w.until('and it is laid out, with them about', 60, () => !!db.townWork.key.find(o.key) && idle(w, name).some(f => ['stroll', 'linger'].includes(rowOf(w, f.key).job)), w.books)
    return before.get(name) + ' looked for somewhere to go in the turn ' + name + ' began its outpost'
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
  gate() {
    const {towns, open} = staged({wanders: true, shelters: true}), w = open('alpha'), {db} = w, a = alone(w, towns), {site, plan} = w.sites[0], g = plan.gates[0], [dx, dz] = [Math.sign(g.out.x - g.in.x), Math.sign(g.out.z - g.in.z)]
    // Before the gate, so many cells out and to the side: them out there, the guard within.
    const before = (out, side = 0) => ({x: site.x + g.out.x + dx * out + dz * side, z: site.z + g.out.z + dz * out + dx * side}), guard = before(-30)
    const start = (me, foe) => { a.at.set(a.guard, guard); a.at.set(a.foe, foe); w.lose(() => { a.hold(); a.put(a.me, me); db.route.key.delete(a.me); db.folk.key.update({...rowOf(w, a.me), job: '', at: '', leg: 0, blocked: '', nextAt: w.clock}) }) }
    const by = () => { const b = a.here(); return b.x > site.x && b.z > site.z && b.x < site.x + site.size && b.z < site.z + site.size && a.near() >= 20 }, watch = {least: 99}, look = () => { a.hold(); w.books(); watch.least = Math.min(watch.least, a.near()); a.kept() }
    // A foe behind them: in by the gate, as ever.
    a.calls(); start(before(12), before(23)); w.until('they run in by the gate, the guard behind it', 30, by, look); assert.ok(watch.least >= 9, 'from the foe: ' + watch.least)
    // The foe is in the gate: not by it, whatever else they do.
    watch.least = 99; start(before(12), before(1)); const had = a.near()
    w.run(12, () => { look(); return by() })
    assert.ok(watch.least >= 4, 'never by a foe in a gate: ' + watch.least.toFixed(1) + ' of ' + had.toFixed(1)); assert.ok(by() || a.near() >= 13, 'and not on the spot: ' + a.near())
    a.goes(); return 'in by a gate that is clear; with a foe in it never nearer than ' + watch.least.toFixed(1) + ', and the job is still theirs'
  },
  deferred() {
    // How much looking there is in one turn is the test's to say.
    const {towns, open, out} = staged({wanders: true, shelters: true}), file = out + '/src/townsfolk.ts', was = fs.readFileSync(file, 'utf8'), LOOKS = 'const LOOKS = 9000;'
    assert.ok(was.includes(LOOKS)); fs.writeFileSync(file, was.replace(LOOKS, 'const LOOKS = {valueOf: () => (globalThis as any).looks ?? 9000} as unknown as number;'))
    const w = open('alpha'), {db} = w, a = alone(w, towns), notes = []
    for (const hired of [false, true]) {
      a.at.set(a.foe, a.farOff); let ahead
      if (hired) { // from the far end of the town
        a.calls(); const hall = w.sites[0].plan.works[0].front, door = {x: w.sites[0].site.x + hall.x, z: w.sites[0].site.z + hall.z}, [far] = [...a.open].sort((p, q) => off(q, door) - off(p, door))
        w.lose(() => { a.put(a.me, far); db.route.key.delete(a.me); db.folk.key.update({...rowOf(w, a.me), job: '', at: '', leg: 0, nextAt: w.clock}) })
      }
      w.until('they are on their way somewhere', 200, () => { const f = rowOf(w, a.me), legs = JSON.parse(db.route.key.find(a.me)?.legs ?? '[]'), i = (f.leg + 9) * 4; ahead = /^(stroll|linger|shelter|flee)/.test(f.job) === !hired && f.job && legs.length > i + 12 && {x: legs[i], z: legs[i + 1]}
        return !!ahead && off(ahead, a.here()) > 7 && off(ahead, a.here()) < 13.5 }, () => { a.hold(); w.books() })
      // A foe on that way of theirs, a guard they would run to, and no looking left for whoever hasn't had any.
      a.at.set(a.foe, ahead); a.at.set(a.guard, a.open.find(c => off(c, a.here()) > 30 && off(c, a.here()) < 50 && off(c, ahead) > 30)); globalThis.looks = 0; w.lose(a.hold); const had = a.near(); let least = had, hid = false
      const look = () => { a.hold(); w.books(); least = Math.min(least, a.near()); hid ||= rowOf(w, a.me).job === 'shelter'; a.kept() }
      w.run(4, look); assert.ok(least >= had - 1.5, 'no further on the way they were on: ' + least.toFixed(1) + ' of ' + had.toFixed(1)); assert.ok(a.near() > had + 2, 'but off it: ' + a.near().toFixed(1)); assert.ok(hid)
      const now = a.near(); delete globalThis.looks
      // The foe comes after them, and somebody looks after them on the other side.
      const spots = a.open.filter(c => off(c, a.here()) > 9 && off(c, a.here()) < 12).flatMap(q => a.open.filter(c => off(c, a.here()) > 12 && off(c, a.here()) < 40 && off(c, q) > off(c, a.here()) + 3).slice(0, 1).map(c => [q, c]))
      assert.ok(spots.length); const [threat, guard] = spots[spots.length >> 1]; a.at.set(a.foe, threat); a.at.set(a.guard, guard)
      let bound = false; w.until('and to the guard once there is, until they are by him or clear of it', 40, () => { const f = rowOf(w, a.me); bound ||= f.job === 'shelter' && f.at.includes(a.guard); return bound && (off(a.here(), bodyOf(w, a.guard)) <= 6 || a.near() >= 20) }, look); notes.push((hired ? 'called for a job' : 'on a stroll') + ' from ' + had.toFixed(1) + ' to ' + now.toFixed(1))
      a.at.set(a.guard, a.farOff); a.at.set(a.foe, a.farOff); a.goes()
      if (!hired) w.run(12, () => { a.hold(); w.books() })
    }
    return 'with no looking left, off the foe on their way: ' + notes.join(', ')
  },
  gait() {
    const paces = ruled => {
      const {towns, open} = staged({wanders: true, shelters: true, ruled}), w = open('alpha'), {db} = w, a = alone(w, towns), best = {stroll: 0, shelter: 0}; let from
      /** How fast they go, from the first step of a way to the last: nobody near has them go a second's worth at a time. */
      const measure = job => () => { a.hold(); w.books(); const b = a.here(); if (rowOf(w, a.me).job !== job) { from = undefined; return }
        if (!from) { from = {x: b.x, z: b.z, far: 0}; return }
        const step = off(b, from); if (step < 0.01) return
        if (from.at) { from.far += step; if (w.clock - from.at >= 3_000_000n) best[job] = Math.max(best[job], from.far * 1e6 / Number(w.clock - from.at)) } else from.at = w.clock
        from.x = b.x; from.z = b.z }
      a.at.set(a.foe, a.farOff); w.run(40, measure('stroll')); from = undefined
      const foe = a.open.filter(c => off(c, a.here()) > 9 && off(c, a.here()) < 12), spots = foe.flatMap(q => a.open.filter(c => off(c, a.here()) > 24 && off(c, a.here()) < 34 && off(c, q) > off(c, a.here()) + 7).slice(0, 1).map(c => [q, c]))
      assert.ok(spots.length); const [threat, guard] = spots[spots.length >> 1]; a.at.set(a.foe, threat); a.at.set(a.guard, guard)
      w.until('they reach the guard', 40, () => off(a.here(), guard) <= 6, measure('shelter')); return {...best, ran: !!db.sprint.key.find('npc:' + a.me) || [...db.sprint.iter()].some(r => r.key.includes(a.me))}
    }
    const without = paces(), sprints = paces(s => s + '\nexport const sprint = {recoveryMicros: 350_000n, turnRate: 1800};\n'), set = paces(s => s + '\nexport const sprint = {speed: 6, recoveryMicros: 350_000n};\n')
    for (const p of [without, sprints, set]) assert.ok(p.stroll > 2.5 && p.stroll <= 3.3, 'they stroll as they always did, at 0.8 of 4: ' + p.stroll)
    assert.ok(without.shelter > without.stroll + 0.5 && without.shelter <= 4.05 && !without.ran, 'with no running in the game, at a full walk: ' + JSON.stringify(without))
    assert.ok(sprints.shelter > 5 && sprints.ran && set.shelter > 5 && set.shelter <= 6.05 && set.ran, 'or else they run: ' + JSON.stringify([sprints, set]))
    return [without, sprints, set].map(p => p.stroll.toFixed(1) + ' to ' + p.shelter.toFixed(1)).join(', ') + ' cells a second'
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
  fists() {
    const FISTS = s => s + "\nexport const fists = {equipment: 'fists', swing: {windupMicros: 150_000n, activeMicros: 100_000n, recoveryMicros: 250_000n}};\n"
    const met = (ruled, folk) => { const {towns, open} = staged({wanders: true, ...folk, ruled}), w = open('alpha'), a = alone(w, towns), {db} = w, sides = [], notes = {hits: 0, sides}
      const attack = () => db.attack.key.find('npc:' + a.me)
      /** What they do, looked at each tick, with everybody else held where they are. */
      const look = () => { if (db.npc.key.find(a.foe).health < 500) notes.hits++; const at = attack(); if (at?.phase === 'strike' && at.seq !== notes.seq) { notes.seq = at.seq; assert.equal(at.weapon, 'fists'); sides.push(at.side) }
        assert.notEqual(rowOf(w, a.me).job, 'foe', 'they go after nobody'); a.hold(); w.books() }
      // On open ground, with more of it round them.
      const mine = a.open.filter(c => [-2, 0, 2].every(x => [-2, 0, 2].every(z => a.open.some(o => o.x === c.x + x && o.z === c.z + z)))).sort((p, q) => off(p, a.here()) - off(q, a.here()))[0]
      const stand = () => w.lose(() => { a.put(a.me, mine); db.attack.key.delete('npc:' + a.me); db.route.key.delete(a.me); db.folk.key.update({...rowOf(w, a.me), job: '', at: '', leg: 0, nextAt: w.clock}) })
      /** Walls round the two of them, in the ground as the room's people know it; gone again by what it returns. */
      const shutIn = () => { const pen = [], ground = p => w.survey.landChunk('alpha', w.seed, Math.floor(p.x / w.survey.size), Math.floor(p.z / w.survey.size)).solid
        for (let x = -1; x <= 2; x++) for (let z = -1; z <= 1; z++) if (z || x < 0 || x > 1) pen.push({x: mine.x + x, z: mine.z + z})
        for (const p of pen) ground(p).add(p.x + ',' + p.z)
        return () => { for (const p of pen) ground(p).delete(p.x + ',' + p.z) } }
      return {...a, w, mine, notes, look, stand, shutIn, attack} }
    const one = met(FISTS, {shelters: true}), {w, notes, look, mine} = one
    const guard = one.open.filter(c => off(c, mine) > 14 && off(c, mine) < 24).sort((p, q) => q.x - p.x)[0]
    one.stand(); one.at.set(one.foe, {x: mine.x + 1, z: mine.z}); one.at.set(one.guard, guard)
    w.until('they run to the guard', 40, () => off(one.here(), guard) <= 6, () => { look(); assert.equal(one.attack(), undefined, 'and hit nobody on the way') })
    // Shut in with it, with the guard as far as ever.
    one.stand(); const letOut = one.shutIn()
    w.until('with no way out they hit it', 20, () => notes.hits >= 4, look)
    assert.ok(notes.sides.length >= 3 && notes.sides.every((s, i) => s === ['rl', 'lr'][i % 2]), 'left and right in turn: ' + notes.sides)
    letOut(); const had = notes.sides.length
    w.until('let out, they run again', 40, () => off(one.here(), guard) <= 6, look); assert.ok(notes.sides.length <= had + 1, 'and leave it at that')
    // Nobody runs in this pack.
    const two = met(FISTS); two.stand(); two.at.set(two.foe, {x: two.mine.x + 1, z: two.mine.z})
    two.w.until('they hit whoever is right at them', 20, () => two.notes.hits >= 2, two.look)
    return 'to the guard first, ' + notes.sides.length + ' punches with no way out, none on the way'
  },
}
for (const [name, run] of Object.entries(parts)) if (!process.argv[2] || process.argv[2] === name) console.log('PASS towns-idle ' + name + ': ' + run())
