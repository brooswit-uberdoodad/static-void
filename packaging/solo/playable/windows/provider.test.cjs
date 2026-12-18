'use strict'
// Pass a cross-compiled helper path. Read it as data only. No real spawn,
// socket, Windows vault, profile, or OS impersonation.
const test=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {compileFunction}=require('node:vm')
const {readFileSync}=require('node:fs')
const {createHash}=require('node:crypto')
const path=require('node:path').win32
const {createRequire}=require('node:module')
const binary=readFileSync(process.argv[2])
const guard=readFileSync(process.argv[3])
const listener='01db001000000001'
const stamp='72 '+listener
const socket=()=>({remoteAddress:'127.0.0.1',localAddress:'127.0.0.1',remotePort:3000,localPort:50001})
function fixture(){
  const f={available:true,held:false,drained:true,log:[],exit:0,ack:'STOPPED',image:binary}
  const child=Object.assign(new EventEmitter(),{stdin:new EventEmitter(),stdout:new EventEmitter(),exitCode:null,signalCode:null})
  const reply=s=>child.stdout.emit('data',Buffer.from(s))
  child.stdin.destroy=()=>{f.log.push('aborted')}
  child.stdin.write=line=>{
    f.log.push(line.trim())
    queueMicrotask(()=>{
      if(line==='STOP\n'){
        if(f.ack)reply(f.ack+'\n')
        child.exitCode=f.exit
        child.emit('close',f.exit,null)
      }else reply((f.answer??('OWN '+stamp+' '+line.trim()))+'\n')
    })
  }
  const proc={type:'browser',platform:'win32',arch:'x64',versions:{electron:'45.7.0'},resourcesPath:'C:\\package\\resources'}
  const helper=path.join(proc.resourcesPath,'private-solo','lease-win.exe')
  const runId='a'.repeat(32), temp='C:\\temp', profile=path.join(temp,'sv-playtest-'+runId)
  const root=path.join(profile,'private-gameplay-v1')
  const safeStorage={isEncryptionAvailable:()=>f.available,
    encryptString:s=>Buffer.from(f.plain?s:'ciphertext'),decryptString:()=>f.badDecrypt?'wrong':'private-solo-v1'}
  f.dialogs=[]
  const electron={app:{isReady:()=>true,isPackaged:true,getPath:k=>k==='temp'?temp:profile},safeStorage,
    dialog:{showMessageBox(options){f.dialogs.push(options);return new Promise(()=>{})}}}
  const profileStore={reserve(p,m,h){
    assert.deepEqual([p,m,h],[profile,'reopen',helper])
    f.log.push('reserve');f.held=true
    return {root,current:()=>f.held,unlock(){f.log.push('unlock');f.held=false},
      openSigner(){f.log.push('signer');return {clear(){f.log.push('clear');return true}}},
      stage(){throw Error('not fresh')},commit(){f.log.push('committed');return true}}
  }}
  const hooks={
    'node:path':path,
    'node:fs':{realpathSync:{native:x=>x},lstatSync:()=>({isFile:()=>true,nlink:1,size:f.image.length}),
      readFileSync:p=>{assert.equal(p,helper);return f.image}},
    'node:child_process':{spawn(file,args,opts){
      assert.equal(file,helper)
      assert.deepEqual(args,[])
      assert.deepEqual(opts,{cwd:root,stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true,env:{}})
      f.log.push('spawn')
      queueMicrotask(()=>{
        if(f.early){
          if(f.early.output)reply(f.early.output)
          if(f.early.error)child.emit('error',Error('not a prerequisite'))
          child.exitCode=f.early.code
          child.signalCode=f.early.signal??null
          child.emit('close',child.exitCode,child.signalCode)
        }else{reply('REA');reply('DY '+stamp+'\n')}
      })
      return child
    }},
    '../owned-transport.cjs':{transport:({verify})=>{f.verify=verify;return {
      issue:()=>true,publish:()=>{f.log.push('publish');return true},drained:()=>f.drained,cancel(){}}}}
  }
  function load(file){
    const mod={},local=createRequire(require.resolve(file))
    compileFunction(readFileSync(require.resolve(file),'utf8'),['require','process','module'])(
      name=>hooks[name]??local(name),proc,mod)
    return mod.exports
  }
  hooks['../portable-lease.cjs']=load('../portable-lease.cjs')
  const {claimWindows,claimProtectedWindows}=load('./provider.cjs')
  const mockFS=hooks['node:fs'],mockChild=hooks['node:child_process']
  const guardExe=path.join(proc.resourcesPath,'private-solo','profile-win.exe')
  f.guardImage=guard
  f.lines=[]
  hooks['node:fs']={...mockFS,readFileSync:p=>{assert.equal(p,guardExe);return f.guardImage}}
  hooks['node:child_process']={spawnSync(file,args,opts){
    assert.equal(file,guardExe)
    assert.deepEqual(args,[])
    assert.equal(opts.cwd,temp)
    assert.equal(opts.shell,false)
    assert.deepEqual(opts.env,{})
    assert.equal(opts.timeout,3000)
    f.log.push(opts.input)
    return {status:f.bootExit??0,signal:null,stdout:'PROFILE\n'}
  },spawn(file,args,opts){
    assert.equal(file,guardExe)
    assert.deepEqual(args,[])
    assert.deepEqual(opts,{cwd:profile,stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true,env:{}})
    const g=Object.assign(new EventEmitter(),{stdin:new EventEmitter(),stdout:new EventEmitter(),exitCode:null,signalCode:null})
    g.stdin.destroy=()=>{f.aborted=true}
    g.stdin.write=raw=>{
      const line=raw.trim()
      f.lines.push(line)
      const op=line.split(' ')[0]
      f.log.push(op)
      const response=op==='create'?'FRESH':op==='reopen'?'EXISTING YWJj':op==='END'?'RELEASED':'OK'
      const respond=()=>{
        if(op===f.lose)return g.emit('close',1,null)
        g.stdout.emit('data',Buffer.from((op===f.bad?'unexpected diagnostic':response)+'\n'))
        if(op==='END')g.emit('close',f.guardExit||0,null)
      }
      if(f.defer===op)f.respond=respond
      else queueMicrotask(respond)
    }
    return g
  }}
  hooks['./profile.cjs']=load('./profile.cjs')
  f.boot=(opts={})=>hooks['./profile.cjs'].prepareProfile({enabled:true,
    app:{...electron.app,isReady:()=>false},mode:'create',runId,...opts})
  hooks['node:fs']=mockFS
  hooks['node:child_process']=mockChild
  const moduleBytes=Buffer.from('fixture')
  const pins={database:'private',profile:'solo-gameplay-dev-v1',moduleSha256:createHash('sha256').update(moduleBytes).digest('hex')}
  f.protected=mode=>claimProtectedWindows({enabled:true,profile,runId,mode,moduleBytes,pins,electron})
  return Object.assign(f,{proc,child,moduleBytes,claim:(overrides={})=>claimWindows({enabled:true,profile,runId,mode:'reopen',
    moduleBytes,pins,electron,profileStore,...overrides})})
}

