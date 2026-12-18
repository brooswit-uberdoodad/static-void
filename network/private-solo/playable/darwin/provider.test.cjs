'use strict'
// Run only from isolated compiled output. All positive OS observations are
// fixtures. There is no signature override in the product provider.
const assert=require('node:assert/strict')
const test=require('node:test')
const {compileFunction}=require('node:vm')
const {createRequire}=require('node:module')
const {createHash}=require('node:crypto')
const {readFileSync}=require('node:fs')
const {targets}=require('../portable-lease.cjs')
const {inspect}=require('./image.cjs')
const digest=b=>createHash('sha256').update(b).digest('hex')
const loop={host:'127.0.0.1',port:3000}

function fixture(arch,realImage){
  const runId='a'.repeat(32),profile='/fixture/sv-playtest-'+runId
  const proc={type:'browser',versions:{electron:'45.7.0'},resourcesPath:'/fixture/Private.app/Contents/Resources',
    arch,platform:'darwin',getuid:()=>501}
  const moduleBytes=Buffer.from('inert')
  const pins={database:'private',profile:'solo-gameplay-dev-v1',moduleSha256:digest(moduleBytes)}
  const expected=targets['darwin-'+arch]
  const f={log:[],live:true,held:true,drained:true,available:true}
  const log=f.log
  const electron={app:{isPackaged:true,isReady:()=>true,getPath:k=>k==='temp'?'/fixture':profile},
    safeStorage:{isEncryptionAvailable(){log.push('availability');return f.available},
      encryptString(text){log.push('seal');return Buffer.from(f.plain?text:'fixture')},
      decryptString(){return 'private-mac-solo-v1'}}}
  const owner={pid:17,instance:'5'.repeat(32)}
  const listener={...owner,family:4,protocol:'tcp',address:loop.host,port:loop.port,state:'LISTEN',socket:'6'.repeat(32)}
  const table={...owner,completeIPv4:true,completeIPv6:true}
  const child={...owner,signerCleared:true,alive:who=>f.live && who.instance===owner.instance,
    async observe(request,peerPort,signal){
      if(f.hang){f.signal=signal;return new Promise(()=>{})}
      const r={...table,request,listeners:[listener],dynamicStatus:0,requirementMatched:true,imageBound:true,imageHash:expected,
        connections:[{...listener,state:'ESTABLISHED',socket:'7'.repeat(32),peerAddress:loop.host,peerPort}],peerPort,...f.sample}
      if(f.interrupt)f.interrupt()
      return r
    },
    async terminateAndWait(request){
      log.push('wait');f.live=false
      return {...table,request,listeners:[],reaped:true,termRequested:true,signal:null,exitCode:0,forced:false,...f.exit}
    }}
  const native={
    verifyStatic(image){
      log.push('static')
      assert.equal(image.file,'/fixture/Private.app/Contents/Helpers/spacetimedb-standalone')
      assert.equal(image.hash,expected)
      return {appStatus:0,childStatus:0,requirementsMatched:true,imageBound:true,imageHash:expected,nativeArch:arch,...f.code}
    },
    reserve(options){
      assert.equal(options.profile,profile)
      log.push('reserve')
      return {uid:501,root:profile+'/private-gameplay-v1',permissions:0o700,noLinks:true,ownerOnly:true,
        exclusive:true,current:()=>f.held,unlock(){log.push('unlock');f.held=false},
        stage(){return true},commit(){log.push('commit');return true},
        startOwned(address){assert.deepEqual(address,loop);log.push('start');return child},...f.slot}
    }}
  const hooks={
    'node:fs':{realpathSync:{native:x=>x},constants:{O_RDONLY:0,O_NOFOLLOW:1},openSync:()=>10,
      closeSync(){},fstatSync:()=>({isFile:()=>true,nlink:1n,mode:0o755n,size:100n,dev:10n,ino:42n,ctimeNs:15n}),
      readFileSync:()=>realImage??Buffer.from('inert')},
    '../owned-transport.cjs':{loop,transport:({verify})=>{f.verify=verify;return {drained:()=>f.drained,cancel(){}}}}
  }
  if(!realImage)hooks['./image.cjs']={candidate:(_,cpu,pin)=>{assert.equal(cpu,arch);assert.equal(pin,expected)}}
  function load(file){
    const mod={},local=createRequire(require.resolve(file))
    compileFunction(readFileSync(require.resolve(file),'utf8'),['require','process','module'])(
      name=>hooks[name]??local(name),proc,mod)
    return mod.exports
  }
  hooks['../portable-lease.cjs']=load('../portable-lease.cjs')
  const {claimDarwin}=load('./provider.cjs')
  f.claim=(patch={})=>claimDarwin({enabled:true,electron,profile,runId,mode:'reopen',pins,moduleBytes,native,...patch})
  return f
}

