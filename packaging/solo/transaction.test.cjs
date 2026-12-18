'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {join} = require('node:path')
const {slotAdapter} = require(join(process.argv[2],'transaction.js'))
const {storage,transport} = require('./transaction.fixture.cjs')

const scope = {boundOwner:'a'.repeat(64),moduleSha256:'b'.repeat(64),roomId:'solo',seed:17}
const initial = {
  player:{x:2,y:2,health:3,loadout:0,equipment:'',manualEquipment:false,actionSeq:0},
  entity:{x:3,y:2,health:3,revision:1},counterPending:false
}
const peer = {verifiedOwner:scope.boundOwner,connection:'one'}
const command = (kind,expected) => ({...scope,connection:'one',kind,expected})
const create = command('create',0n), suspend = command('suspend',1n), resume = command('resume',2n)
const send = (f,cmd,who=peer,signal=new AbortController().signal) =>
  transport(slotAdapter,f,who)(cmd,signal)
const state = ({slot,live,clock,fresh,commits}) => structuredClone({slot,live,clock,fresh,commits})

async function before(cmd) {
  const f = storage(scope,initial)
  f.connection = peer.connection
  if (cmd.kind === 'create') return f
  await send(f,create)
  f.live.player.actionSeq = 4
  f.live.entity.health = 1
  f.live.counterPending = true
  f.live.readyAt = 47n
  f.clock.armedAt = 9n
  if (cmd.kind === 'resume') await send(f,suspend)
  return f
}

test('every write and commit failure rolls back all rows, including fresh provisioning', async () => {
  for (const cmd of [create,suspend,resume]) {
    const f = await before(cmd)
    const original = state(f)
    for (const fail of ['slot','live','clock','refused:slot','refused:live','refused:clock','commit']) {
      f.fail = fail
      await assert.rejects(send(f,cmd),/failed/)
      assert.deepEqual(state(f),original)
    }
  }
})

test('no acknowledgement or visible changes before commit; cancellation rolls back', async () => {
  const f = await before(suspend), original = state(f)
  const controller = new AbortController()
  let release, staged, settled = false
  const ready = new Promise(resolve => { staged = resolve })
  f.beforeCommit = () => new Promise(resolve => { release = resolve; staged() })
  const pending = send(f,suspend,peer,controller.signal).finally(()=>{ settled = true })
  await ready
  assert.equal(settled,false)
  assert.deepEqual(state(f),original)
  controller.abort()
  release()
  await assert.rejects(pending,{name:'AbortError'})
  assert.deepEqual(state(f),original)
})

test('parallel operations commit once; only one current-generation clock and counter return', async () => {
  const f = await before(create)
  for (const cmd of [create,suspend,resume]) {
    if (cmd === suspend) {
      f.live.counterPending = true
      f.live.readyAt = 47n
      f.clock.armedAt = 9n
    }
    if (cmd === resume) f.now = 10000n
    const both = await Promise.allSettled([send(f,cmd),send(f,cmd)])
    assert.deepEqual(both.map(r=>r.status),['fulfilled','rejected'])
    assert.deepEqual(both[0].value,{...cmd,committed:true,generation:cmd.expected+1n})
    assert.equal(f.commits,Number(cmd.expected)+1)
    if (cmd === suspend) assert.deepEqual([f.live,f.clock],[null,null])
  }
  assert.deepEqual(f.clock,{generation:3n,interval:100n,armedAt:10000n})
  assert.equal(f.live.readyAt,10037n)
  await assert.rejects(send(f,suspend))
  assert.equal(f.commits,3)
})

test('forged scope and stale connection fail even when command agrees with the caller', async () => {
  const f = await before(resume), original = state(f)
  for (const foreign of [null,{...peer,verifiedOwner:'c'.repeat(64)},{...peer,connection:'other'}]) {
    await assert.rejects(send(f,resume,foreign))
    if (foreign) await assert.rejects(send(f,{...resume,boundOwner:foreign.verifiedOwner,
      connection:foreign.connection},foreign))
  }
  for (const changes of [{moduleSha256:'d'.repeat(64)},{roomId:'other'},{seed:18},
    {connection:'other'},{expected:1n},{kind:'host'}]) await assert.rejects(send(f,{...resume,...changes}))
  const pending = send(f,resume)
  f.connection = 'replacement' // lease changed before lock acquisition
  await assert.rejects(pending,/binding/)
  assert.deepEqual(state(f),original)
})

test('invalid stored scope or inconsistent timer never silently repaired', async () => {
  for (const cmd of [resume,suspend]) {
    for (const corrupt of [
      f=>{ f.slot.boundOwner = 'c'.repeat(64) },
      f=>{ f.slot.generation++ },
      f=>{ f.clock = {generation:0n,interval:100n,armedAt:null} }
    ]) {
      const f = await before(cmd)
      corrupt(f)
      const original = state(f)
      await assert.rejects(send(f,cmd))
      assert.deepEqual(state(f),original)
    }
  }
})

test('lost or stale result after commit is not acknowledged, retried or reverted', async () => {
  for (const fail of ['lost','stale','unrelated']) {
    const f = await before(suspend)
    f.fail = fail
    await assert.rejects(send(f,suspend),/lost|Unconfirmed/)
    assert.equal(f.slot.phase,'suspended')
    assert.equal(f.commits,2)
    const saved = state(f)
    await assert.rejects(send(f,suspend),/Stale/)
    assert.deepEqual(state(f),saved)
  }
})
