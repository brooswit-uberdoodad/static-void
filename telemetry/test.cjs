'use strict'
// The collector, the editor's timer and the rules for both: node telemetry/test.cjs
// Talks to 127.0.0.1 only. What would go to the provider is caught before it is sent.
const vm = require('node:vm')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {check} = require('./settings.cjs')
const {probes} = require('./probe.cjs')
const wire = require('./wire.cjs')
const {outbox} = require('./outbox.cjs')
const scrape = require('./scrape.cjs')
const {collector, show, PROVIDER, GROUPS, POSTS} = require('./collector.cjs')

const secret = {path: '/home/someone/game/secret.json', id: 'player-7f3a', token: 'eyJhbGciOi.abc.def', words: 'a line of a log'}
const batch = (change = () => {}, {surface = 'webgl', version = '1.0', environment = 'local'} = {}) => {
  const series = new Map()
  for (const v of [5, 16.6, 16.6, 40]) wire.put(series, 'sv.frame.time', v)
  wire.put(series, 'sv.memory.managed', 1e8)
  const body = JSON.parse(wire.write([{surface, version, environment, series}], 1000, 11000))
  change(body, body.resourceMetrics[0])
  return body
}
const tell = (port, body, {method = 'POST', headers = {}, at = '/v1/metrics'} = {}) => new Promise((resolve, reject) => {
  const request = http.request({host: '127.0.0.1', port, path: at, method, headers: {'content-type': 'application/json', ...headers}}, response => {
    response.resume().on('end', () => resolve({status: response.statusCode, headers: response.headers}))
  })
  request.on('error', reject).end(typeof body === 'string' ? body : JSON.stringify(body))
})
/** Counts every connection a piece of work opens in this process, wherever to. */
async function connections(work) {
  const net = require('node:net'), real = net.Socket.prototype.connect
  let n = 0
  net.Socket.prototype.connect = function (...args) { n++; return real.apply(this, args) }
  try { await work() } finally { net.Socket.prototype.connect = real }
  return n
}

