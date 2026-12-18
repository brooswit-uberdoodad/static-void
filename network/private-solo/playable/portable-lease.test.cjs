'use strict'
// Exercise the real common lease against deliberately incomplete native ports.
// No target binaries, keychains, files under a user profile, or real sockets.
const test=require('node:test')
const assert=require('node:assert/strict')
const {compileFunction}=require('node:vm')
const {EventEmitter}=require('node:events')
const {readFileSync}=require('node:fs')
const {createHash}=require('node:crypto')
const {agentFor}=require('./owned-transport.cjs')
const source=readFileSync(require.resolve('./portable-lease.cjs'),'utf8')
const tick=()=>new Promise(r=>setImmediate(r))
function fixture(platform='win32',arch='x64'){
  const main={type:'browser',platform,arch}
  const mod={exports:{}}
  compileFunction(source,['module','require','process'])(mod,require,main)
  const {claimLease,targets}=mod.exports
  const target=platform+'-'+arch, runId='a'.repeat(32)
  const profile='/tmp/sv-playtest-'+runId
  const moduleBytes=Buffer.from('test input')
  const pins={profile:'solo-gameplay-dev-v1',database:'private',
    moduleSha256:createHash('sha256').update(moduleBytes).digest('hex')}
  const log=[]
  const f={available:true,live:true,locked:true,exited:true,drained:true,log}
  const electron={app:{isPackaged:true,isReady:()=>true,getPath:k=>k==='temp'?'/tmp':profile},
    safeStorage:{isEncryptionAvailable:()=>f.available}}
  const proof={pid:32,listener:'native-handle-7'}
  const driver={target,runtimeHash:targets[target],
    reserve(){
      log.push('reserve')
      return {current:()=>f.locked,unlock(){log.push('unlock');f.locked=false},
        commit(){log.push('commit');return true}}
    },
    start(){log.push('start');return {...proof}},alive:()=>f.live,
    listener:async()=>({...proof}),
    accepted:async port=>({...proof,acceptedPid:proof.pid,peerPort:port}),
    async stopAndConfirm(){log.push('stop');return f.exited}}
  const transport=({verify})=>{f.verify=verify;return {drained:()=>f.drained,cancel(){}}}
  f.driver=driver
  f.claim=()=>claimLease({profile,runId,mode:'reopen',electron,moduleBytes,pins,driver,transport})
  return f
}
function socket(){
  return Object.assign(new EventEmitter(),{localAddress:'127.0.0.1',localPort:42000,
    remoteAddress:'127.0.0.1',remotePort:3000,destroy(){this.destroyed=true}})
}
for(const [os,cpu] of [['win32','x64'],['darwin','arm64'],['darwin','x64']]){
  test(os+' '+cpu+' contract: secure vault, correct target, stop only after commit and drain',async()=>{
    const f=fixture(os,cpu)
    f.available=false
    assert.throws(f.claim)
    assert.deepEqual(f.log,[])
    f.available=true
    const lease=f.claim()
    lease.prepare()
    f.available=false
    await assert.rejects(lease.startOwned())
    assert.deepEqual(f.log,['reserve'])
    f.available=true
    assert(await lease.startOwned())
    await assert.rejects(lease.startOwned())
    await assert.rejects(lease.issue())
    await assert.rejects(lease.publish())
    await assert.rejects(lease.stopOwned())
    f.available=false
    await assert.rejects(lease.commitEncrypted())
    f.available=true
    assert(await lease.commitEncrypted())
    f.drained=false
    await assert.rejects(lease.stopOwned())
    f.drained=true
    assert(await lease.stopOwned())
    assert.deepEqual(f.log,['reserve','start','commit','stop','unlock'])
    assert.equal(await f.verify(socket()),false)
    f.driver.runtimeHash='0'.repeat(64)
    assert.throws(f.claim)
  })
}
test('missing driver method, unsupported architecture and legacy listener alone cannot admit',async()=>{
  assert.throws(fixture('win32','arm64').claim)
  const incomplete=fixture()
  delete incomplete.driver.accepted
  assert.throws(incomplete.claim)
  const f=fixture(),lease=f.claim()
  lease.prepare()
  assert(await lease.startOwned())
  assert.equal(await f.verify(),false)
  assert.equal(await f.verify(socket()),true)
  assert.equal(await f.verify({...socket(),remotePort:3001}),false)
  assert.equal(await f.verify({...socket(),localAddress:'0.0.0.0'}),false)
  const observe=f.driver.accepted
  for(const patch of [{acceptedPid:undefined},{acceptedPid:31},{listener:'changed'},{peerPort:3000},{pid:11}]){
    f.driver.accepted=async port=>({...await observe(port),...patch})
    assert.equal(await f.verify(socket()),false)
  }
  f.driver.accepted=async()=>true
  assert.equal(await f.verify(socket()),false)
})
test('pending native proof is invalidated by child exit, lock loss or a closed or changed socket',async()=>{
  for(const invalidate of [(f,s)=>s.destroy(),f=>{f.live=false},f=>{f.locked=false},(f,s)=>{s.localPort++}]){
    const f=fixture('darwin','arm64'), lease=f.claim(),s=socket()
    lease.prepare()
    assert(await lease.startOwned())
    let resolve
    const proof=await f.driver.accepted(s.localPort)
    f.driver.accepted=()=>new Promise(r=>{resolve=r})
    const pending=f.verify(s)
    invalidate(f,s)
    resolve(proof)
    assert.equal(await pending,false)
  }
})
test('agent waits for resolved proof and ignores a late success after close',async()=>{
  for(const close of [false,true]){
    const s=socket(),answers=[]
    let resolve
    const agent=agentFor(()=>new Promise(r=>{resolve=r}),()=>s)
    agent.createConnection({},(error,result)=>answers.push(error?'denied':result))
    s.emit('connect')
    assert.equal(answers.length,0)
    if(close)s.emit('close')
    resolve(true)
    await tick()
    assert.deepEqual(answers,[close?'denied':s])
  }
})
test('uncertain native exit holds the profile and refuses a second stop',async()=>{
  const f=fixture(),lease=f.claim()
  lease.prepare()
  assert(await lease.startOwned())
  assert(await lease.commitEncrypted())
  f.exited=false
  await assert.rejects(lease.stopOwned())
  await assert.rejects(lease.stopOwned())
  assert.equal(f.locked,true)
  assert.deepEqual(f.log,['reserve','start','commit','stop'])
})
