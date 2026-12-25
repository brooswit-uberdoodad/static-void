// NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/test-items-bridge.mjs ABS_OVERLAY
// (the overlay from tools/build-network-overlay.mjs.)
//
// Items through the emitted Unity adapter, over the world module's real
// reducers and views (in-memory tables, no server), with
// network/world/fixtures/item-rules.ts as the game's rules. Two players: the
// host picks up a sword, wields it in kit 1, draws it, swaps kits without
// drawing, drops it, and the guest picks it up. Both Unity sides see each step
// in their item frames (ids as strings), a refused request is not a session
// error, the sword is never in two places, and a failed call still ends the
// session. A game without onItems never subscribes to the item views.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join, dirname} from 'node:path'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
const [overlay] = process.argv.slice(2)
assert(overlay, 'usage: node network/test-items-bridge.mjs OVERLAY')
const require = createRequire(import.meta.url)
const ts = require('typescript')
const here = dirname(fileURLToPath(import.meta.url))

// The module with the item fixture as its rules, compiled as items.test.cjs does.
const out = mkdtempSync(join(tmpdir(), 'items-bridge-'))
require('./world/stage.cjs').stage(out, {rules: join(here, 'world/fixtures/item-rules.ts')})
const program = ts.createProgram(['survey', 'walk', 'items', 'rules'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const {api, client, db} = require('./world/test-module.cjs')(out)
const {createStaticVoidSpacetimeBridge: make} =
  await import(pathToFileURL(join(overlay, 'network/client/unity-bridge-adapter.js')))

globalThis.location = {protocol: 'https:', host: 'fixture.invalid', pathname: '/fixture'}
let micros = 1_000_000n
const listeners = new Set()
const subscriptions = []

// Identities compare with isEqual and print as hex, as SpacetimeDB's do.
const ids = {}
const identity = name => ids[name] ??= {name, isEqual(o) { return o === this }, toHexString() { return name }}

function connection(name) {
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
  const reducers = {}
  for (const r of ['joinRoom', 'moveIntent', 'walkIntent', 'actionIntent', 'pickUp', 'moveItem', 'dropItem', 'setKit', 'setDrawn', 'setGrip', 'gatherIntent'])
    reducers[r] = call(api[r])
  const conn = {
    ctx, reducers,
    // Each view of the module that the adapter asks for, but those of `without`.
    without: [],
    db: new Proxy({}, {get: (made, view) => conn.without.includes(view) || typeof api[view] !== 'function' ? undefined : made[view] ??= table(api[view])}),
    subscriptionBuilder() {
      let applied, ended = false
      const b = {onApplied(f) { applied = f; return b }, onError() { return b },
        subscribe(sql) {
          subscriptions.push({name, sql})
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

// Unity's BrowserSessionMenu: any onError ends the session (Fail -> Disconnect).
async function player(name, onlineAction, withItems = true, before = () => {}) {
  const {conn, builder} = connection(name)
  before(conn)
  const bridge = make({builder: () => builder})
  const out = {conn, errors: [], trade: [], bridge, frames: 0}
  const options = {gameObject: name, database: 'fixture', uri: 'wss://other.invalid', onlineAction,
    onConnected() { bridge.joinRoom(name, 'alpha') }, onSnapshot() {}, onMotion() {}, onWindow() {},
    onError(e) { out.errors.push(e); bridge.disconnect(name) }}
  if (withItems) options.onItems = frame => { out.items = frame; out.frames++ }
  if (withItems) options.onTrade = frame => { out.trade.push(frame.lines) }
  bridge.connect(options)
  await settle()
  return out
}

const host = await player('H', 'host')
const guest = await player('G', 'join')
assert(db.player.identity.find(host.conn.ctx.sender) && db.player.identity.find(guest.conn.ctx.sender), 'both joined')
for (const p of [host, guest]) {
  assert.deepEqual(p.errors, [])
  assert(p.items, 'the item frame reaches Unity')
  assert.equal(p.items.roomId, 'alpha')
  assert.equal(p.items.items.filter(i => i.owner === '').length, 8, 'both see the ground items')
  for (const i of p.items.items) assert.match(i.id, /^[1-9][0-9]*$/, 'ids reach Unity as decimal strings')
}
const mine = (p, who, slot) => p.items.items.find(i => i.owner === who && i.slot === slot)
const ground = p => p.items.items.filter(i => i.owner === '')
const stance = (p, who) => p.items.stances.find(s => s.identity === who)
const sword = ground(host).find(i => i.def === 'sword' && i.z < 4)
const far = ground(host).find(i => i.def === 'sword' && i.z >= 4)

// Out of reach: refused, not a session error, nothing moves.
host.bridge.pickUp('H', far.id); await settle()
assert.deepEqual(host.errors, [], 'an item out of reach is not a session error')
assert(ground(host).some(i => i.id === far.id), 'the far sword stays on the ground')
// Malformed requests never reach the server.
host.bridge.pickUp('H', 'not-a-number'); host.bridge.moveItem('H', sword.id, 'x'.repeat(65)); host.bridge.setKit('H', 7)
await settle()
assert.deepEqual(host.errors, [])

host.bridge.pickUp('H', sword.id); await settle()
assert.equal(mine(host, 'H', 'pack:0')?.id, sword.id, 'the host sees the sword in their backpack')
assert(!guest.items.items.some(i => i.id === sword.id), 'the guest no longer sees it, and never sees the backpack')

host.bridge.moveItem('H', sword.id, 'kit0.mainHand'); await settle()
assert.equal(mine(guest, 'H', 'kit0.mainHand')?.def, 'sword', 'the guest sees the host wield it')
assert.equal(stance(guest, 'H')?.drawn, true, 'active kit is ready')
assert.equal(stance(guest, 'H')?.handsFree, false)

host.bridge.setDrawn('H', false); await settle()
assert.deepEqual([stance(guest, 'H').drawn, stance(guest, 'H').handsFree], [true, false], 'legacy holster inert: hands busy for everyone')
host.bridge.setGrip('H', true); await settle()
assert.equal(stance(guest, 'H').twoHanded, true, 'versatile sword in both hands')

// Swapping kits never draws: kit 2 is empty, so hands are free; back to kit 1
// keeps it holstered.
host.bridge.setDrawn('H', false); await settle()
host.bridge.setKit('H', 1); await settle()
assert.deepEqual([stance(guest, 'H').activeKit, stance(guest, 'H').drawn], [1, true])
host.bridge.setKit('H', 0); await settle()
assert.deepEqual([stance(guest, 'H').activeKit, stance(guest, 'H').drawn, stance(guest, 'H').handsFree], [0, true, false])

host.bridge.dropItem('H', sword.id); await settle()
assert(ground(guest).some(i => i.id === sword.id), 'the guest sees the sword on the ground')
guest.bridge.pickUp('G', sword.id); await settle()
assert.equal(mine(guest, 'G', 'pack:0')?.id, sword.id, 'the guest has it')
assert(!host.items.items.some(i => i.id === sword.id), 'and the host does not')
assert.equal([...db.item.iter()].filter(i => i.id === BigInt(sword.id)).length, 1, 'still one sword')
assert.deepEqual(host.errors, [])
assert.deepEqual(guest.errors, [])

// What is some of a resource comes with how many units it is, on the ground
// and in a backpack; any other item is one piece. A server from before that
// has every item as one piece, and nothing to gather with.
const stacked = BigInt(far.id)
db.stack.insert({id: stacked, roomId: 'alpha', amount: 40})
const old = await player('O', 'join', true, conn => { conn.without = ['stacksInMyRoom', 'myStacks']; delete conn.reducers.gatherIntent })
assert.equal(host.items.items.find(i => i.id === far.id).amount, 40, 'forty units on the ground')
assert.equal(host.items.items.find(i => i.id !== far.id).amount, 0, 'one piece')
assert.equal(old.items.items.find(i => i.id === far.id).amount, 0)
old.bridge.gatherIntent('O', 1, 0, 1000000); await settle()
assert.deepEqual(old.errors, [], 'an older server is asked nothing')
old.bridge.disconnect('O')
const carried = db.item.id.find(BigInt(sword.id)) // the guest's
db.stack.insert({id: carried.id, roomId: '', amount: 7})
guest.bridge.gatherIntent('G', 1000, 0, 1000000); await settle()
assert.equal(guest.items.items.find(i => i.id === sword.id).amount, 7, 'seven in the backpack')
assert.deepEqual(guest.errors, [], 'a stroke at nothing is not a session error')
assert(!host.items.items.some(i => i.amount === 7), 'and nobody else is told')

// What there is to deal in goes to whoever is dealing, whole each time and once
// for all that changes together; what they ask goes out as they were shown it.
// The world's towns are not in this one, so what is on offer is made up here.
let lines = []
const line = {key: 'sell wood 10', trader: 'alpha/ember#7', side: 'sell', kind: 'resource', what: 'wood', def: 'logs', n: 10, gold: 19, have: 40, want: 140, why: ''}
const asks = [], dealing = conn => {
  conn.db.tradeLines.iter = () => lines[Symbol.iterator]()
  for (const r of ['tradeWith', 'tradeIntent']) conn.reducers[r] = async p => { asks.push([r, p]); for (const f of [...listeners]) f() }
}
const dealer = await player('D', 'join', true, dealing)
assert.deepEqual(dealer.trade, [[]], 'dealing with nobody')
lines = [line, {...line, key: 'sell gems 10', what: 'gems', def: 'gems', gold: 0, have: 0, why: 'none'}]
dealer.bridge.tradeWith('D', 1, 'alpha/ember#7'); await settle()
assert.deepEqual(dealer.trade.slice(1), [lines], 'all of it, once')
dealer.bridge.tradeIntent('D', 2, 'wood', 'sell', 10, 19)
lines = []
dealer.bridge.tradeWith('D', 3, ''); await settle()
assert.deepEqual(asks, [['tradeWith', {sequence: 1, trader: 'alpha/ember#7'}], ['tradeIntent', {sequence: 2, what: 'wood', side: 'sell', n: 10, gold: 19}], ['tradeWith', {sequence: 3, trader: ''}]])
assert.deepEqual(dealer.trade.at(-1), [], 'and nothing once they turned away')
assert.deepEqual(dealer.errors, [])
dealer.bridge.disconnect('D')
const early = await player('E', 'join', true, conn => { conn.without = ['tradeLines']; delete conn.reducers.tradeWith; delete conn.reducers.tradeIntent })
early.bridge.tradeWith('E', 1, 'alpha/ember#7'); early.bridge.tradeIntent('E', 2, 'wood', 'sell', 10, 19); await settle()
assert.deepEqual([early.errors, early.trade], [[], []], 'a server from before trading is asked nothing and says nothing')
early.bridge.disconnect('E')

// A game without onItems never subscribes to the item views.
const plain = await player('P', 'join', false)
assert(!subscriptions.some(s => s.name === 'P' && s.sql.some(q => q.includes('items_in_my_room'))), 'no item subscription without onItems')
plain.bridge.pickUp('P', far.id); await settle()
assert.equal(db.item.id.find(BigInt(far.id)).owner, '', 'and sends no item requests')
assert.deepEqual(plain.errors, [])

// A failed call (not a refusal) still ends the session.
host.conn.reducers.setDrawn = () => Promise.reject(new Error('socket closed'))
host.bridge.setDrawn('H', true); await settle()
assert.deepEqual(host.errors, ['Room intent rejected'])
assert.equal(db.player.identity.find(host.conn.ctx.sender), undefined, 'a failed call disconnects the host')
console.log('items bridge: pick up, wield, draw, grip, swap without drawing, drop, the other player picks it up, one sword throughout; units on the ground and carried; what there is to deal in, and what is asked for')
