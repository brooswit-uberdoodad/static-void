// NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/test-combat-bridge.mjs ABS_OVERLAY
// (the overlay from tools/build-network-overlay.mjs.)
//
// What a game may play a sound or an effect for, through the emitted Unity
// adapter over the world module's real join and views (in-memory tables, no
// server). A player who joins, or comes back, gets the room's standing swings,
// strikes, attacks and gear changes in frames marked initial, so nothing already over plays
// again; a room nobody has fought in says so too, so its first swing is new.
// What happens after that arrives in frames that aren't. Each weapon's swing
// timing comes with them, and the game's sprint and wallrun, unless the server
// is from before those, and a player's own used wallrun ticks, and where it is
// with a leap off a wall, come in its own motion row alone, as does how fast it
// sprints where a sprint builds up. Used feather ticks come in everybody's row. What a player has
// in hand that has to be loaded is told to them alone. How an NPC jumps,
// falls, crouches or holds on comes with its row, all at once. The tables carry
// the names in the overlay's own generated client, and the adapter may ask for
// no other.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join, dirname} from 'node:path'
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
const [overlay] = process.argv.slice(2)
assert(overlay, 'usage: node network/test-combat-bridge.mjs OVERLAY')
const require = createRequire(import.meta.url)
const ts = require('typescript')
const here = dirname(fileURLToPath(import.meta.url))

// The module with the sweep fixture as its rules, a sprint that builds up, a wallrun, feathering and falls that hurt.
const out = mkdtempSync(join(tmpdir(), 'combat-bridge-'))
writeFileSync(join(out, 'rules.ts'), readFileSync(join(here, 'world/fixtures/sweep-rules.ts'), 'utf8') +
  '\nexport const sprint = {recoveryMicros: 350_000n, turnRate: 20};\nexport const skills = {sprint: 1, wallrun: 3, feather: 2.5};\nexport const wallrun = {damper: .25, walljump: {out: 5}};\nexport const fall = {safe: 11, damage: 4, curve: 1.5};\n')
