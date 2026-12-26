'use strict'
// Everything about telemetry that needs neither Unity nor a world server:
//   node telemetry/check.cjs
// With UNITY_DATA it uses Unity's Mono, as tools/world/check.sh does, else the one on the PATH.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const assert = require('node:assert/strict')
const {spawn, execFileSync} = require('node:child_process')
const {collector} = require('./collector.cjs'), wire = require('./wire.cjs')
const runtime = path.join(__dirname, '../Packages/com.brooswit.staticvoid/Runtime')

async function engine() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-telemetry-')), data = process.env.UNITY_DATA
  const mono = data ? data + '/MonoBleedingEdge/bin/mono' : 'mono'
  const mcs = data ? [mono, data + '/MonoBleedingEdge/lib/mono/4.5/mcs.exe'] : ['mcs']
  const got = collector()
  try {
    execFileSync(mcs[0], [...mcs.slice(1), '-nologo', '-nowarn:0067,0169,0414,0649', '-langversion:7.2', '-r:System.Web.Extensions', '-r:Microsoft.CSharp',
      '-out:' + out + '/TelemetryCheck.exe', path.join(__dirname, 'TelemetryCheck.cs'), ...['Telemetry', 'StaticVoidSessionContracts'].map(f => path.join(runtime, f + '.cs'))], {stdio:'inherit'})
    const port = await got.listen(0)
    const said = await new Promise((done, fail) => {
      const run = spawn(mono, [out + '/TelemetryCheck.exe', path.join(__dirname, 'cases.json'), String(port)], {stdio:['ignore', 'pipe', 'inherit']})
      let text = ''
      run.stdout.on('data', d => { text += d })
      run.on('error', fail)
      run.on('close', code => code ? fail(Error(text + 'the engine check ended with ' + code)) : done(text))
    })
    const line = said.split('\n').find(l => l.startsWith('METRICS '))
    console.log(said.split('\n').filter(l => l.startsWith('PASS')).join('\n'))
    // The engine and the tools name and count the same things: C# Probe and wire.cjs client.
    const metrics = JSON.parse(line.slice(8)).resourceMetrics[0].scopeMetrics[0].metrics, named = {}
    for (const m of metrics) named[m.name] = {kind:m.histogram ? 'spread' : m.sum ? 'count' : 'level', unit:m.unit, ...m.histogram && {bounds:m.histogram.dataPoints[0].explicitBounds}}
    assert.deepEqual(named, JSON.parse(JSON.stringify(wire.client)))
    console.log(`PASS the engine and the tools agree on ${metrics.length} metrics, their units and their buckets`)
    assert.equal(got.about().batches, 1, 'what the engine posted was taken')
  } finally { await got.close(); fs.rmSync(out, {recursive:true, force:true}) }
}
const tools = () => new Promise((done, fail) => spawn(process.execPath, [path.join(__dirname, 'test.cjs')], {stdio:'inherit'})
  .on('close', code => code ? fail(Error('telemetry/test.cjs failed')) : done()))
tools().then(engine).catch(e => { console.error(e); process.exitCode = 1 })
