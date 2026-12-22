// Node 20: node --experimental-default-type=module network/test-browser-identity.mjs ABS_OVERLAY
// No listeners, real profiles or credentials. Execute the same emitted adapter as Unity.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
const mod=file=>import(pathToFileURL(join(process.argv[2],'network/client',file)))
const {createStaticVoidSpacetimeBridge:make}=await mod('unity-bridge-adapter.js')
const {DbConnection}=await mod('index.js')
let now=1_000_000
Date.now=()=>now
const data=new Map(), timers=new Set(), pages=new Set(), notices=[]
const pageTemplate='/builds/{revision}/play/index.html'
const path=letter=>pageTemplate.replace('{revision}',letter.repeat(40))
const storageKey='sv.session.1:fixture:'+path('a')
const stored=()=>data.get(storageKey)
const until=()=>JSON.parse(stored()).until
globalThis.location={protocol:'https:',host:'fixture.invalid',pathname:path('a')}
globalThis.localStorage={
  get length(){return data.size},key:i=>[...data.keys()][i],
  getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)
}
let button,buttons=[],returned,reloaded=0
globalThis.location.replace=path=>{returned=path}
globalThis.location.reload=()=>{reloaded++}
globalThis.document={createElement:()=>({append(...b){buttons.push(...b);button=b.at(-1)},showModal(){notices.push(this.textContent)}}),body:{append(){}}}
let tabData=new Map()
globalThis.sessionStorage={
  get length(){return tabData.size},key:i=>[...tabData.keys()][i],
  getItem:k=>tabData.get(k)??null,setItem:(k,v)=>tabData.set(k,v),removeItem:k=>tabData.delete(k)
}
globalThis.addEventListener=(event,fn)=>{if(event==='pagehide')pages.add(fn)}
globalThis.removeEventListener=(event,fn)=>{if(event==='pagehide')pages.delete(fn)}
globalThis.setInterval=(f,ms)=>{assert.equal(ms,30000);timers.add(f);return f}
globalThis.clearInterval=f=>timers.delete(f)
const opts={pageTemplate,gameObject:'player',database:'fixture',uri:'wss://fixture.invalid',onlineAction:'host',onDisconnected(){}}
globalThis.fetch=async()=>{throw Error('offline fixture')}
// beat: what the world server's heartbeat answers (a SenderError message), or
// undefined to leave heartbeats out, as a server from before them has none.
async function tab(mode,options=opts,beat,room='alpha'){
  const result={prior:false,beats:0}
  let connected,failed,rejectLate
  const entry=({roomId,intent})=>{
      assert.equal(roomId,room)
      result.intent=intent
      if(mode==='late')return new Promise((_,reject)=>{rejectLate=reject})
      if(mode instanceof Error)return Promise.reject(mode)
      if(mode)return Promise.reject(Object.assign(new Error(mode),{name:'SenderError'}))
      return Promise.resolve()
    }
  const conn={db:{},disconnect(){},subscriptionBuilder(){return {onApplied(){return this},onError(){return this},subscribe(){return {unsubscribe(){}}}}},
    reducers:{joinRoom:entry,playHere:({roomId})=>entry({roomId,intent:'playHere'}),
      ...(beat===undefined?{}:{heartbeat(args){
        assert.deepEqual(args,{})
        result.beats++
        return beat?Promise.reject(Object.assign(new Error(beat),{name:'SenderError'})):Promise.resolve()}})}}
  const builder={withUri(){return this},withDatabaseName(){return this},onConnect(f){connected=f;return this},
    onConnectError(f){failed=f;return this},onDisconnect(){return this},withToken(t){result.prior=true;result.token=t;return this},build(){return conn}}
  const bridge=make({builder:()=>builder})
  bridge.connect({...options,onConnected(){bridge.joinRoom('player',room)},onError(){result.error=true}})
  if(mode==='offline')failed(conn,new Error('temporary failure'))
  else connected(conn,'fixture-user','fixture-only')
  await Promise.resolve()
  return Object.assign(result,{stop:()=>bridge.disconnect('player'),rejectLate})
}
for(const [onlineAction,reason,expected] of [
  ['join','Unavailable',/No game is running, or it is full.*Host/],
  ['host','Unavailable',/already running.*Join/],
  ['join','Already active',/Could not join/],
  ['join',new Error('Unavailable'),/Could not join/],
  ['host','other server details',/Could not host/]
]){
  returned=button=undefined
  const failed=await tab(reason,{...opts,onlineAction})
  assert(failed.error&&!failed.prior&&failed.intent===onlineAction&&!stored())
  assert.equal(notices.length,1)
  assert.doesNotMatch(notices[0],/other server details/)
  assert.match(notices.pop(),expected)
  assert.equal(returned,undefined)
  assert.equal(button.textContent,'Return to menu')
  button.onclick()
  assert.equal(returned,'../')
  failed.stop()
}
const closed=await tab('late')
closed.stop()
closed.rejectLate(Object.assign(new Error('Unavailable'),{name:'SenderError'}))
await Promise.resolve()
const local=await tab('Unavailable',{...opts,uri:'ws://127.0.0.1:3000',pageTemplate:undefined})
assert(local.error)
local.stop()
assert.equal(notices.length,0)
const dom=globalThis.document
globalThis.document={createElement(){throw Error('dialog unavailable')}}
const noDialog=await tab('Unavailable')
assert(noDialog.error)
noDialog.stop()
globalThis.document=dom
assert.equal(timers.size+pages.size,0)
console.log('PASS fresh Host/Join rejection, already active, unknown error, explicit menu, canceled, local and missing dialog')
// One session: room rows become a snapshot in world cells, and the terrain
// window streams to Unity until the session stops. Motion is its own optional
// subscription: against a world server from before continuous walking it
// fails alone, and admission, the snapshot and the terrain window still work.
for(const preWalk of [false,true]){
  const hooks=new Set(), sent=[], snapshots=[], subs=[], motion=[], shots=[]
  const rows=n=>({iter:()=>n.values(),onInsert:f=>hooks.add(f),onUpdate:f=>hooks.add(f),onDelete:f=>hooks.add(f),
    removeOnInsert:f=>hooks.delete(f),removeOnUpdate:f=>hooks.delete(f),removeOnDelete:f=>hooks.delete(f)})
  const chunk=(cx,cz)=>({roomId:'alpha',payload:JSON.stringify({cx,cz})})
  const window=[]; for(let cx=-1;cx<=1;cx++)for(let cz=-1;cz<=1;cz++)window.push(chunk(cx,cz))
  const db={playersInMyRoom:rows([{identity:'fixture-user',roomId:'alpha',x:3,z:-2,loadout:0,equipment:'',
      manualEquipment:false,actionSeq:0,health:10}]),
    entityInMyRoom:rows([{roomId:'alpha',x:5,z:1,health:4,revision:2}]),
    // An older row has no y, vy, crouch or grip; a jump/crouch row is mid-jump
    // and crouched with no grip; a newer one is mantling (grip 3, toward +z).
    motionInMyRoom:rows(preWalk?[]:[{identity:'fixture-user',roomId:'alpha',x:3.25,z:-2.5,sequence:7,jump:1},
      {identity:'fixture-other',roomId:'alpha',x:4,z:-1.5,y:0.6,vy:5.5,crouch:true,sequence:3,jump:0},
      {identity:'fixture-third',roomId:'alpha',x:2,z:0.75,y:2.5,vy:5,crouch:false,grip:3,sequence:9,jump:0}]),
    projectilesInMyRoom:rows(preWalk?[]:[{id:5n,owner:'fixture-user',roomId:'alpha',kind:'arrow',x:3.5,y:1.5,z:-2.5,
      vx:20,vy:0,vz:0,gravity:0,stopped:120000n,stuck:true,hits:0}]),
    myPosition:rows([{roomId:'alpha',x:3,z:-2}]),myChunks:rows(window)}
  let connected
  const conn={db,disconnect(){},reducers:{joinRoom:async()=>{}},subscriptionBuilder(){
    const sub={sql:undefined,ended:false}
    subs.push(sub)
    return {onApplied(f){sub.applied=f;return this},onError(f){sub.error=f;return this},
      subscribe(sql){sub.sql=sql;return {isEnded:()=>sub.ended,unsubscribe(){
        if(sub.ended)throw Error('already ended');sub.ended=true}}}}
  }}
  const builder={withUri(){return this},withDatabaseName(){return this},onConnect(f){connected=f;return this},
    onConnectError(){return this},onDisconnect(){return this},withToken(){return this},build(){return conn}}
  const bridge=make({builder:()=>builder})
  bridge.connect({...opts,uri:'ws://127.0.0.1:3000',pageTemplate:undefined,onConnected(){bridge.joinRoom('player','alpha')},
    onError(){throw Error('unexpected error')},onSnapshot:s=>snapshots.push(s),onMotion:m=>motion.push(m),onShots:s=>shots.push(s),
    onWindow:f=>sent.push(['window',JSON.parse(f)]),onClearWorld:()=>sent.push(['clear'])})
  connected(conn,'fixture-user','fixture-only')
  await Promise.resolve()
  assert.deepEqual(subs[0].sql,['SELECT * FROM players_in_my_room','SELECT * FROM entity_in_my_room'],
    'users and entities stay one required subscription')
  assert.deepEqual(subs[1].sql,['SELECT * FROM motion_in_my_room'],'motion is subscribed on its own')
  assert.deepEqual(subs[2].sql,['SELECT * FROM projectiles_in_my_room'],'so are shots')
  if(preWalk){
    // An older module has no motion or shots view: only those query sets fail.
    subs[1].error({},new Error('no such table: motion_in_my_room'))
    subs[1].ended=true
    subs[2].error({},new Error('no such table: projectiles_in_my_room'))
    subs[2].ended=true
  }else{subs[1].applied();subs[2].applied()}
  subs[0].applied()
  assert.deepEqual(snapshots.at(-1),{roomId:'alpha',players:[{identity:'fixture-user',roomId:'alpha',x:3,z:-2,loadout:0,
    equipment:'',manualEquipment:false,actionSeq:0,health:10}],entities:[{roomId:'alpha',x:5,z:1,health:4,revision:2}]})
  await Promise.resolve()
  if(preWalk)assert.equal(motion.length,0,'no motion frames from a pre-walk server')
  else assert.deepEqual(motion.at(-1),{roomId:'alpha',rows:[
    {identity:'fixture-user',roomId:'alpha',x:3.25,z:-2.5,y:0,sequence:7,jump:1,vy:0,crouch:false,grip:0},
    {identity:'fixture-other',roomId:'alpha',x:4,z:-1.5,y:0.6,sequence:3,jump:0,vy:5.5,crouch:true,grip:0},
    {identity:'fixture-third',roomId:'alpha',x:2,z:0.75,y:2.5,sequence:9,jump:0,vy:5,crouch:false,grip:3}]},
    'motion rows reach Unity between cells, with jump, crouch and mantle grip (older rows read as standing upright, hands free)')
  if(preWalk)assert.equal(shots.length,0,'no shots from an older server')
  else assert.deepEqual(shots.at(-1),{roomId:'alpha',rows:[{id:'5',owner:'fixture-user',roomId:'alpha',kind:'arrow',
    x:3.5,y:1.5,z:-2.5,vx:20,vy:0,vz:0,gravity:0,stopped:120000,stuck:true,hits:0,until:0}]},'shots reach Unity with ids as text')
  assert.deepEqual(subs[3].sql,['SELECT * FROM my_position','SELECT * FROM my_chunks'])
  subs[3].applied()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(sent.length,1)
  assert.deepEqual([sent[0][0],sent[0][1].roomId,sent[0][1].x,sent[0][1].z,sent[0][1].chunks.length],['window','alpha',3,-2,9])
  subs[0].applied()
  assert.equal(subs.length,4,'one window stream per session')
  bridge.disconnect('player')
  assert(subs.every(sub=>sub.ended))
  assert.deepEqual(sent.at(-1),['clear'])
  for(const f of [...hooks])f()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(sent.map(e=>e[0]),['window','clear'],'nothing after stop')
}
console.log('PASS world snapshot in x,z cells, entity rows, optional motion rows with jump, crouch and mantle grip, and shot rows (an older server still admits and streams), one terrain window stream, cleared on stop')
const old='sv.session.1:fixture:'+path('b')
const other=['sv.session.1:fixture:'+path('b').replace('/play/', '/other/'),'another-app','sv.session.1:other:'+path('b'),'sv.session.1:fixture:/unrelated']
for(const name of [old,...other])data.set(name,JSON.stringify({owner:'old',token:'dummy',until:1}))
const a=await tab()
assert.equal(a.intent,'host')
assert(!data.has(old)&&other.every(name=>data.has(name)))
const before=stored()
for(const failure of ['Already active','Invalid survey','offline']){
  const b=await tab(failure)
  assert(b.prior&&b.error&&before===stored())
  b.stop()
}
assert(notices.some(t=>t.includes('another tab')))
{
  // A resumed tab told the player is live elsewhere offers Play in this tab,
  // which reloads this page once to take the player over.
  notices.length=0; buttons=[]; returned=undefined
  const conflicted=await tab('Already active')
  assert(conflicted.prior&&conflicted.error&&conflicted.intent==='resume')
  assert.match(notices.pop(),/already playing in another tab/)
  assert.deepEqual(buttons.map(b=>b.textContent),['Play in this tab','Return to menu'])
  buttons[0].onclick()
  assert.equal(reloaded,1)
  assert.equal(returned,undefined)
  assert.equal(tabData.get('sv.takeover.1:'+storageKey),'1')
  conflicted.stop()
  const taken=await tab()
  assert(taken.prior&&taken.intent==='playHere'&&!taken.error,'the reloaded page takes the player over')
  assert.equal(tabData.size,0,'once')
  taken.stop()
  const after=await tab()
  assert(after.prior&&after.intent==='resume','later pages resume as before')
  after.stop()
  // Without a saved player there is nothing to take over: a fresh entry.
  tabData.set('sv.takeover.1:'+storageKey,'1')
  const keep=stored(); data.delete(storageKey)
  const none=await tab()
  assert(!none.prior&&none.intent==='host'&&tabData.size===0)
  none.stop(); data.set(storageKey,keep)
  // Joined tabs tell the server they are still here every 30 s; told the
  // player now plays in another tab, this one says so and stops.
  const timersBefore=timers.size
  const live=await tab(undefined,opts,'')
  assert.equal(timers.size,timersBefore+2,'saved-player renewal and heartbeat')
  for(const f of [...timers])f()
  await Promise.resolve()
  assert.equal(live.beats,1)
  assert(!live.error)
  live.stop()
  assert.equal(timers.size,timersBefore,'stop clears the heartbeat')
  const gone=await tab(undefined,opts,'Replaced')
  for(const f of [...timers])f()
  await Promise.resolve(); await Promise.resolve()
  assert(gone.beats===1&&gone.error)
  assert.match(notices.pop(),/now playing in another tab/)
  assert.equal(timers.size,timersBefore,'a replaced tab stops beating')
  gone.stop()
  const quiet=await tab(undefined,opts,'Not in a room')
  for(const f of [...timers])f()
  await Promise.resolve(); await Promise.resolve()
  assert(!quiet.error&&notices.length===0,'other heartbeat refusals change nothing')
  quiet.stop()
  // Joined tabs above renewed the saved player: put back the one the next cases expect.
  data.set(storageKey,before)
}
console.log('PASS Play in this tab reloads once to take over, heartbeats every 30 s, a replaced tab stops')
const late=await tab('late')
late.stop()
late.rejectLate(Object.assign(new Error('Unavailable'),{name:'SenderError'}))
await Promise.resolve()
assert(stored()===before)
console.log('PASS conflicting tab, invalid request, transient error, stale callback and scoped sweep')
for(let i=0;i<22;i++){now+=30000;for(const f of timers)f()}
assert(until()>now)
for(const f of pages)f()
assert.equal(until(),now+600000)
a.stop()
assert.equal(timers.size+pages.size,0)
now+=599999
const resumed=await tab()
assert(resumed.prior&&resumed.intent==='resume')
resumed.stop()
assert.equal(until(),now+600000)
now+=600001
const fresh=await tab()
assert(!fresh.prior&&fresh.intent==='host')
fresh.stop()
console.log('PASS 11-minute play then reload, pagehide, stop, expiry and timer cleanup')
{
  // Desktop: the app's own page, keyed by the server its menu chose.
  const web={...globalThis.location}
  Object.assign(globalThis.location,{protocol:'staticvoid:',host:'app',pathname:'/index.html'})
  const local={...opts,uri:'ws://127.0.0.1:3000',pageTemplate:''}
  const key='sv.session.1:fixture:ws://127.0.0.1:3000'
  const webKeys=[...data.keys()].filter(k=>k.startsWith('sv.session.1:fixture:/'))
  const first=await tab(undefined,local)
  assert(!first.prior&&first.intent==='host'&&JSON.parse(data.get(key)).owner==='fixture-user')
  first.stop()
  const again=await tab(undefined,local)
  assert(again.prior&&again.intent==='resume')
  again.stop()
  const lan=await tab(undefined,{...local,uri:'ws://192.168.1.20:3000',onlineAction:'join'})
  assert(!lan.prior&&lan.intent==='join'&&data.has('sv.session.1:fixture:ws://192.168.1.20:3000'))
  lan.stop()
  assert(webKeys.every(k=>data.has(k)),'desktop leaves web sessions alone')
  for(const uri of ['wss://127.0.0.1:3000','ws://127.0.0.1']){
    const bad=await tab(undefined,{...local,uri})
    assert(!bad.prior&&!data.has('sv.session.1:fixture:'+uri))
    bad.stop()
  }
  for(const k of [...data.keys()])if(k.startsWith('sv.session.1:fixture:ws'))data.delete(k)
  Object.assign(globalThis.location,web)
}
console.log('PASS desktop keeps one resumable player per server, apart from web sessions')
{
  // The playtest room: a player for each tab, kept in the tab. The player this
  // browser plays the game with is neither read nor written.
  const playtest={...opts,onlineAction:'playtest'}, open=(mode,beat)=>tab(mode,playtest,beat,'playtest')
  const key='sv.playtest.1:fixture:'+path('a'), game=JSON.stringify([...data]), page=document.title
  data.set(storageKey,JSON.stringify({owner:'fixture-user',token:'game-only',until:now+600000}))
  const played=JSON.stringify([...data]), first=tabData, second=new Map()
  assert.equal(tabData.size,0)
  const one=await open()
  assert(!one.prior&&!one.error&&one.intent==='join','the saved player of the game is not used')
  assert.equal(document.title,'Playtest room')
  assert.deepEqual([...tabData.keys()],[key])
  tabData=second
  const two=await open()
  assert(!two.prior&&two.intent==='join'&&second.has(key),'another tab is another player')
  two.stop()
  tabData=first
  one.stop()
  const again=await open()
  assert(again.prior&&again.token==='fixture-only'&&again.intent==='resume','a reloaded tab is the same player')
  again.stop()
  // A game page in the same tab, and the playtest beside it, know nothing of each other.
  const beside=await tab()
  assert(beside.prior&&beside.token==='game-only'&&beside.intent==='resume')
  beside.stop()
  data.set(storageKey,JSON.stringify({owner:'fixture-user',token:'game-only',until:now+600000}))
  notices.length=0
  const lost=await open('Unavailable')
  assert(lost.error&&!tabData.has(key))
  assert.match(notices.pop(),/playtest room is gone, or the room is full\. Reload/)
  lost.stop()
  const refused=await open('Unavailable')
  assert(refused.error&&refused.intent==='join')
  assert.match(notices.pop(),/Could not open the playtest room/)
  refused.stop()
  // The ten minutes after leaving are over: a new player.
  const kept=await open(); kept.stop(); now+=600001
  const late=await open()
  assert(!late.prior&&late.intent==='join')
  late.stop()
  assert.equal(JSON.stringify([...data]),played,'the game’s own storage is as it was')
  // The desktop app has no playtest page.
  const web={...globalThis.location}
  Object.assign(globalThis.location,{protocol:'staticvoid:',host:'app',pathname:'/index.html'})
  tabData=new Map()
  const app=await tab(undefined,{...playtest,uri:'ws://127.0.0.1:3000',pageTemplate:''},undefined,'playtest')
  app.stop(); assert.equal(tabData.size,0)
  Object.assign(globalThis.location,web)
  data.clear(); for(const [k,v] of JSON.parse(game))data.set(k,v)
  tabData=first; tabData.clear(); document.title=page
  assert.equal(timers.size+pages.size,0)
}
console.log('PASS playtest room: one player per tab, resumed on reload, apart from the saved game')
const replaced=await tab('late')
data.set(storageKey,JSON.stringify({owner:'other',token:'dummy',until:now+5000}))
const newer=stored()
replaced.rejectLate(Object.assign(new Error('Unavailable'),{name:'SenderError'}))
await Promise.resolve()
assert(stored()===newer)
replaced.stop()
assert((await tab('Unavailable')).error&&!stored())
const seeded=await tab()
seeded.stop()
// Real SDK, stub only transport. Generic failure must never create another identity.
let attempts=0,checks=0,sockets=0
globalThis.WebSocket=class {constructor(){sockets++;throw Error('fresh connection also unavailable')}}
async function denied(status,marker,replace=false){
  const initial=stored()
  globalThis.fetch=async (url,init)=>{
    assert(url.href==='https://fixture.invalid/v1/identity/websocket-token'&&init.method==='POST')
    if(init.headers['X-StaticVoid-Check']==='room-v1'){
      checks++
      assert(init.mode==='same-origin'&&init.credentials==='omit'&&init.redirect==='error'&&init.cache==='no-store')
      if(replace)data.set(storageKey,newer)
      if(status===0)return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Error('timeout'))))
      return new Response(null,{status,headers:marker?{'X-StaticVoid-Identity':marker}:{}})
    }
    attempts++
    return new Response(null,{status:401,statusText:'Invalid Room Identity'})
  }
  const bridge=make(DbConnection)
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('SDK deadline')),3500)
    bridge.connect({...opts,onConnected:()=>reject(Error('unexpected login')),onError:()=>{clearTimeout(timer);resolve()}})
  })
  if(replace){assert.equal(stored(),newer);data.set(storageKey,initial)}
}
const expected=stored(),marker='invalid-room-v1'
for(const status of [401,403,429,503,204,0]){
  await denied(status)
  assert.equal(stored(),expected)
}
await denied(403,marker)
await denied(401,'other')
await denied(401,marker,true)
assert(stored()===expected&&sockets===0)
await denied(401,marker)
assert(!stored()&&attempts===10&&checks===10&&sockets===1)
assert(other.every(name=>data.has(name)))
assert.equal(timers.size+pages.size,0)
console.log('PASS generic, timeout, stale write, wrong marker/status retained; one confirmed reset, failed fresh attempt did not loop')