test('only silent preflight 42 explains the prerequisite; release guard without a saved game',async()=>{
  for(const mode of ['create','reopen']){
    const f=fixture(),lease=f.protected(mode)
    f.early={code:42}
    await lease.prepare()
    await assert.rejects(lease.startOwned(),{message:'Private Windows child unavailable'})
    await assert.rejects(lease.startOwned())
    await assert.rejects(lease.stopOwned())
    assert(await lease.abortStart())
    assert.deepEqual(f.log,[mode,'SIGN','spawn','aborted','CLEAR','END'])
    assert.equal(f.dialogs.length,1)
    const [d]=f.dialogs
    assert.match(d.message,/Microsoft Visual C\+\+ v14 Redistributable \(x64\)/)
    assert.match(d.detail,/MSVCP140\.dll.*install or repair/)
    assert.deepEqual(d.buttons,['OK'])
  }
})
test('denial, bad output, signal, error or failed CLEAR cannot become a VC diagnosis or release',async()=>{
  for(const early of [{code:1},{code:42,signal:'SIGTERM'},{code:42,output:'x'},
    {code:42,error:true},{code:42,output:'READY '+stamp+'\n'},{code:42,clearFails:true}]){
    const f=fixture(),lease=f.protected('reopen')
    f.early=early
    if(early.clearFails)f.bad='CLEAR'
    await lease.prepare()
    await assert.rejects(lease.startOwned())
    await assert.rejects(lease.abortStart())
    assert.deepEqual(f.dialogs,[])
    assert(!f.log.includes('END'))
  }
})
test('verified helper pin and real common lease; no credentials or address on control pipe',async()=>{
  const f=fixture(),lease=f.claim()
  await lease.prepare()
  assert(await lease.startOwned())
  assert.deepEqual(f.log,['reserve','signer','spawn','clear','0'])
  assert.equal(await f.verify({...socket(),remoteAddress:'10.1.2.3'}),false)
  assert.equal(await f.verify({...socket(),localAddress:'0.0.0.0'}),false)
  f.answer='PENDING'
  assert.equal(await f.verify(socket()),false)
  f.answer=undefined
  assert.deepEqual(await Promise.all([f.verify(socket()),f.verify({...socket(),localPort:50002})]),[true,true])
  assert.deepEqual(f.log.slice(5),['50001','50001','50002'])
  await assert.rejects(lease.stopOwned())
  assert(await lease.commitEncrypted(Buffer.from('opaque')))
  f.drained=false
  await assert.rejects(lease.stopOwned())
  f.drained=true
  assert(await lease.stopOwned())
  assert.deepEqual(f.log.slice(-4),['committed','0','STOP','unlock'])
  assert.equal(f.held,false)
  assert.deepEqual(f.dialogs,[])
})

