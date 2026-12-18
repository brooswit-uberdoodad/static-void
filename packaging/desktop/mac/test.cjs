'use strict'
// Offline fixture: no real lsof, subprocess, key, connection, or Electron.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm')
const assert=require('node:assert/strict'), crypto=require('node:crypto')
const {EventEmitter}=require('node:events')
const dir=fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'mac-solo-')))
const contents=dir+'/Test App.app/Contents', bin=contents+'/Helpers', appDir=contents+'/Resources/app'
const save=dir+'/Library/Application Support/Test'
const app={isPackaged:true,getPath:key=>{assert.equal(key,'userData');return save}}
const hash=s=>crypto.createHash('sha256').update(s).digest('hex')
const config={database:'test',moduleSha256:hash('module')}
const pins={cli:hash('cli'),standalone:hash('db')}
const schema={tables:[{name:'room'},{name:'player',table_access:{Private:{}}}],
  reducers:['join_room','move_intent','action_intent'].map(name=>({name})),
  misc_exports:['players_in_my_room','entity_in_my_room'].map(name=>({View:{name,is_public:true,is_anonymous:false}}))}
let pid=42, extra='', row, exited=false, probes=0, published=0, stopped=0, inspect=0, delay
const cp={
  execFile(file,args,opts,cb){
    assert.equal(file,'/usr/sbin/lsof')
    assert.equal(args.join(' '),'-nP -iTCP:3000 -sTCP:LISTEN -T -Fpftn')
    assert(!opts.shell && opts.timeout===1000 && opts.maxBuffer===16384 && !opts.env.PATH)
    const done=()=>cb(exited?Error('timeout'):null,row??('p'+pid+'\nf7\ntIPv4\nn127.0.0.1:3000\n'),extra)
    if (++inspect===delay) setImmediate(done)
    else queueMicrotask(done)
  },
  spawn(file,args,opts){
    assert(!opts.shell && !Object.keys(opts.env).length && opts.cwd.startsWith(save+'/solo-'))
    const c=Object.assign(new EventEmitter(),{pid:++pid,exitCode:null,signalCode:null})
    c.kill=signal=>{
      assert(!c.killed);c.killed=true;c.signalCode=signal||'SIGTERM'
      stopped++;c.emit('exit',null,c.signalCode)
    }
    if(file===bin+'/spacetimedb-cli'){
      assert.equal(args.at(-2),appDir+'/sidecar/module.js')
      assert(args.includes('--no-config')&&args.includes('--anonymous')&&args.includes('http://127.0.0.1:3000'))
      assert.equal(opts.timeout,15000)
      pid--;published++;queueMicrotask(()=>c.emit('exit',0))
    }else{
      assert.equal(file,bin+'/spacetimedb-standalone')
      assert.equal(args[2],'127.0.0.1:3000')
      assert.equal(args.at(-1),opts.cwd+'/public.pem')
    }
    return c
  }
}
const http={get(opts,accept){
  assert.equal(opts.host,'127.0.0.1');assert.equal(opts.port,3000)
  assert.equal(opts.path,'/v1/database/test/schema?version=9')
  const req=new EventEmitter()
  queueMicrotask(()=>{
    probes++
    const res=Object.assign(new EventEmitter(),{statusCode:200,setEncoding(){}})
    accept(res);res.emit('data',JSON.stringify(schema));res.emit('end');req.emit('close')
  })
  return req
}}
function load(file,arch,rt){
  const module={}
  const imports={'./solo.json':config,'./darwin-2.8.3.json':{[arch]:pins},
    'node:http':http,'node:child_process':cp,'./local-child.cjs':require('../local-child.cjs'),
    './private-runtime.cjs':rt,'node:crypto':{...crypto,generateKeyPairSync:()=>({privateKey:'mock',publicKey:'mock'})}}
  if (file==='private-runtime.cjs') imports['./schema.cjs']=load('../schema.cjs',arch)
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{
    module,process:{platform:'darwin',arch,getuid:process.getuid},Buffer,setTimeout,clearTimeout,
    __dirname:appDir,require:k=>imports[k]??require(k)})
  return module.exports
}
async function deadlines(){
  const timers=new Map(),signals=[]
  const module={}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../local-child.cjs'),'utf8'),{
    module,setTimeout(fn,ms){timers.set(ms,fn);return ms},clearTimeout(ms){timers.delete(ms)}
  })
  const child=new EventEmitter()
  child.pid=99
  child.kill=s=>signals.push(s||'SIGTERM')
  const run=module.exports({allowed:()=>true,probe:()=>false,spawn:()=>child})
    .start({host:'127.0.0.1',port:3000})
  const expired=assert.rejects(run.ready,/Readiness timeout/)
  timers.get(10000)()
  await expired
  const stop=run.stop()
  assert.equal(run.stop(),stop)
  timers.get(3000)()
  assert.deepEqual(signals,['SIGTERM','SIGKILL'])
  const unconfirmed=assert.rejects(stop,/exit unconfirmed/)
  timers.get(5000)()
  await unconfirmed
  child.emit('exit')
  await run.exited
  console.log('PASS simulated 10s readiness, 3s escalation, 5s unconfirmed shutdown refusal')
}
async function test(){
  await deadlines()
  fs.mkdirSync(bin,{recursive:true});fs.mkdirSync(appDir+'/sidecar',{recursive:true})
  fs.writeFileSync(appDir+'/sidecar/module.js','module')
  fs.writeFileSync(bin+'/spacetimedb-cli','cli')
  const file=bin+'/spacetimedb-standalone'
  fs.writeFileSync(file,'wrong')
  assert.throws(()=>load('private-runtime.cjs','arm64'),/Unexpected/)
  fs.writeFileSync(file,'db')
  assert.throws(()=>load('private-runtime.cjs','ia32'))
  const child={pid,exitCode:null,signalCode:null}
  for(const arch of ['arm64','x64']){
    const rt=load('private-runtime.cjs',arch)
    const check=()=>rt.probe(child,'127.0.0.1',3000)
    assert(!rt.allowed('0.0.0.0',3000)&&!rt.allowed('127.0.0.1',3001))
    assert(await check())
    const count=probes
    for(row of ['','p41\nf7\ntIPv4\nn127.0.0.1:3000','p42\nf7\ntIPv4\nn*:3000',
      'p42\nf7\ntIPv6\nn[::1]:3000','p42\nf7\ntIPv4\nn127.0.0.1:3000\nf8\ntIPv4\nn*:3000'])
      assert(!await check())
    row=undefined;exited=true;assert(!await check());exited=false
    extra='warning';assert(!await check());extra=''
    assert.equal(probes,count)
    const pending=check()
    queueMicrotask(()=>{row='p42\nf8\ntIPv4\nn127.0.0.1:3000'})
    assert(!await pending);row=undefined
    const v=schema.misc_exports.pop();assert(!await check());schema.misc_exports.push(v)
  }
  console.log('PASS both architectures: binary pin, loopback PID/FD continuity, ambiguous/missing listener, timeout, schema')
  const rt=load('private-runtime.cjs','arm64')
  const calls=[]
  const boot=load('../private-boot.cjs','arm64',rt)(app,name=>calls.push(name))
  assert.throws(()=>boot.start('127.0.0.1'))
  delay=inspect+2
  const cancelled=boot.start()
  await new Promise(setImmediate)
  assert.equal(inspect,delay)
  const reject=assert.rejects(cancelled.ready)
  await Promise.all([cancelled.stop(),cancelled.stop(),reject])
  assert.equal(published,0)
  assert.equal(stopped,1)
  calls.length=0
  const first=boot.start()
  assert.throws(()=>boot.start())
  await first.ready
  assert(calls.indexOf('server-exit')>=0&&calls.indexOf('server-exit')<calls.indexOf('promoted'))
  const inst=save+'/solo-'+config.moduleSha256+'/instance'
  const inode=fs.statSync(inst+'/data').ino
  assert.equal(fs.statSync(inst).mode&511,0o700)
  assert.equal(fs.statSync(inst+'/private.pem').mode&511,0o600)
  await first.stop()
  const restart=boot.start()
  await restart.ready;await restart.stop()
  assert.equal(fs.statSync(inst+'/data').ino,inode)
  assert.equal(stopped,4);assert.equal(published,1)
  fs.chmodSync(inst,0o755)
  await assert.rejects(boot.start().ready)
  fs.writeFileSync(bin+'/spacetimedb-cli','wrong')
  assert.throws(()=>boot.start())
  console.log('PASS cancellation, exclusive launch, confirmed stop before promotion, private save reuse, CLI and mode rejection')
}
test().finally(()=>fs.rmSync(dir,{recursive:true})).catch(err=>{console.error(err);process.exitCode=1})
