'use strict'
// node network/private-solo/supervisor.test.cjs ABSOLUTE_COMPILED_DIRECTORY
const test = require('node:test')
const assert = require('node:assert/strict')
const {join} = require('node:path')
const {soloSupervisor} = require(join(process.argv[2],'supervisor.js'))
const {slotAdapter} = require(join(process.argv[2],'transaction.js'))
const {storage,transport} = require('./transaction.fixture.cjs')
const scope = {boundOwner:'a'.repeat(64),moduleSha256:'b'.repeat(64),roomId:'solo',seed:17}
const initial = {
  player:{x:2,y:2,health:3,loadout:0,equipment:'',manualEquipment:false,actionSeq:0},
  entity:{x:3,y:2,health:3,revision:1},counterPending:false
}
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return {promise,resolve}
}

// Shared in-memory lease + fake owned child. Only the fake server sees live rows.
function fixture() {
  const events = []
  const f = {...storage(scope,initial),events,locked:false,children:0,owner:scope.boundOwner}
  const io = {
    acquire() {
      if (f.locked) return
      f.locked = true
      events.push('lock')
      return {
        mode:f.fresh ? 'create' : 'resume',generation:f.fresh ? 0n : f.slot?.generation,
        release() {
          assert.ok(f.locked)
          if (f.unlockError) throw Error('unlock failed')
          f.locked = false
          events.push('unlock')
        }
      }
    },
    spawn() {
      if (f.spawnError) throw Error('spawn failed')
      const exit = deferred()
      f.exit = exit.resolve
      const connection = String(++f.children)
      f.connection = connection
      const apply = transport(slotAdapter,f,{get verifiedOwner(){return f.owner},connection})
      events.push('spawn')
      return {
        exited:exit.promise,
        stop(reason) {
          events.push('stop')
          f.stopReason = reason
          if (!f.holdExit) exit.resolve(f.exitCode ?? 'clean')
        },
        async connect(signal) {
          events.push('connect')
          if (f.connect) await f.connect(signal)
          return {verifiedOwner:f.owner,connection}
        },
        async transition(cmd,signal) {
          events.push(cmd.kind)
          if (f.before) await f.before(cmd,signal)
          const ack = await apply(cmd,signal)
          if (f.after) await f.after(ack,signal)
          events.push('ack:'+cmd.kind)
          return ack
        }
      }
    }
  }
  f.session = (ms=500) => soloSupervisor(scope,io,ms)
  return f
}

async function savedFixture() {
  const f = fixture()
  const first = f.session()
  await first.start('create')
  await first.close()
  f.events.length = 0
  return f
}

test('create, acknowledged suspend, then explicit resume restores changed authoritative rows', async () => {
  const f = fixture(), first = f.session()
  await first.start('create')
  f.live.player.x = 6
  f.live.entity.health = 1
  f.live.readyAt = 29n
  const wait = deferred(), pending = deferred()
  f.after = async () => { pending.resolve(); await wait.promise }
  const closing = first.close()
  await pending.promise
  assert.ok(f.locked)
  assert.ok(!f.events.includes('stop'))
  wait.resolve()
  await closing
  assert.equal(f.stopReason,'orderly')
  assert.deepEqual(f.events,['lock','spawn','connect','create','ack:create','suspend','ack:suspend','stop','unlock'])
  f.now = 9000n
  const next = f.session()
  await next.start('resume')
  assert.deepEqual([f.live.player.x,f.live.entity.health,f.live.readyAt],[6,1,9019n])
  await next.close()
  assert.equal(f.slot.generation,4n)
  assert.equal(f.locked,false)
})

test('fresh vs existing must agree; missing or corrupt state is never replaced', async () => {
  const fresh = fixture()
  await assert.rejects(fresh.session().start('resume'))
  assert.equal(fresh.children,0)
  const f = await savedFixture()
  await assert.rejects(f.session().start('create'))
  assert.deepEqual(f.events,['lock','unlock'])
  const slot = f.slot
  for (const bad of [undefined,{...slot,version:2},{...slot,saved:null},{...slot,seed:99}]) {
    f.slot = bad
    const original = structuredClone(bad)
    await assert.rejects(f.session().start('resume'))
    assert.deepEqual(f.slot,original)
    assert.equal(f.locked,false)
  }
  assert.ok(!f.events.includes('create'))
})