test('pre-ready creation accepts only a fixed private directory; no ACL repair or mode fallback',()=>{
  const f=fixture()
  assert.throws(()=>f.boot({enabled:false}))
  assert.throws(()=>f.boot({runId:'../elsewhere'}))
  assert.throws(()=>f.boot({mode:'reset'}))
  assert.deepEqual(f.log,[])
  const id='a'.repeat(32)
  assert.equal(f.boot(),path.join('C:\\temp','sv-playtest-'+id))
  f.bootExit=1
  assert.throws(()=>f.boot({mode:'reopen'}),{message:'Private profile unavailable'})
  assert.deepEqual(f.log,['PROFILE create '+id+'\n','PROFILE reopen '+id+'\n'])
})

test('fresh profile: signing files cleared before enrollment, no publish until durable stage',async()=>{
  const f=fixture(),lease=f.protected('create')
  await lease.prepare()
  assert.equal(lease.blob,undefined)
  assert(await lease.startOwned())
  await lease.issue()
  await lease.issue()
  f.defer='STAGE'
  const pending=lease.stageEncrypted(Buffer.from('opaque'))
  await new Promise(resolve=>setImmediate(resolve))
  await assert.rejects(lease.publish('/',{},f.moduleBytes))
  f.respond()
  assert(await pending)
  assert(await lease.publish('/',{},f.moduleBytes))
  assert(await lease.commitEncrypted(Buffer.from('other')))
  assert(await lease.stopOwned())
  assert.deepEqual(f.log.filter(x=>x!=='0'),['create','SIGN','spawn','CLEAR','STAGE','publish','COMMIT','STOP','END'])
})

test('cancel during reservation waits for the exact late guard and releases it once',async()=>{
  const f=fixture(),lease=f.protected('create')
  f.defer='create'
  const preparing=lease.prepare()
  assert.throws(()=>lease.prepare())
  const rejected=assert.rejects(preparing)
  const closing=lease.abortStart()
  f.respond()
  await rejected
  assert(await closing)
  assert.deepEqual(f.log,['create','END'])
})

