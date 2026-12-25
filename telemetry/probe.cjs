'use strict'
// The engine's probes for programs in Node, such as the editor's tools:
//   const probes = require('…/telemetry/probe.cjs').fromEnv()
//   const project = await probes.time('sv.editor.load', () => openProject(folder))
//   await probes.stop()          // sends what is left
// Off, which it is unless the environment says otherwise, time() just calls what
// it is given: no clock, no timer, no request.
const settings = require('./settings.cjs')
const {client, put, write} = require('./wire.cjs')
const {outbox} = require('./outbox.cjs')
const WINDOW = 10_000

const off = refused => ({on: false, refused, record() {}, time: (_name, work) => work(), async flush() {}, async stop() {}, sent: 0, dropped: 0})

function probes(asked, {version = 'unknown', surface = 'editor', send, now = Date.now} = {}) {
  const {refused, to, environment} = settings.check(asked)
  if (refused) return off(refused)
  let series = new Map(), since = now(), told = 0
  const box = outbox(to, {send, now})
  const record = (name, value) => { if (Object.hasOwn(client, name)) put(series, name, value) }
  const flush = () => {
    const until = now()
    record('sv.telemetry.dropped', box.dropped - told)
    told = box.dropped
    if (series.size) box.add(write([{surface, version, environment, series}], since, until))
    series = new Map(); since = until
    return box.pump()
  }
  const timer = setInterval(flush, WINDOW)
  timer.unref()
  return {
    on: true, record, flush,
    /** Times what work does, whether it answers at once or later, and also if it fails. */
    time(name, work) {
      const began = performance.now(), end = () => record(name, performance.now() - began)
      let result
      try { result = work() } catch (error) { end(); throw error }
      if (typeof result?.then !== 'function') { end(); return result }
      return result.then(value => { end(); return value }, error => { end(); throw error })
    },
    async stop() { clearInterval(timer); await flush(); box.stop() },
    get sent() { return box.sent }, get dropped() { return box.dropped }
  }
}
module.exports = {probes, fromEnv: options => probes(settings.fromEnv(), options)}
