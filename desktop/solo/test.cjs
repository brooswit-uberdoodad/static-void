'use strict'
// No Electron, listener, DB or actual keys.
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path')
const {access,page}=require('./authority.cjs')
const read=f=>fs.readFileSync(path.resolve(__dirname,f),'utf8')
const db='fixture-solo'
async function test(){
  const owner={id:2,mainFrame:{url:page}}
  const event={sender:owner,senderFrame:owner.mainFrame}
  let ready,exit,starts=0,stopped=0
  const child={ready:new Promise(r=>ready=r),exited:new Promise(r=>exit=r),stop(){stopped++;exit();return this.exited}}
  const local=access(owner,{start(...args){assert.equal(args.length,0);starts++;return child}},db)
  await assert.rejects(local.start(event,'127.0.0.1'))
  await assert.rejects(local.start(event,{token:'dummy'}))
  await assert.rejects(local.start({...event,senderFrame:{url:page}}))
  await assert.rejects(local.start({...event,sender:{id:2}}))
  owner.mainFrame.url=page+'#extra'
  await assert.rejects(local.start(event))
  owner.mainFrame.url=page
  assert.equal(starts,0)
  const ws='ws://127.0.0.1:3000/v1/database/'+db+'/subscribe?compression=Gzip'
  const ok=(url,method='GET',webContentsId=2)=>local.permit({url,method,webContentsId})
  let api
  function preload(href,main=true){
    api=null
    vm.runInNewContext(read('preload.cjs'),{process:{isMainFrame:main},location:{href},
      require:n=>{assert.equal(n,'electron');return {contextBridge:{exposeInMainWorld(n,v){assert.equal(n,'staticVoidSolo');api=v}},
        ipcRenderer:{invoke(channel,...args){assert.equal(channel,'staticvoid:solo');return local.start(event,...args)}}}}})
  }
  preload(page,false);assert.equal(api,null)
  preload('https://fixture.invalid');assert.equal(api,null)
  preload(page);assert.deepEqual(Object.keys(api),['start'])
  assert.throws(()=>api.start('localhost'))
  const library={}, connections=[], messages=[]
  const context={location:{href:page},LibraryManager:{library},mergeInto:Object.assign,UTF8ToString:x=>x,
    SendMessage:(...v)=>messages.push(v),staticVoidSolo:api,StaticVoidNetworkReady:Promise.resolve(),
    StaticVoidSpacetimeBridge:{connect:x=>connections.push(x)}}
  vm.runInNewContext(read('../../Packages/com.brooswit.staticvoid/Runtime/Plugins/WebGL/StaticVoidSolo.jslib'),context)
  library.StaticVoidSolo_Connect('Solo')
  await new Promise(setImmediate)
  assert.equal(starts,1);assert(!ok(ws));assert.equal(connections.length,0)
  await assert.rejects(api.start())
  ready()
  await new Promise(setImmediate)
  assert.equal(connections.length,1)
  const conn=connections[0]
  assert.equal(conn.uri,'ws://127.0.0.1:3000')
  assert.equal(conn.database,db);assert.equal(conn.onlineAction,'host')
  conn.onConnected({identity:'fixture'})
  assert.equal(messages[0][1],'StaticVoidSession_OnConnected')
  assert(ok(ws));assert(!ok(ws,'GET',3))
  assert(ok('http://127.0.0.1:3000/v1/identity/websocket-token','POST'))
  for(const url of [ws.replace('127.0.0.1','localhost'),ws.replace('127.0.0.1','192.168.1.2'),
    ws.replace('3000','3001'),ws.replace(db,'wrong'),ws.replace('subscribe','sql'),ws.replace('ws:','wss:')])assert(!ok(url))
  await local.stop();assert(!ok(ws));assert.equal(stopped,1)
  console.log('PASS origin/frame/IPC, real preload and Unity Solo shim, fixed Host, gated subscription, stop')
  const make=require('./local-child.cjs')
  let killed=0
  function spawn(file,args,options){
    assert.equal(file,'/app/sidecar/standalone')
    assert.equal(args[2],'127.0.0.1:3000')
    assert.deepEqual(options.env,{})
    const c=new EventEmitter()
    c.kill=()=>{killed++;c.emit('exit')}
    queueMicrotask(()=>c.emit('exit',1))
    return c
  }
  const run=make({spawn,probe:()=>false,allowed:(h,p)=>h==='127.0.0.1'&&p===3000,
    executable:'/app/sidecar/standalone',dataDir:'/dummy'})
  assert.throws(()=>run.start({host:'0.0.0.0',port:3000}))
  const first=run.start({host:'127.0.0.1',port:3000})
  await assert.rejects(first.ready,/Early exit/)
  const second=run.start({host:'127.0.0.1',port:3000})
  const cancelled=assert.rejects(second.ready,/cancelled/)
  await Promise.all([cancelled,second.stop(),second.stop()])
  assert.equal(killed,1)
  console.log('PASS early exit, stop during readiness, duplicate stop, fixed launch arguments')
}
test().catch(e=>{console.error(e);process.exitCode=1})
