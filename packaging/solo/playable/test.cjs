'use strict'
// Mock SDK boundary and Electron only. No game, DB, storage, credentials or listeners.
const test=require('node:test')
const assert=require('node:assert/strict')
const {createHash,randomBytes}=require('node:crypto')
const fs=require('node:fs')
const vm=require('node:vm')
const {join}=require('node:path')
const {createRequire}=require('node:module')
const {EventEmitter}=require('node:events')
const [code,config,moduleFile,web]=process.argv.slice(2)
const pins=require(config), moduleBytes=fs.readFileSync(moduleFile)
const {session}=require(join(code,'session.cjs'))
const digest=x=>createHash('sha256').update(x).digest('hex')
const page='staticvoid://app/index.html?solo=1'
test('developer origin pins the original tree and serves only the approved replacement loader',async()=>{
  const {webHandler,openDeveloperWindow,verifyClient}=require(join(code,'window.cjs'))
  await assert.rejects(openDeveloperWindow({}))
  verifyClient(code,pins)
  assert.throws(()=>verifyClient(code,{...pins,bindingsSha256:pins.moduleSha256}))
  assert.throws(()=>webHandler(web,{...pins,webManifestSha256:'0'.repeat(64)}))
  assert.throws(()=>webHandler(web,{...pins,bridgeSha256:pins.loaderSha256}))
  const serve=webHandler(web,pins)
  const read=url=>serve({url,method:'GET'})
  const html=read(page)
  assert.match(html.headers.get('content-security-policy'),/connect-src 'self' blob: data:$/)
  const file=(await html.text()).match(/StaticVoidNetworkReady = import\("([^"]+)"\)/)[1]
  const loader=read(new URL(file,page).href)
  assert.equal(loader.headers.get('content-type'),'text/javascript')
  assert.equal(digest(Buffer.from(await loader.arrayBuffer())),pins.bridgeSha256)
  const wasm=read('staticvoid://app/Build/out.wasm')
  assert.equal(wasm.headers.get('content-type'),'application/wasm')
  assert.equal(digest(Buffer.from(await wasm.arrayBuffer())),digest(fs.readFileSync(join(web,'game/Build/out.wasm'))))
  for(const url of [page+'1','staticvoid://app/../web.json','staticvoid://app/TemplateData/StaticVoidNetwork/network/client/index.js',
    'staticvoid://app/preload.cjs','http://127.0.0.1:3000/'])assert.equal(read(url).status,404)
  assert.equal(serve({url:page,method:'POST'}).status,404)
})
const ident=hex=>({toHexString:()=>hex})
const {seed,roomId,moduleSha256}=pins
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function fixture(){
  const keys=[1,2].map(()=>({identity:randomBytes(32).toString('hex'),token:randomBytes(32).toString('hex')}))
  const [publisher,player]=keys
  const domain=ident('e'.repeat(64))
  const events=[], sent=[]
  const clock={roomId,scheduledAt:{tag:'Interval',value:{micros:1000000n}}}
  const store=new Map()
  const safeStorage={
    isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>'gnome_libsecret',
    encryptString(s){const b=randomBytes(32);store.set(b,s);return b},
    decryptString(b){return store.get(b)}
  }
  const runId='a'.repeat(32)
  const lease={mode:'create',moduleBytes,runId,profile:'/tmp/sv-playtest-'+runId,
    current:()=>true,prepare(){},async abortStart(){return true},
    async startOwned(){return true},
    async stageEncrypted(blob){assert(store.has(blob));events.push('staged');return true},
    async issue(){events.push('issue');return keys[events.filter(e=>e==='issue').length-1]},
    async headerSocket(url,protocols,h){
      assert.equal(url,'ws://127.0.0.1:3000/v1/database/'+pins.database+'/subscribe?compression=None&confirmed=true')
      assert.equal(protocols.length,2)
      assert(keys.some(k=>'Bearer '+k.token===h.Authorization))
      return {}
    },
    async publish(path,h,b){
      assert.equal(h.Authorization,'Bearer '+publisher.token)
      assert.equal(digest(b),moduleSha256)
      events.push('publish');return true
    },
    async commitEncrypted(blob){events.push('sealed');this.blob=blob;return true},
    async stopOwned(){events.push('stopped');return true}}
  const slot={publisher:ident(publisher.identity),database:domain,protocol:'private-owner-v1',
    moduleSha256:'',phase:'fresh',generation:0n,writer:'',seed,roomId}
  const p={identity:ident(player.identity),x:7,y:6,roomId,loadout:1,health:3,equipment:'Hammer',
    manualEquipment:true,actionSeq:2,internalOnly:publisher.token}
  const e={roomId,x:8,y:5,health:3,revision:1}
  const table=iter=>({iter,onInsert(){},onUpdate(fn){this.update=fn},onDelete(){}})
  const db={checkpoint:table(()=>[slot]),receipt:table(()=>[slot]),
    entityClock:table(()=>slot.phase==='active'?[clock]:[]),
    playersInMyRoom:table(()=>[p]),entityInMyRoom:table(()=>[e])}
  const f={keys,lease,events,sent,safeStorage,db,slot,pins,platform:'linux',Identity:{fromString:ident}}
  f.DbConnection={builder(){
    let token,connect,socket
    return {
      withUri(url){assert.equal(url,'ws://127.0.0.1:3000');return this},
      withDatabaseName(name){assert.equal(name,pins.database);return this},
      withCompression(){return this},withConfirmedReads(v){assert.equal(v,true);return this},
      withWSFn(fn){socket=fn;return this},withToken(t){token=t;return this},
      onConnect(fn){connect=fn;return this},onConnectError(){return this},onDisconnect(){return this},
      build(){
        const role=keys.find(k=>k.token===token),admin=role===publisher
        const connectionId=ident(randomBytes(16).toString('hex'))
        events.push(admin?'owner':'game')
        slot[admin?'supervisor':'game']=connectionId
        const c={identity:ident(role.identity),connectionId,isActive:true,db,
          disconnect(){this.isActive=false;slot[admin?'supervisor':'game']=undefined},
          subscriptionBuilder(){
            let applied
            return {onApplied(fn){applied=fn;return this},onError(){return this},
              subscribe(queries){
                if(!admin)assert.deepEqual(queries,['SELECT * FROM players_in_my_room','SELECT * FROM entity_in_my_room'])
                applied()
              }}
          },
          reducers:admin?{
            async bindPlayer(input){events.push('bind');Object.assign(slot,input)},
            async transition(q){
              events.push(q.kind)
              assert.equal(q.expected,slot.generation)
              assert.equal(q.moduleSha256,moduleSha256)
              const saving=q.kind==='suspend'
              const apply=()=>Object.assign(slot,{writer:saving&&f.badWriter?'bad':connectionId.toHexString(),
                phase:saving?'suspended':'active',generation:q.expected+1n,saved:saving?{}:undefined})
              if(saving && f.deferReceipt)f.applyReceipt=apply
              else apply()
            }
          }:{
            async moveIntent(q){events.push(['move',q]);db.playersInMyRoom.update()},
            async actionIntent(q){events.push(['action',q])}
          }}
        const options={url:new URL('ws://127.0.0.1:3000'),nameOrAddress:pins.database,
          wsProtocol:['v3.bsatn.spacetimedb','v2.bsatn.spacetimedb'],compression:'none',
          confirmedReads:true,authToken:token}
        f.upgrade=overrides=>socket({...options,...overrides})
        f.upgrade({}).then(()=>connect(c))
      }}
  }}
  return f
}
function windowMock(f){
  const handlers={}, app=new EventEmitter(), owner={mainFrame:{url:page},
    getLastWebPreferences:()=>({sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false}),
    session:{webRequest:{onBeforeRequest(_,fn){fn({},r=>assert.equal(r.cancel,true))}}},
    isDestroyed:()=>false,send:(_channel,state)=>notify({},state)}
  const event={sender:owner,senderFrame:owner.mainFrame}
  let notify
  const errors=[]
  const electron={safeStorage:f.safeStorage,dialog:{showErrorBox:(title,message)=>errors.push({title,message})},
    ipcMain:{handle:(key,fn)=>{handlers[key]=fn},removeHandler:key=>delete handlers[key]},
    app:Object.assign(app,{getPath:k=>k==='temp'?'/tmp':f.lease.profile,
      isReady:()=>true,isPackaged:true,quit:()=>f.events.push('quit')})}
  const file=join(code,'main.cjs'), loaded={exports:{}}
  vm.compileFunction(fs.readFileSync(file,'utf8'),['module','require','process'])(
    loaded,createRequire(file),{type:'browser',platform:'linux'})
  const api=loaded.exports
  const opts={...f,owner,electron}
  assert.throws(()=>api.install(opts))
  api.install({...opts,enabled:true})
  const world=vm.createContext({location:{href:page},UTF8ToString:s=>s,
    SendMessage(name,method,payload){
      f.sent.push([method,payload])
      if(method==='StaticVoidSession_OnConnected')world._StaticVoidSession_JoinRoom(name,'alpha')
    }})
  vm.compileFunction(fs.readFileSync(join(code,'preload.cjs'),'utf8'),['require','process','location'])(
    ()=>({contextBridge:{exposeInMainWorld:(k,v)=>{world[k]=v}},ipcRenderer:{
      invoke:(channel,...args)=>handlers[channel](event,...args),on:(_,fn)=>{notify=fn}}}),
    {isMainFrame:true},world.location)
  vm.runInContext(fs.readFileSync(join(code,'StaticVoidNetworkLoader.mjs'),'utf8'),world)
  // Only five standalone bridge functions, never start the Unity runtime.
  const framework=fs.readFileSync(join(web,'game/Build/out.framework.js'),'utf8')
  assert.equal(digest(framework),pins.frameworkSha256)
  for(const fn of ['Solo_Connect','Session_JoinRoom','Session_MoveIntent','Session_ActionIntent','Session_Disconnect']){
    const start=framework.indexOf('function _StaticVoid'+fn+'(')
    const end=framework.indexOf(fn==='Solo_Connect'?'}var exceptionCaught=':'}function ',start)
    assert(start>0 && end>start && end-start<1800)
    vm.runInContext(framework.slice(start,end+1),world)
  }
  return {world,handlers,event,app,errors}
}

