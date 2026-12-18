// node --experimental-default-type=module packaging/lan/test-private-lan.mjs ABS_OVERLAY
// Real WebGL shims and built SDK adapter. Fake only the menu IPC, Unity callbacks and wire.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {bindLan} from './bind-lan.mjs'
import {fixture} from './lan-test-inputs.mjs'
const {createStaticVoidSpacetimeBridge} = await import(pathToFileURL(
  join(process.argv[2], 'network/client/unity-bridge-adapter.js')))
const page = 'staticvoid://app/index.html?privateMenu=1'
globalThis.location = new URL(page)
Object.defineProperty(globalThis, 'localStorage', {get(){throw Error('LAN must not access persistent identity')}})
const tick = () => new Promise(resolve=>setImmediate(resolve))
let retry
globalThis.setTimeout = (fn,ms) => { assert.equal(ms,1000); assert(!retry); return retry=fn }
globalThis.clearTimeout = fn => { if(fn===retry) retry=undefined }
const name = 'StaticVoidPrivateMenu'
let ip = '192.168.1.8'
const plugins = new URL('../../Packages/com.brooswit.staticvoid/Runtime/Plugins/WebGL/',import.meta.url)
const calls=[], wire=[], replies=[], snapshots=[], errors=[]
let joins=[], moves=[], actions=[], down=0
const adapter = createStaticVoidSpacetimeBridge({builder(){
  const players=[], entities=[]
  const view = rows => ({iter:()=>rows, onInsert(){}, onDelete(){}, onUpdate(f){this.update=f}})
  const c = {
    db:{room:view([{id:'alpha',seed:7}]),playersInMyRoom:view(players),entityInMyRoom:view(entities)},
    reducers:{
      joinRoom(args){joins.push(args);return new Promise(resolve=>c.confirm=resolve)},
      async moveIntent(args){ moves.push(args) },
      async actionIntent(args){ actions.push(args) }
    },
    subscriptionBuilder(){return {
      onApplied(f){c.applied=f;return this},
      subscribe(queries){c.queries=queries;return {unsubscribe(){c.unsubscribed=true}}}
    }},
    disconnect(){c.disconnected=true;c.end()},
    publish(id,x,health=3){
      players.splice(0,players.length,{identity:id,roomId:'alpha',x,y:5,health},
        {identity:'peer',roomId:'alpha',x:7,y:4,health:2})
      entities.splice(0,entities.length,{roomId:'alpha',x:8,y:5,health:2,revision:4})
      c.db.playersInMyRoom.update()
    }
  }
  wire.push(c)
  return {
    withUri(uri){assert.equal(uri,'ws://'+ip+':3000');return this},
    withDatabaseName(db){assert.equal(db,'survey-fixture');return this},
    withToken(value){assert.equal(value,'ephemeral-fixture');c.resume=true;return this},
    onConnect(f){c.login=id=>f(c,id,'ephemeral-fixture');return this},
    onDisconnect(f){c.end=f;return this}, onConnectError(){return this}, build(){return c}
  }
}})
const lib={}
let approved={host:ip,port:3000}
const context={
  location,LibraryManager:{library:lib},mergeInto:Object.assign,UTF8ToString:x=>x,
  StaticVoidNetworkReady:Promise.resolve(),StaticVoidSpacetimeBridge:adapter,
  staticVoidLocal:{
    async hostLan(address){ calls.push(['lan',address]);return approved },
    async joinLan(address){ calls.push(['join',address]);return approved },
    async stop(){ calls.push(['stop']) }
  },
  SendMessage(key,method,value){
    assert.equal(key,name)
    if(method==='LocalReply') replies.push(value)
    else if(method==='StaticVoidSession_OnConnected') lib.StaticVoidSession_JoinRoom(name,'alpha')
    else if(method==='StaticVoidSession_OnDisconnected') down++
    else if(method==='StaticVoidSession_OnSnapshot') snapshots.push(JSON.parse(value))
    else if(method==='StaticVoidSession_OnError') errors.push(value)
    else assert.fail(method)
  }
}
runInNewContext(readFileSync(new URL('StaticVoidSpacetimeBridge.jslib',plugins),'utf8'),context)
const {raw,inputs}=fixture('survey',process.argv[2])
runInNewContext(bindLan('survey','60b71f1a53bd9598c35e8a1978502f7d60aa848e42fed8bcc4980a0b41cdc938',raw,inputs),context)
const select=async role=>{lib.StaticVoid_LanMenu(role,ip);await tick()}
const step=()=>lib.StaticVoidSession_MoveIntent(name,1,0)
const leave=async()=>{lib.StaticVoidSession_Disconnect(name);await select('stop')}
for(const intent of ['host','join']){
  joins=[];moves=[];actions=[]
  await select(intent)
  assert.deepEqual(calls.at(-1),[intent==='host'?'lan':'join',ip])
  assert.equal(replies.at(-1),'ready:'+ip)
  const c=wire.at(-1)
  assert(!c.resume)
  c.login(intent)
  assert.deepEqual(joins,[{roomId:'alpha',intent}])
  assert.deepEqual(c.queries,['SELECT * FROM room','SELECT * FROM players_in_my_room','SELECT * FROM entity_in_my_room'])
  c.applied();c.publish(intent,7);step()
  assert.equal(moves.length,0)
  c.confirm();await tick();step()
  assert.deepEqual(moves,[{dx:1,dy:0}])
  c.publish(intent,6)
  assert.deepEqual(snapshots.at(-1).players.map(p=>p.x),[6,7])
  assert.equal(snapshots.at(-1).entities[0].revision,4)
  c.db.entityInMyRoom.update()
  lib.StaticVoidSession_ActionIntent(name,1,1)
  assert.deepEqual(actions,[{sequence:1,choice:1}])
  c.publish(intent,6,0);step()
  lib.StaticVoidSession_ActionIntent(name,2,10)
  assert.equal(moves.length,1)
  assert.deepEqual(actions.at(-1),{sequence:2,choice:10})
  c.end();step()
  const count=snapshots.length
  c.publish(intent,9)
  assert.equal(snapshots.length,count)
  const again=retry;retry=undefined;again()
  const next=wire.at(-1)
  assert(next.resume)
  next.login(intent)
  assert.deepEqual(joins[1],{roomId:'alpha',intent:'resume'})
  next.confirm();await tick();step();next.applied();step()
  assert.equal(moves.length,1)
  next.publish(intent,6);step()
  assert.equal(moves.length,2)
  await leave()
  assert(next.unsubscribed && next.disconnected && !retry)
  console.log('PASS',intent,'scoped views, movement/action gating, one resume, stale callback, leave')
}
assert.equal(down,2)
assert.deepEqual(errors,[])

