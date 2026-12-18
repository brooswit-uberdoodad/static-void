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

const world=path.join(__dirname)
const out=fs.mkdtempSync(path.join(os.tmpdir(),'overlap-'))
fs.mkdirSync(out+'/src')
for (const f of fs.readdirSync(world)) if (f.endsWith('.ts')) fs.copyFileSync(path.join(world,f),path.join(out,'src',f))
const tiles=fs.readFileSync(path.join(world,'../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/Tiles.json'))
// These rules place no dungeon, so no generated dungeon blueprints are needed.
fs.writeFileSync(out+'/src/layouts.ts','export const layouts: string[][] = [];\n')
fs.writeFileSync(out+'/src/catalog.ts','export const hash="test";\nexport const catalog='+JSON.stringify(JSON.parse(tiles))+';\n')
// Rendered roots whose child sits on the root's own cell, with no siblings.
const rules=[
  {id:20,radius:2,children:[{rule:{id:21,radius:1},x:0,z:0}]},
  {id:30,radius:3,children:[{rule:{id:11,radius:2},x:0,z:0,turns:1}]}
]
const survey=fs.readFileSync(out+'/src/survey.ts','utf8')
const bound=survey.replace(/const rules: Rule\[\] = \[[\s\S]*?\n\];/,()=>'const rules: Rule[] = '+JSON.stringify(rules)+';')
assert.notEqual(bound,survey,'rules literal not found')
fs.writeFileSync(out+'/src/survey.ts',bound)
const program=ts.createProgram([out+'/src/survey.ts'],{strict:true,skipLibCheck:true,
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
const {materialize}=require(out+'/check/survey.js')

let anchors=0
for (const room of ['alpha','beta']) for (let cx=-3; cx<=3; cx++) for (let cz=-3; cz<=3; cz++) {
  const chunk=JSON.parse(materialize(room,cx,cz))
  const cells=new Map()
  for (const t of chunk.tiles) {
    const key=t.x+','+t.z
    assert.ok(!cells.has(key),`${room} chunk ${cx},${cz}: two tiles at ${key}`)
    cells.set(key,t.id)
  }
  // Every root here has a child on its cell, so the parent's tile must win.
  for (const id of cells.values()) {
    assert.ok(id===20 || id===30,`${room} chunk ${cx},${cz}: child tile ${id} replaced its parent`)
    anchors++
  }
}
assert.ok(anchors>20,'too few placements to exercise the overlap: '+anchors)
console.log('PASS '+anchors+' overlapping parent and child cells streamed once, parent first')
