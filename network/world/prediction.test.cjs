// Offline input for the grid prediction replay. Reads the module build only.
'use strict'
const assert = require('node:assert/strict')
const {api, client} = require('./test-module.cjs')(process.argv[2])
const player = client('A')
api.joinRoom(player, {roomId:'alpha', intent:'host'})
assert.deepEqual(api.myPosition(player), [{roomId:'alpha', x:0, z:0}])

// Sequence numbers simulate ordered input resolution in this test only.
// myPosition has no sequence; a rejected move emits no position receipt.
// Read the view explicitly after each attempt, including the rejection.
const trace = []
function attempt(micros, dx, dy, x, z, rejected=false) {
  player.timestamp.microsSinceUnixEpoch = micros
  const move = () => api.moveIntent(player, {dx,dy})
  if (rejected) assert.throws(move, {message:'Invalid step'})
  else move()
  const rows = api.myPosition(player)
  assert.deepEqual(rows, [{roomId:'alpha', x, z}])
  const simulatedSequence = trace.length + 1
  trace.push({simulatedSequence, dx, dz:dy, ...rows[0]})
}

attempt(1n, -1, 0, -1, 0)
attempt(50001n, -1, 0, -1, 0, true)
attempt(100001n, 0, 1, -1, 1)
process.stdout.write(JSON.stringify(trace) + '\n')
