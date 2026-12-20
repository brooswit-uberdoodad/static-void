// node network/test-move-refusal.mjs ABS_WORLD_BUILD ABS_OVERLAY
// (NODE_PATH="$STATIC_VOID_SDK_ROOT" for typescript; the world build from
// network/world/build.sh, the overlay from tools/build-network-overlay.mjs.)
//
// Regression for a refused step ending the session. The emitted Unity adapter
// drives the world module's real reducers and views (in-memory tables, no
// server). Its onError does what BrowserSessionMenu.Fail does in Unity:
// disconnect, which runs the module's clientDisconnected hook and deletes the
// player. A step into a blocked cell, a diagonal and a step too soon must leave
// the same host in the room, and the next valid step must move that player.
// Continuous walking (walkIntent) goes through the same adapter, and a second
// player sees the motion. Given a world build from before continuous walking
// (no motion view), the motion subscription fails on its own and admission,
// the terrain window and cell steps still work: the fallback Unity uses.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
const [world, overlay] = process.argv.slice(2)
assert(world && overlay, 'usage: node network/test-move-refusal.mjs WORLD_BUILD OVERLAY')
const require = createRequire(import.meta.url)
const {api, client, db, survey} = require('./world/test-module.cjs')(world)
const {createStaticVoidSpacetimeBridge: make} =
  await import(pathToFileURL(join(overlay, 'network/client/unity-bridge-adapter.js')))

globalThis.location = {protocol: 'https:', host: 'fixture.invalid', pathname: '/fixture'}
let micros = 1_000_000n
const tick = ms => { micros += BigInt(ms) * 1000n }
// One database: a committed call notifies every connection's subscriptions.
const listeners = new Set()
const preWalk = !api.motionInMyRoom
// A build from before shooting has no shots view either.
const preShots = !api.projectilesInMyRoom
const subscribeErrors = []

// One DbConnection-shaped object over the module, for one player.
function connection(name) {
  const ctx = client(name)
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
  const conn = {
    ctx,
    db: {playersInMyRoom: table(api.playersInMyRoom), entityInMyRoom: table(api.entityInMyRoom),
         motionInMyRoom: table(api.motionInMyRoom ?? (() => [])),
         projectilesInMyRoom: table(api.projectilesInMyRoom ?? (() => [])),
         myChunks: table(api.myChunks), myPosition: table(api.myPosition)},
    reducers: {joinRoom: call(api.joinRoom), moveIntent: call(api.moveIntent),
               walkIntent: call(api.walkIntent)},
    subscriptionBuilder() {
      let applied, failed, ended = false
      const b = {onApplied(f) { applied = f; return b }, onError(f) { failed = f; return b },
        subscribe(sql) {
          // A server rejects a query set naming a view it doesn't have.
          const missing = (sql.some(q => q.includes('motion_in_my_room')) && !api.motionInMyRoom) ||
            (sql.some(q => q.includes('projectiles_in_my_room')) && preShots)
          if (missing) subscribeErrors.push(sql)
          queueMicrotask(() => {
            if (!connected) return
            if (missing) { ended = true; failed?.({}, new Error('no such table: ' + sql.join(' '))) }
            else applied?.()
          })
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
    build() { queueMicrotask(() => builder.connected(conn, {toHexString: () => name}, 'fixture-only')); return conn }}
  return {conn, builder}
}

// Unity's BrowserSessionMenu: any onError ends the session (Fail -> Disconnect).
async function player(name, onlineAction) {
  const {conn, builder} = connection(name)
  const bridge = make({builder: () => builder})
  const out = {conn, errors: [], bridge}
  bridge.connect({gameObject: name, database: 'fixture', uri: 'wss://other.invalid', onlineAction,
    onConnected() { bridge.joinRoom(name, 'alpha') }, onSnapshot() { out.snapshots = (out.snapshots ?? 0) + 1 },
    onMotion(frame) { out.motion = frame }, onWindow() { out.windows = (out.windows ?? 0) + 1 },
    onError(e) { out.errors.push(e); bridge.disconnect(name) }})
  for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0))
  return out
}
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)) }
const row = p => db.player.identity.find(p.conn.ctx.sender)
const at = p => { const r = row(p); return r && [r.x, r.z] }

const host = await player('H', 'host')
const guest = await player('G', 'join')
assert(row(host) && row(guest), 'both players joined alpha')
for (const p of [host, guest]) {
  assert.deepEqual(p.errors, [], 'admission is not a session error')
  assert(p.snapshots > 0, 'the room snapshot reaches Unity')
  assert(p.windows > 0, 'the terrain window reaches Unity')
}
assert.equal(subscribeErrors.length, (preWalk ? 2 : 0) + (preShots ? 2 : 0),
  preWalk || preShots ? 'only the optional motion and shots subscriptions fail on an older server' : 'no subscription fails')