test('unverified child cannot request a transaction; lost ownership prevents suspend', async () => {
  const f = fixture()
  for (const owner of [undefined,'c'.repeat(64)]) {
    f.owner = owner
    await assert.rejects(f.session().start('create'))
    assert.equal(f.locked,false)
    assert.ok(!f.events.includes('create'))
  }
  f.owner = scope.boundOwner
  const session = f.session()
  await session.start('create')
  f.owner = undefined
  await assert.rejects(session.close(),/suspend unconfirmed/)
  assert.equal(f.slot.phase,'active')
  assert.equal(f.locked,false)
})

test('concurrent owners, duplicate start/close and close during connect share only one child', async () => {
  const f = fixture(), session = f.session(), ready = deferred()
  f.connect = () => ready.promise
  const started = session.start('create')
  await assert.rejects(session.start('create'))
  await assert.rejects(f.session().start('create'))
  const closing = session.close()
  assert.equal(session.close(),closing)
  ready.resolve()
  await Promise.all([started,closing])
  await assert.rejects(session.start('resume'))
  assert.equal(f.children,1)
  assert.deepEqual(f.events.slice(-4),['suspend','ack:suspend','stop','unlock'])
  assert.equal(f.slot.generation,2n)
})

test('resume timeout aborts pending work; late response cannot silently create or resume', async () => {
  const f = await savedFixture(), wait = deferred()
  const before = structuredClone(f.slot)
  let signal
  f.before = (_,s) => { signal = s; return wait.promise }
  const session = f.session(25)
  await assert.rejects(session.start('resume'))
  assert.ok(signal.aborted)
  wait.resolve()
  await assert.rejects(session.close())
  assert.equal(f.stopReason,'cleanup')
  assert.deepEqual(f.slot,before)
  assert.deepEqual(f.events,['lock','spawn','connect','resume','stop','unlock'])
})

test('lost post-commit receipt or wrong acknowledgement never reports clean save or retries', async () => {
  for (const change of [null,{generation:7n},{boundOwner:''},{committed:false},{connection:'stale'},{kind:'create'}]) {
    const f = fixture(), session = f.session(25)
    await session.start('create')
    f.after = ack => change ? Object.assign(ack,change) : new Promise(() => {})
    await assert.rejects(session.close(),/suspend unconfirmed/)
    await assert.rejects(session.close(),/suspend unconfirmed/)
    assert.equal(f.slot.phase,'suspended')
    assert.equal(f.slot.generation,2n)
    assert.equal(f.stopReason,'cleanup')
    assert.deepEqual(f.events.slice(-2),['stop','unlock'])
    assert.equal(f.events.filter(e=>e==='suspend').length,1)
  }
})

test('unconfirmed exit blocks competitors until actual exit, even after successful save', async () => {
  const f = fixture(), session = f.session(25)
  await session.start('create')
  f.holdExit = true
  await assert.rejects(session.close(),/shutdown unconfirmed/)
  assert.ok(f.locked)
  await assert.rejects(f.session().start('resume'))
  assert.equal(f.children,1)
  f.exit('clean')
  await Promise.resolve()
  assert.equal(f.locked,false)
})

test('spawn failure unlocks; unexpected child death never yields a clean close', async () => {
  const f = fixture()
  f.spawnError = true
  await assert.rejects(f.session().start('create'))
  assert.equal(f.locked,false)
  f.spawnError = false
  const session = f.session()
  await session.start('create')
  f.exit('failed')
  await Promise.resolve()
  await assert.rejects(session.close(),/suspend unconfirmed/)
  assert.ok(!f.events.includes('stop'))
  assert.equal(f.locked,false)
})

test('failed exit or unlock after acknowledged suspend still fails shutdown', async () => {
  for (const change of [{exitCode:'failed'},{unlockError:true}]) {
    const f = fixture(), session = f.session()
    Object.assign(f,change)
    await session.start('create')
    await assert.rejects(session.close(),/shutdown unconfirmed/)
    assert.equal(f.slot.phase,'suspended')
    assert.equal(f.locked,!!change.unlockError)
  }
})

test('stalled handshake and stop retain exclusion; a late handshake cannot open a slot', async () => {
  const f = fixture(), wait = deferred(), session = f.session(25)
  f.holdExit = true
  f.connect = () => wait.promise
  await assert.rejects(session.start('create'),/startup cleanup unconfirmed/)
  assert.equal(f.stopReason,'cleanup')
  assert.ok(f.locked)
  await assert.rejects(f.session().start('create'))
  wait.resolve()
  f.exit('failed')
  await Promise.resolve()
  assert.equal(f.locked,false)
  assert.equal(f.children,1)
  assert.equal(f.slot,undefined)
  assert.ok(!f.events.includes('create'))
})
