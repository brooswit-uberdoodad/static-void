'use strict'
// The editor's timings, for whatever gives it its games (project/host.cjs), such
// as the process beside a window of the Static Void app:
//   const its = require('…/telemetry/editing.cjs').editing({version})
//   const load = its.load(what plays a game), all = its.games(games())
//   its.asks(what asks the user something while a game is loaded)
//   await its.stop()             // as the window closes: sends what is left, for a second at most
// Each gives back something that does and answers the same as what it was given,
// and the time that took is all that is kept: no name, path, text or answer. Off,
// which it is unless the environment says otherwise, it is the very same thing.
const {fromEnv} = require('./probe.cjs')

/** What an app needs in it for this, by where it is in the engine. */
const needs = [...['editing', 'probe', 'wire', 'outbox', 'settings'].map(f => `telemetry/${f}.cjs`), 'packaging/desktop/app/telemetry.cjs']

function editing({probes, ...options} = {}) {
  probes ??= fromEnv(options)
  const same = what => what
  if (!probes.on) return {on: false, refused: probes.refused, games: same, load: same, asks: same, async stop() {}}
  let asked = 0 // how long the user took to answer, in all
  return {
    on: true,
    /** Opening reads the game's files too. A save has the engine's check in it, and one that is refused counts as well. */
    games: all => ({
      ...all,
      open: (...args) => probes.time('sv.editor.mount', () => all.open(...args)),
      save: (...args) => probes.time('sv.editor.save', () => all.save(...args)),
      again(...args) {
        const began = performance.now(), game = all.again(...args)
        // Before a game is open the window only asks whether one is.
        if (game) probes.record('sv.editor.load', performance.now() - began)
        return game
      },
    }),
    /** Until the game is up, less the time the user took to say yes. One that isn't played isn't counted. */
    load: play => async (...args) => {
      const began = performance.now(), before = asked, up = await play(...args)
      probes.record('sv.editor.preview', performance.now() - began - (asked - before))
      return up
    },
    asks: ask => async (...args) => {
      const began = performance.now()
      try { return await ask(...args) } finally { asked += performance.now() - began }
    },
    async stop() {
      let late
      await Promise.race([probes.stop(), new Promise(done => { late = setTimeout(done, 1000) })])
      clearTimeout(late)
    },
  }
}
module.exports = {editing, needs}