;(async () => {
  for (const {why, settings, to, environment} of require('./cases.json')) {
    const said = check(settings)
    assert.deepEqual([said.to, said.environment], [to, environment], why)
    assert.equal(!said.refused, !!to, why)
  }
  console.log(`PASS who may get the figures: ${require('./cases.json').length} settings, anything unclear stays off`)

  // Off.
  {
    const p = probes({}), work = () => 7
    assert.equal(p.on, false)
    assert.equal(await connections(async () => { for (let i = 0; i < 1e5; i++) p.time('sv.editor.load', work); await p.flush(); await p.stop() }), 0)
    assert.equal(p.time('sv.editor.load', work), 7)
    console.log('PASS off: 100,000 timed calls open no connection')
  }

  // Local, from the editor's side to the report.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'telemetry-test-')), report = path.join(tmp, 'report.json')
  {
    const c = collector({report, versions: ['1.2.3']}), port = await c.listen(0)
    const p = probes({mode: 'local', endpoint: `http://127.0.0.1:${port}/v1/metrics`}, {version: '1.2.3'})
    assert.equal(p.time('sv.editor.load', () => 1), 1)
    assert.equal(await p.time('sv.editor.save', async () => 2), 2)
    assert.throws(() => p.time('sv.editor.validate', () => { throw Error(secret.path) }))
    await assert.rejects(p.time('sv.editor.validate', async () => { throw Error(secret.path) }))
    p.record('sv.editor.' + secret.id, 5); p.record('sv.editor.mount', NaN); p.record('sv.editor.mount', -1); p.record('constructor', 1)
    await p.stop()
    assert.equal(p.sent, 1)
    await c.turn()
    const got = JSON.parse(fs.readFileSync(report, 'utf8')), [g] = got.windows[0].groups
    assert.deepEqual([g.surface, g.version], ['editor', '1.2.3'])
    assert.deepEqual(g.series.map(s => [s.name, s.count]), [['sv.editor.load', 1], ['sv.editor.save', 1], ['sv.editor.validate', 2]])
    assert.match(show(got), /\| sv\.editor\.validate \| ms \| 2 \|/)
    await c.close()
    console.log('PASS local: editor timings, failures timed too, arrive and are reported')
  }

  // What gets through of a batch that says too much.
  {
    const sent = [], key = 'sdk-00000000-0000-4000-8000-000000000000'
    const c = collector({environment: 'staging', report, forward: {region: 'us', key, approved: 'performance-only'}, send: async (to, body) => { sent.push([to, body]); return true }})
    const port = await c.listen(0), staging = {environment: 'staging', version: secret.path}
    const loud = batch((body, r) => {
      body.token = secret.token
      r.resource.attributes.push({key: 'user.id', value: {stringValue: secret.id}}, {key: 'launchdarkly.project_id', value: {stringValue: secret.token}})
      r.scopeMetrics[0].scope = {name: secret.path, attributes: [{key: 'x', value: {stringValue: secret.words}}]}
      const [frame, memory] = r.scopeMetrics[0].metrics
      frame.description = secret.words
      frame.histogram.dataPoints[0].attributes = [{key: 'file', value: {stringValue: secret.path}}]
      frame.histogram.dataPoints[0].exemplars = [{traceId: secret.id}]
      memory.metadata = [{key: secret.id}]
      r.scopeMetrics[0].metrics.push({...structuredClone(frame), name: secret.path}, {name: 'constructor', gauge: {dataPoints: [{asDouble: 1}]}},
        {...structuredClone(memory), name: 'sv.process.cpu', unit: '%', gauge: {dataPoints: [{asDouble: secret.token}]}},
        {...structuredClone(frame), name: 'sv.server.reducer'})
    }, staging)
    assert.equal((await tell(port, loud)).status, 200)
    await c.turn()
    assert.equal(sent.length, 1)
    assert.equal(sent[0][0], PROVIDER.us)
    const all = sent[0][1] + fs.readFileSync(report, 'utf8') + show(c.about())
    for (const s of Object.values(secret)) assert(!all.includes(s), s)
    const [r] = JSON.parse(sent[0][1]).resourceMetrics
    assert.deepEqual(r.resource.attributes.map(a => [a.key, a.value.stringValue]), [['service.name', 'static-void'], ['service.version', 'unknown'],
      ['deployment.environment.name', 'staging'], ['static_void.surface', 'webgl'], ['launchdarkly.project_id', key]])
    assert.deepEqual(r.scopeMetrics[0].metrics.map(m => m.name), ['sv.frame.time', 'sv.memory.managed'])
    assert.equal(c.counts.ignored, 4)
    assert(!fs.readFileSync(report, 'utf8').includes(key) && !show(c.about()).includes(key), 'the key stays out of the report')
    console.log('PASS cleaning: a path, a player, a token and a log line in ten places, none passed on or kept')

    // Environments stay apart, both ways.
    assert.equal((await tell(port, batch(undefined, {environment: 'local'}))).status, 403)
    assert.equal((await tell(port, batch(undefined, {environment: 'production'}))).status, 403)
    const mixed = batch(undefined, staging)
    mixed.resourceMetrics.push(batch(undefined, {environment: 'production'}).resourceMetrics[0])
    assert.equal((await tell(port, mixed)).status, 403)
    await c.turn()
    assert.equal(sent.length, 1)
    await c.close()
    const l = collector(), at = await l.listen(0)
    assert.equal((await tell(at, batch(undefined, {environment: 'staging'}))).status, 403)
    assert.equal(l.box, undefined)
    await l.close()
    for (const [bad, why] of [[{environment: 'staging'}, /local/], [{forward: {region: 'us', key, approved: 'performance-only'}}, /--environment/],
      [{environment: 'staging', forward: {region: 'us', key}}, /APPROVED/], [{environment: 'staging', forward: {region: 'constructor', key, approved: 'performance-only'}}, /--forward/],
      [{environment: 'staging', forward: {region: 'us', key: 'mob-1', approved: 'performance-only'}}, /SDK key/], [{scrape: 'http://192.168.1.2:3000'}, /this computer/]])
      assert.throws(() => collector(bad), why)
    console.log('PASS environments: local, staging and production never mix, and nothing is passed on without approval, environment, region and key')
  }

  // Made-up words of the right letters and length, in every place that takes a word,
  // through a collector that keeps the figures and one that would pass them on.
  for (const forward of [undefined, {region: 'us', key: 'sdk-00000000-0000-4000-8000-000000000000', approved: 'performance-only'}]) {
    const sent = [], environment = forward ? 'staging' : 'local', made = 'synthetic-private-label'
    const server = n => `spacetime_txn_elapsed_time_sec_count{txn_type="Reducer",reducer="${made}",db="${made}"} ${n}\n` +
      `spacetime_worker_connected_clients{db="${made}"} ${n}\n${made.replaceAll('-', '_')} ${n}\n`
    let looks = 0
    const c = collector({environment, report, forward, versions: ['1.4.2', '1.5.0-rc.1'], scrape: 'http://127.0.0.1:3000',
      get: async () => new Response(server(++looks)), send: async (_to, body) => { sent.push(body); return true }})
    const port = await c.listen(0)
    const post = async (change, status = 200, version = '1.4.2') => assert.equal((await tell(port, batch(change, {environment, version}))).status, status, String(change))
    const word = (key, value) => (_b, r) => { r.resource.attributes.find(a => a.key === key).value.stringValue = value }
    // A build that isn't listed counts, without its name.
    const odd = [made, '1.4.2-' + made, '1.4.2+' + made, '1.4.3', '10.0.0.7', '1.4.2 ', '1.4.2\n', 'eyJhbGciOi', '', 'constructor', '__proto__', ['1.4.2'], {toString: '1.4.2'}, 142, null]
    for (const v of odd) await post(word('service.version', v))
    await post(); await post(undefined, 200, '1.5.0-rc.1')
    // A surface, an environment or a service that isn't known: nothing of it is taken.
    for (const v of [made, 'webgl-' + made, 'server', ['webgl'], 'constructor']) await post(word('static_void.surface', v), 400)
    for (const v of [made, environment + '-' + made]) { await post(word('deployment.environment.name', v), 403); await post(word('service.name', v), 400) }
    // Metrics by another name or in another unit, and every further attribute, are left out.
    const change = f => (_b, r) => f(r.scopeMetrics[0].metrics[0], r)
    await post(change(m => { m.name = made })); await post(change(m => { m.name = 'sv.frame.time.' + made })); await post(change(m => { m.unit = made }))
    await post(change((m, r) => {
      const extra = [{key: made, value: {stringValue: made}}, {key: 'reducer', value: {stringValue: made}}]
      m.histogram.dataPoints[0].attributes = extra; r.resource.attributes.push(...extra); r.scopeMetrics[0].scope = {name: made, version: made, attributes: extra}
      r.schemaUrl = made
    }))
    await c.turn()
    const all = [fs.readFileSync(report, 'utf8'), show(JSON.parse(fs.readFileSync(report, 'utf8'))), show(c.about()), ...sent]
    assert.equal(sent.length, forward ? 1 : 0)
    for (const text of all) for (const s of ['private', 'eyJ', '1.4.3', '10.0.0.7', 'constructor', '__proto__']) assert(!text.includes(s), `${s} in ${text.slice(0, 300)}`)
    const groups = new Map(c.windows[0].groups.map(g => [`${g.surface} ${g.version}`, g.series[0].count]))
    assert.deepEqual([...groups], [['webgl unknown', 4 * odd.length], ['webgl 1.4.2', 8], ['webgl 1.5.0-rc.1', 4], ['server unknown', undefined]])
    // Word for word: whatever goes on is in this list.
    const words = ['static-void', 'unknown', '1.4.2', '1.5.0-rc.1', 'staging', 'webgl', 'server', forward?.key]
    for (const body of sent) for (const [, text] of body.matchAll(/"stringValue":"([^"]*)"/g)) assert(words.includes(text), text)
    await c.close()
  }
  for (const versions of [['private-label'], ['1.4.2+private'], ['10.0.0.7'], [''], Array(9).fill('1.0')]) assert.throws(() => collector({versions}), /--version/)
  // The sender's own side: a game's name for its build, surface or environment doesn't leave it either.
  assert(!wire.write([{surface: 'private', version: '1.4.2-private', environment: 'private', series: new Map([['sv.memory.managed', {name: 'sv.memory.managed', value: 1}]])}], 0, 1).includes('private'))
  console.log('PASS made-up words: builds are named only from the collector\'s own list; surface, environment, service, metric, unit, reducer and attributes too, in the report and in what would be passed on')

  // Who may post, and how much.
  {
    let clock = 60_000_000
    const c = collector({now: () => clock, versions: ['1.0', '1.1', '1.2', '1.3', '2.0']}), port = await c.listen(0)
    const status = async (...a) => (await tell(port, ...a)).status
    assert.equal(await status(batch(), {headers: {origin: 'https://evil.example'}}), 403)
    assert.equal(await status(batch(), {headers: {host: 'evil.example:4318'}}), 403)
    assert.equal(await status(batch(), {headers: {'content-type': 'text/plain'}}), 415)
    assert.equal(await status('', {method: 'GET'}), 405)
    assert.equal(await status(batch(), {at: '/v1/logs'}), 404)
    assert.equal(await status('{'), 400)
    assert.equal(await status(batch((_b, r) => { r.resource.attributes[0].value.stringValue = 'other' })), 400)
    assert.equal(await status('x'.repeat(65 * 1024)), 413)
    const yes = await tell(port, '', {method: 'OPTIONS', headers: {origin: 'staticvoid://app'}})
    assert.deepEqual([yes.status, yes.headers['access-control-allow-origin']], [204, 'staticvoid://app'])
    clock += 60_000
    // Two surfaces of four builds are all it holds.
    for (let i = 0; i < GROUPS; i++) assert.equal(await status(batch(undefined, {version: `1.${i >> 1}`, surface: i % 2 ? 'editor' : 'webgl'})), 200)
    assert.equal(await status(batch(undefined, {version: '2.0'})), 429)
    for (let i = GROUPS + 1; i < POSTS; i++) assert.equal(await status(batch(undefined, {version: '1.0'})), 200)
    assert.equal(await status(batch(undefined, {version: '1.0'})), 429)
    await c.turn()
    const [first] = c.windows[0].groups
    assert.equal(first.series[0].count, 4 * (POSTS - GROUPS))
    assert.equal(first.series[1].value, 1e8)
    for (let i = 0; i < 400; i++) { clock += 10_000; c.windows.length < 360 && c.windows.push(c.windows[0]) }
    await tell(port, batch()); await c.turn()
    assert.equal(c.windows.length, 360)
    await c.close()
    console.log(`PASS bounds: other sites, other hosts, other data, 64 KB, ${POSTS} batches a minute, ${GROUPS} programs a window, 360 windows`)
  }

  // Nobody there.
  {
    let clock = 0, up = false
    const tries = [], box = outbox('x', {now: () => clock, send: async (_to, body) => { tries.push([clock / 1000, body]); return up }})
    for (let i = 0; i < 30; i++) { box.add(i); await box.pump(); clock += 10_000 }
    assert(box.waiting <= 6)
    assert.deepEqual(tries.slice(0, 5).map(t => t[0]), [0, 10, 30, 70, 130])
    assert.equal(new Set(tries.map(t => t[1])).size, tries.length, 'nothing is sent twice')
    up = true; clock += 60_000
    await box.pump()
    assert.equal(box.waiting, 0)
    assert.equal(box.sent + box.dropped, 30)
    console.log('PASS nobody there: waits 10, 20, 40, then 60 s, keeps six batches, sends none twice, and goes on when it is back')
    const p = probes({mode: 'local', endpoint: 'http://127.0.0.1:9/v1/metrics'})
    p.record('sv.editor.load', 1); await p.stop()
    assert.deepEqual([p.sent, p.dropped], [0, 1])
  }

  // The world server's own figures, in the text SpacetimeDB 2.8.3 writes them.
  {
    const id = 'c200' + '0'.repeat(60), edges = ['0.00001', '0.00005', '0.0001', '0.0005', '0.001', '0.005', '0.01', '0.05', '0.1', '0.5', '1', '5', '10']
    const page = (n, reducer = 'entity_turn') => {
      const l = `db="${id}",reducer="${reducer}",txn_type="Reducer"`
      return ['# TYPE spacetime_txn_elapsed_time_sec histogram', ...edges.map((e, i) => `spacetime_txn_elapsed_time_sec_bucket{${l},le="${e}"} ${i < 5 ? 0 : i < 7 ? n : 2 * n}`),
        `spacetime_txn_elapsed_time_sec_bucket{${l},le="+Inf"} ${2 * n}`, `spacetime_txn_elapsed_time_sec_sum{${l}} ${n * .03}`, `spacetime_txn_elapsed_time_sec_count{${l}} ${2 * n}`,
        `spacetime_worker_connected_clients{database_identity="${id}"} 3`,
        `spacetime_num_rows_total{db="${id}",table_name="secret_table"} 9`].join('\n').replace(/^/, '')
    }
    let text = page(10)
    const s = http.createServer((q, r) => r.writeHead(q.url === '/v1/metrics' ? 200 : 404).end(text)), port = await new Promise(d => s.listen(0, '127.0.0.1', () => d(s.address().port)))
    const w = scrape.scraper(`http://127.0.0.1:${port}`)
    assert.equal(await w.look(), undefined, 'the first look only sets the start')
    text = page(60)
    const seen = await w.look(), turn = seen.get('sv.server.reducer|entityTurn')
    assert.deepEqual([turn.count, turn.buckets[5], turn.buckets[7]], [100, 50, 50])
    assert.equal(Math.round(turn.sum), 1500)
    assert.equal(seen.get('sv.server.clients').value, 3)
    assert.equal(seen.size, 2)
    const out = wire.write([{surface: 'server', version: 'x', environment: 'local', series: seen}], 0, 1e4)
    for (const no of [id, 'secret_table', 'db"', 'txn_type']) assert(!out.includes(no), no)
    text = page(5); assert.equal(await w.look(), undefined, 'a server that started again starts over')
    text = page(9, 'someones_own'); const other = await w.look(); assert(!other || ![...other.values()].some(x => x.reducer))
    s.close(); s.closeAllConnections()
    assert.equal(await w.look(), undefined)
    const source = fs.readFileSync(path.join(__dirname, '../network/world/index.ts'), 'utf8')
    assert.deepEqual([...source.matchAll(/^export const (\w+) = db\.reducer\(/gm)].map(m => m[1]).sort(), [...scrape.reducers].sort())
    console.log(`PASS world server: ticks and reducers since the last look, identity and tables left out, ${scrape.reducers.length} reducers known`)
  }

  { // The page's half of the engine (StaticVoidTelemetry.jslib), with Emscripten's helpers played by Buffer.
    const source = fs.readFileSync(path.join(__dirname, '../Packages/com.brooswit.staticvoid/Runtime/Plugins/WebGL/StaticVoidTelemetry.jslib'), 'utf8')
    const page = (window, fetch) => {
      const memory = Buffer.alloc(4096), library = {}
      const world = {LibraryManager: {library}, mergeInto: Object.assign, window, fetch, AbortController, setTimeout, clearTimeout,
        lengthBytesUTF8: Buffer.byteLength, _malloc: () => 8, stringToUTF8: (text, at, size) => { memory.fill(0); memory.write(text, at, size - 1) }, UTF8ToString: x => x}
      vm.runInNewContext(source, world)
      world.StaticVoidTelemetry = library.$StaticVoidTelemetry
      return {library, settings: () => { const at = library.StaticVoidTelemetry_Settings(); return memory.toString('utf8', at, memory.indexOf(0, at)) }}
    }
    const stored = text => ({localStorage: {getItem: k => k === 'staticVoid.telemetry' ? text : null}, location: {protocol: 'https:'}})
    assert.equal(page(stored(null)).settings(), '')
    assert.equal(page(stored('{"mode":"local"}')).settings(), '{"mode":"local"}')
    assert.equal(page({...stored('mine'), staticVoidTelemetry: '{"é":1}'}).settings(), '{"é":1}')
    assert.equal(page(stored('x'.repeat(2000))).settings(), '')
    assert.equal(page({get localStorage() { throw Error('blocked') }}).settings(), '')
    assert.equal(page({location: {protocol: 'staticvoid:'}}).library.StaticVoidTelemetry_Desktop(), 1)
    const states = [], until = async (p, not) => { while (p.library.StaticVoidTelemetry_State() === not) await new Promise(d => setTimeout(d, 2)); return p.library.StaticVoidTelemetry_State() }
    for (const [answer, end] of [[async () => ({ok: true}), 2], [async () => ({ok: false}), 3], [async () => { throw Error('nobody') }, 3], [() => { throw Error('refused') }, 3]]) {
      let sent; const p = page(stored(null), (url, how) => { sent = {url, ...how}; return answer() })
      assert.equal(p.library.StaticVoidTelemetry_State(), 0)
      p.library.StaticVoidTelemetry_Send('http://127.0.0.1:4318/v1/metrics', '{}')
      states.push(await until(p, 1)); assert.equal(states.at(-1), end)
      assert.deepEqual([sent.method, sent.credentials, sent.redirect, sent.referrerPolicy], ['POST', 'omit', 'error', 'no-referrer'])
    }
    console.log('PASS page: settings from the desktop app or this browser only, posts without cookies, referrer or redirects, failures end as failures')
  }
  fs.rmSync(tmp, {recursive: true, force: true})
})().catch(error => { console.error(error); process.exit(1) })
