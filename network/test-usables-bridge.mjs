// NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/test-usables-bridge.mjs ABS_OVERLAY
// (the overlay from tools/build-network-overlay.mjs.)
//
// Using items through the emitted Unity adapter, over the world module's real
// reducers and views (in-memory tables, no server), with
// network/world/fixtures/usables.json in fixtures/item-rules.ts. The host drinks
// a potion from a quick slot: Unity gets the answer, the charge that is missing
// and the use, item ids as strings and only on the player's own row; asking for
// another item than the one that is there is answered 'changed'. Then an old
// world server, with none of the views, and one with some of them: whatever is
// there is sent, and nothing is a session error.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL, fileURLToPath} from 'node:url'
import {join, dirname} from 'node:path'
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
const [overlay] = process.argv.slice(2)
assert(overlay, 'usage: node network/test-usables-bridge.mjs OVERLAY')
const require = createRequire(import.meta.url)
const ts = require('typescript')
const here = dirname(fileURLToPath(import.meta.url))

const out = mkdtempSync(join(tmpdir(), 'usables-bridge-')), read = p => readFileSync(join(here, 'world', p), 'utf8')
const potion = JSON.parse(read('fixtures/usables.json')).items.find(e => e.id === 'healing_draught')
writeFileSync(join(out, 'World.json'), JSON.stringify({...JSON.parse(read('../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/World.json')), usables: [potion]}))
require('./world/stage.cjs').stage(out, {rules: join(here, 'world/fixtures/item-rules.ts'), world: join(out, 'World.json')})
const program = ts.createProgram(['survey', 'walk', 'items', 'rules', 'usables', 'effects'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const {api, client, db} = require('./world/test-module.cjs')(out)
const {createStaticVoidSpacetimeBridge: make} =
  await import(pathToFileURL(join(overlay, 'network/client/unity-bridge-adapter.js')))

globalThis.location = {protocol: 'https:', host: 'fixture.invalid', pathname: '/fixture'}
let micros = 1_000_000n
const listeners = new Set(), subscriptions = [], ids = {}
const identity = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return name }}
const VIEWS = {myCharges: 'my_charges', myUse: 'my_use', usesInMyRoom: 'uses_in_my_room', conditionsInMyRoom: 'conditions_in_my_room', trapsInMyRoom: 'traps_in_my_room', fieldsInMyRoom: 'fields_in_my_room', tiesInMyRoom: 'ties_in_my_room'}
VIEWS.likenessesInMyRoom = 'likenesses_in_my_room'

function connection(name, without) {
  const ctx = client(identity(name))
  Object.defineProperty(ctx, 'timestamp', {get: () => ({microsSinceUnixEpoch: micros})})
  const changed = () => { for (const f of [...listeners]) f() }
  const table = view => ({iter: () => (connected ? view(ctx) : [])[Symbol.iterator](),
    onInsert: f => listeners.add(f), onDelete: f => listeners.add(f), onUpdate: f => listeners.add(f),
    removeOnInsert: f => listeners.delete(f), removeOnDelete: f => listeners.delete(f), removeOnUpdate: f => listeners.delete(f)})
  let connected = true, closed
  const reducers = {}
  for (const r of ['joinRoom', 'moveIntent', 'walkIntent', 'actionIntent', 'pickUp', 'moveItem', 'dropItem', 'setKit', 'setDrawn', 'setGrip', 'useIntent'])
    if (!without.includes(r)) reducers[r] = args => {
      if (!connected) return Promise.reject(new Error('not connected'))
      try { api[r](ctx, args) } catch (e) { return Promise.reject(Object.assign(new Error(e.message), {name: 'SenderError'})) } finally { changed() }
      return Promise.resolve()
    }
  const conn = {ctx, reducers,
    db: new Proxy({}, {get: (made, view) => without.includes(view) || typeof api[view] !== 'function' ? undefined : made[view] ??= table(api[view])}),
    subscriptionBuilder() {
      let applied, failed, ended = false
      const b = {onApplied(f) { applied = f; return b }, onError(f) { failed = f; return b },
        subscribe(sql) {
          subscriptions.push({name, sql})
          // The client was generated with every view; a server may still lack one.
          const lacks = sql.some(q => without.some(w => w.startsWith('server:') && q.endsWith(' ' + w.slice(7))))
          queueMicrotask(() => { if (connected) lacks ? failed?.() : applied?.() })
          return {unsubscribe() { ended = true }, isEnded: () => ended}
        }}
      return b
    },
    disconnect() { if (!connected) return; connected = false; api.leave(ctx); closed?.() }}
  const builder = {withUri() { return builder }, withDatabaseName() { return builder }, withToken() { return builder }, onConnectError() { return builder },
    onConnect(f) { builder.connected = f; return builder }, onDisconnect(f) { closed = f; return builder },
    build() { queueMicrotask(() => builder.connected(conn, identity(name), 'fixture-only')); return conn }}
  return {conn, builder}
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)) }

