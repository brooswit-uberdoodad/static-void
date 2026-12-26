'use strict'
// The figures and how they travel: every metric there is, ten second windows of
// them, and OTLP/HTTP JSON in and out (opentelemetry.io, "OTLP specification").
// What comes in is never passed on as it came: read() takes the numbers it knows
// and leaves the rest. Every word that goes on is one of ours or of the
// collector's owner, never the sender's, so no text of theirs has a way through.
const {environments} = require('./settings.cjs')

// Upper edges of the buckets, in the metric's own unit (Bounds in Telemetry.cs).
const BOUNDS = [.1, .25, .5, 1, 2, 4, 6, 8, 10, 12, 14, 17, 20, 25, 34, 50, 75, 100, 150, 250, 500, 1000, 2500, 10000]
const spread = (unit = 'ms') => ({kind: 'spread', unit, bounds: BOUNDS})
const level = unit => ({kind: 'level', unit}), count = {kind: 'count', unit: '1'}
// Those the engine and the editor send (Telemetry.cs has the same, in this order).
const client = {
  'sv.frame.time': spread(), 'sv.frame.busy': spread(), 'sv.render.camera': spread(),
  'sv.world.window': spread(), 'sv.world.chunk': spread(), 'sv.world.ground': spread(), 'sv.world.town_mesh': spread(), 'sv.world.far_mesh': spread(),
  'sv.net.connect': spread(), 'sv.net.join': spread(), 'sv.net.first_window': spread(), 'sv.net.ack': spread(),
  'sv.prediction.replay': spread(), 'sv.prediction.error': spread('cm'),
  'sv.editor.mount': spread(), 'sv.editor.load': spread(), 'sv.editor.validate': spread(), 'sv.editor.save': spread(), 'sv.editor.preview': spread(),
  'sv.process.cpu': level('%'), 'sv.memory.managed': level('By'), 'sv.memory.unity': level('By'), 'sv.gc.collections': count,
  'sv.telemetry.skipped': count, 'sv.telemetry.dropped': count
}
// Those the collector reads from the world server (scrape.cjs), whose buckets are its own.
const seconds = (...edges) => ({kind: 'spread', unit: 'ms', bounds: edges.map(s => +(s * 1000).toPrecision(12))})
const server = {
  'sv.server.reducer': seconds(10e-6, 50e-6, 100e-6, 500e-6, .001, .005, .01, .05, .1, .5, 1, 5, 10),
  'sv.server.reducer_wait': seconds(100e-6, 500e-6, .001, .005, .01, .05, .1, .5, 1, 5, 10),
  'sv.server.tick_delay': seconds(.001, .005, .01, .05, .1, .5, 1, 5, 10, 30, 60, 300),
  'sv.server.ping': seconds(.005, .025, .1, .25, .5, 1, 2.5, 5, 10, 30, 60, 120),
  'sv.server.clients': level('1'), 'sv.server.queue_in': level('1'), 'sv.server.queue_out': level('1'), 'sv.server.heap_used': level('By')
}
const metrics = {...client, ...server}
const surfaces = ['webgl', 'desktop', 'player', 'editor']
const MOST = 100_000 // samples of one metric a client keeps in a window
const UNKNOWN = 'unknown' // stands for every word that isn't known
const one = (text, known) => known.find(k => k === text) ?? UNKNOWN
/** Numbers only, like 1.4, 1.4.2 or 1.4.2-rc.1: no room for a name, a token or an address. */
const isVersion = text => typeof text === 'string' && /^[0-9]{1,4}(?:\.[0-9]{1,4}){1,2}(?:-(?:alpha|beta|preview|rc)\.[0-9]{1,3})?$/.test(text)

/** A window: series by name, and by reducer for the server's. */
const keyOf = (name, reducer) => reducer ? `${name}|${reducer}` : name
function put(window, name, value) {
  const m = metrics[name]
  if (!m || !Number.isFinite(value) || value < 0) return
  let s = window.get(name)
  if (m.kind === 'level') { window.set(name, {name, value}); return }
  if (m.kind === 'count') { if (value > 0) s ? s.value += value : window.set(name, {name, value}); return }
  if (!s) window.set(name, s = {name, count: 0, sum: 0, min: value, max: value, buckets: Array(m.bounds.length + 1).fill(0)})
  if (s.count >= MOST) { put(window, 'sv.telemetry.skipped', 1); return }
  s.count++; s.sum += value; s.min = Math.min(s.min, value); s.max = Math.max(s.max, value)
  const at = m.bounds.findIndex(edge => value <= edge)
  s.buckets[at < 0 ? m.bounds.length : at]++
}
/** Puts one window's series into another: of a level the higher, of all else the sum. */
function merge(into, from) {
  for (const [key, s] of from) {
    const t = into.get(key)
    if (!t) into.set(key, structuredClone(s))
    else if (!s.buckets) t.value = metrics[s.name].kind === 'level' ? Math.max(t.value, s.value) : t.value + s.value
    else {
      t.count += s.count; t.sum += s.sum
      if (s.min !== undefined && t.min !== undefined) { t.min = Math.min(t.min, s.min); t.max = Math.max(t.max, s.max) }
      s.buckets.forEach((n, i) => { t.buckets[i] += n })
    }
  }
}

