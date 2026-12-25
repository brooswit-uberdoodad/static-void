// The playtest room (pack.ts playtest, index.ts), with the module's real
// reducers and in-memory tables over two rival towns that carry gear:
//   - it is off unless the pack names databases for it, and then the one same
//     module has it in those and refuses it in every other;
//   - whoever opens it first makes it and everyone after joins what is there,
//     also two at the same moment, whatever either of them asks for;
//   - its players have their own gear and their own saved places;
//   - nobody and nothing crosses between it and alpha or beta;
//   - it clears itself away, only once nobody is in it or can come back to it,
//     and then the whole database is, row for row, what it was before.
// The in-memory tables have no transactions, so a refusal is only made where
// it comes before anything is written.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/playtest.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const made = []
function build(playtest, placed = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'playtest-'))
  made.push(out)
  require('./fixtures/towns.cjs')(out, pack => {
    if (playtest !== undefined) pack.playtest = playtest
    pack.ridables = {kinds: {cart: {pace: 0.75, seat: 1.2, tall: 2.4, health: 5, rider: 5}}, placed: [{kind: 'cart', by: 'gates', playtest: true, returns: 60, ...placed}]}
    for (const town of pack.towns.towns) for (const u of town.units) if (u.role === 'soldier') {
      u.gear = [{'kit0.mainHand': u.equipment}]; u.scavenge = 12
    }
  })
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  assert.equal(ts.getPreEmitDiagnostics(program).length, 0)
  program.emit()
  return require('./test-module.cjs')(out)
}
const SECOND = 1_000_000n, MINUTE = 60n * SECOND
const ids = {}, id = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}
const refused = f => assert.throws(f, /Unavailable/)

// ---- Off by default ----
const database = n => 'c200' + n.toString(16).padStart(60, '0'), STAGING = database(0xa1), OTHER = database(0xa2), PRODUCTION = database(0xb1), DESKTOP = database(0xc1)
for (const off of [build(), build([])]) {
  off.runIn(STAGING)
  assert.deepEqual(off.survey.rooms, ['alpha', 'beta'])
  for (const intent of ['host', 'join', 'resume'])
    assert.throws(() => off.api.joinRoom(off.client(id('A')), {roomId: 'playtest', intent}), /Invalid survey/)
  assert.equal(Object.values(off.db).reduce((n, t) => n + t.count(), 0), 0)
}
for (const bad of [true, false, null, 'yes', STAGING, [''], [true], [STAGING.toUpperCase()], [STAGING.slice(1)], [STAGING + '0'], ['0x' + STAGING], ['prototype'], [STAGING, STAGING],
  Array.from({length: 17}, (_, i) => database(i))]) assert.throws(() => build(bad), /playtest must be at most 16 different database identities/)

for (const [bad, why] of [[{playtest: undefined}, /stands by gates in the playtest room only/], [{x: 1, z: 1}, /stands at x and z or by/], [{by: 'halls'}, /stands at x and z or by/], [{by: undefined, x: 1, z: 1, playtest: 'yes'}, /playtest is true or left out/]])
  assert.throws(() => build([STAGING], bad), why)

const {api, client, db, timer, runIn, survey} = build([STAGING, OTHER])
assert.deepEqual(survey.rooms, ['alpha', 'beta', 'playtest'])
for (let i = 0; i < 4; i++) assert.equal(survey.seedFor('playtest', i), survey.seedFor('alpha', i), 'the same ground as alpha')
assert.notEqual(survey.seedFor('playtest', 0), survey.seedFor('beta', 0))

