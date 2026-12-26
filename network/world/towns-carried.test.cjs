// Gear made for another building's shelf is carried there (townsfolk.ts sendOn, holdings.ts bound: and load:).
//   steps  A piece lies on the shelf of the building it was made in or waits there, goes into the hands of a worker who is in there,
//          and out of them onto the shelf it is for by that worker inside that building. No other way, and every tick is looked at.
//   count  There are as many pieces as were made, at every tick, whoever has them and whatever happens to them.
//   works  And the town fills its places in what it makes.
//   dies   What a dead carrier had lies where they fell, and the town makes another.
//   away   Sent off to something else they keep it, nobody fetches a second one, and it still gets there.
//   falls  The building it is for in ruins: it goes to the next that can use it, or home. The one it waits in in ruins: it stays, whole.
//   ruins  Nobody takes anything out of ruins or puts it down there, also when they are in there already and could reach. Mended, it goes on.
//   spare  What is over on one shelf is carried to a building with none and a place free, too. A shop can't sell what is on its way.
//   builds While there is something to build most of them do, though a piece nobody waits for lies in every other building. Those go once all is built.
//   first  Of what waits for one building, the piece somebody there waits for is taken before older ones nobody does.
//   set    One piece of a set that nobody could take up a job with yet is not waited for: it goes when the rest of what it takes is made.
//   saved  A new version keeps every shelf, what waits and what is in somebody's hands.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-carried.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const HAND = 'kit0.mainHand', T = 'ember', KEY = 'alpha/' + T, GEAR = ['staff', 'clothes', 'sword']
const change = pack => {
  const t = pack.towns
  t.raid = {size: 3, first: 36_000, for: 500}
  t.order = ['hall', 'farm', 'barracks', 'house', 'barracks', 'farm', 'house']
  t.buildings.house.homes = 16
  Object.assign(t.start, {gold: 6000, wood: 4000, food: 3000, metal: 3000, cloth: 3000, built: 7}); t.folk.start = 14
  const piece = (name, item, from) => ({name, from, items: {[item]: 1}, seconds: 12, station: ['desk']})
  t.buildings.hall.recipes = [piece('club', 'staff', {wood: 10}), piece('sword', 'sword', {metal: 10}), piece('shirt', 'clothes', {cloth: 5})]
  for (const town of t.towns) {
    const unit = role => town.units.find(u => u.role === role)
    Object.assign(unit('militia'), {kit: [{[HAND]: 'staff', chest: 'clothes'}], places: 2})
    Object.assign(unit('guard'), {kit: [{[HAND]: 'sword', chest: 'clothes'}], places: 1})
    Object.assign(unit('soldier'), {kit: [{[HAND]: 'sword', chest: 'clothes'}], places: 2})
  }
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  clothes: {slots:['chest']},\n  staff: {hand:'two', equipment:'staff'},")
const {towns: def, check, open} = homes({gather: true, coast: true, stations: true, change, ruled}); check(def)
let w = open('alpha'), {db, host} = w
const unitOf = f => f.unit.split('-').at(-1), of = kind => w.people(T).filter(f => unitOf(f) === kind && !db.hiring.key.find(f.key)).length
const lying = new Set([...db.item.iter()].map(i => i.id)) // of the land's own
const gear = () => [...db.item.iter()].filter(i => GEAR.includes(i.def) && !lying.has(i.id) && !db.issued.id.find(i.id)), piece = id => db.item.id.find(id)
const first = name => w.works(T, name)[0], hall = () => first('hall').key
const holder = i => i.owner.slice('load:'.length), body = key => db.npcBody.key.find(key)
const doll = key => w.people(T).find(f => f.key === key)
/** Whether somebody is in a building: on its own ground. */
const at = (b, x = 0, z = 0) => w.sites.find(s => s.name === T).worksAt(Math.round(b.x) + x, Math.round(b.z) + z)
const inside = (key, work, x = 0, z = 0) => { const b = body(key), k = db.townWork.key.find(work); return !!b && (work ? !!k && at(b, x, z).includes(k.index) : at(b).length > 0) }
/** Or a step or two from it. */
const near = (key, work) => [-2, 0, 2].some(x => [-2, 0, 2].some(z => inside(key, work, x, z)))
/** Up again at once. Who is about in there would have its walls round them, which no builder does to anybody: they are where they came in from. */
const mend = work => {
  for (const f of w.people(T)) if (inside(f.key, work) && outside.has(f.key)) w.lose(() => {
    const to = outside.get(f.key), {x, z} = to; db.npcBody.key.update({...body(f.key), ...to, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(f.key), x, z})
    db.route.key.delete(f.key); db.folk.key.update({...doll(f.key), job: '', at: '', leg: 0, tries: 0, nextAt: 0n, shun: ''}) })
  w.raise(db.townWork.key.find(work))
}
/** Another piece on a shelf, or in one building for another's, that this test gives them. */
let made = 0, was = new Map(), done = [], trips = 0, home = 0
const give = (item, to, at = to) => { made++; const id = w.holdings.made(host, 'alpha', KEY, item, to, at); was.set(id, {...piece(id)}); return id }
const own = i => /^(stock|bound|load|aside):/.test(i.owner) && i.owner.includes(KEY)
w.finished = (c, o) => { for (const [item, n] of Object.entries(o.items ?? {})) { made += n; done.push({work: c.work, item}) } }
/** Where each of them last stood under the open sky. */
const outside = new Map()
const look = () => {
  w.books()
  for (const f of w.people(T)) { const b = body(f.key); if (b && !inside(f.key) && b.vy === 0) outside.set(f.key, {x: b.x, y: b.y, z: b.z}) }
  const is = new Map(gear().map(i => [i.id, {...i}]))
  assert.equal(is.size, made, 'as many pieces as were made')
  for (const [id, i] of is) {
    const o = was.get(id), [from, to] = [o, i].map(x => x && x.owner.split(':')[0]), at = i.owner.slice(to.length + 1)
    if (o && o.owner === i.owner && o.slot === i.slot || !(own(i) || o && own(o))) continue
    const why = `a ${i.def}, ${o ? o.owner + ' ' + o.slot : 'new'} > ${i.owner} ${i.slot}`
    const up = key => { const k = db.townWork.key.find(key); return !!k && k.finished && k.missing * 2 < k.total }
    // Where it lay a tick ago, and so where whoever has it now was to have been.
    const lay = !o ? done.find(d => d.item === i.def && d.work.startsWith(KEY + '/'))?.work : from === 'stock' ? o.slot : from === 'bound' ? o.owner.slice('bound:'.length) : undefined
    if (!o) assert.ok(lay, why + ', which nobody made')
    if (to === 'stock') {
      if (from === 'load') { assert.ok(i.slot === o.slot && up(i.slot) && inside(o.owner.slice('load:'.length), i.slot), why + ', and nobody brought it'); trips++ }
      else { assert.equal(i.slot, from === 'aside' ? o.slot : lay, why); if (!o) home++ }
    } else if (to === 'bound') { assert.equal(at, lay, why); assert.notEqual(i.slot, at, why) }
    else if (to === 'load') assert.ok(from === 'load' || up(lay) && up(i.slot) && inside(at, lay) && db.folk.key.find(at).unit === T + '-worker', why + ', by who was not there')
    else if (to === 'aside') assert.ok(from === 'stock' && i.slot === o.slot && db.hiring.key.find(at)?.work === o.slot, why + ', for a job elsewhere')
  }
  done = []; was = is
}
const until = (what, seconds, yes) => w.until(what, seconds, yes, look)
const lands = (id, seconds = 240) => until('it gets there', seconds, () => piece(id).owner === 'stock:' + KEY || /^(aside|npc):/.test(piece(id).owner))
const taken = id => { until('somebody fetches it', 240, () => piece(id).owner.startsWith('load:')); return doll(holder(piece(id))) }

// ---- spare, steps, count and works ----
w.run(1, look)
const farm = first('farm').key, over = ['sword', 'clothes', 'staff', 'clothes'].map(item => give(item, farm))
until('what is over in a farm is carried to where somebody waits for it', 240, () => over.every(id => ![piece(id).slot, piece(id).owner].some(at => at.includes(farm)) && !piece(id).owner.startsWith('load:')))
assert.ok(trips >= 1, 'by hand')
until('its people, in what it makes', 900, () => of('militia') >= 4 && of('guard') >= 1 && of('fighter') >= 2)
assert.ok(trips >= 10 && home >= 10, 'most by hand to another building, and those for the hall just onto its shelf')
const took = Math.round(Number(w.clock) / 1e6), far = trips
console.log(`steps: people in what the town made after ${took} s, ${trips} pieces carried, ${home} put by where they were made`)
const [yard, other] = w.works(T, 'barracks').map(k => k.key), {surplus} = w.api.inside.people

// ---- dies ----
const spare = surplus(host, KEY, 'staff', hall())
let id = give('staff', yard, hall())
assert.equal(surplus(host, KEY, 'staff', hall()), spare, 'nobody can buy what is on its way')
let who = taken(id), spot = {...body(who.key)}
w.kill(who); w.run(1, look)
assert.ok(!doll(who.key) && piece(id).owner === '' && Math.hypot(piece(id).x - spot.x, piece(id).z - spot.z) < 3, 'it lies where they fell')

// ---- away ----
id = give('staff', yard, hall()); who = taken(id)
db.folk.key.update({...db.folk.key.find(who.key), job: '', at: '', nextAt: w.clock + 20_000_000n})
w.run(15, () => { look(); assert.equal(piece(id).owner, 'load:' + who.key, 'they keep it, and it is theirs to bring') })
lands(id)

// ---- falls ----
id = give('sword', yard, hall()); who = taken(id)
w.raze(db.townWork.key.find(yard)); w.run(3, look)
assert.ok(piece(id).slot && piece(id).slot !== yard, 'it is for somewhere else now')
lands(id); assert.notEqual(piece(id).slot, yard)
id = give('sword', yard, hall()); w.run(3, look)
assert.ok(piece(id).slot !== yard, 'nor does anybody set out for ruins')
mend(yard); w.run(2, look)
id = give('sword', hall(), other); w.raze(db.townWork.key.find(other)); w.run(5, look)
assert.ok(piece(id).owner !== '' && piece(id).slot === hall(), 'and what waits in ruins is still for the same shelf')
mend(other); lands(id)

// ---- ruins ----
// It comes down with them at its door already, and its floors and the way in are still there: they get nothing. Nor do they put anything into such ruins.
const stays = (seconds, id, owner, why) => w.run(seconds, () => { look(); assert.equal(piece(id).owner, owner, why) })
/** A piece for one building that lies in another, with somebody a step or two from the building of the two that is about to come down, and who doesn't
 * have it or hasn't brought it yet. Who happens to be in there as it is given may be done at once: then another one. */
const about = (put, at, job, had) => {
  for (let n = 0; n < 12; n++) {
    const next = give(put, hall(), other); let who
    until('somebody sees to it', 240, () => !/^(bound|load):/.test(piece(next).owner) || had === 'bound' && piece(next).owner.startsWith('load:') ||
      piece(next).owner.startsWith(had) && (who = w.people(T).find(f => f.job === job && near(f.key, at) && (had === 'bound' || holder(piece(next)) === f.key))) !== undefined)
    if (who) return next
    lands(next)
  }
  assert.fail('nobody was ever on the way there')
}
for (let n = 0; n < 3; n++) {
  id = about(n % 2 ? 'staff' : 'sword', other, 'gear', 'bound'); w.wreck(db.townWork.key.find(other)); stays(40, id, 'bound:' + other, 'nothing is taken out of ruins')
  mend(other); lands(id)
}
id = about('sword', hall(), 'bring', 'load'); const has = piece(id).owner; w.wreck(db.townWork.key.find(hall())); stays(40, id, has, 'nor put down in ruins')
const waits = give('staff', hall(), other); stays(40, waits, 'bound:' + other, 'nor does anybody fetch something for them')
mend(hall()); lands(id); lands(waits)

// ---- builds ----
{
  const all = () => w.works(T).filter(k => !k.finished || k.missing).map(k => k.key), away = i => i.owner.startsWith('bound:') || i.owner.startsWith('load:') && i.owner !== 'load:'
  until('nothing is on its way', 300, () => !gear().some(away))
  // The hall has a staff, so nobody waits for one there. There is something to build, and all it takes.
  if (!gear().some(i => i.owner === 'stock:' + KEY && i.slot === hall() && i.def === 'staff')) give('staff', hall())
  const far = first('house').key, shelves = w.works(T).filter(k => k.finished && ['hall', 'barracks', 'farm'].includes(k.name)).map(k => k.key)
  w.raze(db.townWork.key.find(far))
  w.lose(() => { db.town.key.update({...db.town.key.find(KEY), gold: 5000, wood: 5000}); for (const s of [...db.townStock.iter()]) if (s.town === KEY) db.townStock.key.update({...s, amount: 5000}) })
  const lone = shelves.flatMap(work => shelves.filter(o => o !== work).map(o => give('staff', o, work))), busy = (...jobs) => w.people(T).filter(f => jobs.includes(f.job)).length
  let looks = 0, carry = 0, build = 0; const open = db.townWork.key.find(far).missing
  w.run(120, () => { look(); looks++; carry += busy('gear', 'bring'); build += busy('block') })
  const laid = open - db.townWork.key.find(far).missing
  console.log('builds: with ' + lone.length + ' pieces about that nobody waits for, ' + (carry / looks).toFixed(1) + ' carry, ' + (build / looks).toFixed(1) + ' build, and ' + laid + ' blocks are laid in two minutes')
  assert.ok(all().includes(far) && build >= 3 * carry, 'they build before they see to those')
  until('all is built', 1500, () => { for (const k of all()) mend(k); return !all().length }); for (const i of lone) lands(i)
}

// ---- saved ----
id = give('staff', other, hall()); who = taken(id); const next = give('clothes', other, yard), rows = gear().filter(own).map(i => [i.id, i.owner, i.slot].join()).sort()
const later = open('alpha', {from: w}); later.finished = w.finished; w = later; ({db, host} = w)
assert.deepEqual(gear().filter(own).map(i => [i.id, i.owner, i.slot].join()).sort(), rows, 'all as it was')
lands(id); lands(next)

// ---- first ----
// A town on its first day. Nobody has a place in its barracks yet: they have clothes there and no staff. Three clothes have waited in the hall
// for longer than the staff, and one worker takes three pieces.
w = open('alpha'); ({db, host} = w)
lying.clear(); for (const i of db.item.iter()) lying.add(i.id)
made = 0; was = new Map(); done = []; outside.clear()
w.finished = (c, o) => { for (const [item, n] of Object.entries(o.items ?? {})) { made += n; done.push({work: c.work, item}) } }
w.run(1, look)
{
  const [to] = w.works(T, 'barracks').map(k => k.key)
  give('clothes', to); const old = [1, 2, 3].map(() => give('clothes', to, hall())), staff = give('staff', to, hall())
  until('somebody takes something there', 240, () => [...old, staff].some(id => piece(id).owner.startsWith('load:')))
  const has = [...old, staff].filter(id => piece(id).owner.startsWith('load:'))
  assert.ok(has.includes(staff), 'the staff goes first')
  assert.equal(has.length, 3, 'and as many more as one can take')
  until('and somebody has a place in the militia with it', 240, () => of('militia') >= 1)
  lands(staff); for (const id of old) lands(id)
}

// ---- set ----
// Another such town, with its houses to build again. A staff for its barracks is no use there before there are clothes to go with it: it waits where it
// was made, and they build. With clothes there it goes.
w = open('alpha'); ({db, host} = w)
lying.clear(); for (const i of db.item.iter()) lying.add(i.id)
made = 0; was = new Map(); done = []; outside.clear()
w.finished = (c, o) => { for (const [item, n] of Object.entries(o.items ?? {})) { made += n; done.push({work: c.work, item}) } }
w.run(1, look)
{
  const [to] = w.works(T, 'barracks').map(k => k.key); for (const k of w.works(T, 'house')) w.raze(db.townWork.key.find(k.key))
  w.lose(() => { db.town.key.update({...db.town.key.find(KEY), gold: 5000, wood: 5000}); for (const s of [...db.townStock.iter()]) if (s.town === KEY) db.townStock.key.update({...s, amount: 5000}) })
  const staff = give('staff', to, hall()), about = def => gear().some(i => i.def === def && i.slot === to && own(i))
  let waited = 0
  w.run(60, () => { look(); if (about('clothes')) return; waited++; assert.ok(piece(staff).owner.startsWith('bound:'), 'nobody carries a staff there with no clothes to go with it') })
  assert.ok(waited, 'it waited')
  console.log('set: a staff waited ' + (waited / 10).toFixed(0) + ' s for clothes to go with it')
  if (!about('clothes')) give('clothes', to, hall())
  lands(staff)
}
console.log(`PASS gear for another building's shelf is carried there by hand: ${trips} pieces, ${made} made, none lost or doubled`)
