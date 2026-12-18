'use strict'
// Run from disposable compiler output. No sockets, launches, signer generation
// or access to OS keyrings. Only opaque dummy buffers touch the scratch root.
const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const {EventEmitter}=require('node:events')
const {createRequire}=require('node:module')
const [scratch,native,server,game]=process.argv.slice(2)
const {playtest}=require(path.join(game,'solo-developer-entry.cjs'))
const pins=require(path.join(game,'solo-playtest.json'))
const {claimProfile}=require('./private-profile.cjs')
const {loop,match,agentFor,transport}=require('./owned-transport.cjs')
const {runtimeHash,pinned}=require('./linux-child.cjs')
const runId='c'.repeat(32)
const profile=()=>fs.mkdtempSync(path.join(scratch,'disposable-'))
const dummy=n=>Buffer.alloc(48,n)

test('explicit entry, fixed pins and no arbitrary path or fallback',()=>{
  assert.deepEqual(playtest(['--private-solo=create:'+runId]),{mode:'create',runId})
  assert.equal(playtest(['--private-solo=reopen:'+runId]).mode,'reopen')
  for(const args of [[],['--private-solo=reset:'+runId],['--private-solo=create:../'],
    ['--private-solo=reopen:'+runId,'other']])assert.throws(()=>playtest(args))
  assert(pinned(native,runtimeHash,true).size>0)
  assert(pinned(server,pins.moduleSha256).length>0)
  assert.throws(()=>pinned(server,runtimeHash,true))
  assert.throws(()=>pinned(native+'.missing',runtimeHash,true))
})

test('one listener and its accepted socket must both belong to the pinned child',()=>{
  const l={local:'0100007F:0BB8',state:'0A',inode:'123'}
  const peer={local:l.local,remote:'0100007F:ABCD',state:'01',inode:'456'}
  const ok=(rows,owns=()=>true,expected='123',port=0xabcd)=>match(rows,owns,expected,port)
  assert.equal(ok([l,peer]),'123')
  assert.equal(ok([l,peer],i=>i==='123'),false)
  assert.equal(ok([l,peer],i=>i==='456'),false)
  assert.equal(ok([l,peer],undefined,'124'),false)
  for(const rows of [[l],[l,l,peer],[{...l,local:'00000000:0BB8'},peer],
    [l,{...peer,remote:'0100007F:AAAA'}]])assert.equal(ok(rows),false)
  assert.equal(ok([l,peer],undefined,'123',0),false)
})

test('HTTP agent releases no socket before ownership; header-only SDK transport rejects other routes',async()=>{
  for(const approved of [false,true]){
    const s=Object.assign(new EventEmitter(),{destroy(){this.destroyed=true}})
    const agent=agentFor(()=>{if(!approved)throw Error();return true},
      addr=>{assert.deepEqual(addr,{host:'127.0.0.1',port:3000});return s})
    let result
    assert.equal(agent.createConnection({},(err,socket)=>{result={err,socket}}),undefined)
    assert.equal(result,undefined)
    s.emit('connect')
    await Promise.resolve()
    assert.equal(result.socket===s,approved)
    assert.equal(!!result.err,!approved)
    assert.equal(!!s.destroyed,!approved)
  }
  const url='ws://127.0.0.1:3000/v1/database/'+pins.database+'/subscribe?compression=None&confirmed=true'
  let socket
  class Mock extends EventEmitter {
    constructor(address,_,opts){
      super()
      socket=this
      assert.equal(address,url)
      assert.equal(opts.followRedirects,false)
      assert.equal(opts.perMessageDeflate,false)
      assert(opts.headers.Authorization && opts.agent.createConnection)
    }
    close(){this.emit('close')}
  }
  const wire=transport({verify:()=>false,database:pins.database,WS:Mock})
  const h={Authorization:'Bearer '+runId}
  assert.throws(()=>wire.headerSocket(url+'&extra',[],h))
  const stream=wire.headerSocket(url,[],h)
  let observed
  stream.onmessage=({data})=>{observed=[...data]}
  socket.onmessage({data:new Uint8Array([0,1,2])})
  assert.deepEqual(observed,[1,2])
  assert(!wire.drained())
  stream.close()
  assert(wire.drained())
})

test('exclusive profile, partial enrollment, no create on reopen, durable CAS and duplicate close',()=>{
  const p=profile()
  assert.throws(()=>claimProfile(p,'reopen'))
  const slot=claimProfile(p,'create')
  assert.throws(()=>claimProfile(p,'reopen'))
  assert.throws(()=>slot.commit(dummy(1)))
  slot.stage(dummy(1))
  slot.commit(dummy(2))
  assert.throws(()=>slot.commit(dummy(2)))
  slot.unlock()
  assert.throws(()=>claimProfile(p,'create'))
  const next=claimProfile(p,'reopen')
  assert.deepEqual(next.blob,dummy(2))
  assert.throws(()=>next.stage(dummy(3)))
  next.commit(dummy(4))
  next.unlock()
  const stale=claimProfile(p,'reopen')
  const record=stale.root+'/owner.sealed'
  assert.equal(fs.statSync(record).mode&0o777,0o600)
  assert.deepEqual(stale.blob,dummy(4))
  fs.writeFileSync(record,dummy(5))
  assert.throws(()=>stale.commit(dummy(6)))
  assert.deepEqual(fs.readFileSync(record),dummy(5))
  stale.unlock()
  const half=profile(),pending=claimProfile(half,'create')
  pending.stage(dummy(7));pending.unlock()
  for(const m of ['create','reopen'])assert.throws(()=>claimProfile(half,m))
})