// ---- One module, in databases it names and in others ----
{
  const text = () => JSON.stringify(Object.entries(db).map(([name, t]) => [name, [...t.iter()]]), (_, x) => typeof x === 'bigint' ? x + 'n' : x)
  const ask = (name, roomId, intent, call = 'joinRoom') => { const p = client(id(name)); api[call](p, {roomId, intent}); return p }
  const shut = hex => {
    runIn(hex); const was = text()
    for (const name of ['P', 'H']) for (const call of ['joinRoom', 'joinRoomV1']) for (const intent of ['host', 'join', 'resume'])
      assert.throws(() => ask(name, 'playtest', intent, call), /Invalid survey/, hex)
    assert.throws(() => api.playHere(client(id('P')), {roomId: 'playtest'}), /Invalid survey/)
    assert.equal(text(), was, 'a refusal writes nothing')
  }
  const elsewhere = [PRODUCTION, DESKTOP, STAGING.toUpperCase(), STAGING.slice(0, 63), '', undefined]
  elsewhere.forEach(shut)
  // Alpha and beta are open in all of them, on the same ground, and playing there opens nothing.
  for (const hex of [STAGING, ...elsewhere]) {
    runIn(hex); const h = ask('H', 'alpha', 'host'), j = ask('J', 'beta', 'host')
    if (hex !== STAGING) shut(hex)
    assert.deepEqual(['alpha', 'beta'].map(r => db.roomSeed.roomId.find(r).seed), ['alpha', 'beta'].map(r => survey.seedFor(r, 0))); api.leave(h); api.leave(j)
  }
  // A client can't say which database it is in: only the server's own word counts.
  runIn(PRODUCTION); assert.throws(() => api.joinRoom(client(id('P')), {roomId: 'playtest', intent: 'join', database: STAGING, databaseIdentity: STAGING}), /Invalid survey/)
  assert.equal(db.playtestClock.count(), 0)
  // Taken off the list while somebody is in it: nobody new, and it still clears itself away once they are gone.
  runIn(OTHER); const was = text(), p = ask('P', 'playtest', 'join'); assert.equal(db.playtestClock.count(), 1)
  shut(PRODUCTION); api.leave(p); shut(PRODUCTION)
  api.playtestTurn(timer(11n * MINUTE), {clock: db.playtestClock.roomId.find('playtest')}); assert.equal(text(), was)
  for (const t of Object.values(db)) for (const row of [...t.iter()]) t.delete(row)
}
runIn(STAGING)

// ---- A server in use ----
let clock = 1000n * SECOND, ticks = 0
const here = new Set()
const open = (name, roomId, intent, call = 'joinRoom') => {
  const p = client(id(name)); p.timestamp.microsSinceUnixEpoch = clock
  api[call](p, {roomId, intent}); here.add(p); return p
}
const leave = p => { here.delete(p); api.leave(p) }
const beat = () => { for (const p of here) api.heartbeat(p) }
const later = micros => { clock += micros; for (const p of here) p.timestamp.microsSinceUnixEpoch = clock }
/** Time passes in these rooms only: every timer they have set, and everyone's heartbeat. */
function run(seconds, ...rooms) {
  for (let i = 0; i < seconds * 20; i++) {
    later(SECOND / 20n); ticks++
    if (ticks % 600 === 0) beat()
    for (const roomId of rooms) for (const [table, turn, every] of [['campClock', 'campTurn', 2], ['attackClock', 'attackTurn', 1], ['shotClock', 'shotTurn', 1]]) {
      const row = db[table].roomId.find(roomId); if (row && ticks % every === 0) api[turn](timer(clock), {clock: row})
    }
  }
}
const sweepUp = () => { const row = db.playtestClock.roomId.find('playtest'); if (row) api.playtestTurn(timer(clock), {clock: row}) }
const me = p => db.player.identity.find(p.sender), hex = p => p.sender.toHexString()
const gear = p => [...db.item.iter()].filter(i => i.owner === hex(p)).map(i => i.id + ' ' + i.def + ' ' + i.slot).sort()
const inside = roomId => [...db.explorer.iter()].filter(p => p.roomId === roomId).length
/** Take one from the ground beside them into the hand, and draw it. */
function arm(p, def) {
  const {x, z, roomId} = me(p), it = db.item.insert({id: 0n, roomId, def, owner: '', slot: '', scope: roomId, x, z}).id
  api.pickUp(p, {itemId: it}); api.moveItem(p, {itemId: it, to: 'kit0.mainHand'}); api.setDrawn(p, {drawn: true})
  assert.equal(db.item.id.find(it).owner, hex(p)); return it
}
function walk(p, steps) {
  let gone = 0
  for (let i = 0; gone < steps && i < 200; i++) {
    later(200_000n)
    try { api.moveIntent(p, [{dx: 1, dy: 0}, {dx: 0, dy: 1}, {dx: -1, dy: 0}, {dx: 0, dy: -1}][Math.floor(i / 9) % 4]); gone++ } catch {}
  }
  assert.equal(gone, steps)
}
const text = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x)
/** Every row there is, by table: not one is left out. */
const dump = () => Object.fromEntries(Object.entries(db).map(([name, t]) => [name, [...t.iter()].map(text).sort()]))
function kept(before, why) {
  const now = dump()
  for (const [name, rows] of Object.entries(before)) {
    const there = new Set(now[name])
    for (const row of rows) assert.ok(there.has(row), `${why}: ${name} lost or changed ${row.slice(0, 200)}`)
  }
}

