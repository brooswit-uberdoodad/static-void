// Feed actual V1 reducer/view results and the same synthetic tiles to SeamRetry.cs.
'use strict'
const assert = require('node:assert/strict')
const out = process.argv[2]
const {api, client, db, survey} = require('./test-module.cjs')(out)
const {catalog, hash} = require(out + '/check/catalog.js')
assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(catalog)).digest('hex'),hash)
const p = client('seam')
const roomId = 'alpha'
function preload(x) {
  for (const {key,cx,cz} of survey.windowFor({roomId,x,z:0})) {
    if (db.chunk.key.find(key)) continue
    // Rotating the long axis puts (0,1) inside a solid owned by chunk -1.
    const tiles = cx === -1 && cz === 0 ? [{id:901,x:-1,z:1,turns:1}] : []
    const payload = JSON.stringify({format:catalog.format,catalog:hash,roomId,cx,cz,tiles})
    db.chunk.insert({key,roomId,payload})
  }
}
preload(0)
api.joinRoomV1(p,{roomId,intent:'host'})
const [{joinId}] = api.myPositionV1(p)
function probe(dx, dz, sequence, expectedX) {
  const chunks = api.myChunks(p).map(row=>JSON.parse(row.payload))
  assert.equal(chunks.length,9)
  preload(expectedX)
  p.timestamp.microsSinceUnixEpoch += 100000n
  api.moveIntentV1(p,{dx,dy:dz,sequence,joinId})
  const [{processed,x,z}] = api.myPositionV1(p)
  assert.deepEqual([processed,x,z],[sequence,expectedX,0])
  return {chunks,dx,dz,processed,x,z}
}
const steps = [probe(-1,0,1,-1), probe(1,0,2,0)]
// Independent server refusal probe; the client must NOT issue this input.
const solid = probe(0,1,3,0)
console.log(JSON.stringify({catalog,steps,solid}))
