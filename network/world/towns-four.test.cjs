// More towns than two (towns.ts townSites, townsfolk.ts), four of them with the
// module's real reducers and clocks over in-memory tables:
//   1. Where they lie, on many seeds of hills and of coast: the first two just
//      where a world of two has them, the others on ground that is nobody
//      else's, and all of them within a walk of each other.
//   2. Nobody near: each grows by itself, out of its own stores only, and raids.
//   3. Any two are at war. None is with a player, until they kill one of its
//      people, and then only that town is.
// What a saved room of two makes of two more is in towns-upgrade.test.cjs.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-four.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const stage = require('./fixtures/towns.cjs')

const made = []
function build(change) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-four-'))
  made.push(out)
  const {towns} = stage(out, change)
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  return {out, towns, survey: require(out + '/check/survey.js')}
}
const NAMES = ['ember', 'tide', 'reef', 'moor'], notes = []
const four = ({towns}) => stage.more(towns, 'reef', 'moor')
const coast = pack => { pack.terrain.profile = {name: 'coast-to-summit', version: 1, view: {default: 512, max: 768}} }

// ---- 1. Where they lie ----
const middle = s => ({x: s.x + s.size / 2, z: s.z + s.size / 2}), box = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
/** Which of them a walk from the first gets to, in steps of three cells over their levelled ground: another reckoning than the game's. */
function reached(survey, seed, sites) {
  const step = 3, o = Math.floor(460 / step), wide = 2 * o + 1, tall = new Float32Array(wide * wide), sea = survey.landAt(seed, 0, 0).sea ?? -Infinity
  for (let i = 0; i < wide; i++) for (let j = 0; j < wide; j++) {
    const at = {x: (i - o) * step, z: (j - o) * step}, h = survey.landAt(seed, at.x, at.z).height
    let to = h <= sea + 0.3 ? NaN : h
    for (const s of sites) { const past = box(middle(s), at) - s.size / 2 - 4; if (past < 12) to = past <= 0 ? s.base : s.base + (h - s.base) * past / 12 }
    tall[i * wide + j] = to
  }
  const gate = s => { const m = middle(s), [dx, dz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][s.front], r = s.size / 2 + 18; return (Math.round((m.x + dx * r) / step) + o) * wide + Math.round((m.z + dz * r) / step) + o }
  const todo = [gate(sites[0])], seen = new Uint8Array(wide * wide); seen[todo[0]] = 1
  while (todo.length) {
    const k = todo.pop(), i = Math.floor(k / wide), j = k % wide
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = (i + a) * wide + j + b
      if (i + a < 0 || j + b < 0 || i + a >= wide || j + b >= wide || seen[n] || !(Math.abs(tall[n] - tall[k]) <= step * 1.2)) continue
      seen[n] = 1; todo.push(n)
    }
  }
  return sites.map(s => !!seen[gate(s)])
}
const two = {hills: build(), coast: build(coast)}, all = {hills: build(four), coast: build(p => { four(p); coast(p) })}
for (const [ground, seeds] of [['hills', [7, 11, 13, 8086, 31415, 15838, 23757]], ['coast', [21, 4242, 1337, 2718, 31415, 7919, 15838, 23757]]]) {
  const near = [], {survey, towns, out} = all[ground], {townSites} = require(out + '/check/towns.js')
  const land = seed => ({height: (x, z) => survey.landAt(seed, x, z).height, buildable: (x, z, r) => survey.buildable(seed, x, z, r)})
  for (const seed of seeds) {
    const sites = townSites(towns, seed, land(seed)), why = ground + ' ' + seed + ': '
    assert.deepEqual(sites.map(s => s.def), [0, 1, 2, 3], why + 'nobody is left out')
    assert.deepEqual(sites.slice(0, 2), two[ground].survey.townsOf(seed).map(t => t.site), why + 'the first two lie where they do without the others')
    const grounds = s => [{...middle(s), r: s.size / 2 + 16}, {...s.forest, r: towns.wood.radius + 1}, {...s.mine, r: 8}]
    for (const [i, s] of sites.entries()) for (const o of sites.slice(0, i)) {
      near.push(Math.hypot(middle(s).x - middle(o).x, middle(s).z - middle(o).z))
      if (i > 1) for (const a of grounds(s)) for (const b of grounds(o)) assert.ok(box(a, b) >= a.r + b.r, why + NAMES[i] + ' has its own ground, forest and mine')
    }
    assert.deepEqual(reached(survey, seed, sites), [true, true, true, true], why + 'a walk from each to all')
    assert.deepEqual(townSites(towns, seed, land(seed)), sites, why + 'the same for everyone who asks')
  }
  assert.ok(Math.min(...near) > 150, 'none on top of another: ' + Math.min(...near))
  notes.push(`${seeds.length} worlds of ${ground}, ${Math.round(Math.min(...near))} to ${Math.round(Math.max(...near))} cells apart`)
}
{ // A chunk made for two is known from one made for four; one for two says what it always did.
  const chunk = b => b.survey.materialize('alpha', 7, 1, 1), told = JSON.parse(chunk(all.hills))
  assert.equal(told.towns, 4); assert.ok(!('towns' in JSON.parse(chunk(two.hills))))
  const row = {key: 'alpha:1:1', roomId: 'alpha', cx: 1, cz: 1, payload: chunk(two.hills)}
  assert.equal(all.hills.survey.currentPayload(row, 7), chunk(all.hills)); assert.equal(two.hills.survey.currentPayload(row, 7), row.payload)
}