// Alpha has a town war, one player there and one away with gear and a place;
// beta has a player too, and an old place there has run out.
const A = open('A', 'alpha', 'host'), B = open('B', 'alpha', 'join'), C = open('C', 'beta', 'host'), D = open('D', 'beta', 'join')
arm(A, 'battleaxe'); arm(B, 'bow'); arm(C, 'mace'); arm(D, 'sword')
walk(D, 3); leave(D); run(120, 'alpha', 'beta'); walk(B, 7); later(2n * MINUTE); beat()
const homeB = me(B), gearB = gear(B); leave(B)
later(8n * MINUTE); beat()
assert.ok(db.town.count() && db.folk.count() && db.campClock.count() === 2 && db.npc.count(), 'both rooms are in the middle of something')
assert.ok(db.lastTile.identity.find(id('D')).until < clock && db.lastTile.identity.find(id('B')).until > clock)

// ---- Two open it at the same moment ----
const asks = ['host', 'join']
for (const [first, second] of [['P', 'Q'], ['Q', 'P']]) for (const x of asks) for (const y of asks) for (const wait of [0n, 1n, 30n * SECOND]) {
  const before = dump()
  const one = open(first, 'playtest', x)
  const entity = text([...db.town.iter()].filter(t => t.roomId === 'playtest')), it = arm(one, 'sword'), made = clock
  const room = text([db.room.roomId.find('playtest'), db.roomSeed.roomId.find('playtest'), db.playtestClock.roomId.find('playtest')])
  later(wait)
  const two = open(second, 'playtest', y)
  assert.equal(inside('playtest'), 2); assert.ok(clock - made === wait)
  assert.equal(text([db.room.roomId.find('playtest'), db.roomSeed.roomId.find('playtest'), db.playtestClock.roomId.find('playtest')]), room)
  assert.equal(text([...db.town.iter()].filter(t => t.roomId === 'playtest')), entity)
  assert.equal(db.item.id.find(it).owner, hex(one), 'the second to come takes nothing from the first')
  assert.deepEqual(gear(two), [])
  assert.deepEqual(api.itemsInMyRoom(one).map(i => i.id).sort(), api.itemsInMyRoom(two).map(i => i.id).sort(), 'both see the same room')
  assert.deepEqual(api.myChunks(one).map(c => c.key).sort(), api.myChunks(two).map(c => c.key).sort())
  kept(before, 'two open it')
  leave(one); leave(two); later(10n * MINUTE + 1n); beat(); sweepUp()
  // Everything but the heartbeats of those who are still there.
  const after = dump(); delete before.presence; delete after.presence
  assert.deepEqual(after, before, 'cleared away, whoever came first')
}

// ---- A session of it, beside the others ----
const home = {}, start = dump()
const P = open('P', 'playtest', 'join'), Q = open('Q', 'playtest', 'join')
delete start.presence
arm(P, 'battleaxe'); arm(Q, 'handaxe')
walk(P, 5); run(150, 'playtest')
assert.ok([...db.folk.iter()].some(f => f.roomId === 'playtest'), 'its own towns are at work')
{
  // Something to ride that no town has paid for: here, by each front gate, and nowhere else.
  const free = [...db.ridable.iter()]
  assert.deepEqual(free.map(r => r.key).sort(), [...db.town.iter()].filter(t => t.roomId === 'playtest').map(t => 'playtest/placed/0/' + t.key.split('/')[1]).sort())
  for (const r of free) assert.ok(r.roomId === 'playtest' && r.health === 5 && !r.keeper && !r.home, 'whole, and nobody\'s')
}
kept(start, 'a town grows there')
const gearP = gear(P), gearQ = gear(Q)
assert.ok(gearP.length === 1 && gearQ.length === 1 && gearP[0] !== gearQ[0])

