// Real reducer/view results and compiled SDK adapter. Only storage, connection,
// subscription events and scheduling are test doubles. Never start a server.
import assert from 'node:assert/strict'
import {writeFileSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import run from './confirmations.test.cjs'

const [out,traceFile] = process.argv.slice(2)
const {observeV1} = await import(pathToFileURL(out+'/js/observeV1.mjs'))
const {start,steps} = run(out)
const events = new Set()
let current = start, apply, stops = 0, clears = 0
const frames = [], moves = []
function table(key) {
  const tab = {iter:()=>current[key].values()}
  for (const op of ['Insert','Delete','Update']) {
    tab['on'+op] = fn=>events.add(fn)
    tab['removeOn'+op] = fn=>events.delete(fn)
  }
  return tab
}

const conn = {
  connectionId:start.connectionId,
  db:{myPositionV1:table('positions'),myChunks:table('chunks')},
  reducers:{moveIntentV1:async input=>{moves.push(input)}},
  subscriptionBuilder:()=>({
    onApplied(fn){apply=fn;return this}, onError(){return this},
    subscribe(sql){
      assert.deepEqual(sql,['SELECT * FROM my_position_v1','SELECT * FROM my_chunks'])
      return {isEnded:()=>false,unsubscribe(){stops++}}
    }
  })
}
const open = () => observeV1(conn,'alpha',s=>frames.push(JSON.parse(s)),()=>clears++)
const fire = () => {for (const fn of events) fn()}
const session = open()
apply()
await Promise.resolve()
const {joinId} = frames[0]
assert.throws(()=>session.move({joinId:'foreign'}), /Inactive/)
for (const {sequence,dx,dy} of steps) await session.move({joinId,sequence,dx,dy})
assert.equal(moves.length,3)
// Split the first west crossing across cache reads. The next position
// must never be published with either the old footprint or a partial one.
const west=steps[0]
for (const chunks of [start.chunks,west.chunks.slice(1)]) {
  current={...west,chunks}
  fire()
  await Promise.resolve()
  assert.equal(frames.length,1)
  assert.equal(clears,0)
}
for (const step of steps) {
  current = step
  fire(); fire() // one committed cache snapshot for delete+insert
  await Promise.resolve()
}
assert.deepEqual(frames.map(f=>[f.processed,f.x,f.z]), [[0,0,0],[1,-1,0],[2,-1,0],[3,-1,1]])
const {catalogSha256,format} = JSON.parse(readFileSync('tools/world/replay.json','utf8'))
for (const f of frames) {
  assert.equal(f.joinId,joinId)
  assert(!('connection' in f))
  assert.equal(f.chunks.length,9)
  assert.equal(new Set(f.chunks.map(c=>c.cx+':'+c.cz)).size,9)
  for (const c of f.chunks) {
    assert.equal(c.catalog,catalogSha256)
    assert.equal(c.format,format)
    assert.equal(c.roomId,f.roomId)
    assert(Math.abs(c.cx-Math.floor(f.x/32))<=1 && Math.abs(c.cz-Math.floor(f.z/32))<=1)
    assert(c.tiles.every(t=>Object.keys(t).join(',')==='id,x,z,turns'))
  }
}
current = steps[0]; fire()
await Promise.resolve()
assert.equal(frames.length,4)
fire(); session.stop(); session.stop()
await Promise.resolve()
assert.throws(()=>session.move(moves[0]),/Inactive/)
assert.equal(events.size,0)
current = {...start,positions:[{...start.positions[0],connection:{}}]}
open(); apply()
await Promise.resolve()
assert.equal(events.size,0)
assert.equal(stops,2)
assert.equal(clears,2)
assert.equal(frames.length,4)
writeFileSync(traceFile,JSON.stringify(frames),{flag:'wx'})
console.log('PASS v1 SDK adapter: scoped rows 0,1,2,3 including stationary 2, foreign connection refused, teardown')