// ---- 2. Nobody near ----
const {out, towns, survey} = all.hills, {api, client, timer, db} = require('./test-module.cjs')(out)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}, a = client(who), hex = 'player:c0ffeeA'
let clock = 1_000_000n, ticks = 0
function run(seconds, look) {
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); look?.() }
    for (const [table, turn] of [['attackClock', 'attackTurn'], ['shotClock', 'shotTurn']]) { const row = db[table].roomId.find('alpha'); if (row) api[turn](timer(clock), {clock: row}) }
  }
}
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
run(0.2)
const seed = survey.seedFor('alpha', 0), sites = survey.townsOf(seed)
const town = n => db.town.key.find('alpha/' + n), me = () => db.player.identity.find(who)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && db.npc.key.find(f.key)?.health && (!kind || f.unit === n + '-' + kind))
assert.deepEqual([...db.town.iter()].map(t => t.name), NAMES)

// Its own stores: while only one town's people may act and it alone thinks, nothing any other has changes.
const text = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x)
const owns = n => { const key = 'alpha/' + n, {nextAt, ...row} = town(n)
  return text([row, ...['townWork', 'townBlocks', 'training', 'townStock', 'burden'].map(t => [...db[t].iter()].filter(r => r.town === key || r.key.startsWith(key + '/'))),
    [...db.folk.iter()].filter(f => f.town === key).map(f => [f.key, f.gold, f.wood])]) }
run(60)
for (const n of NAMES) {
  const later = clock + 3_600_000_000n, held = NAMES.filter(o => o !== n), was = held.map(owns), own = owns(n), back = []
  for (const o of held) { back.push([town(o), o]); db.town.key.update({...town(o), nextAt: later}) }
  const stopped = [...db.folk.iter()].filter(f => f.town !== 'alpha/' + n)
  for (const f of stopped) db.folk.key.update({...f, nextAt: later})
  run(20)
  held.forEach((o, i) => assert.ok(owns(o) === was[i], `nothing ${n} does comes out of what ${o} has`))
  assert.ok(owns(n) !== own, n + ' went on')
  for (const o of held) db.town.key.update({...town(o), nextAt: clock})
  for (const f of stopped) db.folk.key.update({...db.folk.key.find(f.key), nextAt: clock})
}