async function exercise(fault){
  const temp=profile(), dir=path.join(temp,'sv-playtest-'+runId)
  fs.mkdirSync(dir,{mode:0o700})
  const events=[]
  const requireHere=createRequire(__filename)
  const resource=file=>file===path.join(__dirname,'sidecar/module.js')?server:
    file===path.join(__dirname,'sidecar/spacetimedb-standalone')?native:file
  const disk={...fs,statfsSync:()=>({type:0x01021994}),
    realpathSync:file=>resource(file)!==file?file:fs.realpathSync(file),
    openSync:(file,flags)=>fs.openSync(resource(file),flags),
    statSync:file=>fs.statSync(resource(file))}
  let running=false,drained=true,closing=false,proofs=0
  const signals=[],deadlines=[]
  function deadline(fn,ms){
    deadlines.push(ms)
    return setImmediate(fn)
  }
  function spawn(file,args,opts){
    assert.equal(resource(file),native)
    assert.deepEqual(args,['start','--listen-addr','127.0.0.1:3000','--data-dir',
      dir+'/private-gameplay-v1/data','--non-interactive','--jwt-priv-key-path',
      'test-key-path','--jwt-pub-key-path','test-pub-path'])
    assert.deepEqual(opts.env,{})
    assert.equal(opts.stdio,'ignore')
    assert.equal(opts.shell,false)
    assert.equal(running,false)
    running=true
    events.push('start')
    return Object.assign(new EventEmitter(),{pid:777,exitCode:null,signalCode:null,kill(signal){
      signals.push(signal)
      if(fault==='refused')return false
      this.killed=true
      if(fault==='timeout')return true
      if(fault==='error'){this.emit('error',Error('mock'));return true}
      this.signalCode=fault==='signalled'?'SIGTERM':null
      this.exitCode=this.signalCode?null:fault==='nonzero'?1:0
      running=false
      events.push('stop');this.emit('exit',this.exitCode,this.signalCode)
      return true
    }})
  }
  const mocks={
    'node:fs':disk,'node:os':{networkInterfaces:()=>({lo:[]})},'node:child_process':{spawn},ws:{},
    './owned-transport.cjs':{loop,vacant:()=>!running && !(closing && fault==='busy'),
      owned:()=>running && (closing && ++proofs===2 && fault==='changed'?'456':'123'),
      transport:()=>({issue(){events.push('issue')},publish(){events.push('publish');return true},
        drained:()=>drained,cancel(){}})},
    './private-profile.cjs':{...require('./private-profile.cjs'),signer(){
      return {key:'test-key-path',pub:'test-pub-path',clear(){events.push('clear')}}
    }}
  }
  const loaded={exports:{}},portable={exports:{}}
  const main={type:'browser',platform:'linux',arch:'x64',getuid:()=>1000}
  vm.compileFunction(fs.readFileSync(path.join(__dirname,'portable-lease.cjs'),'utf8'),
    ['module','require','process'])(portable,requireHere,main)
  mocks['./portable-lease.cjs']=portable.exports
  vm.compileFunction(fs.readFileSync(path.join(__dirname,'linux-child.cjs'),'utf8'),
    ['module','require','process','__dirname','setTimeout','clearTimeout'])(loaded,k=>mocks[k]??requireHere(k),
      main,__dirname,deadline,clearImmediate)
  let backend='basic_text'
  const electron={app:{isReady:()=>true,isPackaged:true,getPath:k=>k==='temp'?temp:dir},
    safeStorage:{isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>backend}}
  const claim=mode=>loaded.exports.claimLinux({profile:dir,runId,mode,pins,electron})
  assert.throws(()=>claim('create'))
  assert.deepEqual(fs.readdirSync(dir),[])
  backend='gnome_libsecret'
  const first=claim('create')
  first.prepare()
  backend='basic_text'
  await assert.rejects(first.startOwned())
  assert.deepEqual(events,[])
  backend='gnome_libsecret'
  assert(await first.startOwned())
  await assert.rejects(first.startOwned())
  await first.issue();await first.issue()
  assert(await first.stageEncrypted(dummy(1)))
  assert(await first.publish('',{},first.moduleBytes))
  await assert.rejects(first.publish('',{},first.moduleBytes))
  await assert.rejects(first.stopOwned())
  assert(await first.commitEncrypted(dummy(2)))
  drained=false
  await assert.rejects(first.stopOwned())
  assert.deepEqual(signals,[])
  drained=true
  closing=true
  if(fault){
    await assert.rejects(first.stopOwned())
    await assert.rejects(first.stopOwned())
    assert.deepEqual(signals,fault==='changed'?[]:['SIGINT'])
    assert.deepEqual(deadlines,fault==='changed'?[]:[5000])
    assert.equal(first.current(),false)
    assert(fs.statSync(dir+'/private-gameplay-v1/in-use').isDirectory())
    assert.throws(()=>claim('reopen').prepare())
    return
  }
  assert(await first.stopOwned())
  const again=claim('reopen')
  again.prepare()
  assert.deepEqual(again.blob,dummy(2))
  assert(await again.startOwned())
  await assert.rejects(again.issue())
  await assert.rejects(again.publish('',{},again.moduleBytes))
  assert(await again.commitEncrypted(dummy(4)))
  assert(await again.stopOwned())
  assert.deepEqual(signals,['SIGINT','SIGINT'])
  assert.deepEqual(events,['start','clear','issue','issue','publish','stop','start','clear','stop'])
  assert.equal(running,false)
}
test('actual Linux supervisor: sealed and drained before SIGINT; clean exit permits reopen',()=>exercise())
for(const fault of ['changed','refused','error','timeout','signalled','nonzero','busy']){
  test('Linux stop holds lease without retry or escalation: '+fault,()=>exercise(fault))
}