test('protected reopen binds the real lease to two pinned images; commit waits for storage',async()=>{
  const f=fixture(),lease=f.protected('reopen')
  await lease.prepare()
  assert.equal(lease.blob.toString(),'abc')
  assert(await lease.startOwned())
  f.defer='COMMIT'
  const pending=lease.commitEncrypted(Buffer.from('opaque'))
  await new Promise(resolve=>setImmediate(resolve))
  await assert.rejects(lease.stopOwned())
  f.respond()
  assert(await pending)
  assert(await lease.stopOwned())
  assert.match(f.lines[0],/^reopen [a-f0-9]{64}$/)
  assert.deepEqual(f.lines.slice(1),['SIGN','CLEAR','COMMIT b3BhcXVl','END'])
  assert(f.log.indexOf('CLEAR')<f.log.indexOf('COMMIT'))
  assert(f.log.indexOf('STOP')<f.log.indexOf('END'))
})
test('guard image mismatch, protocol failure, signer cleanup loss, and bad exit fail closed',async()=>{
  for(const failure of ['image','create','CLEAR','COMMIT','END']){
    const f=fixture(),lease=f.protected(failure==='create'?'create':'reopen')
    if(failure==='image')f.guardImage=Buffer.from('other')
    if(failure==='create')f.bad='create'
    if(['image','create'].includes(failure)){
      await assert.rejects(lease.prepare(),{message:'Private profile unavailable'})
      assert(!f.log.includes('spawn'))
      continue
    }
    await lease.prepare()
    if(failure==='CLEAR'){
      f.lose='CLEAR'
      await assert.rejects(lease.startOwned())
      assert.equal(lease.current(),false)
      assert(!f.log.includes('COMMIT'))
      continue
    }
    assert(await lease.startOwned())
    if(failure==='COMMIT'){
      f.lose='COMMIT'
      await assert.rejects(lease.commitEncrypted(Buffer.from('opaque')))
      await assert.rejects(lease.stopOwned())
      assert(!f.log.includes('STOP'))
      assert(!f.log.includes('END'))
    }else{
      f.guardExit=1
      assert(await lease.commitEncrypted(Buffer.from('opaque')))
      await assert.rejects(lease.stopOwned())
    }
  }
})
test('disabled/unsupported hosts, missing store, absent or bad vault cannot start',async()=>{
  const f=fixture()
  assert.throws(()=>f.claim({enabled:false}))
  assert.throws(()=>f.claim({profileStore:null}))
  f.proc.arch='arm64';assert.throws(()=>f.claim())
  f.proc.arch='x64';f.proc.type='renderer';assert.throws(()=>f.claim())
  f.proc.type='browser';f.available=false;assert.throws(()=>f.claim())
  f.available=true;f.plain=true;await assert.rejects(f.claim().prepare())
  f.plain=false;f.badDecrypt=true;await assert.rejects(f.claim().prepare())
  assert.deepEqual(f.log,[])
})
test('vault loss or altered helper fails before signer and spawn',async()=>{
  for(const which of ['image','vault']){
    const f=fixture(),lease=f.claim()
    await lease.prepare()
    if(which==='image')f.image=Buffer.from('other')
    else f.available=false
    await assert.rejects(lease.startOwned())
    assert(await lease.abortStart())
    assert.deepEqual(f.log,['reserve','unlock'])
  }
})
test('wrong child, listener, peer, malformed/duplicate response or late exit cannot attest a socket',async()=>{
  for(const line of ['OWN 73 '+listener+' 50001','OWN 72 01db001000000002 50001',
    'OWN '+stamp+' 50002','OWN '+stamp+' 0','OWN '+stamp+' 50001\nSTOPPED','X'.repeat(65)]){
    const f=fixture(),lease=f.claim()
    await lease.prepare()
    assert(await lease.startOwned())
    f.answer=line
    await assert.rejects(f.verify(socket()))
    assert.equal(lease.current(),false)
    assert(f.held)
  }
  const f=fixture(),lease=f.claim()
  await lease.prepare();assert(await lease.startOwned())
  const pending=f.verify(socket())
  f.child.emit('close',0,null)
  await assert.rejects(pending)
  assert(f.held)
})
test('EOF, wrong final acknowledgement or nonzero exit never releases the slot',async()=>{
  for(const [ack,exit] of [[null,0],['READY',0],['STOPPED',1],['STOPPED',42]]){
    const f=fixture(),lease=f.claim()
    await lease.prepare()
    assert(await lease.startOwned())
    assert(await lease.commitEncrypted(Buffer.from('opaque')))
    f.ack=ack;f.exit=exit
    await assert.rejects(lease.stopOwned())
    await assert.rejects(lease.stopOwned())
    assert(f.held)
    assert.equal(f.log.filter(s=>s==='STOP').length,1)
    assert.deepEqual(f.dialogs,[])
  }
})

test('bounded startup and exit: silence or STOPPED without process exit cannot succeed',async()=>{
  const mod={}, timers=new Map()
  compileFunction(readFileSync(require.resolve('./protocol.cjs'),'utf8'),
    ['module','setTimeout','clearTimeout'])(mod,
    (fn,ms)=>{timers.set(ms,fn);return ms},id=>timers.delete(id))
  for(const phase of ['ready','exit']){
    const child=Object.assign(new EventEmitter(),{stdin:new EventEmitter(),stdout:new EventEmitter(),
      exitCode:null,signalCode:null})
    let aborted=false
    child.stdin.destroy=()=>{aborted=true}
    child.stdin.write=line=>{
      assert.equal(line,'STOP\n')
      child.stdout.emit('data',Buffer.from('STOPPED\n'))
    }
    const watcher=mod.exports.supervise(child)
    if(phase==='ready'){
      timers.get(13500)()
      await assert.rejects(watcher.ready)
    }else{
      child.stdout.emit('data',Buffer.from('READY '+stamp+'\n'))
      await watcher.ready
      const pending=watcher.stop()
      await new Promise(r=>setImmediate(r))
      timers.get(5500)()
      assert.equal(await pending,false)
    }
    assert.equal(watcher.alive(),false)
    assert.equal(aborted,true)
    assert.equal(timers.size,0)
  }
})
