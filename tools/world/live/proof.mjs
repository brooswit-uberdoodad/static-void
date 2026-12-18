// Node 20.20.2 --experimental-default-type=module. No browser, DB, socket or Unity.
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'

const read = file => readFileSync(new URL(file, import.meta.url))
function inventory(dir) {
  return readdirSync(new URL(dir, import.meta.url), {withFileTypes:true}).flatMap(item => {
    if (item.isDirectory()) return inventory(dir+item.name+'/')
    assert(item.isFile())
    return [dir+item.name]
  })
}
const lines = inventory('./').filter(p=>p!=='./SHA256SUMS').sort()
const hash = p => createHash('sha256').update(read(p)).digest('hex')
assert.equal(lines.map(p=>hash(p)+'  '+p+'\n').join(''),read('SHA256SUMS').toString())
assert.equal(hash('accept/ORIGINAL-SDK.sha256'),'c4a2fd7b2301f9ba0f855f0648aeb18e25c42727b7082026bdd7850724c8bc4a')
const upstream = new Map(read('accept/ORIGINAL-SDK.sha256').toString().trim().split('\n')
  .map(l=>[l.slice(66),l.slice(0,64)]))
const files = ['index.html','bridge.mjs',...['data','framework.js','loader.js','wasm'].map(s=>'Build/SurveyV1.'+s)]
for (const [p,h] of upstream) {
  if (p.startsWith('overlay/')) { files.push(p); assert.equal(hash('site/'+p),h) }
  if (p==='module.js'||p==='runtime.sha256') assert.equal(hash('accept/'+p),h)
}
assert.deepEqual(inventory('./site/').sort(),files.map(p=>'./site/'+p).sort())
const html = read('site/index.html').toString()
assert(!html.includes('{{{'))
for (const path of files.filter(p=>!p.startsWith('overlay/')&&p!=='index.html')) assert(html.includes(path))
assert(read('site/Build/SurveyV1.framework.js').includes('staticVoidSurveyV1'))
assert.equal(hash('attempts.json'),'d196a235ca81c3a71e825acaeb8d8613239b34c13e38751e1eedc4fd611492e0')
console.log('PASS private inventory, Tiny module, overlay, player links and offline trace')

// Load only the observer and bridge. Test doubles replace the socket, cache and Unity.
const {installSurveyV1} = await import('./site/bridge.mjs')
const {observeV1} = await import('./site/overlay/network/client/observeV1.js')
const trace = JSON.parse(read('attempts.json'))
const connectionId = {isEqual:id=>id===connectionId}
let snapshot = trace[0], applied, connected, stopped=0, disconnected=0
const movements=[], frames=[]
function table(iter) {
  const handlers = {iter}
  for (const event of ['Insert','Delete','Update']) {
    handlers['on'+event] = fn => { handlers[event]=fn }
    handlers['removeOn'+event] = fn => { assert.equal(handlers[event],fn); delete handlers[event] }
  }
  return handlers
}
const position = table(()=>[{...snapshot,connection:connectionId}])
const conn = {
  connectionId,
  db:{myPositionV1:position,myChunks:table(()=>snapshot.chunks.map(c=>({roomId:c.roomId,payload:JSON.stringify(c)})))},
  reducers:{
    async joinRoomV1(v){assert.deepEqual(v,{roomId:'alpha',intent:'host'})},
    async moveIntentV1(v){movements.push(v)}
  },
  subscriptionBuilder:()=>({
    onApplied(fn){applied=fn;return this},onError(){return this},
    subscribe(sql){
      assert.deepEqual(sql,['SELECT * FROM my_position_v1','SELECT * FROM my_chunks'])
      return {isEnded:()=>false,unsubscribe(){stopped++}}
    }
  }),
  disconnect(){disconnected++}
}
const sdk={builder:()=>({
  withUri(u){assert.equal(u,'ws://127.0.0.1:3000');return this},
  withDatabaseName(n){assert.equal(n,'survey-fixture');return this},
  onConnect(fn){connected=fn;return this},onConnectError(){return this},onDisconnect(){return this},build(){return conn}
})}
const library={}
runInNewContext(read('SurveyV1.jslib').toString(),{
  mergeInto:Object.assign,LibraryManager:{library},UTF8ToString:s=>s,
  staticVoidSurveyV1:installSurveyV1(sdk,observeV1,{origin:'http://127.0.0.1:8080'}),
  SendMessage:(name,method,json)=>{
    assert.equal(name,'SurveyV1')
    assert.equal(method,'SurveyFrame')
    frames.push(JSON.parse(json))
  }
})
assert.equal(library.SVSurveyOpen(1),1)
await connected(conn)
assert.equal(frames.length,0)
applied()
await Promise.resolve()
const {joinId}=snapshot
const moves=[[-1,0],[-1,0],[0,1]]
for (const [i,[dx,dy]] of moves.entries()) {
  assert.equal(library.SVSurveyMove(joinId,i+1,dx,dy),1)
  assert.deepEqual(movements[i],{joinId,sequence:i+1,dx,dy})
}
for (snapshot of trace.slice(1)) {
  position.Delete(); position.Insert()
  await Promise.resolve()
}
assert.deepEqual(frames,trace)
assert.deepEqual(frames.map(f=>[f.processed,f.x,f.z]),[[0,0,0],[1,-1,0],[2,-1,0],[3,-1,1]])
const stale=position.Insert
library.SVSurveyClose()
stale()
await Promise.resolve()
assert.equal(library.SVSurveyMove(joinId,4,0,1),0)
assert.deepEqual([frames.length,disconnected,stopped,position.Insert],[4,1,1,undefined])
console.log('PASS offline JS plugin + Tiny V1 observer: applied, west, stationary ack, north, teardown')