require('./world/stage.cjs').stage(out, {rules: join(out, 'rules.ts')})
const program = ts.createProgram(['survey', 'walk', 'items', 'impact', 'sweep', 'rules'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const {api, client, db} = require('./world/test-module.cjs')(out)
const {createStaticVoidSpacetimeBridge: make} =
  await import(pathToFileURL(join(overlay, 'network/client/unity-bridge-adapter.js')))

// The connection's tables, under the names the generated client really gives
// them: a cast in the adapter hides a wrong one from the compiler, and a name
// made up here would hide it from this test.
const generated = [...readFileSync(join(overlay, 'network/client/index.js'), 'utf8')
  .matchAll(/(\w+):\s*__table\(\{\s*name:\s*['"](\w+)['"]/g)].map(([, property, name]) => ({property, name}))
const leaps = ['walljump_rules', 'my_walljump'], rushes = ['sprint_skills', 'my_sprint', 'my_momentum'], slides = ['my_momentum'], rides = ['wallride_in_my_room'], feathers = ['feather_rules', 'my_feather'], floats = ['feathers_in_my_room'], falls = ['fall_rules'],
  loads = ['my_loading'], moves = ['npc_moves_in_my_room'], gear = ['gear_in_my_room'], blows = ['blows_in_my_room'], newer = ['sprint_rules', 'wallrun_rules', 'my_wallrun', ...leaps, ...rushes, ...feathers, ...moves, ...rides, ...floats, ...falls, ...loads, ...gear, ...blows]
for (const name of newer) assert(generated.some(t => t.name === name), 'the generated client has the ' + name + ' view')
for (const t of generated) assert.equal(typeof api[t.property], 'function', 'the module exports the view behind ' + t.property)

// Every name the adapter asks the connection for that the generated client hasn't got.
const unknown = new Set()

globalThis.location = {protocol: 'https:', host: 'fixture.invalid', pathname: '/fixture'}
let micros = 1_000_000n
const listeners = new Set()

// Identities compare with isEqual and print as hex, as SpacetimeDB's do.
const ids = {}
const identity = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return name }}

function connection(name, older) {
  const ctx = client(identity(name))
  Object.defineProperty(ctx, 'timestamp', {get: () => ({microsSinceUnixEpoch: micros})})
  const changed = () => { for (const f of [...listeners]) f() }
  const table = view => ({
    iter: () => (connected ? view(ctx) : [])[Symbol.iterator](),
    onInsert: f => listeners.add(f), onDelete: f => listeners.add(f), onUpdate: f => listeners.add(f),
    removeOnInsert: f => listeners.delete(f), removeOnDelete: f => listeners.delete(f),
    removeOnUpdate: f => listeners.delete(f),
  })
  const call = fn => args => {
    if (!connected) return Promise.reject(new Error('not connected'))
    try { fn(ctx, args) } catch (e) {
      return Promise.reject(Object.assign(new Error(e.message), {name: 'SenderError'}))
    } finally { changed() }
    return Promise.resolve()
  }
  let connected = true, closed
  // The server answers in order: the subscriptions, sent first, apply before
  // the join commits, so the room's rows reach them as inserts.
  const reducers = {joinRoom: async args => { await new Promise(r => setTimeout(r, 0)); return call(api.joinRoom)(args) }}
  const conn = {
    ctx, reducers,
    db: new Proxy(Object.fromEntries(generated.filter(t => !older?.includes(t.name)).map(t => [t.property, table(api[t.property])])),
      {get(tables, name) { if (!generated.some(t => t.property === name)) unknown.add(name); return tables[name] }}),
    subscriptionBuilder() {
      let applied, ended = false
      const b = {onApplied(f) { applied = f; return b }, onError() { return b },
        subscribe() {
          queueMicrotask(() => { if (connected) applied?.() })
          return {unsubscribe() { ended = true }, isEnded: () => ended}
        }}
      return b
    },
    disconnect() {
      if (!connected) return
      connected = false
      api.leave(ctx)
      closed?.()
    },
  }
  const builder = {withUri() { return builder }, withDatabaseName() { return builder },
    withToken() { return builder }, onConnectError() { return builder },
    onConnect(f) { builder.connected = f; return builder }, onDisconnect(f) { closed = f; return builder },
    build() { queueMicrotask(() => builder.connected(conn, identity(name), 'fixture-only')); return conn }}
  return {conn, builder}
}

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)) }

const streams = ['Swings', 'Strikes', 'Attacks', 'Gear', 'Blows']
async function player(name, onlineAction, older) {
  const {conn, builder} = connection(name, older)
  const bridge = make({builder: () => builder})
  const out = {conn, errors: [], frames: [], sprint: undefined, wallrun: undefined, feather: undefined, fall: undefined, loading: [], motion: [], npcs: [], creatures: []}
  const options = {gameObject: name, database: 'fixture', uri: 'wss://other.invalid', onlineAction,
    onConnected() { bridge.joinRoom(name, 'alpha') }, onSnapshot() {}, onMotion(frame) { out.motion.push(frame.rows) }, onWindow() {},
    onError(e) { out.errors.push(e); bridge.disconnect(name) }}
  for (const s of streams) options['on' + s] = ({roomId, rows, initial}) => out.frames.push({s, roomId, rows, initial})
  options.onSprint = frame => { out.sprint = frame }
  options.onWallrun = frame => { out.wallrun = frame }
  options.onFeather = frame => { out.feather = frame }
  options.onFall = frame => { out.fall = frame }
  options.onLoading = frame => { out.loading.push(frame.rows) }
  options.onMeleeTimings = frame => { out.timings = frame }
  // The rest of what a page may ask for, so that every table is looked for.
  options.onNpcs = frame => { out.npcs.push(frame.rows); out.creatures.push(frame.creature) }
  for (const on of ['Shots', 'Items', 'Hits', 'Blocks', 'Land', 'Towns']) options['on' + on] = () => {}
  bridge.connect(options)
  await settle()
  assert.deepEqual(out.errors, [])
  assert(db.player.identity.find(conn.ctx.sender), name + ' is in the room')
  return out
}
const seqs = (p, s, initial) => p.frames.filter(f => f.s === s && f.initial === initial).flatMap(f => f.rows.map(r => r.seq ?? r.swing))
const since = p => { p.frames.length = 0 }

// One swing, whose crescent met something, and an NPC's: what each leaves behind.
const swung = (who, seq) => {
  const row = {identity: who.conn.ctx.sender, roomId: 'alpha', seq, side: 'rl', arc: 60, stop: 60, reason: 'end', fx: 0, fz: 1, hits: 1, weapon: 'sword'}
  if (db.swing.identity.find(row.identity)) db.swing.identity.update(row); else db.swing.insert(row)
  const by = row.identity.toHexString(), id = by + ':0'
  db.strike.id.delete(id)
  db.strike.insert({id, roomId: 'alpha', by, swing: seq, place: 0, target: 'npc:x', outcome: 'hit', x: 0, z: 1, y: 0})
  db.attack.key.delete('npc:x')
  db.attack.insert({key: 'npc:x', roomId: 'alpha', target: 'npc', who: 'x', seq, phase: 'strike', delay: 0n, windup: 0n, weapon: 'sword', side: 'rl', arc: 60,
    startsAt: 0n, strikeAt: 0n, ax: 0, az: 0, strafe: 0, queued: 0, qax: 0, qaz: 0, qstrafe: 0})
  db.gear.key.delete('npc:x')
  db.gear.insert({key: 'npc:x', roomId: 'alpha', target: 'npc', who: 'x', seq, kind: 'draw', item: 'sword', other: '', takes: 300_000n, until: 0n, hidden: false})
  for (const place of [0, 1]) db.blow.id.delete('npc:x/' + place)
  db.blow.insert({id: 'npc:x/' + seq % 2, key: 'npc:x', roomId: 'alpha', target: 'npc', who: 'x', seq, part: 'off', weapon: 'sword', outcome: 'miss', swing: seq})
  for (const f of [...listeners]) f()
}

const host = await player('H', 'host')
for (const s of streams) assert(host.frames.some(f => f.s === s && f.initial && !f.rows.length), 'a quiet room says there is nothing standing: ' + s)
assert(!host.frames.some(f => !f.initial), 'and nothing new')
assert.deepEqual(host.sprint, {rows: [{speed: 6, recovery: 350_000, builds: true, sprint: 1, acceleration: 0, juke: 0, turnRate: 20}]}, 'the page hears how sprinting works here, and by which skills')
assert.deepEqual(host.wallrun, {rows: [{seconds: 3, damper: .25, leapUp: 7.5, leapOut: 5, leapPush: 6, leapGrace: 3}]}, 'and how wallrunning does, and leaping off a wall')
assert.deepEqual(host.feather, {rows: [{seconds: 2.5}]}, 'and for how long they feather')
assert.deepEqual(host.fall, {rows: [{safe: 11, full: 20, damage: 4, curve: 1.5}]}, 'and what a landing takes')
const timings = api.meleeTimingsView(host.conn.ctx).map(r => ({weapon: r.weapon, windup: Number(r.windup), active: Number(r.active), recovery: Number(r.recovery)}))
assert(timings.some(r => r.weapon === '*') && timings.length > 2)
assert.deepEqual(host.timings, {rows: timings}, 'and how long each weapon\'s swing takes')
since(host); swung(host, 1); await settle()
assert.deepEqual(host.frames.find(f => f.s === 'Gear').rows, [{key: 'npc:x', roomId: 'alpha', target: 'npc', who: 'x', seq: 1, kind: 'draw', item: 'sword', other: '', takes: 300_000}], 'what an NPC draws comes as anybody\'s does')
assert.deepEqual(host.frames.find(f => f.s === 'Blows').rows, [{id: 'npc:x/1', key: 'npc:x', roomId: 'alpha', target: 'npc', who: 'x', seq: 1, part: 'off', weapon: 'sword', outcome: 'miss', swing: 1}], 'and what it struck with, though it met nobody')
for (const s of streams) {
  assert.deepEqual([seqs(host, s, false), seqs(host, s, true)], [[1], []], 'the first swing is new: ' + s)
  assert.equal(host.frames.filter(f => f.s === s).length, 1, 'one frame of each for one transaction: ' + s)
}

// Someone joins after it, someone else swings while they are there.
const late = await player('L', 'join')
for (const s of streams) {
  assert.deepEqual(seqs(late, s, false), [], 'nothing old is new to a late joiner: ' + s)
  assert.deepEqual(new Set(seqs(late, s, true)), new Set([1]), 'they are told where things stand: ' + s)
}
since(host); since(late); swung(host, 2); await settle()
for (const p of [host, late]) for (const s of streams)
  assert.deepEqual([seqs(p, s, false), seqs(p, s, true)], [[2], []], 'the next swing is new to everyone, once: ' + s)

// The connection drops and comes back.
late.conn.disconnect(); await settle()
const back = await player('L', 'join')
for (const s of streams) assert.deepEqual(seqs(back, s, false), [], 'nothing old is new after a reconnect: ' + s)
since(back); swung(host, 3); await settle()
for (const s of streams) assert.deepEqual(seqs(back, s, false), [3], 'and the next one is: ' + s)
assert.deepEqual(back.sprint, host.sprint); assert.deepEqual(back.wallrun, host.wallrun); assert.deepEqual(back.feather, host.feather); assert.deepEqual(back.fall, host.fall)

// Used wallrun ticks come in the player's own motion row and nobody else's, in
// the frame of the tick that used them, and so does having them all back.
const ran = p => p.motion.at(-1).map(r => [r.identity, r.wallran, r.kick]).sort()
const uses = (used, kick) => { // a tick of the host's, in one transaction
  const key = 'player:' + host.conn.ctx.sender.toHexString(), row = db.motion.identity.find(host.conn.ctx.sender)
  if (!used) db.wallrun.key.delete(key)
  else if (db.wallrun.key.find(key)) db.wallrun.key.update({key, roomId: 'alpha', used})
  else db.wallrun.insert({key, roomId: 'alpha', used})
  db.walljump.key.delete(key)
  if (kick) db.walljump.insert({key, roomId: 'alpha', kick})
  db.motion.identity.update({...row, sequence: row.sequence + 1})
  for (const f of [...listeners]) f()
}
for (const [used, kick] of [[1, 32], [2, 32], [22, 50], [22, 0], [0, 0]]) {
  host.motion.length = back.motion.length = 0
  uses(used, kick); await settle()
  assert.equal(host.motion.length, 1, 'one frame for one transaction')
  assert.deepEqual(ran(host), [['H', used, kick], ['L', 0, 0]]); assert.deepEqual(ran(back), [['H', 0, 0], ['L', 0, 0]], 'nobody else is told')
}
// What somebody does on a wall everybody in the room is told, in the row they
// move by and in the same frame, and that they have left it.
const onWall = (row) => [row.ride, row.rideWall, row.leaps]
const riding = p => p.motion.at(-1).map(r => [r.identity, ...onWall(r)]).sort()
for (const [ride, ...is] of [[9, 1, 2, 0], [10, 2, 2, 0], [32, 0, 0, 1], [0, 0, 0, 0]]) {
  host.motion.length = back.motion.length = 0
  const key = 'player:' + host.conn.ctx.sender.toHexString(), row = db.motion.identity.find(host.conn.ctx.sender)
  db.wallride.key.delete(key)
  if (ride) db.wallride.insert({key, roomId: 'alpha', ride})
  db.motion.identity.update({...row, sequence: row.sequence + 1})
  for (const f of [...listeners]) f()
  await settle()
  for (const p of [host, back]) {
    assert.equal(p.motion.length, 1, 'one frame for one transaction')
    assert.deepEqual(riding(p), [['H', ...is], ['L', 0, 0, 0]], 'everybody is told what it does on a wall')
  }
}
// So everybody is told the feather ticks it has used.
const floated = p => p.motion.at(-1).map(r => [r.identity, r.feathered]).sort()
for (const used of [1, 2, 0]) {
  host.motion.length = back.motion.length = 0
  const key = 'player:' + host.conn.ctx.sender.toHexString(), row = db.motion.identity.find(host.conn.ctx.sender)
  db.feather.key.delete(key)
  if (used) db.feather.insert({key, roomId: 'alpha', used})
  db.motion.identity.update({...row, sequence: row.sequence + 1})
  for (const f of [...listeners]) f()
  await settle()
  assert.equal(host.motion.length, 1, 'one frame for one transaction')
  assert.equal(back.motion.length, 1, 'and one for whoever else is there')
  for (const p of [host, back]) assert.deepEqual(floated(p), [['H', used], ['L', 0]], 'everybody is told')
}
// How fast it sprints comes to it alone and where to, until it stops, and how fast and where
// to it really went on its feet, which it does walking too.
const runs = p => p.motion.at(-1).map(r => [r.identity, r.pace, r.way, r.speed, r.course]).sort()
for (const [pace, way, speed, course] of [[1_500_000, -90_000, 1_500_244, -90_000], [1_518_750, -90_000, 911_000, 180_000], [0, 0, 1_000_000, 45_000], [500_000, 45_000, 0, 0], [0, 0, 0, 0]]) {
  host.motion.length = back.motion.length = 0
  const key = 'player:' + host.conn.ctx.sender.toHexString(), row = db.motion.identity.find(host.conn.ctx.sender)
  db.rush.key.delete(key); db.momentum.key.delete(key)
  if (pace) db.rush.insert({key, roomId: 'alpha', pace, way, at: micros})
  if (speed) db.momentum.insert({key, roomId: 'alpha', speed, course, at: micros})
  db.motion.identity.update({...row, sequence: row.sequence + 1})
  for (const f of [...listeners]) f()
  await settle()
  assert.equal(host.motion.length, 1, 'one frame for one transaction')
  assert.deepEqual(runs(host), [['H', pace, way, speed, course], ['L', 0, 0, 0, 0]]); assert.deepEqual(runs(back), [['H', 0, 0, 0, 0], ['L', 0, 0, 0, 0]], 'nobody else is told')
}
// What it has to load, and how far that is, comes to it alone too, in the one
// frame that its motion row comes in, as numbers.
assert.deepEqual([host.loading.at(-1), back.loading.at(-1)], [[], []], 'nothing in hand has to be loaded')
for (const [has, phase, loaded] of [[true, '', false], [true, 'release', false], [true, 'loaded', true], [true, 'strike', false], [false, '', false]]) {
  host.loading.length = back.loading.length = host.motion.length = 0
  const key = 'player:' + host.conn.ctx.sender.toHexString(), row = db.motion.identity.find(host.conn.ctx.sender)
  db.loading.key.delete(key); db.attack.key.delete(key)
  if (has) db.loading.insert({key, roomId: 'alpha', weapon: 'crossbow', part: .4, takes: 1_500_000n, cools: 300_000n, loaded})
  if (phase) db.attack.insert({key, roomId: 'alpha', target: 'player', who: 'H', seq: 1, phase, delay: 0n, windup: 1_500_000n, weapon: 'crossbow', side: 'shot', arc: 0,
    startsAt: 0n, strikeAt: 0n, ax: 0, az: 0, strafe: 0, queued: 0, qax: 0, qaz: 0, qstrafe: 0})
  db.motion.identity.update({...row, sequence: row.sequence + 1})
  for (const f of [...listeners]) f()
  await settle()
  assert.equal(host.motion.length, 1)
  assert.deepEqual(host.loading, [has ? [{weapon: 'crossbow', part: .4, takes: 1_500_000, cools: 300_000, loading: phase === 'release', loaded}] : []], 'one frame for one transaction')
  assert.deepEqual(back.loading.at(-1), [], 'nobody else is told')
}
// An NPC's row says how it moves, in the one frame of the tick, and that it
// only stands or walks once it does.
const spot = (vy, crouch, grip) => {
  const body = {key: 'n', roomId: 'alpha', x: 1.25, z: 2, y: vy ? 1.5 : 0, vy, crouch, grip, readyAt: 0n, downUntil: 0n, equipment: '', side: ''}
  if (db.npcBody.key.find('n')) db.npcBody.key.update(body)
  else { db.npc.insert({key: 'n', roomId: 'alpha', creature: 'slime', stance: 'neutral', x: 1, z: 2, health: 3, revision: 0, spawn: 'n'}); db.npcBody.insert(body) }
  for (const f of [...listeners]) f()
}
const doing = p => { const n = p.npcs.at(-1).find(r => r.key === 'n'); return [n.walks, n.px, n.y, n.vy, n.crouch, n.grip] }
for (const [vy, crouch, grip] of [[0, false, 0], [6.5, false, 0], [-3, true, 0], [0, false, 11], [0, false, 0]]) {
  host.npcs.length = back.npcs.length = 0
  spot(vy, crouch, grip); await settle()
  for (const p of [host, back]) {
    assert.equal(p.npcs.length, 1, 'one frame for one transaction')
    assert.deepEqual(doing(p), [true, 1.25, vy ? 1.5 : 0, vy, crouch, grip], 'an NPC moves as it does')
  }
}
// The room's creature comes beside them in the same frame once it has a body, and is none of them.
for (const p of [host, back]) assert.equal(p.creatures.at(-1), undefined)
const kept = db.entity.roomId.find('alpha'), slime = {roomId: 'alpha', x: 4, z: 2, health: 3, revision: 7}
if (kept) db.entity.roomId.update(slime); else db.entity.insert(slime)
for (const [vy, crouch] of [[0, false], [-3, false]]) {
  db.entityBody.roomId.delete('alpha'); db.entityBody.insert({roomId: 'alpha', x: 4.25, z: 2, y: 1.5, vy, crouch, grip: 0})
  host.npcs.length = back.npcs.length = 0; for (const f of [...listeners]) f()
  await settle()
  for (const p of [host, back]) {
    assert.equal(p.npcs.length, 1); assert(!p.npcs.at(-1).some(r => r.key === 'creature:alpha'))
    assert.deepEqual(p.creatures.at(-1), {key: 'creature:alpha', roomId: 'alpha', walks: true, px: 4.25, pz: 2, y: 1.5, vy, crouch, grip: 0}, 'the creature where it stands')
  }
}
db.entityBody.roomId.delete('alpha'); if (kept) db.entity.roomId.update(kept); else db.entity.roomId.delete('alpha')
// And what it does on a wall, by the same view.
db.wallride.insert({key: 'npc:n', roomId: 'alpha', ride: 38}); spot(-1, false, 0); await settle()
for (const p of [host, back]) assert.deepEqual(onWall(p.npcs.at(-1).find(r => r.key === 'n')), [2, 1, 1])
const before = await player('W', 'join', rides)
assert.deepEqual(onWall(before.npcs.at(-1).find(r => r.key === 'n')), [0, 0, 0], 'an older server has no such view')
before.conn.disconnect(); db.wallride.key.delete('npc:n'); await settle()
// So is how long it has feathered.
const used = p => p.npcs.at(-1).find(r => r.key === 'n').feathered
for (const n of [1, 3, 0]) {
  host.npcs.length = back.npcs.length = 0
  db.feather.key.delete('npc:n'); if (n) db.feather.insert({key: 'npc:n', roomId: 'alpha', used: n})
  spot(n ? -n : 0, false, 0); await settle()
  for (const p of [host, back]) assert.deepEqual([p.npcs.length, used(p)], [1, n], 'one frame, with its ticks')
}
// An older server tells a player its own ticks and nobody else's.
const lone = await player('O', 'join', floats)
for (const key of ['npc:n', 'player:H', 'player:O']) db.feather.insert({key, roomId: 'alpha', used: 4})
spot(-1, false, 0); await settle()
assert.deepEqual([used(lone), floated(lone)], [0, [['H', 0], ['L', 0], ['O', 4]]])
assert.deepEqual([used(host), floated(host)], [4, [['H', 4], ['L', 0], ['O', 4]]])
lone.conn.disconnect(); for (const key of ['npc:n', 'player:H']) db.feather.key.delete(key); spot(0, false, 0); await settle()
// A server from before that says only where they are.
spot(6.5, true, 0); await settle()
const still = await player('S', 'join', moves)
assert.deepEqual(doing(still), [true, 1.25, 1.5, 0, false, 0])
still.conn.disconnect(); await settle()
// A server from before sprints built up gives one speed.
const flat = await player('F', 'join', rushes)
assert.deepEqual(flat.sprint, {rows: [{speed: 6, recovery: 350_000, builds: false, sprint: 0, acceleration: 0, juke: 0, turnRate: 0}]})
assert(flat.motion.at(-1).every(r => r.pace === 0 && r.way === 0 && r.speed === 0 && r.course === 0))
flat.conn.disconnect(); await settle()
// One from before slides along the ground says how a sprint builds up all the same.
{
  const firm = await player('G', 'join', slides), key = 'player:G'
  db.rush.insert({key, roomId: 'alpha', pace: 1_500_000, way: 90_000, at: micros}); db.momentum.insert({key, roomId: 'alpha', speed: 1_500_000, course: 90_000, at: micros})
  for (const f of [...listeners]) f()
  await settle()
  assert.deepEqual(firm.sprint, host.sprint); assert.deepEqual(runs(firm).find(r => r[0] === 'G'), ['G', 1_500_000, 90_000, 0, 0])
  firm.conn.disconnect(); await settle()
}
// A server from before leaps off a wall still says how to wallrun, and one from
// before all of these has no such views.
const plain = await player('P', 'join', leaps)
assert.deepEqual(plain.wallrun, {rows: [{seconds: 3, damper: .25, leapUp: 0, leapOut: 0, leapPush: 0, leapGrace: 0}]})
assert(plain.motion.at(-1).every(r => r.kick === 0))
plain.conn.disconnect(); await settle()
// One from before feathering says all the rest.
const heavy = await player('Q', 'join', feathers)
assert.deepEqual([heavy.sprint, heavy.wallrun, heavy.feather], [host.sprint, host.wallrun, undefined])
assert(heavy.motion.at(-1).every(r => r.feathered === 0))
heavy.conn.disconnect(); await settle()
// One from before anybody was told what a fall takes, too.
const soft = await player('R', 'join', falls)
assert.deepEqual([soft.sprint, soft.wallrun, soft.feather, soft.fall], [host.sprint, host.wallrun, host.feather, undefined])
soft.conn.disconnect(); await settle()
// One from before anything was loaded, too.
const light = await player('G', 'join', loads)
assert.deepEqual([light.sprint, light.wallrun, light.feather, light.loading], [host.sprint, host.wallrun, host.feather, []])
light.conn.disconnect(); await settle()
// One from before blows, too.
const quiet = await player('S', 'join', blows)
since(quiet); swung(host, 5); await settle()
assert(!quiet.frames.some(f => f.s === 'Blows')); for (const s of streams.slice(0, -1)) assert.deepEqual(seqs(quiet, s, false), [5], s)
quiet.conn.disconnect(); await settle()
const old = await player('O', 'join', newer)
assert.deepEqual([old.sprint, old.wallrun, old.feather, old.fall, old.loading], [undefined, undefined, undefined, undefined, []])
assert(!old.frames.some(f => f.s === 'Gear') && old.frames.some(f => f.s === 'Attacks'), 'a server from before gear changes tells the rest')
assert(old.motion.at(-1).every(r => r.wallran === 0 && r.kick === 0 && r.feathered === 0 && r.pace === 0 && r.speed === 0))
assert.deepEqual([...unknown], [], 'every table the adapter reads is in the generated client')
console.log('combat bridge: a room\'s standing swings, strikes, attacks, gear changes and blows are initial to whoever joins or comes back, each later one is new once, the sprint, the wallrun, the leap off a wall, feathering, what a fall takes and what has to be loaded are known where there are any, and so is each weapon\'s swing; every table it reads is a generated one')
