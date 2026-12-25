// Whose turn comes when, with escorts about (townsfolk.ts turn and keepStep, escorts.ts inStep):
//   place    Of those with a skill who look for a way in one turn, whom there is no time left for wait, and go first in the next one, in
//            the order they came. An escort is one of them, another is nobody it knows, and whoever the escort looks after comes
//            after both. Else an escort waits for theirs, who goes no earlier for it.
//   aside    Asked out of the way again and again, or with theirs out of reach, an escort has its turns as before: none more than
//            a fifth of a second late. (That it goes home when theirs falls is in towns-escorts.test.cjs.)
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-escorts-turns.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')

const kinds = {steed: {pace: 1.5, seat: 1.4, tall: 2.4, health: 8, rider: 75, skittish: true, regard: 10},
  engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'lobber', braced: true}}
const jobs = n => [
  {creature: n + '-rider', role: 'rider', at: 'stable', cost: {gold: 70, metal: 10}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, places: 2, skills: {wallrun: 4}, rides: {ridable: 'steed', cost: {gold: 100, wood: 20}, seconds: 20}},
  {creature: n + '-pilot', role: 'pilot', at: 'works', cost: {gold: 90, metal: 10}, seconds: 8, equipment: 'sword', health: 5, rest: 1, places: 1, rides: {ridable: 'engine', cost: {gold: 150, wood: 60, metal: 30}, seconds: 30}},
  {creature: n + '-escort', role: 'escort', at: 'works', cost: {gold: 50, metal: 20}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, places: 1},
  {creature: n + '-page', role: 'escort', at: 'stable', cost: {gold: 50, metal: 20}, seconds: 8, equipment: 'sword', health: 6, rest: 0.6, places: 1, skills: {feather: 4}}]
const change = pack => {
  const t = pack.towns
  pack.ridables = {kinds}
  t.buildings.stable = {structure: 'farm', needs: ['farm']}; t.buildings.works = {structure: 'farm', needs: ['farm']}
  t.order = ['hall', 'farm', 'barracks', 'house', 'stable', 'works', 'farm', 'house']
  Object.assign(t.start, {gold: 4000, wood: 3000, food: 400, built: 8}); t.folk.start = 12
  t.raid = {size: 3, first: 36_000, for: 500}
  t.towns[0].units = [...t.towns[0].units.slice(0, 2), ...jobs('ember')]
  t.towns[1].units = t.towns[1].units.slice(0, 3)
}
const ruled = source => source.replace("  bow: {hand:'two', equipment:'bow'},", "  bow: {hand:'two', equipment:'bow'},\n  lobber: {hand:'two', equipment:'lobber'},")
  .replace("  if (player.equipment === 'bow')", "  if (player.equipment === 'lobber') return {speed:14, range:18, gravity:10, damage:2, kind:'stone', cooldownMicros:3_000_000n, windupMicros:900_000n, burst:{radius:1.8, damage:1}};\n  if (player.equipment === 'bow')")
  + '\nexport const breaks = {stone:{blows:2, burst:1}};\nexport const wallrun = {walljump: {}};\n'
const {open, out} = homes({metal: 600, change, ruled}), w = open('alpha'), {db} = w
const folk = kind => w.people('ember').filter(f => f.unit === 'ember-' + kind), now = f => db.folk.key.find(f.key), minds = f => db.minding.key.find(f.key)?.who
w.until('two riders, a pilot and one for each kind', 1500, () => folk('rider').length === 2 && folk('pilot').length === 1 && folk('escort').length === 1 && folk('page').length === 1)
w.run(20)
const body = f => db.npcBody.key.find(f.key), [pilot] = folk('pilot'), [plain] = folk('escort'), [page] = folk('page')
const theirs = folk('rider').find(f => 'npc:' + f.key === minds(page)), free = folk('rider').find(f => f.key !== theirs.key), names = new Map(Object.entries({plain, pilot, page, theirs, free}).map(([n, f]) => [f.key, n]))
const them = [plain, pilot, page, theirs, free]
assert.equal(minds(plain), 'npc:' + pilot.key)