test('slot failure is mode-specific, redacted and terminal; no retry, reset or implicit publish',async()=>{
  for(const scenario of ['missing','unreadable','occupied']){
    const f=fixture()
    f.lease.mode=scenario==='occupied'?'create':'reopen'
    if(scenario==='unreadable')f.lease.blob=Buffer.from('private-contents')
    if(scenario==='occupied')f.lease.prepare=()=>{throw Error('private-contents')}
    let starts=0
    f.lease.startOwned=()=>{starts++;return true}
    const {handlers,event,errors}=windowMock(f)
    const start=handlers['sv:dev:start']
    await assert.rejects(start(event,'reset'))
    await assert.rejects(start({...event,senderFrame:{url:page}}))
    assert.equal(errors.length,0)
    await assert.rejects(start(event),{message:'Private Solo unavailable'})
    await assert.rejects(start(event))
    assert.equal(errors.length,1)
    assert.match(errors[0].message,scenario==='occupied'?/slot is empty.*Resume/:/missing.*unreadable.*keyring/)
    assert(!JSON.stringify(errors).includes('private-contents'))
    assert(!JSON.stringify(errors).includes(f.lease.runId))
    assert.equal(starts,0)
    assert.deepEqual(f.events,[])
  }
})

test('pinned compiled Solo entry -> sandbox preload -> main -> bound player only; close after ack',async()=>{
  assert.equal(digest(fs.readFileSync(join(web,'web.json'))),pins.webManifestSha256)
  assert.equal(digest(fs.readFileSync(join(web,'game/TemplateData/StaticVoidNetwork/StaticVoidNetworkLoader.mjs'))),pins.loaderSha256)
  const f=fixture()
  const {world,handlers,event,app}=windowMock(f)
  const start=handlers['sv:dev:start']
  await assert.rejects(start({...event,senderFrame:{url:page}}))
  await assert.rejects(start(event,'host'))
  const name='StaticVoidSolo'
  world._StaticVoidSolo_Connect(name)
  await tick()
  assert.deepEqual(f.sent.map(m=>m[0]),['StaticVoidSession_OnConnected','StaticVoidSession_OnSnapshot'])
  assert.equal(JSON.parse(f.sent[0][1]).identity,f.keys[1].identity)
  assert.equal(JSON.parse(f.sent[1][1]).players[0].equipment,'Hammer')
  assert.deepEqual(f.events,['issue','issue','staged','publish','owner','bind','game','create'])
  await assert.rejects(f.upgrade({nameOrAddress:'wrong'}))
  await assert.rejects(f.upgrade({url:new URL('ws://127.0.0.1:3001')}))
  await assert.rejects(f.upgrade({confirmedReads:false}))
  for(const value of [f.keys[0].identity,...f.keys.map(k=>k.token)])
    assert(!JSON.stringify(f.sent).includes(value))
  await assert.rejects(handlers['sv:dev:move'](event,99,1))
  world._StaticVoidSession_MoveIntent(name,0,1)
  world._StaticVoidSession_ActionIntent(name,3,8)
  await tick()
  assert.deepEqual(f.events.slice(-2),[['move',{dx:0,dy:1}],['action',{sequence:3,choice:8}]])
  world._StaticVoidSession_Disconnect(name)
  assert(!f.events.includes('stopped'))
  app.emit('before-quit',{preventDefault(){}})
  await tick()
  assert.deepEqual(f.events.slice(-4),['suspend','sealed','stopped','quit'])
  f.lease.mode='reopen'
  const next=session(f,()=>{})
  await next.open()
  assert.equal(f.events.at(-1),'resume')
  assert.equal(f.events.filter(x=>x==='publish').length,1)
  await next.close()
})