// A diagnostic can finish after the user leaves. It must not clear storage
// or spend the new connection's retry budget.
data.set(storageKey,expected)
let complete,signal,builds=0,lastIntent
const marked=()=>new Response(null,{status:401,headers:{'X-StaticVoid-Identity':marker}})
globalThis.fetch=(_,init)=>new Promise(resolve=>{signal=init.signal;complete=resolve})
const callbacks=[]
const fixture=make({builder(){
  const cb={}
  callbacks.push(cb)
  return {withUri(){return this},withDatabaseName(){return this},withToken(){cb.prior=true;return this},
    onConnect(fn){cb.connect=fn;return this},onConnectError(fn){cb.fail=fn;return this},
    onDisconnect(fn){cb.end=fn;return this},build(){
      builds++
      return cb.conn={db:{},disconnect(){cb.end()},subscriptionBuilder(){return {
        onApplied(){return this},onError(){return this},subscribe(){return {unsubscribe(){}}}
      }},reducers:{async joinRoom({intent}){lastIntent=intent}}}
    }}
}})
let failures=0
const begin=()=>fixture.connect({...opts,onError(){failures++},onConnected(){fixture.joinRoom('player','alpha')}})
begin()
callbacks[0].fail()
fixture.disconnect('player')
assert(signal.aborted)
begin()
complete(marked())
await new Promise(resolve=>setImmediate(resolve))
assert(stored()===expected&&builds===2&&failures===0)
let probes=0
globalThis.fetch=async()=>{probes++;return marked()}
callbacks[1].fail()
callbacks[1].fail()
await new Promise(resolve=>setImmediate(resolve))
assert(probes===1&&builds===3&&callbacks[1].prior&&!callbacks[2].prior&&!stored())
const replacement=callbacks[2]
replacement.connect(replacement.conn,'new-owner','new-fixture')
await new Promise(resolve=>setImmediate(resolve))
assert(lastIntent==='host'&&JSON.parse(stored()).owner==='new-owner')
replacement.end()
assert(failures===1&&timers.size+pages.size===0&&builds===3)
console.log('PASS late diagnostic canceled, duplicate callbacks coalesced, fresh join consumes sole retry')