// ---- Place ----
const NEVER = 9_000_000_000_000n, update = db.folk.key.update
const only = (...due) => { for (const f of [...db.folk.iter()]) db.folk.key.update({...f, nextAt: due.some(o => o.key === f.key) ? w.clock : NEVER}) }
/** Who has a turn in the next look, one after another, with nobody but these due. */
const next = (...due) => {
  only(...due); const seen = new Set()
  db.folk.key.update = row => { if (row.nextAt !== db.folk.key.find(row.key).nextAt) seen.add(names.get(row.key)); return update.call(db.folk.key, row) }
  w.run(0.1); db.folk.key.update = update
  return [...seen].join(' ')
}
const nowhere = f => { if (db.route.key.find(f.key)) db.route.key.delete(f.key) }, waits = f => !db.route.key.find(f.key) && !now(f).tries && !now(f).shun
const put = (f, to) => { nowhere(f); db.npcBody.key.update({...body(f), ...to, vy: 0, grip: 0}); db.npc.key.update({...db.npc.key.find(f.key), x: to.x, z: to.z}); db.folk.key.update({...now(f), leg: 0, foe: '', tries: 0, shun: '', job: '', at: ''}) }
// Up on the hall's roof, on foot: nobody finds a way there, and whoever looks for one looks as far as they may.
const blocks = require(out + '/check/masonry.js').unpackBlocks(db.townPlan.key.find(w.works('ember', 'hall')[0].key).blocks), high = Math.max(...blocks.map(b => b.y)), top = blocks.find(b => b.y === high), roof = {x: top.x, z: top.z, y: high + 1}
// Where others are at work far from there, on their feet, with a way to go: the riders to their mounts, as on a raid, and the page to its rider.
const away = w.people('ember', 'worker').map(f => { const {x, y, z} = body(f); return {x, y, z} }).sort((p, q) => Math.hypot(q.x - top.x, q.z - top.z) - Math.hypot(p.x - top.x, p.z - top.z))
for (const f of [theirs, free]) db.folk.key.update({...now(f), raid: true})
put(pilot, roof); [page, free, theirs].forEach((f, i) => put(f, away[i]))
next(page, free, theirs); for (const f of [page, free, theirs]) nowhere(f)
assert.ok(plain.key < page.key && page.key < free.key && theirs.key < page.key, 'as they come: the one who looks farthest first, and the page\'s rider before the page')
assert.equal(next(plain, page, free), 'plain page free')
assert.ok(waits(page) && waits(free), 'one looked as far as it goes, and there was no time left for two')
assert.equal(next(...them), 'page free theirs pilot plain', 'who waited first, before the one an escort of them looks after; and the other escort after its own')
assert.ok(!waits(page) && !waits(free), 'and they had their look')
assert.equal(next(...them), 'theirs pilot plain page free', 'the last one had to wait then; the rest as they come, the escorts after theirs')
console.log('who has waited to look for a way goes first, whoever has an escort')

// ---- Aside ----
/** A while of turns for all of them, and how long each of the page's was after the last. */
const beats = (seconds, each) => { const steps = []; let last = now(page).nextAt; for (let i = 0; i < seconds * 10; i++) { each(i); w.run(0.1); const at = now(page).nextAt; if (at !== last) { steps.push(Number(at - last) / 1e6); last = at } } return steps }
const back = () => { for (const f of [...db.folk.iter()]) db.folk.key.update({...f, nextAt: w.clock + 100_000n, ...(f.key === theirs.key || f.key === free.key) && {raid: false}}) }
const fits = (steps, seconds, why) => { console.log(why + ':', steps.length, 'turns in', seconds, 's, the longest', Math.max(...steps)); assert.ok(steps.length >= seconds / 1.2 - 1 && steps.every(s => s <= 1.2), why + ': ' + steps) }
put(pilot, body(plain)); back(); w.run(10)
const asks = f => db.folk.key.update({...now(f), job: 'aside', at: '', leg: 0, nextAt: w.clock}), hale = () => { for (const f of [page, theirs]) db.npc.key.update({...db.npc.key.find(f.key), health: 60}) }
fits(beats(30, i => { hale(); if (i % 7 === 0) asks(theirs) }), 30, 'theirs asked aside every 0.7 s')
fits(beats(30, i => { hale(); if (i % 13 === 0) asks(page) }), 30, 'itself asked aside every 1.3 s')
fits(beats(40, () => { hale(); put(theirs, roof) }), 40, 'theirs out of reach')
