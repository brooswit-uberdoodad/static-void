'use strict'
// Sends batches one at a time and never lets them pile up: at most six wait, the
// oldest goes first, and one that failed is not sent again, for it may have
// arrived. After a failure it leaves the other side alone for 10 s, then 20, 40
// and 60. The same as Telemetry.cs does.
const MOST = 6, PATIENCE = 4000

async function post(to, body) {
  const response = await fetch(to, {method: 'POST', body, headers: {'Content-Type': 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(PATIENCE)})
  const text = await response.text().catch(() => '')
  if (!response.ok) return false
  // A receiver can take a batch and still refuse some of it.
  try { return !(+JSON.parse(text).partialSuccess?.rejectedDataPoints > 0) } catch { return true }
}

function outbox(to, {send = post, now = Date.now} = {}) {
  const waiting = []
  let busy, failures = 0, retry = 0, stopped = false
  const box = {
    sent: 0, dropped: 0,
    get waiting() { return waiting.length },
    add(body) {
      if (stopped) return
      if (waiting.length >= MOST) { waiting.shift(); box.dropped++ }
      waiting.push(body)
      box.pump()
    },
    /** Sends the next one if it may; resolves when nothing is on its way. */
    pump() {
      if (!busy && !stopped && waiting.length && now() >= retry) busy = Promise.resolve().then(() => send(to, waiting.shift())).catch(() => false).then(ok => {
        busy = undefined
        if (ok) { box.sent++; failures = 0; return box.pump() }
        box.dropped++
        retry = now() + 1000 * Math.min(60, 10 * 2 ** failures++)
      })
      return busy ?? Promise.resolve()
    },
    stop() { stopped = true; waiting.length = 0 }
  }
  return box
}
module.exports = {outbox}
