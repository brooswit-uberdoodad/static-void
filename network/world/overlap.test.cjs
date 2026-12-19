// A rendered child on its rendered parent's cell must not stream two tiles for
// one cell, which Unity rejects (clearing the world). Compiles survey.ts with an
// overlapping rule set; needs no server build. From the repo root:
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/overlap.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const {stage}=require('./stage.cjs')
const out=fs.mkdtempSync(path.join(os.tmpdir(),'overlap-'))
// Rendered roots whose child sits on the root's own cell, with no siblings.
const pack={format:1,seeds:[351,783],terrain:{amplitude:6,scale:24},spawn:{clear:0},tilesets:{},structures:[
  {id:20,name:'tree',root:true,radius:2,object:20,children:[{structure:'shrub',x:0,z:0}]},
  {id:21,name:'shrub',radius:1,object:21},
  {id:30,name:'wreck',root:true,radius:3,object:30,children:[{structure:'house',x:0,z:0,turns:1}]},
  {id:11,name:'house',radius:2,objects:[101,102,103]}
]}
fs.writeFileSync(out+'/World.json',JSON.stringify(pack))
stage(out,{world:out+'/World.json'})
const program=ts.createProgram([out+'/src/survey.ts'],{strict:true,skipLibCheck:true,
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
const {materialize,seeds}=require(out+'/check/survey.js')

let anchors=0
for (const seed of seeds) for (let cx=-3; cx<=3; cx++) for (let cz=-3; cz<=3; cz++) {
  const chunk=JSON.parse(materialize('alpha',seed,cx,cz))
  const cells=new Map()
  for (const t of chunk.tiles) {
    const key=t.x+','+t.z
    assert.ok(!cells.has(key),`${seed} chunk ${cx},${cz}: two tiles at ${key}`)
    cells.set(key,t.id)
  }
  // Every root here has a child on its cell, so the parent's tile must win.
  for (const id of cells.values()) {
    assert.ok(id===20 || id===30,`${seed} chunk ${cx},${cz}: child tile ${id} replaced its parent`)
    anchors++
  }
}
assert.ok(anchors>20,'too few placements to exercise the overlap: '+anchors)
console.log('PASS '+anchors+' overlapping parent and child cells streamed once, parent first')