// Then all at once, until each has grown and gone to war. How a war between them ends is their own affair.
const start = Object.fromEntries(NAMES.map(n => [n, town(n).next])), built = {}, waits = {}, seen = {}, since = clock
const works = (n, w) => [...built[n] ?? []].some(k => k.startsWith(w + '/'))
const going = n => town(n).next > start[n] && works(n, 'barracks') && works(n, 'farm') && town(n).raids > 0 && town(n).born > towns.start.workers + 3
for (let m = 0; m < 20 && !NAMES.every(going); m++) run(60, () => {
  for (const w of db.townWork.iter()) if (w.finished) (built[w.town.slice(6)] ??= new Set()).add(w.name + '/' + w.key)
  // No town's turn is put off for the others': each looks after itself again within a few seconds.
  for (const n of NAMES) { const {nextAt} = town(n); if (seen[n]?.nextAt !== nextAt) seen[n] = {nextAt, at: clock}; waits[n] = Math.max(waits[n] ?? 0, Number(clock - seen[n].at) / 1e6) }
})
for (const n of NAMES) {
  assert.ok(going(n), `${n} grew, raised people and raided: next ${town(n).next}, born ${town(n).born}, raids ${town(n).raids}, built ${[...built[n] ?? []]}`)
  assert.ok(waits[n] < 30, n + ' waited ' + waits[n] + ' s for its turn')
}
assert.deepEqual([me().x, me().z, me().health], [0, 0, 20], 'the only player never moved, and was left alone')
notes.push(Math.round(Number(clock - since) / 6e7) + ' minutes with nobody near: raids ' + NAMES.map(n => n + ' ' + town(n).raids).join(', ') + '; works ' + NAMES.map(n => town(n).next).join(', '))

// ---- 3. Who is at war with whom ----
const never = 9_000_000_000_000n, here = {x: 0, z: 0}
const put = (f, x, z) => db.npcBody.key.update({...db.npcBody.key.find(f.key), x, z, y: survey.landAt(seed, x, z).height, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n})
const mind = (f, at) => db.folk.key.update({...db.folk.key.find(f.key), nextAt: at, foe: '', shun: '', job: '', at: '', leg: 0, raid: false})
const away = () => { for (const f of [...db.folk.iter()]) if (db.npcBody.key.find(f.key)) { put(f, 200 + Number(f.key.split('#')[1] ?? 0) % 7, 300); mind(f, never) } }
for (const t of [...db.town.iter()]) db.town.key.update({...t, raidAt: never, raidUntil: 0n, nextAt: never})
for (const n of NAMES) if (!folk(n, 'fighter').length) { // the war took them all: one of its workers takes up the sword
  const f = folk(n)[0]; assert.ok(f, n + ' has people'); db.folk.key.update({...f, unit: n + '-fighter'})
}
/** Whom a soldier of a town goes after, with this one beside them. */
const goesFor = (n, other) => {
  away(); const f = folk(n, 'fighter')[0]
  if (other) { put(other, here.x + 4, here.z + 5); db.npc.key.update({...db.npc.key.find(other.key), health: 40}) }
  put(f, here.x + 4, here.z + 4); mind(f, clock); db.npc.key.update({...db.npc.key.find(f.key), health: 40}); run(0.4)
  const {foe} = db.folk.key.find(f.key); away(); return foe
}
for (const n of NAMES) {
  for (const o of NAMES) if (o !== n) { const f = folk(o)[0]; assert.equal(goesFor(n, f), 'npc:' + f.key, `${n} goes for ${o}`) }
  assert.equal(goesFor(n, folk(n).find(f => f.key !== folk(n, 'fighter')[0].key)), '', `${n} not for its own`)
  assert.equal(goesFor(n), '', `${n} not for a player`)
}
const id = db.item.insert({id: 0n, roomId: 'alpha', def: 'sword', owner: '', slot: '', scope: 'alpha', ...here}).id
api.pickUp(a, {itemId: id}); api.moveItem(a, {itemId: id, to: 'kit0.mainHand'}); api.setDrawn(a, {drawn: true})
{ // One of the third town's falls to them.
  away(); const f = folk('reef').find(f => !f.unit.endsWith('-fighter')); put(f, here.x, here.z + 1); db.npc.key.update({...db.npc.key.find(f.key), health: 1})
  api.windUp(a, {sequence: me().actionSeq + 1, ax: 0, az: 1_000_000, strafe: 0}); api.cancelAttack(a); run(1.5)
  assert.ok(!db.npc.key.find(f.key)?.health, 'they fell')
}
assert.deepEqual([...db.grudge.iter()].map(g => [g.faction, g.who]), [['reef', hex]])
assert.deepEqual(NAMES.map(n => goesFor(n)), ['', '', hex, ''], 'the town whose they were is after the player, and no other')
notes.push('six pairs at war, and a player\'s quarrel with one is no other\'s')

for (const dir of made) fs.rmSync(dir, {recursive: true, force: true})
console.log('towns four: ' + notes.join('; '))
