// Offline only. Arguments: exact baseline module/overlay and guarded module,
// matching and different-grid overlays. No transport, Unity or DB startup.
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {runInNewContext} from 'node:vm'
import {fingerprint} from './lan-topology.mjs'

const [original,legacy,host,matching,different]=process.argv.slice(2)
const layout=read(join(original,'src/layout.ts')),grid=read(join(original,'src/grid.ts'))
const seed=Number(layout.toString().match(/export const seed = (\d+);/)[1])
for(const path of ['layout.ts','grid.ts','rules.ts'])
  assert.deepEqual(read(join(original,'src',path)),read(join(host,'src',path)))
const pin=fingerprint(layout,grid)
assert.notEqual(pin,fingerprint(layout,Buffer.concat([grid,Buffer.from(' ')])))
// Evaluate only the compiled precondition up to (not including) identity
// access. No module initialization. The rest of the reducer must be unchanged.
function guard(dir) {
  const code=read(join(dir,'dist/bundle.js'),'utf8')
  const start=code.indexOf('(ctx, { roomId, intent',code.indexOf('const joinRoom = db.reducer('))
  const end=code.indexOf('const identity = ctx.sender;',start)
  assert(start>0 && end>start && end-start<600)
  const allow=runInNewContext(code.slice(start,end)+'return intent;}',{SenderError:Error})
  return {allow,tail:code.slice(end,code.indexOf('//# debugId=',end))}
}
const old=guard(original),current=guard(host)
assert.equal(current.tail,old.tail)
const context={connectionId:1,db:{room:{id:{find:id=>id==='alpha'}}}}
const check=(g,intent)=>g.allow(context,{roomId:'alpha',intent})
for(const role of ['host','join','resume']){
  assert.equal(check(old,role),role)
  assert.equal(check(current,role+':sv1:'+pin),role)
  assert.throws(()=>check(old,role+':sv1:'+pin),/invalid intent/)
  for(const v of [role,role+':sv1:',role+':sv1:'+pin+'x'])
    assert.throws(()=>current.allow({},{roomId:'alpha',intent:v}),/incompatible LAN layout/)
}
assert.throws(()=>check(current,'other:sv1:'+pin),/invalid intent/)
globalThis.location=new URL('staticvoid://app/index.html?privateMenu=1')
const tick=()=>new Promise(r=>setImmediate(r))
async function exercise(client,g,role,expected,first){
  const {createStaticVoidSpacetimeBridge}=await import(pathToFileURL(join(client,'network/client/unity-bridge-adapter.js')))
  const frames=[],errors=[],moves=[],actions=[],requests=[]
  let resolve,reject,apply
  const table=rows=>({iter:()=>rows,onInsert(){},onDelete(){},onUpdate(f){this.update=f}})
  const db={room:table([{id:'alpha',seed}]),playersInMyRoom:table([{identity:'me',roomId:'alpha',health:3}]),entityInMyRoom:table([])}
  const conn={db,subscriptionBuilder(){return {
    onApplied(f){apply=f;return this},subscribe(){return {unsubscribe(){}}}
  }},reducers:{
    joinRoom(input){requests.push(input);return new Promise((yes,no)=>{resolve=yes;reject=no})},
    async moveIntent(m){moves.push(m)},async actionIntent(a){actions.push(a)}
  },disconnect(){}}
  const bridge=createStaticVoidSpacetimeBridge({builder(){return {
    withUri(){return this},withDatabaseName(){return this},onConnect(f){this.login=f;return this},
    onDisconnect(){return this},onConnectError(){return this},build(){this.login(conn,'me','test');return conn}
  }}})
  const input=()=>{bridge.moveIntent('menu',1,0);bridge.actionIntent('menu',1,2)}
  bridge.connect({gameObject:'menu',uri:'ws://192.168.1.8:3000',database:'fixture',onlineAction:role,
    onConnected:()=>bridge.joinRoom('menu','alpha'),onSnapshot:s=>frames.push(s),onError:e=>errors.push(e)})
  assert.equal(requests.length,1)
  if(first){apply();db.playersInMyRoom.update()}
  input()
  assert.equal(moves.length+actions.length,0)
  if(client!==legacy)assert.equal(frames.length,0)
  let admitted
  try {admitted=g.allow(context,requests[0]);resolve()}catch(err){reject(err)}
  await tick()
  if(!first)apply()
  db.playersInMyRoom.update()
  input()
  if(expected){
    assert.equal(admitted,role)
    assert(frames.length && frames.every(s=>s.seed===seed && s.players.length===1))
    assert.deepEqual([errors.length,moves.length,actions.length],[0,1,1])
  }else{
    assert.equal(admitted,undefined)
    assert.deepEqual([frames.length,errors.length,moves.length,actions.length],[0,1,0,0])
  }
  bridge.disconnect('menu')
  const n=frames.length
  db.playersInMyRoom.update()
  assert.equal(frames.length,n)
}
for(const role of ['host','join'])for(const first of [true,false]){
  await exercise(legacy,old,role,true,first)
  await exercise(matching,current,role,true,first)
  await exercise(different,current,role,false,first)
  await exercise(matching,old,role,false,first)
}
console.log('PASS frozen and guarded pairs; same-seed foreign grid and legacy host denied; both event orders, no early snapshots or inputs; resume intent checked')