test('a resolved suspend reducer alone cannot seal or stop before confirmed state',async()=>{
  const f=fixture(),s=session(f,()=>{})
  await s.open()
  f.deferReceipt=true
  const closing=s.close()
  await tick()
  assert.equal(f.events.at(-1),'suspend')
  assert.equal(f.lease.blob,undefined)
  f.applyReceipt()
  await closing
  assert.deepEqual(f.events.slice(-3),['suspend','sealed','stopped'])
})

test('insecure vault, altered module, wrong actor or suspended DB and unconfirmed save fail closed',async()=>{
  for(const change of [f=>f.safeStorage.getSelectedStorageBackend=()=>'basic_text',
    f=>f.lease.moduleBytes=Buffer.from('mismatch'), f=>f.lease.current=()=>false]){
    const f=fixture()
    change(f)
    await assert.rejects(session(f,()=>{}).open())
    assert.deepEqual(f.events,[])
  }
  for(const change of [f=>f.slot.actor=ident('c'.repeat(64)),f=>f.slot.database=ident('d'.repeat(64)),
    f=>f.slot.generation++,f=>f.slot.moduleSha256='a'.repeat(64)]){
    const f=fixture(),s=session(f,()=>{})
    await s.open();await s.close()
    f.lease.mode='reopen'
    change(f)
    f.events.length=0
    await assert.rejects(session(f,()=>{}).open())
    assert.deepEqual(f.events,['owner'])
  }
  const f=fixture(),s=session(f,()=>{})
  await s.open()
  f.badWriter=true
  await assert.rejects(s.close())
  assert.equal(f.events.at(-1),'suspend')
  assert.equal(f.lease.blob,undefined)
})