async function player(name, onlineAction, without = []) {
  const {conn, builder} = connection(name, without), bridge = make({builder: () => builder})
  const out = {conn, bridge, errors: [], uses: [], answers: []}
  bridge.connect({gameObject: name, database: 'fixture', uri: 'wss://other.invalid', onlineAction,
    onConnected() { bridge.joinRoom(name, 'alpha') }, onSnapshot() {}, onMotion() {}, onWindow() {},
    onItems(frame) { out.items = frame }, onCharges(frame) { out.charges = frame }, onUseAnswer(frame) { out.answers.push(frame) },
    onUses(frame) { out.uses.push(frame) }, onConditions(frame) { out.conditions = frame }, onTraps(frame) { out.traps = frame }, onFields(frame) { out.fields = frame }, onTies(frame) { out.ties = frame },
    onLikenesses(frame) { out.likenesses = frame },
    onError(e) { out.errors.push(e); bridge.disconnect(name) }})
  await settle()
  return out
}
const last = a => a[a.length - 1]

const host = await player('H', 'host'), guest = await player('G', 'join')
for (const [p, name] of [[host, 'H'], [guest, 'G']]) {
  assert.deepEqual(p.errors, [])
  for (const sql of Object.values(VIEWS)) assert(subscriptions.some(s => s.name === name && s.sql.length === 1 && s.sql[0] === 'SELECT * FROM ' + sql), sql + ' on a subscription of its own')
  assert.deepEqual([p.uses[0], p.charges, p.conditions, p.traps, p.fields, p.ties], [{roomId: 'alpha', rows: [], initial: true}, {roomId: 'alpha', rows: []}, {roomId: 'alpha', rows: []}, {roomId: 'alpha', rows: []}, {roomId: 'alpha', rows: []}, {roomId: 'alpha', rows: []}])
}
assert.deepEqual([host.likenesses, guest.likenesses], [{roomId: 'alpha', rows: []}, {roomId: 'alpha', rows: []}])
const row = [...db.item.iter()][0], me = db.player.identity.find(host.conn.ctx.sender)
const [first, second] = ['quick:0', 'pack:0'].map(slot => db.item.insert({...row, id: 0n, def: 'healing_draught', owner: 'H', slot}).id)
db.player.identity.update({...me, health: me.health - 1})
const sequence = () => db.player.identity.find(host.conn.ctx.sender).actionSeq + 1

// Another item than the one that is there, malformed requests, then the right one.
host.bridge.useIntent('H', sequence(), 0, String(second), 0, 0, 1000); await settle()
assert.deepEqual([last(host.answers).answer, last(host.answers).now, last(host.answers).roomId], ['changed', Number(micros), 'alpha'])
const asked = host.answers.length
host.bridge.useIntent('H', sequence(), 0, 'not-a-number', 0, 0, 1000); host.bridge.useIntent('H', sequence(), 0, '', 0, 0, 1000); await settle()
assert.equal(host.answers.length, asked, 'malformed requests never reach the server')
assert(!host.uses.some(f => f.rows.length) && !guest.uses.some(f => f.rows.length), 'nobody sees a refused use')
const at = sequence()
host.bridge.useIntent('H', at, 0, String(first), 0, 0, 1000); await settle()
assert.deepEqual([last(host.answers).answer, last(host.answers).sequence], ['', at])
const shown = {who: 'player:H', seq: 1, item: String(first), slot: 'quick:0', def: 'healing_draught', motion: 'drink', phase: 'cast', castMicros: 800_000, recoverMicros: 300_000}
const seen = p => { const {x, y, z, ...use} = last(p.uses).rows[0]; assert([x, y, z].every(Number.isFinite)); assert.equal(last(p.uses).initial, false); return use }
assert.deepEqual(seen(host), shown)
assert.deepEqual(seen(guest), {...shown, item: '', slot: ''}, "which one of the host's it is stays theirs")
assert.deepEqual(host.charges.rows, [], 'nothing is spent before it takes effect')

// Another of the same kind put in its place meanwhile: broken, for both to see.
host.bridge.moveItem('H', String(second), 'quick:0'); await settle()
assert.deepEqual(seen(host), {...shown, phase: 'broken'}); assert.deepEqual(seen(guest), {...shown, item: '', slot: '', phase: 'broken'})
assert.deepEqual(host.charges.rows, [], 'and no charge of either is spent')

