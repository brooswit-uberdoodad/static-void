// Exercise the exported survey callbacks, returning view snapshots for the SDK adapter.
'use strict'
const assert = require('node:assert/strict')

module.exports = function run(out) {
  const {api,client,db} = require('./test-module.cjs')(out)
  const p=client('A'), peer=client('B'), other=client('C'), legacy=client('D')
  const join=(who,roomId='alpha',intent='host')=>api.joinRoomV1(who,{roomId,intent})
  const move=(who,joinId,sequence,dx=-1,dy=0)=>api.moveIntentV1(who,{joinId,sequence,dx,dy})
  const explorer=who=>db.explorer.identity.find(who.sender)
  // Row fields are primitives or frozen connection IDs.
  const copy=rows=>Array.from(rows,row=>({...row}))
  const snapshot=who=>({
    positions:copy(api.myPositionV1(who)), chunks:copy(api.myChunks(who)), connectionId:who.connectionId
  })
  function rejected(action) {
    const before=copy(db.explorer.iter()), chunks=copy(db.chunk.iter())
    assert.throws(action,/Invalid step|Invalid survey|Already active|Unavailable/)
    assert.deepEqual(copy(db.explorer.iter()),before)
    assert.deepEqual(copy(db.chunk.iter()),chunks)
  }

  assert.deepEqual(api.myPositionV1(p),[])
  rejected(()=>join({...p,connectionId:null}))
  rejected(()=>join(p,'unknown'))
  rejected(()=>join(p,'alpha','join'))
  join(p)
  const start=snapshot(p)
  const {joinId}=start.positions[0]
  assert.match(joinId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.deepEqual(start.positions,[{roomId:'alpha',connection:p.connectionId,joinId,processed:0,x:0,z:0}])
  assert.equal(start.chunks.length,9)
  join(peer,'alpha','join')
  join(other,'beta')
  const peerStart=snapshot(peer), beta=snapshot(other)
  const peerId=peerStart.positions[0].joinId
  assert.notEqual(peerId,joinId)
  assert.deepEqual(peerStart.chunks,start.chunks)
  assert.equal(beta.positions[0].roomId,'beta')
  assert.equal(beta.chunks.length,9)
  assert(beta.chunks.every(c=>c.roomId==='beta'))
  assert(start.chunks.every(c=>c.roomId==='alpha'))
  rejected(()=>move(other,joinId,1))
  rejected(()=>move(peer,joinId,1))
  rejected(()=>move(client('unknown'),joinId,1))
  const foreign=client('A')
  rejected(()=>join(foreign))
  rejected(()=>join(p,'beta','join'))
  rejected(()=>move(foreign,joinId,1))
  rejected(()=>move({...p,connectionId:null},joinId,1))
  for (const [dx,dy] of [[0,0],[1,1],[2,0],[.5,.5],['1',0]])
    rejected(()=>move(p,joinId,1,dx,dy))
  for (const n of [0,2,-1,1.5,'1']) rejected(()=>move(p,joinId,n))

  api.joinRoom(legacy,{roomId:'alpha',intent:'join'})
  assert.deepEqual(api.myPositionV1(legacy),[])
  rejected(()=>join(legacy,'alpha','join'))
  rejected(()=>move(legacy,'',1))
  rejected(()=>api.joinRoom(p,{roomId:'alpha',intent:'host'}))
  rejected(()=>api.moveIntent(p,{dx:-1,dy:0}))

  const steps=[]
  function attempt(at,dx,dy,x,z,nextStep) {
    const sequence=steps.length+1
    p.timestamp.microsSinceUnixEpoch=at
    move(p,joinId,sequence,dx,dy)
    const state=snapshot(p)
    assert.deepEqual(state.positions,[{...start.positions[0],processed:sequence,x,z}])
    assert.equal(explorer(p).nextStep,nextStep)
    steps.push({...state,dx,dy,sequence})
  }
  attempt(1n,-1,0,-1,0,100001n)
  join(p)
  assert.deepEqual(snapshot(p).positions,steps[0].positions)
  rejected(()=>move(p,joinId,1))
  rejected(()=>move(p,joinId,3))
  attempt(50001n,-1,0,-1,0,100001n)
  assert.deepEqual(steps[1].chunks,steps[0].chunks)
  attempt(100001n,0,1,-1,1,200001n)
  assert.deepEqual(snapshot(peer),peerStart)
  assert.deepEqual(snapshot(other),beta)

  // Walk to the same real blocked cell as session.test.cjs.
  let n=0
  for (const [dx,dy] of [...Array(6).fill([0,-1]),...Array(4).fill([1,0])]) {
    move(peer,peerId,++n,dx,dy)
    peer.timestamp.microsSinceUnixEpoch+=100000n
  }
  const beforeBlock={...explorer(peer)}
  assert.deepEqual([beforeBlock.x,beforeBlock.z],[4,-6])
  move(peer,peerId,++n,1,0)
  assert.deepEqual(explorer(peer),{...beforeBlock,processed:n})
  assert.equal(api.myPositionV1(peer)[0].processed,n)
  move(peer,peerId,++n,-1,0)
  assert.equal(explorer(peer).x,3)

  api.leave(foreign)
  assert.deepEqual(snapshot(p).positions,steps[2].positions)
  api.leave(p)
  assert.deepEqual(api.myPositionV1(p),[])
  rejected(()=>move(p,joinId,4))
  const back=client('A')
  join(back,'alpha','join')
  const fresh=snapshot(back).positions[0]
  assert.notEqual(fresh.joinId,joinId)
  assert.notEqual(fresh.connection.toHexString(),p.connectionId.toHexString())
  assert.deepEqual(fresh,{...start.positions[0],joinId:fresh.joinId,connection:back.connectionId})
  rejected(()=>move(back,joinId,1))
  rejected(()=>move(p,fresh.joinId,1))
  api.leave(p)
  move(back,fresh.joinId,1)
  assert.equal(explorer(back).x,-1)
  assert.deepEqual(snapshot(other),beta)

  // Seed just the boundary values: the limit refusal must precede chunk lookup.
  const edge={...explorer(other),x:9_999_800,processed:0xfffffffe}
  db.explorer.identity.update(edge)
  move(other,edge.joinId,0xffffffff,1,0)
  assert.deepEqual(explorer(other),{...edge,processed:0xffffffff})
  rejected(()=>move(other,edge.joinId,0))
  rejected(()=>move(other,edge.joinId,0x100000000))
  for (const who of [other,back,peer,legacy]) api.leave(who)
  assert.equal(db.chunk.count(),0)
  assert.equal(db.explorer.count(),0)
  return {start,steps}
}