const socket=()=>({remoteAddress:loop.host,remotePort:3000,localAddress:loop.host,localPort:50210})
if(process.argv[2]){
  const arch=process.argv[2],image=readFileSync(0)
  test('actual pinned '+arch+' image denied before native calls or vault use',()=>{
    assert.equal(digest(image),targets['darwin-'+arch])
    const state=inspect(image,arch)
    assert.equal(state,arch==='arm64'?'ad-hoc':'unsigned')
    const f=fixture(arch,image)
    assert.throws(()=>f.claim(),/Invalid private Mac image/)
    assert.deepEqual(f.log,[])
    console.log(arch,digest(image),state)
  })
}else for(const arch of ['arm64','x64']){
  test(arch+' fixture: ordered commit/drain/reap/unlock through the shared lease',async()=>{
    const f=fixture(arch),lease=f.claim()
    await lease.prepare()
    assert(await lease.startOwned())
    await assert.rejects(lease.startOwned())
    assert(await f.verify(socket()))
    assert.equal(await f.verify({...socket(),remoteAddress:'::1'}),false)
    await assert.rejects(lease.issue())
    await assert.rejects(lease.stopOwned())
    assert(await lease.commitEncrypted(Buffer.from('opaque')))
    f.drained=false
    await assert.rejects(lease.stopOwned())
    f.drained=true
    assert(await lease.stopOwned())
    assert.deepEqual(f.log.filter(s=>s!=='availability'),['static','seal','reserve','seal','start','commit','wait','unlock'])
  })
  test(arch+' fixture: fail before child on unavailable code, vault or profile evidence',async()=>{
    const f=fixture(arch)
    for(const patch of [{enabled:false},{native:null},{profile:'/other'}])assert.throws(()=>f.claim(patch))
    f.available=false
    assert.throws(()=>f.claim())
    for(const patch of [{plain:true},{code:{appStatus:-1}},{code:{childStatus:-1}},
      {code:{nativeArch:'other'}},{code:{requirementsMatched:false}},{code:{imageBound:false}},{code:{imageHash:'other'}},
      {slot:{uid:502}},{slot:{noLinks:false}},{slot:{permissions:0o755}},{slot:{exclusive:false}}]){
      const state=Object.assign(fixture(arch),patch)
      await assert.rejects(state.claim().prepare())
      assert(!state.log.includes('start'))
    }
  })
  test(arch+' fixture: reject child exit in flight, dynamic mismatch and uncertain shutdown',async()=>{
    for(const kind of ['exit','signed','shutdown','hash','timeout']){
      const f=fixture(arch),lease=f.claim()
      await lease.prepare();assert(await lease.startOwned())
      if(kind==='shutdown'){
        assert(await lease.commitEncrypted(Buffer.from('opaque')))
        f.exit={reaped:false}
        await assert.rejects(lease.stopOwned())
      }else{
        if(kind==='exit')f.interrupt=()=>{f.live=false}
        else if(kind==='timeout')f.hang=true
        else f.sample=kind==='hash'?{imageHash:'other'}:{dynamicStatus:-1}
        await assert.rejects(f.verify(socket()))
        if(kind==='timeout')assert(f.signal.aborted)
      }
      assert(!lease.current())
      assert(f.held)
    }
  })
}
