'use strict'
// A small collector for one computer: takes the engine's and the editor's figures,
// reads the world server's, and keeps the last hour of them for a report. It
// passes them on to the owner's own LaunchDarkly project only when it is started
// for that, and then it alone holds the key. See README.md.
//   node telemetry/collector.cjs [--port 4318] [--report FILE] [--scrape http://127.0.0.1:3000] [--origin https://…] [--version 1.4.2]
//   node telemetry/collector.cjs --forward us --environment staging …
//   node telemetry/collector.cjs report FILE
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const {APPROVAL, environments} = require('./settings.cjs')
const {metrics, merge, read, write, percentile, isVersion, UNKNOWN} = require('./wire.cjs')
const {outbox} = require('./outbox.cjs')
const {scraper} = require('./scrape.cjs')

const WINDOW = 10_000, WINDOWS = 360, GROUPS = 8, VERSIONS = 8, BODY = 64 << 10, POSTS = 120, FILE = 4 << 20
// Where LaunchDarkly takes OpenTelemetry (launchdarkly.com/docs/sdk/features/opentelemetry-server-side). Nowhere else.
const PROVIDER = {us: 'https://otel.observability.app.launchdarkly.com:4318/v1/metrics', eu: 'https://otel.observability.app.eu.launchdarkly.com:4318/v1/metrics'}
const loopback = /^(?:127\.0\.0\.1|\[::1\]|localhost)(?::[0-9]{1,5})?$/
const nearby = /^http:\/\/(?:127\.0\.0\.1|\[::1\]|localhost)(?::[0-9]{1,5})?$/

/** versions: the builds that are named in the figures. forward: {region, key, approved}. send and now are for the tests. */
function collector({environment = 'local', report, scrape, origins = [], versions = [], forward, send, now = Date.now, get} = {}) {
  if (forward) {
    if (forward.approved !== APPROVAL) throw Error(`Passing figures on needs STATIC_VOID_TELEMETRY_APPROVED=${APPROVAL}.`)
    if (!environments.includes(environment)) throw Error(`Passing figures on needs --environment ${environments.join(', ')}.`)
    if (!Object.hasOwn(PROVIDER, forward.region)) throw Error('Passing figures on needs --forward us or eu.')
    if (!/^sdk-[0-9a-f-]{36}$/.test(forward.key ?? '')) throw Error('Passing figures on needs the server-side SDK key of the project in STATIC_VOID_TELEMETRY_KEY.')
  } else if (environment !== 'local') throw Error('A collector that passes nothing on is local.')
  if (versions.length > VERSIONS || !versions.every(isVersion)) throw Error(`--version takes a build's number, like 1.4.2 or 1.4.2-rc.1, up to ${VERSIONS} times.`)
  if (scrape && !nearby.test(scrape)) throw Error('--scrape takes a world server on this computer, like http://127.0.0.1:3000.')

  const windows = [], counts = {batches: 0, refused: 0, ignored: 0}
  const world = scrape && scraper(scrape, {get}), box = forward && outbox(PROVIDER[forward.region], {send, now})
  let groups = new Map(), since = now(), minute = 0, posts = 0

  function take(batch) {
    const fresh = batch.groups.filter(g => !groups.has(`${g.surface}|${g.version}`)).length
    if (groups.size + fresh > GROUPS) return false
    for (const g of batch.groups) {
      const key = `${g.surface}|${g.version}`
      if (!groups.has(key)) groups.set(key, {surface: g.surface, version: g.version, environment, series: new Map()})
      merge(groups.get(key).series, g.series)
    }
    counts.batches++; counts.ignored += batch.ignored
    return true
  }
  /** Ends the window: into the report, and on to the provider if that is on. */
  async function turn() {
    const until = now(), served = await world?.look()
    const from = since, all = [...groups.values(), ...(served?.size ? [{surface: 'server', version: UNKNOWN, environment, series: served}] : [])]
    groups = new Map(); since = until
    if (all.length) {
      windows.push({from, to: until, groups: all.map(({surface, version, series}) => ({surface, version, series: [...series.values()]}))})
      if (windows.length > WINDOWS) windows.shift()
      if (box) box.add(write(all, from, until, [{key: 'launchdarkly.project_id', value: {stringValue: forward.key}}]))
      if (report) save()
    }
    await box?.pump()
  }
  function save() {
    let text
    while (Buffer.byteLength(text = JSON.stringify(about())) > FILE) windows.splice(0, Math.ceil(windows.length / 10))
    fs.writeFileSync(`${report}.new`, text)
    fs.renameSync(`${report}.new`, report)
  }
  const about = () => ({format: 1, environment, ...counts, ...(box ? {passedOn: box.sent, lost: box.dropped} : {}), windows})

  function answer(request, response) {
    const {origin, host} = request.headers, end = (status, text = '') => { if (status >= 400) counts.refused++; response.writeHead(status).end(text) }
    // Only this computer asks, by its own name, and of web pages only the ones allowed.
    if (!loopback.test(host ?? '')) return end(403)
    if (origin !== undefined) {
      if (origin !== 'staticvoid://app' && !nearby.test(origin) && !origins.includes(origin)) return end(403)
      for (const [k, v] of Object.entries({'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Private-Network': 'true', Vary: 'Origin'})) response.setHeader(k, v)
    }
    if (request.url !== '/v1/metrics') return end(404)
    if (request.method === 'OPTIONS') return end(204)
    if (request.method !== 'POST') return end(405)
    if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) return end(415)
    const m = Math.floor(now() / 60_000)
    if (m !== minute) { minute = m; posts = 0 }
    if (++posts > POSTS) return end(429)
    const parts = []
    let size = 0
    request.on('data', part => { if ((size += part.length) <= BODY) parts.push(part); else if (!response.headersSent) { response.setHeader('Connection', 'close'); end(413) } })
    request.on('end', () => {
      if (response.headersSent) return
      let batch
      try { batch = read(JSON.parse(Buffer.concat(parts).toString('utf8')), versions) } catch {}
      if (!batch) return end(400)
      // Figures of one environment never end up under another's name.
      if (batch.groups.some(g => g.environment !== environment)) return end(403)
      if (!take(batch)) return end(429)
      response.setHeader('Content-Type', 'application/json')
      end(200, '{}')
    })
  }
  const listener = http.createServer({requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 8192}, answer)
  listener.maxConnections = 32
  let timer
  return {
    counts, windows, turn, about, box,
    listen: port => new Promise((resolve, reject) => {
      listener.once('error', reject)
      // This computer only: anything further needs a gate with a lock in front (README.md).
      listener.listen(port, '127.0.0.1', () => { timer = setInterval(turn, WINDOW); world?.look(); resolve(listener.address().port) })
    }),
    async close() { clearInterval(timer); await new Promise(done => { listener.close(done); listener.closeAllConnections() }); await turn(); box?.stop() }
  }
}