const attribute = (key, stringValue) => ({key, value: {stringValue}})
/** groups: {surface, version, environment, series}. extra: more resource attributes, which only the collector adds. */
function write(groups, from, to, extra = []) {
  const span = {startTimeUnixNano: `${Math.round(from)}000000`, timeUnixNano: `${Math.round(to)}000000`}
  return JSON.stringify({resourceMetrics: groups.filter(g => g.series.size).map(g => ({
    resource: {attributes: [attribute('service.name', 'static-void'), attribute('service.version', isVersion(g.version) ? g.version : UNKNOWN),
      attribute('deployment.environment.name', one(g.environment, ['local', ...environments])), attribute('static_void.surface', one(g.surface, [...surfaces, 'server'])), ...extra]},
    scopeMetrics: [{scope: {name: 'static-void'}, metrics: byName(g.series).map(([name, all]) => {
      const m = metrics[name], point = s => ({...span, ...(s.reducer ? {attributes: [attribute('reducer', s.reducer)]} : {}),
        ...(s.buckets ? {count: `${s.count}`, sum: s.sum, ...(s.min === undefined ? {} : {min: s.min, max: s.max}),
          bucketCounts: s.buckets.map(String), explicitBounds: m.bounds} : {asDouble: s.value})})
      const dataPoints = all.map(point)
      return {name, unit: m.unit, ...(m.kind === 'spread' ? {histogram: {aggregationTemporality: 1, dataPoints}}
        : m.kind === 'level' ? {gauge: {dataPoints}} : {sum: {aggregationTemporality: 1, isMonotonic: true, dataPoints}})}
    })}]
  }))})
}
function byName(series) {
  const names = new Map()
  for (const s of series.values()) names.has(s.name) ? names.get(s.name).push(s) : names.set(s.name, [s])
  return [...names]
}

const whole = v => { const n = typeof v === 'string' && /^[0-9]{1,15}$/.test(v) ? +v : v; return Number.isSafeInteger(n) && n >= 0 ? n : undefined }
const amount = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined
const list = v => Array.isArray(v) ? v : []
/** What a client's batch says that we know: {groups, ignored}, or undefined if it isn't one.
 * versions are the builds the collector's owner listed; any other is 'unknown', whatever it looks like.
 * ignored counts the metrics left out, without their names. */
function read(body, versions = []) {
  if (!Array.isArray(body?.resourceMetrics) || body.resourceMetrics.length > 8) return undefined
  const groups = []
  let ignored = 0
  for (const r of body.resourceMetrics) {
    const said = key => list(r?.resource?.attributes).find(a => a?.key === key)?.value?.stringValue
    const series = new Map(), surface = said('static_void.surface')
    if (said('service.name') !== 'static-void' || !surfaces.includes(surface)) return undefined
    for (const m of list(r.scopeMetrics).flatMap(s => list(s?.metrics)).slice(0, 256)) {
      const known = Object.hasOwn(client, m?.name) ? client[m.name] : undefined
      const s = known && !series.has(m.name) ? seriesOf(m, known) : undefined
      s ? series.set(m.name, s) : ignored++
    }
    groups.push({surface, version: one(said('service.version'), versions), environment: said('deployment.environment.name'), series})
  }
  return {groups, ignored}
}
function seriesOf(m, known) {
  const points = list((m.histogram ?? m.gauge ?? m.sum)?.dataPoints), p = points[0]
  if (points.length !== 1 || m.unit !== known.unit) return undefined
  if (known.kind !== 'spread') {
    const value = amount(p?.asDouble)
    return value === undefined || !(known.kind === 'level' ? m.gauge : m.sum) ? undefined : {name: m.name, value}
  }
  const buckets = list(p?.bucketCounts).map(whole), count = whole(p?.count), [sum, min, max] = [p?.sum, p?.min, p?.max].map(amount)
  if (!m.histogram || m.histogram.aggregationTemporality !== 1 || buckets.length !== known.bounds.length + 1 || buckets.includes(undefined) ||
      !count || count > MOST || buckets.reduce((a, b) => a + b) !== count || [sum, min, max].includes(undefined) || min > max ||
      list(p.explicitBounds).length !== known.bounds.length || !known.bounds.every((b, i) => b === p.explicitBounds[i])) return undefined
  return {name: m.name, count, sum, min, max, buckets}
}

/** About where a share of the samples lies: within its bucket as if they were spread evenly in it. */
function percentile(s, share) {
  const {bounds} = metrics[s.name], want = share * s.count
  let below = 0
  for (let i = 0; i < s.buckets.length; i++) {
    const n = s.buckets[i]
    if (n && below + n >= want) {
      const low = Math.max(i ? bounds[i - 1] : 0, s.min ?? 0), high = Math.min(bounds[i] ?? Infinity, s.max ?? bounds.at(-1))
      return Math.max(low, low + (high - low) * (want - below) / n)
    }
    below += n
  }
  return s.max ?? bounds.at(-1)
}

module.exports = {BOUNDS, MOST, client, server, metrics, surfaces, keyOf, put, merge, write, read, percentile, isVersion, UNKNOWN}