// One leaves and comes back: the same place and gear, in the same room, and the other never notices.
home.P = me(P)
const lying = () => text([...db.item.iter()].filter(i => i.roomId === 'playtest' && !i.owner)), towns = () => text([...db.town.iter()].filter(t => t.roomId === 'playtest'))
let was = [lying(), towns(), text(me(Q)), gear(Q)]
leave(P)
later(4n * MINUTE); beat(); sweepUp()
const back = open('P', 'playtest', 'resume')
assert.deepEqual({...me(back)}, home.P); assert.deepEqual(gear(back), gearP)
assert.deepEqual([lying(), towns(), text(me(Q)), gear(Q)], was)
assert.ok(db.stance.identity.find(id('P')).drawn)
// Both leave: it stays for ten minutes, for either of them. A third who opens it then resets nothing.
walk(back, 4); walk(Q, 2); home.P = me(back); home.Q = me(Q)
assert.notDeepEqual([home.P.x, home.P.z], [home.Q.x, home.Q.z])
was = [lying(), towns()]
leave(back); later(1n * MINUTE); beat(); leave(Q)
later(5n * MINUTE); beat(); sweepUp()
assert.deepEqual([lying(), towns()], was)
const R = open('R', 'playtest', 'host')
assert.deepEqual([lying(), towns()], was, 'opening it again is no reset'); assert.deepEqual(gear(R), [])
const q2 = open('Q', 'playtest', 'resume'), p2 = open('P', 'playtest', 'resume')
assert.deepEqual([{...me(q2)}, {...me(p2)}, gear(q2), gear(p2)], [home.Q, home.P, gearQ, gearP], 'each has their own')
// Four at most, as anywhere; a full room refuses and changes nothing.
const S = open('S', 'playtest', 'join'), full = dump()
refused(() => open('T', 'playtest', 'join')); assert.deepEqual(dump(), full)
leave(S)
// The room's next world is its own as well.
kept(start, 'it is played in')

// ---- Nobody crosses ----
let still = dump()
for (const intent of ['host', 'join', 'resume']) refused(() => open('B', 'playtest', intent)) // away from alpha, with a place and gear
refused(() => open('D', 'playtest', 'join')) // the place has run out, the gear has not
assert.throws(() => open('A', 'playtest', 'join'), /Already active/)
leave(p2); still = dump()
for (const roomId of ['alpha', 'beta']) for (const intent of ['host', 'join', 'resume']) refused(() => open('P', roomId, intent))
refused(() => open('P', 'alpha', undefined, 'playHere'))
assert.deepEqual(dump(), still, 'a refusal changes nothing')

// ---- Somebody whose connection went quiet doesn't hold the room ----
const p3 = open('P', 'playtest', 'resume'); here.delete(p3) // no more heartbeats, no goodbye
later(89n * SECOND); beat(); sweepUp(); assert.ok(db.explorer.identity.find(id('P')))
later(2n * SECOND); beat(); sweepUp(); assert.ok(!db.explorer.identity.find(id('P')) && db.lastTile.identity.find(id('P')))
api.leave(p3) // its goodbye, late
assert.equal(inside('playtest'), 2)

// ---- Its list of saved places is its own ----
const place = (name, roomId, until) => db.lastTile.insert({...db.lastTile.identity.find(id('B')), identity: id(name), roomId, until})
for (let i = 0; i < 70; i++) place('x' + i, 'playtest', clock + BigInt(i + 1))
leave(R)
const sides = () => [...db.lastTile.iter()].reduce((n, r) => (n[r.roomId]++, n), {alpha: 0, beta: 0, playtest: 0})
assert.ok(sides().playtest >= 64); assert.deepEqual([sides().alpha, sides().beta], [1, 1], 'a crowd of testers pushes no player out')
kept(start, 'many leave it')
for (const r of [...db.lastTile.iter()]) if (r.identity.name.startsWith('x')) db.lastTile.delete(r)