// Walk the host (over free cells of the resident window) to the nearest cell
// with a world-blocked cardinal neighbour.
const neighbours = [[0, 1], [1, 0], [0, -1], [-1, 0]]
const blockedAt = (x, z) => [...db.chunk.iter()].some(c => survey.blocked(c.payload, x, z))
const wallOf = (x, z) => neighbours.find(([dx, dz]) => blockedAt(x + dx, z + dz))
const [hx, hz] = at(host)
const seen = new Map([[hx + ',' + hz, null]])
let queue = [[hx, hz]], goal
while (queue.length && !goal) {
  const next = []
  for (const [x, z] of queue) {
    if (wallOf(x, z)) { goal = [x, z]; break }
    for (const [dx, dz] of neighbours) {
      const k = (x + dx) + ',' + (z + dz)
      if (seen.has(k) || Math.abs(x + dx - hx) > 30 || Math.abs(z + dz - hz) > 30 || blockedAt(x + dx, z + dz)) continue
      seen.set(k, [x, z, dx, dz]); next.push([x + dx, z + dz])
    }
  }
  queue = next
}
assert(goal, 'the window has a blocked cell the host can reach')
const path = []
for (let k = goal.join(','); seen.get(k); ) { const [x, z, dx, dz] = seen.get(k); path.unshift([dx, dz]); k = x + ',' + z }
for (const [dx, dz] of path) {
  const [x, z] = at(host)
  tick(150); host.bridge.moveIntent('H', dx, dz); await settle()
  assert.deepEqual(at(host), [x + dx, z + dz], 'a free step moves the host')
}
const wall = wallOf(...at(host))
assert(wall, 'found a blocked cell next to the host')

const [x0, z0] = at(host)
tick(150); host.bridge.moveIntent('H', ...wall); await settle()
assert.deepEqual(host.errors, [], 'a blocked cell is not a session error')
assert.deepEqual(at(host), [x0, z0], 'the host stays in the room, in place')

tick(150); host.bridge.moveIntent('H', 1, 1); await settle()
assert.deepEqual(at(host), [x0, z0], 'a diagonal is refused')
const open = neighbours.find(([dx, dz]) => !blockedAt(x0 + dx, z0 + dz))
tick(150); host.bridge.moveIntent('H', ...open); await settle()
assert.deepEqual(at(host), [x0 + open[0], z0 + open[1]], 'the same host then moves')
tick(20); host.bridge.moveIntent('H', -open[0], -open[1]); await settle()
assert.deepEqual(at(host), [x0 + open[0], z0 + open[1]], 'a step too soon is refused')
tick(150); host.bridge.moveIntent('H', -open[0], -open[1]); await settle()
assert.deepEqual(at(host), [x0, z0], 'and the next one moves')

assert.deepEqual(host.errors, [])
assert.deepEqual(guest.errors, [])
assert(row(guest), 'the guest is still in the room')

if (preWalk) {
  assert(!host.motion?.rows.length && !guest.motion?.rows.length, 'no motion rows from a pre-walk server')
  console.log(`move refusal (pre-walk module): admitted, terrain streamed, blocked cell at ${x0 + wall[0]},${z0 + wall[1]} refused, cell steps work`)
  process.exit(0)
}

// Continuous walking through the same adapter: two 50 ms ticks toward the
// open cell move the host 0.4 of a cell, and the guest's motion frame shows it.
const mine = (p, who) => p.motion?.rows.find(r => r.identity === who)
const start = mine(guest, 'H')
assert(start && mine(host, 'H'), 'both players get motion rows for the host')
for (const sequence of [1, 2]) { tick(50); host.bridge.walkIntent('H', sequence, open[0] * 1000, open[1] * 1000); await settle() }
const walked = mine(guest, 'H')
assert(Math.abs(walked.x - start.x - open[0] * 0.4) < 1e-3 && Math.abs(walked.z - start.z - open[1] * 0.4) < 1e-3,
  'the guest sees the host 0.4 of a cell along')
assert.equal(walked.sequence, 2)
assert.deepEqual(at(host), [x0, z0], 'still inside the first cell')
tick(50); host.bridge.walkIntent('H', 3, 5000, 0); await settle()
assert.deepEqual(host.errors, [], 'a malformed walk input is not a session error')
assert.equal(mine(guest, 'H').sequence, 2, 'and does not move the host')

// A failed call (not a refusal) still ends the session, as before.
host.conn.reducers.moveIntent = () => Promise.reject(new Error('socket closed'))
tick(150); host.bridge.moveIntent('H', ...open); await settle()
assert.deepEqual(host.errors, ['Room intent rejected'])
assert.equal(row(host), undefined, 'a failed call disconnects and the server removes the host')
console.log(`move refusal: blocked cell at ${x0 + wall[0]},${z0 + wall[1]} refused, host kept, then moved`)
