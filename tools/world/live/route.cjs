// Exercise only the real reducer/view callbacks on the in-memory table harness.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {api,client}=require('../../../network/world/test-module.cjs')(process.argv[2])
const c=client('sample')
api.joinRoomV1(c,{roomId:'alpha',intent:'host'})
const pos=()=>api.myPositionV1(c)[0]
const {joinId}=pos()
const windows={}
const steps=[]
function record(){
  const {roomId,processed,x,z}=pos()
  const key=Math.floor(x/32)+':'+Math.floor(z/32)
  if (!(key in windows)) windows[key]=api.myChunks(c).map(row=>JSON.parse(row.payload))
  steps.push({roomId,joinId,processed,x,z,key})
}
function move(dx,dy,blocked=false) {
  const {x,z,processed}=pos()
  c.timestamp.microsSinceUnixEpoch+=150000n
  api.moveIntentV1(c,{joinId,sequence:processed+1,dx,dy})
  const p=pos()
  assert.deepEqual([p.processed,p.x,p.z],[processed+1,x+(blocked?0:dx),z+(blocked?0:dy)])
  record()
}
record()
move(-1,0)
move(1,0)
for(let i=0;i<20;i++)move(1,0)
for(let i=0;i<13;i++)move(0,-1)
const hull=windows['0:-1'].flatMap(c=>c.tiles).find(p=>p.id===30&&p.x===21&&p.z===-15)
assert.equal(hull.turns,1)
assert.deepEqual([pos().x,pos().z,pos().processed],[20,-13,35])
// Server-only challenge. The normal client does NOT send this locally blocked input.
move(1,0,true)
steps.pop()
fs.writeFileSync(process.argv[3],JSON.stringify(steps.map(s=>({...s,chunks:windows[s.key]}))),{flag:'wx'})
console.log('PASS offline reducer: seam both directions, (21,-13) rotated shipwreck refused; server-only ack 36')
