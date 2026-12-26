'use strict'
// The world server's side. A reducer can't send anything (only SpacetimeDB's
// procedures can), and doesn't need to: the server itself keeps how long its
// reducers took and how late its ticks were, and shows it as Prometheus text at
// /v1/metrics (SpacetimeDB 2.8.3). This reads the few families we know, takes
// what was added since the last look, and leaves every label but the reducer's
// name, and that only if it is one of the engine's own.
const {metrics, keyOf} = require('./wire.cjs')
const LARGEST = 8 << 20, PATIENCE = 4000

// network/world/index.ts; test.cjs compares.
const reducers = ['playtestTurn', 'joinRoom', 'joinRoomV1', 'playHere', 'heartbeat', 'moveIntent', 'moveIntentV1', 'walkIntent', 'stepIntent', 'entityTurn',
  'actionIntent', 'pickUp', 'moveItem', 'gatherIntent', 'tradeWith', 'tradeIntent', 'dropItem', 'setKit', 'setDrawn', 'setGrip', 'gearTurn', 'setBlocking',
  'setGuard', 'bashIntent', 'swingIntent', 'windUp', 'releaseAttack', 'cancelAttack', 'attackTurn', 'mountIntent', 'dismountIntent', 'shootIntent',
  'useIntent', 'effectTurn', 'shotTurn', 'campTurn', 'farTurn', 'setViewDistance']
const plain = name => name.replace(/_/g, '').toLowerCase()
const known = new Map(reducers.map(name => [plain(name), name])) // the server may write them with underscores
const families = {
  spacetime_txn_elapsed_time_sec: {name: 'sv.server.reducer', by: 'reducer', only: l => l.txn_type === 'Reducer'},
  spacetime_reducer_wait_time_sec: {name: 'sv.server.reducer_wait', by: 'reducer'},
  spacetime_scheduled_function_delay_seconds: {name: 'sv.server.tick_delay', by: 'function'},
  spacetime_websocket_pong_rtt_secs: {name: 'sv.server.ping'},
  spacetime_worker_connected_clients: {name: 'sv.server.clients'},
  spacetime_total_incoming_queue_length: {name: 'sv.server.queue_in'},
  spacetime_total_outgoing_queue_length: {name: 'sv.server.queue_out'},
  spacetime_worker_v8_used_heap_size_bytes: {name: 'sv.server.heap_used'}
}

/** Everything known in the server's text, since it started. Histograms as {name, reducer, total, sum, le: Map}. */
function parse(text) {
  const found = new Map()
  for (const line of text.split('\n')) {
    const at = /^(spacetime_[a-z0-9_]+)(?:\{(.*)\})? ([^ ]+)/.exec(line)
    if (!at) continue
    const [, full, inside = '', number] = at, part = /_(bucket|sum|count)$/.exec(full)
    const family = families[full] ?? (part && families[full.slice(0, part.index)]), value = +number
    if (!family || !Number.isFinite(value)) continue
    const labels = Object.fromEntries([...inside.matchAll(/([a-z0-9_]+)="((?:[^"\\]|\\.)*)"/g)].map(m => [m[1], m[2]]))
    if (family.only && !family.only(labels)) continue
    const reducer = family.by ? known.get(plain(labels[family.by] ?? '')) : undefined
    if (family.by && !reducer) continue
    const key = keyOf(family.name, reducer), spread = metrics[family.name].kind === 'spread'
    let s = found.get(key)
    if (!s) found.set(key, s = spread ? {name: family.name, reducer, total: 0, sum: 0, le: new Map()} : {name: family.name, value: 0})
    if (!spread) s.value += value
    else if (part?.[1] === 'bucket') { if (labels.le !== '+Inf') { const edge = +(labels.le * 1000).toPrecision(12); s.le.set(edge, (s.le.get(edge) ?? 0) + value) } }
    else if (part?.[1] === 'sum') s.sum += value * 1000
    else if (part?.[1] === 'count') s.total += value
  }
  return found
}
/** What was added between two looks, as a window's series. */
function between(before, now) {
  const series = new Map()
  for (const [key, s] of now) {
    if (!s.le) { if (s.value >= 0) series.set(key, {name: s.name, value: s.value}); continue }
    const {bounds} = metrics[s.name], old = before.get(key)
    if (s.le.size !== bounds.length || !bounds.every(b => s.le.has(b))) continue // not the buckets we know
    const count = s.total - (old?.total ?? 0)
    let under = 0
    const buckets = bounds.map(b => { const all = s.le.get(b) - (old?.le.get(b) ?? 0), n = all - under; under = all; return n })
    buckets.push(count - under)
    if (count > 0 && buckets.every(n => n >= 0)) series.set(key, {name: s.name, ...(s.reducer ? {reducer: s.reducer} : {}), count, sum: Math.max(0, s.sum - (old?.sum ?? 0)), buckets})
  }
  return series
}
const restarted = (before, now) => [...before].some(([key, s]) => s.le && s.total > (now.get(key)?.total ?? 0))

/** Looks at one server's metrics; look() gives the series since the last look, or undefined for none. */
function scraper(origin, {get = globalThis.fetch} = {}) {
  let before
  return {
    async look() {
      let now
      try {
        const response = await get(`${origin}/v1/metrics`, {redirect: 'error', signal: AbortSignal.timeout(PATIENCE)})
        if (!response.ok) throw Error('refused')
        let text = ''
        const decoder = new TextDecoder()
        for await (const part of response.body) if ((text += decoder.decode(part, {stream: true})).length > LARGEST) throw Error('too long')
        now = parse(text)
      } catch { return undefined }
      const from = before && !restarted(before, now) ? before : undefined
      before = now
      return from && between(from, now)
    }
  }
}
module.exports = {reducers, parse, between, scraper}
