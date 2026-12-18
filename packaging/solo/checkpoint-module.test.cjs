'use strict'
// Run the private module's compiled callbacks with a mocked SpacetimeDB API.
// No SDK runtime, listener, authority, or user profile. The actual SDK typecheck
// and compiler run separately in build-checkpoint.sh.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { compileFunction } = require('node:vm')
const { createRequire } = require('node:module')

function callbacks() {
  const file = join(process.argv[2], 'checkpoint-module.js')
  const out = {}, load = createRequire(file)
  const column = () => ({primaryKey:()=>({})})
  const platform = {
    t: Object.fromEntries(['object','row','u32','u64','string','bool','option','array','identity']
      .map(k=>[k,column])),
    SenderError: class extends Error {},
    table:opts=>opts,
    schema:tables=>({ tables, init:f=>f, clientConnected:f=>f, clientDisconnected:f=>f,
      view:(opts,_,f)=>{ assert.equal(opts.public,true); return f },
      reducer:(params,f)=>{ assert.deepEqual(Object.keys(params).sort(),
        ['database','expected','kind','moduleSha256','protocol']); return f } })
  }
  const run = compileFunction(readFileSync(file,'utf8'),['exports','require'],{filename:file})
  run(out, name=>name==='spacetimedb/server' ? platform : load(name))
  return out
}
const api = callbacks()
const identity = digit=>Object.freeze({toHexString:()=>digit.repeat(64),
  isEqual(other){return other.toHexString()===this.toHexString()}})
const principal=identity('a'), player=identity('b'), database=identity('c')
const hash='d'.repeat(64), protocol='private-owner-v1'
const client = (sender,digit)=>({sender, databaseIdentity:database,
  connectionId:{toHexString:()=>digit.repeat(32)},senderAuth:{hasJWT:true}})
const owner=client(principal,'1'), other=client(player,'2'), next=client(principal,'3')
function fixture() {
  let stored, now=100n
  // Only the host commits after the callback returns. A throw discards draft.
  function invoke(fn,actor,input,fail=false) {
    let draft=stored
    const checkpoint={
      insert(row) {assert.equal(draft,undefined); draft=row},
      id:{find:id=>id===1?draft:undefined,
        update(row){ assert.ok(draft); draft=row; if(fail) throw Error('write failed') }}
    }
    const result=fn({...actor,db:{checkpoint},timestamp:{microsSinceUnixEpoch:now}},input)
    assert.equal(result instanceof Promise,false)
    stored=draft
    return result
  }
  invoke(api.init,{sender:principal,databaseIdentity:database,connectionId:null})
  return {
    read:()=>stored, now:value=>{now=value},
    connect:actor=>invoke(api.connected,actor), disconnect:actor=>invoke(api.disconnected,actor),
    receipt:actor=>invoke(api.receipt,actor),
    send:(actor,kind,expected,changes={},fail=false)=>invoke(api.transition,actor,
      {protocol,database,moduleSha256:hash,kind,expected,...changes},fail)
  }
}

test('private schema: init publisher only, not first authenticated connection or ordinary game identity',()=>{
  assert.deepEqual(Object.keys(api).sort(),['connected','default','disconnected','init','receipt','transition'])
  assert.deepEqual(api.default.tables,{checkpoint:{name:'checkpoint',public:false}})
  const f=fixture()
  f.connect(other)
  assert.equal(f.read().publisher,principal)
  assert.deepEqual(f.receipt(other),[])
  assert.throws(()=>f.send(other,'create',0n),/not supervisor/)
  assert.throws(()=>f.connect({...owner,senderAuth:{hasJWT:false}}))
  f.connect(owner)
  assert.deepEqual(f.receipt(owner),[{publisher:principal,generation:0n,writer:'',
    protocol,database,moduleSha256:''}])
  assert.deepEqual(f.receipt(other),[])
  assert.throws(()=>f.send({...other,connectionId:owner.connectionId},'create',0n),/not supervisor/)
  assert.throws(()=>f.connect(next))
  assert.throws(()=>f.send(next,'create',0n))
  assert.throws(()=>f.send({...owner,senderAuth:{hasJWT:false}},'create',0n))
  assert.equal(f.read().generation,0n)
})

