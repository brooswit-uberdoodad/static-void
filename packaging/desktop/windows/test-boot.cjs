'use strict'
const fs=require('node:fs'),path=require('node:path').win32,vm=require('node:vm')
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events')
const bytes=Buffer.from('fixture')
const helperSha256=require('node:crypto').createHash('sha256').update(bytes).digest('hex')
const root='C:\\Private Games\\resources'
function fixture(valid=true){
  const dialogs=[]
  let called=0,stops=0
  const child=Object.assign(new EventEmitter(),{pid:11,stdin:new EventEmitter(),stdout:new EventEmitter()})
  child.stdin.end=()=>{stops++;queueMicrotask(()=>child.emit('exit',0))}
  const opts={'node:path':path,'node:fs':{lstatSync:()=>({isFile:()=>true}),realpathSync:{native:f=>f},readFileSync:()=>valid?bytes:Buffer.alloc(0)},
    electron:{dialog:{showErrorBox:(...args)=>dialogs.push(args)}},
    './windows.json':{helperSha256},'node:child_process':{spawn:(exe,args,options)=>{
      assert.equal(exe,root+'\\app\\sidecar\\solo-host.exe')
      assert(!options.shell&&options.windowsHide&&args.length===0)
      assert.deepEqual(Object.keys(options.env),['SystemRoot'])
      called++;return child
    }}}
  const m={}
  vm.runInNewContext(fs.readFileSync(__dirname+'/boot.cjs','utf8'),{
    module:m,require:k=>opts[k]??require(k),__dirname:root+'\\app',setTimeout,clearTimeout,
    process:{platform:'win32',arch:'x64',env:{SystemRoot:'C:\\Windows'},resourcesPath:root}})
  assert.throws(()=>m.exports({isPackaged:false}))
  const runtime=m.exports({isPackaged:true})
  assert.throws(()=>runtime.start('127.0.0.1'))
  assert.equal(called,0)
  return {child,runtime,dialogs,stops:()=>stops}
}
async function run(){
  assert.throws(()=>fixture(false).runtime.start())
  for(const code of [42,1,126,null]){
    const {child,runtime,dialogs}=fixture()
    const {access,page}=require('../authority.cjs')
    const owner={id:1,mainFrame:{url:page}}
    const local=access(owner,runtime,'fixture')
    const start=local.start({sender:owner,senderFrame:owner.mainFrame})
    child.emit('exit',code)
    child.emit('exit',42)
    await assert.rejects(start,/^Error: Solo unavailable$/)
    assert.equal(local.permit({webContentsId:1,method:'GET',url:'ws://127.0.0.1:3000/v1/database/fixture/subscribe'}),false)
    assert.equal(dialogs.length,code===42?1:0)
    if(code===42){
      assert.equal(dialogs[0][0],'Offline Solo cannot start')
      assert.match(dialogs[0][1],/Visual C\+\+ v14 Redistributable \(x64\).*MSVCP140\.dll.*repair/)
    }
  }
  console.log('PASS only supervisor exit 42 gives one x64 MSVCP140 dialog; gated IPC stays generic and closed')
  for(const mode of ['ready','cancel','bad','exit']){
    const {child,runtime,stops,dialogs}=fixture()
    const op=runtime.start()
    if(mode==='ready'){
      child.stdout.emit('data',Buffer.from('RE'))
      child.stdout.emit('data',Buffer.from('ADY\n'))
      await op.ready
      await Promise.all([op.stop(),op.stop()])
      assert.equal(stops(),1)
    }else{
      if(mode==='bad')child.stdout.emit('data',Buffer.from('oops'))
      if(mode==='exit')child.emit('exit',1)
      if(mode==='cancel')await op.stop()
      await assert.rejects(op.ready)
      assert.equal(await op.exited,mode!=='exit')
    }
    assert.equal(dialogs.length,0)
  }
  console.log('PASS mocked Windows IPC: packaged path, digest gate, no args/PATH, split READY, malformed/early exit, stop and cancellation')
}
run().catch(e=>{console.error(e);process.exitCode=1})