// Reuse Unity's single menu name. An independent peer must remain subscribed
// while the departing client changes hosts, even with a late reducer reply.
adapter.connect({gameObject:'peer', uri:'ws://'+ip+':3000', database:'survey-fixture',
  onConnected:()=>adapter.joinRoom('peer','alpha'), onSnapshot(){}, onError:assert.fail})
const peer=wire.at(-1)
peer.login('peer');peer.applied();peer.confirm();peer.publish('peer',7);await tick()
await select('join')
const old=wire.at(-1)
old.login('old');old.applied();old.publish('old',6)
await leave()
assert(old.unsubscribed && old.disconnected)
ip='192.168.1.9'
approved={host:ip,port:3000}
await select('join')
const fresh=wire.at(-1)
assert(!fresh.resume)
fresh.login('new');fresh.applied();fresh.publish('new',3)
const seen=snapshots.length, priorMoves=moves.length
old.confirm();old.applied();old.publish('old',8);old.end();await tick()
step()
assert.equal(moves.length,priorMoves)
assert.equal(snapshots.length,seen)
assert(!retry && !fresh.disconnected)
fresh.confirm();await tick();step()
assert.equal(moves.length,priorMoves+1)
fresh.end()
assert(retry)
await leave()
assert(!retry && !peer.unsubscribed && !peer.disconnected)
adapter.moveIntent('peer',0,1)
assert.deepEqual(moves.at(-1),{dx:0,dy:1})
adapter.disconnect('peer')
assert(peer.unsubscribed && peer.disconnected)
assert.deepEqual(errors,[])
console.log('PASS menu reuse across hosts, late callbacks ignored, retry cancelled, independent peer active')
joins=[]
await select('join')
const c=wire.at(-1)
c.login('initial');c.confirm();await tick();c.end()
const reset=retry;retry=undefined;reset()
wire.at(-1).login('different')
assert.equal(errors.length,1)
assert.equal(joins.length,1)
assert(!retry)
await leave()
const before=wire.length
approved={host:ip,port:3001}
await select('join')
approved={host:'192.168.1.10',port:3000}
await select('host')
await select('solo')
for(const href of ['https://example.invalid/', 'staticvoid://app/index.html?solo=1']){
  context.location=new URL(href)
  await select('join')
}
assert.equal(wire.length,before)
console.log('PASS wrong identity, role, endpoint, page and retry bounds')