// Charges as numbers, and what somebody has, as the server saved them.
const full = micros + 25_000_000n
db.usableCharge.insert({id: 'item:' + first, full, owner: ''}); db.condition.insert({id: 'player:G burning', key: 'player:G', is: 'burning', by: 'player:H', until: full, left: 0, nextAt: full, resting: false})
host.bridge.setKit('H', 1); await settle()
assert.deepEqual(host.charges.rows, [{id: String(first), max: 4, every: 10_000_000, full: Number(full)}])
assert.deepEqual(host.conditions.rows, [{who: 'player:G', is: 'burning', until: Number(full), left: 0}])
assert.deepEqual(guest.charges.rows, [], "nobody else's charges")

// Whose likeness an NPC is, for both to draw it by.
const likeness = db.likeness.insert({key: 'alpha/likeness:7', roomId: 'alpha', of: 'player:H', act: 'stand', ax: 0, az: 0, until: full, restsTill: 0n})
db.npcBody.insert({key: likeness.key, roomId: 'alpha', x: me.x, z: me.z, y: 0, vy: 0, crouch: false, grip: 0, readyAt: 0n, downUntil: 0n, equipment: '', side: ''})
host.bridge.setKit('H', 0); await settle()
for (const p of [host, guest]) assert.deepEqual(p.likenesses.rows, [{key: 'alpha/likeness:7', of: 'player:H'}])
db.likeness.key.delete(likeness.key); db.npcBody.key.delete(likeness.key); host.bridge.setKit('H', 1); await settle()
assert.deepEqual([host.likenesses.rows, guest.likenesses.rows], [[], []], 'and nobody once it is gone')

// A ring that will go off and an aura: as the server goes by them, in plain numbers.
const area = {roomId: 'alpha', def: 'healing_draught', key: 'player:H', faction: '', sparing: false, x: 1.5, y: 0.25, z: -2, dx: 0, dz: 0, radius: 3, length: 0, nextAt: full, until: full, met: ''}
const [ring, aura] = ['spot', 'aura'].map(kind => db.field.insert({...area, id: 0n, kind}))
host.bridge.setKit('H', 0); await settle()
const told = {def: 'healing_draught', who: 'player:H', x: 1.5, y: 0.25, z: -2, dx: 0, dz: 0, radius: 3, length: 0, until: Number(full)}
for (const p of [host, guest]) assert.deepEqual(p.fields, {roomId: 'alpha', rows: [{...told, id: String(ring.id), kind: 'spot', at: Number(full)}, {...told, id: String(aura.id), kind: 'aura', at: 0}]})
db.field.id.delete(ring.id); db.field.id.delete(aura.id); host.bridge.setKit('H', 1); await settle()
assert.deepEqual([host.fields.rows, guest.fields.rows], [[], []], 'and gone once they are over')

// A tie between the two: who made it, who the other is, and no area on the ground.
const tie = db.field.insert({...area, id: 0n, kind: 'tether', met: 'player:G'})
host.bridge.setKit('H', 0); await settle()
for (const p of [host, guest]) assert.deepEqual([p.ties, p.fields.rows], [{roomId: 'alpha', rows: [{id: String(tie.id), def: 'healing_draught', who: 'player:H', other: 'player:G', until: Number(full)}]}, []])
db.field.id.delete(tie.id); host.bridge.setKit('H', 1); await settle()
assert.deepEqual([host.ties.rows, guest.ties.rows], [[], []], 'and gone once it lets go')

// Older world servers.
const old = await player('O', 'join', ['useIntent', ...Object.keys(VIEWS)])
assert(!subscriptions.some(s => s.name === 'O' && s.sql.some(q => Object.values(VIEWS).some(v => q.endsWith(' ' + v)))), 'asks for no view that is not there')
old.bridge.useIntent('O', 1, 0, '1', 0, 0, 1000); await settle()
assert.deepEqual([old.errors, old.uses, old.answers], [[], [], []]); assert(old.items, 'and all else goes on')
old.bridge.disconnect('O'); await settle()
const some = await player('S', 'join', ['server:likenesses_in_my_room', 'server:traps_in_my_room', 'server:fields_in_my_room', 'server:ties_in_my_room', 'server:my_charges'])
assert.deepEqual([some.errors, some.traps, some.fields, some.ties, some.charges], [[], undefined, undefined, undefined, undefined]); assert.equal(some.likenesses, undefined); assert(some.uses[0].initial && some.conditions && some.items, 'one missing view takes no other with it')
for (const p of [host, guest]) assert.deepEqual(p.errors, [])
console.log('usables bridge: asked with the item shown, answered, seen by both, its id only by its player; a swap breaks it unspent; charges, conditions, areas, ties and likenesses; servers with none or some of the views')
