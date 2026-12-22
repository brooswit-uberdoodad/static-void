// Separate Node process: empty synthetic placements, real terrain and V1 callbacks.
'use strict'
const assert = require('node:assert/strict')
const out = process.argv[2]
require(out + '/check/structures.js').plan = () => []
const terrain = require(out + '/check/terrain.js')
const heights = terrain.heights
const generated = []
terrain.heights = (field,cx,cz,size) => {
  generated.push(`alpha:${cx}:${cz}`)
  return heights(field,cx,cz,size)
}
const {api,client,db} = require('./test-module.cjs')(out)
const a = client('A'), b = client('B')
const active = new Map()
let prior = new Map()
function check(limit) {
  const wanted = new Set()
  for (const [p,x] of active) {
    const center = Math.floor(x / 32), keys = []
    for (let i=center-1; i<=center+1; ++i)
      for (let j=-1; j<=1; ++j) keys.push(`alpha:${i}:${j}`)
    assert.deepEqual(api.myChunks(p).map(r=>r.key).sort(),keys.sort())
    for (const key of keys) wanted.add(key)
  }
  const rows = new Map([...db.chunk.iter()].map(r=>[r.key,r]))
  assert.deepEqual(new Set(rows.keys()),wanted)
  for (const [key,row] of prior)
    if (wanted.has(key)) assert.equal(rows.get(key),row,'retained row replaced: ' + key)
  const fresh = [...wanted].filter(key=>!prior.has(key))
  assert(generated.length <= limit)
  assert.deepEqual(generated.splice(0).sort(),fresh.sort())
  prior = rows
  return fresh.length
}
function move(p,dx) {
  const [{joinId,processed}] = api.myPositionV1(p)
  p.timestamp.microsSinceUnixEpoch += 100000n
  api.moveIntentV1(p,{joinId,sequence:processed+1,dx,dy:0})
  active.set(p,active.get(p)+dx)
  const [pos] = api.myPositionV1(p)
  assert.deepEqual([pos.processed,pos.x,pos.z],[processed+1,active.get(p),p===a?0:1])
  return check(3)
}
for (const p of [a,b]) {
  api.joinRoomV1(p,{roomId:'alpha',intent:p===a?'host':'join'})
  // Each in a row of their own, so they pass each other.
  const [{x}] = api.myPositionV1(p)
  for (let i=0;p===b&&i<2;i++) {
    const [{joinId,processed}] = api.myPositionV1(p)
    p.timestamp.microsSinceUnixEpoch += 100000n
    api.moveIntentV1(p,{joinId,sequence:processed+1,...[{dx:0,dy:1},{dx:-x,dy:0}][i]})
  }
  active.set(p,0)
  check(p===a ? 9 : 0)
}
// Align opposite edges of chunk 0. Cross twice, then reverse into shared coverage.
for (let i=0;i<31;i++) move(b,1)
const crossings = []
for (let i=0;i<=33;i++) {
  const dx = i===33 ? 1 : -1
  const left = move(a,dx), right = move(b,-dx)
  if (i===0 || i>=32) crossings.push([left,right,db.chunk.count()])
}
assert.deepEqual(crossings,[[3,3,15],[3,3,18],[3,0,15]])
for (const p of [a,b]) {
  api.leave(p)
  active.delete(p)
  assert.deepEqual(api.myChunks(p),[])
  check(0)
}
console.log('PASS [generated A,B,resident]',crossings,'9 unique/view; disconnect 15->9->0, peer retained')
