import assert from 'node:assert/strict'
import test from 'node:test'
import { installSurveyV1 } from './bridge.mjs'

function fixture(origin = 'http://127.0.0.1:8080') {
  const connections = [], messages = []
  const send = (...args) => messages.push(args)
  const DbConnection = {
    builder() {
      const c = {
        joins: [], moves: [], stops: 0, disconnects: 0,
        withUri(uri) { this.uri = uri; return this },
        withDatabaseName(db) { this.database = db; return this },
        onConnect(fn) { this.connect = () => fn(this); return this },
        onConnectError(fn) { this.error = fn; return this },
        onDisconnect(fn) { this.disconnected = fn; return this },
        build() { connections.push(this); return this },
        disconnect() { this.disconnects++; this.disconnected() },
        reducers: {
          joinRoomV1(input) {
            c.joins.push(input)
            return new Promise((resolve, reject) => { c.commit = resolve; c.deny = reject })
          }
        }
      }
      return c
    }
  }
  function observeV1(c, roomId, receive, clear) {
    c.room = roomId
    c.receive = receive
    c.clear = clear
    return {
      move(input) {
        c.moves.push(input)
        return new Promise((_, reject) => { c.rejectMove = reject })
      },
      stop() { c.stops++; clear() }
    }
  }
  return { bridge: installSurveyV1(DbConnection, observeV1, { origin }), connections, messages, send }
}

const frame = (joinId, processed = 0) =>
  JSON.stringify({ roomId: 'alpha', joinId, processed, x: 0, z: 0, chunks: [] })

test('role and origin gated, no moves until applied, stationary acknowledgement forwarded intact', async () => {
  const { bridge, connections, messages, send } = fixture()
  const foreign = fixture('http://localhost:8080')
  assert.equal(foreign.bridge.open(1, send), 0)
  assert.equal(foreign.connections.length, 0)
  assert.equal(bridge.open(2, send), 0)
  assert.equal(bridge.open(1, send), 1)
  assert.equal(bridge.open(0, send), 0)
  assert.equal(connections.length, 1)
  const [c] = connections
  assert.equal(c.uri, 'ws://127.0.0.1:3000')
  assert.equal(c.database, 'survey-fixture')
  const joining = c.connect()
  await c.connect()
  assert.deepEqual(c.joins, [{ roomId: 'alpha', intent: 'host' }])
  assert.equal(c.receive, undefined)
  c.commit()
  await joining
  assert.equal(c.room, 'alpha')
  assert.equal(bridge.move('a', 1, 0, -1), 0)
  c.receive(frame('a'))
  assert.equal(bridge.move('other', 1, 0, -1), 0)
  assert.equal(bridge.move('a', 2, 0, -1), 0)
  assert.equal(bridge.move('a', 1, 1, -1), 0)
  assert.equal(bridge.move('a', 1, 0, -1), 1)
  assert.equal(bridge.move('a', 1, 0, -1), 0)
  assert.deepEqual(c.moves, [{ joinId: 'a', sequence: 1, dx: 0, dy: -1 }])
  c.receive(frame('a', 1))
  bridge.close()
  bridge.close()
  c.receive(frame('a', 2))
  assert.equal(bridge.move('a', 2, 1, 0), 0)
  assert.deepEqual([c.stops, c.disconnects], [1, 1])
  assert.deepEqual(messages, [0, 1].map(n => ['SurveyV1', 'SurveyFrame', frame('a', n)]))
})

test('close during connect/join and late move failure cannot affect replacement', async () => {
  const { bridge, connections, messages, send } = fixture()
  bridge.open(1, send)
  bridge.close()
  bridge.open(1, send)
  const [early, pending] = connections
  const waiting = pending.connect()
  bridge.close()
  bridge.open(0, send)
  const old = connections[2]
  const joined = old.connect()
  old.commit()
  await joined
  old.receive(frame('old'))
  assert.equal(bridge.move('old', 1, 1, 0), 1)
  bridge.close()
  assert.equal(bridge.open(0, send), 1)
  const current = connections[3]
  const ready = current.connect()
  current.commit()
  await ready
  current.receive(frame('new'))
  await early.connect()
  assert.deepEqual(early.joins, [])
  pending.commit()
  await waiting
  assert.equal(pending.receive, undefined)
  old.rejectMove(new Error())
  old.receive(frame('old', 1))
  old.clear()
  old.error()
  old.disconnected()
  await Promise.resolve()
  assert.deepEqual(current.joins, [{ roomId: 'alpha', intent: 'join' }])
  assert.equal(bridge.move('old', 1, 1, 0), 0)
  assert.equal(bridge.move('new', 1, 1, 0), 1)
  assert.deepEqual(messages, ['old', 'new'].map(id => ['SurveyV1', 'SurveyFrame', frame(id)]))
  current.rejectMove(new Error('not forwarded'))
  await Promise.resolve()
  current.error()
  assert.equal(messages.length, 3)
  assert.deepEqual(messages[2], ['SurveyV1', 'SurveyClosed', 'closed'])
  assert.deepEqual(connections.map(c => [c.stops, c.disconnects]), [[0,1],[0,1],[1,1],[1,1]])
})

test('join denial closes once without subscription or retry', async () => {
  const { bridge, connections, messages, send } = fixture()
  bridge.open(0, send)
  const [c] = connections
  const joining = c.connect()
  c.deny(new Error('not forwarded'))
  await joining
  c.disconnected()
  assert.equal(c.receive, undefined)
  assert.equal(c.disconnects, 1)
  assert.equal(connections.length, 1)
  assert.deepEqual(messages, [['SurveyV1', 'SurveyClosed', 'closed']])
})