test('unavailable protection or late grant cannot publish; durable write failure cannot stop',async()=>{
  const locked=fixture()
  let started=false
  Object.assign(locked.lease,{mode:'reopen',blob:Buffer.from('invalid'),startOwned(){started=true;return true}})
  await assert.rejects(session(locked,()=>{}).open())
  assert.equal(started,false)
  const f=fixture()
  f.safeStorage.encryptString=raw=>Buffer.from(raw)
  await assert.rejects(session(f,()=>{}).open())
  assert.deepEqual(f.events,['issue','issue'])
  const g=fixture(),s=session(g,()=>{})
  let release
  g.lease.issue=()=>new Promise(resolve=>{release=resolve})
  const late=s.open()
  await tick()
  s.invalidate()
  release(g.keys[0])
  await assert.rejects(late)
  assert.deepEqual(g.events,[])
  const waiting=fixture(),handshake=session(waiting,()=>{})
  waiting.lease.headerSocket=()=>new Promise(()=>{})
  const stuck=handshake.open()
  await tick()
  handshake.invalidate()
  await assert.rejects(stuck)
  assert.equal(handshake.cleanAbort(),true)
  assert(!waiting.events.includes('create'))
  const h=fixture(),running=session(h,()=>{})
  await running.open()
  h.lease.commitEncrypted=async()=>false
  await assert.rejects(running.close())
  assert.equal(h.events.at(-1),'suspend')
  await assert.rejects(running.close())
  assert.equal(h.events.filter(x=>x==='suspend').length,1)
})
