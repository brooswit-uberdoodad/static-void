// Produce the same receiver input as the default offline survey, not a save.
'use strict'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {join} = require('node:path')
const testModule = require('./test-module.cjs')

function snapshot(out,roomId,profile='--town') {
  assert(profile==='--town'||profile==='--structure','Unknown snapshot profile')
  const {api,client,db,survey} = testModule(out)
  const a=client('author')
  api.joinRoomV1(a,{roomId,intent:'host'})
  const [{x,z,processed}] = api.myPositionV1(a)
  assert.deepEqual([x,z,processed],[0,0,0])
  const chunks=api.myChunks(a).map(row=>JSON.parse(row.payload))
  const occupied=new Set()
  assert.equal(chunks.length,9)
  for (const c of chunks) {
    assert.deepEqual(Object.keys(c),['format','catalog','roomId','cx','cz','heights','tiles'])
    assert.equal(c.format,2)
    assert.equal(c.roomId,roomId)
    for (const tile of c.tiles) {
      assert.deepEqual(Object.keys(tile),['id','x','z','turns'])
      assert.equal(Math.floor(tile.x/survey.size),c.cx)
      assert.equal(Math.floor(tile.z/survey.size),c.cz)
      assert(!occupied.has(tile.x+':'+tile.z))
      occupied.add(tile.x+':'+tile.z)
    }
  }
  api.leave(a)
  assert.equal(db.chunk.count(),0)
  const tiles=chunks.flatMap(c=>c.tiles)
  if (profile==='--town') assert(tiles.some(p=>p.id===40)&&tiles.some(p=>[101,102,103].includes(p.id)),
    'No dungeon and house in the spawn window. Check child offsets, rarity and terrain filters.')
  assert(!survey.blocked(JSON.stringify(chunks.find(c=>!c.cx&&!c.cz)),x,z),'Occupied spawn')
  return {roomId,x,z,chunks}
}

if (require.main===module) {
  const out=process.argv[2]
  const frame=snapshot(out,'alpha',process.argv[3])
  const tiles=frame.chunks.flatMap(c=>c.tiles)
  if (process.argv[3]==='--structure') console.log('Structure preview: flat tiles',tiles.length)
  else console.log('Town preview: floor cells',tiles.filter(p=>p.id===40).length,
    'house positions',tiles.filter(p=>[101,102,103].includes(p.id)))
  fs.writeFileSync(join(out,'Frame.json'),JSON.stringify(frame),{flag:'wx'})
}
module.exports = snapshot
