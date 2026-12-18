'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { firstEnrollment } = require(require('node:path').join(process.argv[2], 'enrollment.js'))

const target = { database:'solo-test', moduleSha256:'a'.repeat(64), roomId:'solo', seed:9 }
const owner = 'b'.repeat(64), other = 'c'.repeat(64)
const binding = { moduleSha256:target.moduleSha256, roomId:'solo', seed:9, boundOwner:owner }
const denied = err => err.message === 'Solo enrollment unconfirmed' && !err.cause

function fixture() {
  const calls = []
  let current = true, taken = false
  const row = { publisher:owner, generation:0n, writer:'' }
  const proof = { database:target.database, identity:owner, connection:'d'.repeat(32),
    confirmed:true, applied:true, rows:[row] }
  const authority = {
    identity:'0x'+owner.toUpperCase(),
    async publishAuthenticated(path, hash, signal) {
      calls.push('publish')
      assert.equal(path, '/v1/database/solo-test?host_type=Js')
      assert.equal(hash, target.moduleSha256)
      assert.equal(signal.aborted, false)
      return { published:true, moduleSha256:hash }
    },
    async confirmedReceipt(path, signal) {
      calls.push('read')
      assert.equal(path, '/v1/database/solo-test/subscribe?compression=None&confirmed=true')
      assert.equal(signal.aborted, false)
      return proof
    },
    stageOwner(scope, connection) {
      calls.push('stage')
      assert.deepEqual(scope, binding)
      assert.ok(Object.isFrozen(scope))
      return connection === 'd'.repeat(32)
    }
  }
  const lease = {
    current:()=>current,
    async issue(path, signal) {
      calls.push('issue')
      assert.equal(path, '/v1/identity')
      assert.equal(signal.aborted, false)
      return authority
    },
    dispose() { calls.push('dispose'); current = false }
  }
  const io = {
    claimFresh(t) {
      assert.deepEqual(t, target)
      assert.ok(Object.isFrozen(t))
      if (taken) return
      taken = true
      return lease
    }
  }
  return { io, calls, authority, lease, row, proof, revoke:()=>{ current=false },
    make:(ms=500)=>firstEnrollment(target, io, ms) }
}

test('only the issued authority publishes, confirms and stages a projected owner binding', async () => {
  const f = fixture()
  const input = { ...target, boundOwner:other, address:'unused' }
  const enroll = firstEnrollment(input, f.io, 500)
  input.database = 'changed'
  f.proof.unrelated = 'mock-private-state'
  const result = await enroll()
  assert.deepEqual(result, binding)
  assert.ok(Object.isFrozen(result))
  assert.deepEqual(f.calls, ['issue','publish','read','stage','dispose'])
  await assert.rejects(enroll(), denied)
})

test('no caller-supplied authority, path injection, non-fresh or unowned attempt', async () => {
  const f = fixture()
  await assert.rejects(f.make()({boundOwner:owner}), denied)
  for (const change of [{database:'solo?token=x'}, {moduleSha256:'invalid'}, {seed:-1}])
    await assert.rejects(firstEnrollment({...target,...change}, f.io, 500)(), denied)
  await assert.rejects(firstEnrollment(target, {claimFresh:()=>undefined}, 500)(), denied)
  f.revoke()
  await assert.rejects(f.make()(), denied)
  assert.deepEqual(f.calls, ['dispose'])
})

test('one attempt per fresh lease even across concurrent coordinators', async () => {
  const f = fixture(), run = f.make()
  const results = await Promise.allSettled([run(), run(), f.make()()])
  assert.deepEqual(results.map(r=>r.status), ['fulfilled','rejected','rejected'])
  assert.equal(f.calls.filter(x=>x==='publish').length, 1)
})

test('no fallback on missing identity, lost publication or wrong module', async () => {
  for (const id of [undefined, '', '0'.repeat(64), 'bad']) {
    const f = fixture()
    f.authority.identity = id
    await assert.rejects(f.make()(), denied)
    assert.deepEqual(f.calls, ['issue','dispose'])
  }
  for (const result of [undefined, {published:false,moduleSha256:target.moduleSha256},
                         {published:true,moduleSha256:other}]) {
    const f = fixture()
    f.authority.publishAuthenticated = async () => result
    await assert.rejects(f.make()(), denied)
    assert.deepEqual(f.calls, ['issue','dispose'])
  }
})

test('only a fresh single committed init row for this publisher and SDK session', async () => {
  for (const change of [{identity:other}, {database:'other'}, {connection:''},
    {applied:false}, {confirmed:false}, {rows:[]}, {rows:[{},{}]},
    ...[{publisher:other},{generation:1n},{writer:owner}].map(row=>({row}))]) {
    const f = fixture()
    if (change.row) Object.assign(f.row, change.row)
    else Object.assign(f.proof, change)
    await assert.rejects(f.make()(), denied)
    assert.deepEqual(f.calls, ['issue','publish','read','dispose'])
  }
})

test('lost ownership, rejected staging and dependency errors cannot yield a binding or leak details', async () => {
  for (const method of ['issue','publishAuthenticated','confirmedReceipt','stageOwner','dispose']) {
    const f = fixture()
    const object = method in f.lease ? f.lease : f.authority
    object[method] = () => { throw Error('mock-sensitive-detail') }
    await assert.rejects(f.make()(), denied)
  }
  const f = fixture()
  f.authority.confirmedReceipt = async () => { f.revoke(); return f.proof }
  await assert.rejects(f.make()(), denied)
  assert.ok(!f.calls.includes('stage'))
  const g = fixture()
  g.proof.connection = 'e'.repeat(32) // stale relative to the held SDK connection
  await assert.rejects(g.make()(), denied)
})

test('first gameplay caller cannot take the enrolled slot; only the supervisor commits generation one', async () => {
  const { slotAdapter } = require(require('node:path').join(process.argv[2], 'transaction.js'))
  const { storage, transport } = require('./transaction.fixture.cjs')
  const scope = await fixture().make()()
  const state = storage(scope, {
    player:{x:1,y:2,health:3,loadout:0,equipment:'',manualEquipment:false,actionSeq:0},
    entity:{x:3,y:2,health:3,revision:1},counterPending:false
  })
  const connection = state.connection = 'new-supervisor-connection'
  const create = verifiedOwner => transport(slotAdapter, state, {verifiedOwner, connection})(
    {...scope,kind:'create',expected:0n,connection}, new AbortController().signal)
  await assert.rejects(create(other), /Unverified Solo binding/)
  assert.equal(state.commits, 0)
  assert.equal(state.slot, undefined)
  const receipt = await create(owner)
  assert.equal(receipt.committed, true)
  assert.equal(receipt.generation, 1n)
  assert.equal(state.slot.boundOwner, owner)
  assert.equal(state.commits, 1)
})

test('timeout aborts; late confirmation cannot stage or retry', async () => {
  const f = fixture()
  let finish, signal
  f.authority.confirmedReceipt = (_,s) => new Promise(resolve=>{ finish=resolve; signal=s })
  const run = f.make(25)
  await assert.rejects(run(), denied)
  assert.equal(signal.aborted, true)
  finish(f.proof)
  await new Promise(resolve=>setImmediate(resolve))
  await assert.rejects(run(), denied)
  assert.deepEqual(f.calls, ['issue','publish','dispose'])
})