/** The report as text: for each surface what was measured, over all its windows. */
function show({environment, windows, batches, refused, ignored, passedOn, lost}) {
  const all = new Map()
  for (const w of windows) for (const g of w.groups) {
    const key = `${g.surface} ${g.version}`, one = new Map(g.series.map(s => [s.reducer ? `${s.name} ${s.reducer}` : s.name, s]))
    all.has(key) ? merge(all.get(key), one) : all.set(key, structuredClone(one))
  }
  const n = v => v === undefined ? '' : v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(3)
  const lines = [`${windows.length} windows, ${environment}. Batches: ${batches} taken, ${refused} refused, ${ignored} unknown metrics left out${passedOn === undefined ? '' : `; ${passedOn} passed on, ${lost} lost`}.`]
  for (const [name, series] of all) {
    lines.push('', name, '| Metric | Unit | Samples | p50 | p95 | p99 | Highest |', '| --- | --- | --- | --- | --- | --- | --- |')
    for (const [key, s] of series) lines.push(s.buckets
      ? `| ${key} | ${metrics[s.name].unit} | ${s.count} | ${n(percentile(s, .5))} | ${n(percentile(s, .95))} | ${n(percentile(s, .99))} | ${n(s.max)} |`
      : `| ${key} | ${metrics[s.name].unit} | | | | | ${n(s.value)}${metrics[s.name].kind === 'count' ? ' in all' : ''} |`)
    const frames = series.get('sv.frame.time')
    if (frames) lines.push('', `Frames a second: ${n(1000 / percentile(frames, .5))} at the median, ${n(1000 / percentile(frames, .95))} for the slowest 5%, ${n(1000 / percentile(frames, .99))} for the slowest 1%.`)
  }
  return lines.join('\n')
}

module.exports = {collector, show, PROVIDER, GROUPS, POSTS, BODY}

if (require.main === module) (async () => {
  const args = process.argv.slice(2)
  if (args[0] === 'report' && args.length === 2) return console.log(show(JSON.parse(fs.readFileSync(args[1], 'utf8'))))
  const said = {origin: [], version: []}
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, '')
    if (!args[i].startsWith('--') || !['port', 'report', 'scrape', 'origin', 'version', 'forward', 'environment'].includes(name) || args[i + 1] === undefined) throw Error(`I don't know ${args[i]}. See telemetry/README.md.`)
    Array.isArray(said[name]) ? said[name].push(args[i + 1]) : said[name] = args[i + 1]
  }
  const own = collector({environment: said.environment, report: said.report && path.resolve(said.report), scrape: said.scrape, origins: said.origin, versions: said.version,
    forward: said.forward && {region: said.forward, key: process.env.STATIC_VOID_TELEMETRY_KEY, approved: process.env.STATIC_VOID_TELEMETRY_APPROVED}})
  const port = await own.listen(+(said.port ?? 4318))
  console.log(`Collecting at http://127.0.0.1:${port}/v1/metrics, ${said.forward ? `passed on to LaunchDarkly (${said.forward}) as ${said.environment}` : 'kept here only'}. Ctrl+C ends it with a report.`)
  let leaving
  const leave = () => { leaving ??= own.close().then(() => { console.log(show(own.about())); process.exit() }) }
  process.on('SIGINT', leave).on('SIGTERM', leave)
})().catch(error => { console.error(error.message); process.exitCode = 1 })