// ---- And it goes away ----
// Not while anybody is there, however long, nor while anybody can still come back.
run(20, 'playtest')
for (let i = 0; i < 30; i++) { later(1n * MINUTE); beat(); sweepUp() }
assert.equal(inside('playtest'), 1); assert.ok(db.townBlocks.count())
// Only the server's own timer calls it, and only the one that is set.
const ring = db.playtestClock.roomId.find('playtest')
assert.equal(ring.scheduledAt.interval, 60_000_000n)
assert.throws(() => api.playtestTurn(q2, {clock: ring}), /server timer only/)
assert.throws(() => api.playtestTurn({...timer(clock), sender: id('A')}, {clock: ring}), /server timer only/)
// It goes in the middle of whatever its players did last.
arm(q2, 'bow'); api.shootIntent(q2, {sequence: me(q2).actionSeq + 1, ax: 0, ay: 400_000, az: -900_000})
assert.ok(db.projectile.count() && db.flight.count() && db.shotClock.roomId.find('playtest'))
leave(q2); later(10n * MINUTE - 1n); beat()
still = dump(); sweepUp(); assert.deepEqual(dump(), still, 'the last to leave has ten minutes')
later(1n); api.playtestTurn(timer(clock), {clock: {...ring, scheduledId: 99n}}); assert.deepEqual(dump(), still, 'an old timer does nothing')
sweepUp()
for (const [name, rows] of Object.entries(dump())) for (const row of rows) assert.ok(!/playtest|c0ffee[PQRST]|"name":"[PQRST]"/.test(row), name + ' still has ' + row)
sweepUp()
// Row for row, all there is is what there was before; of those still there, only their heartbeats moved.
{ const now = dump(); delete now.presence; assert.deepEqual(now, start) }
// Alpha's away player comes back to what they left.
later(1n)
db.lastTile.identity.update({...db.lastTile.identity.find(id('B')), until: clock + MINUTE}) // the hour above ran it out
const b2 = open('B', 'alpha', 'resume')
assert.deepEqual([{...me(b2)}, gear(b2)], [homeB, gearB])
// Opened again after it was cleared, also with no timer in between, it is a new one.
const p4 = open('P', 'playtest', 'join'); assert.deepEqual(gear(p4), [])
const old = arm(p4, 'bow'); leave(p4); later(11n * MINUTE); beat()
const q4 = open('Q', 'playtest', 'join'); assert.equal(db.item.id.find(old), undefined)
// A tester whose room is gone is nobody special: they may play the game.
leave(q4); later(11n * MINUTE); beat(); sweepUp()
open('Q', 'alpha', 'join')
// A full list of alpha's and beta's places lets one of its own go, never a tester's.
for (let i = 0; i < 64; i++) place('y' + i, 'beta', clock + 60n * MINUTE + BigInt(i))
place('x', 'playtest', clock + 1n)
leave(C); assert.ok(db.lastTile.identity.find(id('x'))); assert.equal(sides().beta + sides().alpha, 64)
// Alpha and beta are still hosted as ever: a host resets them, and only when nobody is there.
refused(() => open('Z', 'alpha', 'host')); refused(() => open('Z', 'beta', 'join')); open('Z', 'beta', 'host')

// Every table that says which room a row is in is cleared of this one's rows,
// and of no other's: one row of each room in each, whatever else it holds.
{
  const tables = require('./fixtures/saved-schema.json'), {api, db, timer} = build([STAGING]), camel = name => name.replace(/_(.)/g, (_, c) => c.toUpperCase())
  const roomed = Object.keys(tables).filter(name => tables[name].columns.some(c => c.startsWith('roomId '))).map(camel)
  // Those of a player who is there: they are let go first (session above).
  const present = ['explorer', 'player', 'motion', 'swing', 'block']
  assert.ok(roomed.length > 25 && present.every(name => roomed.includes(name)))
  let n = 0n
  const rooms = ['alpha', 'beta', 'playtest', 'away:playtest', ''], put = (table, row) => { n++; db[table].insert({...row, key: row.roomId + '/' + n, id: n, identity: id('i' + n), scheduledId: n, owner: '', until: 0n}) }
  for (const table of roomed) if (!present.includes(table) && table !== 'playtestClock') for (const roomId of rooms) if (roomId !== 'away:playtest' && roomId || table === 'stance') put(table, {roomId})
  const dump = () => Object.entries(db).flatMap(([name, t]) => [...t.iter()].map(r => name + ' ' + text(r)))
  const others = dump().filter(r => !r.includes('playtest'))
  api.playtestTurn(timer(1n), {clock: db.playtestClock.insert({scheduledId: 1n, roomId: 'playtest'})})
  assert.deepEqual(dump(), others)
}

for (const out of made) fs.rmSync(out, {recursive: true, force: true})
console.log('PASS playtest room: off by default, open only in the databases the pack names, joined and never reset, its own gear and places, nothing crosses, and cleared away without a trace elsewhere')