test('unsupported protocol/database, invalid digest, replay and failed write do not advance receipt',()=>{
  const f=fixture()
  f.connect(owner)
  const initial=f.read()
  for(const delta of [{protocol:'hosted'},{database:player},{moduleSha256:'bad'},
    {moduleSha256:'0'.repeat(64)},{kind:'host'},{expected:1n}])
    assert.throws(()=>f.send(owner,'create',0n,delta))
  assert.throws(()=>f.send({...owner,databaseIdentity:player},'create',0n))
  assert.throws(()=>f.send(owner,'create',0n,{},true),/write failed/)
  assert.equal(f.read(),initial)
  assert.equal(f.receipt(owner)[0].generation,0n)
  assert.equal(f.send(owner,'create',0n),undefined)
  const committed=f.read()
  assert.throws(()=>f.send(owner,'create',0n))
  assert.throws(()=>f.send(owner,'suspend',1n,{moduleSha256:'e'.repeat(64)}))
  assert.throws(()=>f.send(other,'suspend',1n))
  assert.throws(()=>f.send(owner,'suspend',1n,{},true))
  assert.equal(f.read(),committed)
  assert.deepEqual(f.receipt(owner),[{publisher:principal,generation:1n,
    writer:'1'.repeat(32),database,protocol,moduleSha256:hash}])
})

test('unknown stored scope is neither an ownership proof nor permission to create',()=>{
  for(const delta of [{seed:18},{roomId:'other'},{protocol:'older'}]) {
    const f=fixture()
    f.connect(owner)
    Object.assign(f.read(),delta)
    assert.deepEqual(f.receipt(owner),[])
    assert.throws(()=>f.send(owner,'create',0n))
    assert.equal(f.read().generation,0n)
  }
})

test('server snapshot survives suspend/reconnect with exact writer, recovery and one clock intent',()=>{
  const f=fixture()
  f.connect(owner)
  f.send(owner,'create',0n)
  // Simulate trusted simulation progress in storage, never as reducer input.
  const state={player:{x:6,y:2,health:2,loadout:2,equipment:'test-selection',
    manualEquipment:true,actionSeq:31},entity:{x:5,y:2,health:1,revision:27},counterPending:true}
  Object.assign(f.read(),{state:structuredClone(state),readyAt:139n,armedAt:98n})
  f.send(owner,'suspend',1n)
  assert.deepEqual(f.read().state,state)
  assert.equal(f.read().interval,0n)
  assert.equal(f.read().armedAt,undefined)
  assert.equal(f.read().recovery,39n)
  assert.equal(f.read().readyAt,0n)
  assert.throws(()=>f.send(owner,'suspend',1n))
  f.disconnect(owner)
  assert.deepEqual(f.receipt(owner),[])
  f.connect(next)
  f.disconnect(owner)
  const saved=f.read()
  assert.deepEqual(f.receipt(next),[{publisher:principal,generation:2n,writer:'1'.repeat(32),
    protocol,database,moduleSha256:hash}])
  assert.throws(()=>f.send(owner,'resume',2n))
  assert.throws(()=>f.send(other,'resume',2n))
  assert.throws(()=>f.send(next,'resume',1n))
  assert.equal(f.read(),saved)
  f.now(10000n)
  f.send(next,'resume',2n)
  assert.deepEqual(f.read().state,state)
  assert.equal(f.read().readyAt,10039n)
  assert.equal(f.read().interval,1000000n)
  assert.equal(f.read().armedAt,10000n)
  assert.equal(f.read().recovery,0n)
  assert.equal(f.receipt(next)[0].writer,'3'.repeat(32))
  assert.throws(()=>f.send(next,'resume',2n))
  assert.equal(f.read().generation,3n)
  assert.deepEqual(f.receipt(other),[])
})
