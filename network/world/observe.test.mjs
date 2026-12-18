import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const out = process.argv[2]
const {observe} = await import(pathToFileURL(out+'/js/observe.js'))
const frame=JSON.parse(readFileSync(out+'/Frame.json','utf8'))
const events=new Set(), sent=[]
function table(rows){
  const tab={iter:()=>rows.values()}
  for (const op of ['Insert','Update','Delete']){
    tab['on'+op]=fn=>events.add(fn)
    tab['removeOn'+op]=fn=>events.delete(fn)
  }
  return tab
}
const chunks=frame.chunks.map(c=>({roomId:frame.roomId,payload:JSON.stringify(c)}))
const positions=[{roomId:frame.roomId,x:0,z:0}]
let applied,stops=0
const stop=observe({db:{myChunks:table(chunks),myPosition:table(positions)},
  subscriptionBuilder:()=>({onApplied(fn){applied=fn;return this},onError(){return this},
    subscribe(sql){assert.deepEqual(sql,['SELECT * FROM my_position','SELECT * FROM my_chunks'])
      return {isEnded:()=>false,unsubscribe(){stops++}}}})},(...args)=>sent.push(args))
applied()
await Promise.resolve()
assert.equal(sent[0][0],'ApplyWindow')
assert.deepEqual(JSON.parse(sent[0][1]),frame)
chunks[0].roomId='foreign'
for(const fn of events)fn()
await Promise.resolve()
assert.deepEqual(sent[1],['ClearWorld',''])
for(const fn of events)fn()
stop();stop()
await Promise.resolve()
assert.equal(stops,1)
assert.equal(events.size,0)
assert.equal(sent.length,3)
console.log('PASS actual SDK observer, stub subscription: complete frame, foreign state clear, teardown, no stale callback')
