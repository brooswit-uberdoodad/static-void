// Run after tools/world/town.sh OUT --structure BeachedWreck.json.
'use strict'
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const bind=require('./town.cjs')
const out=resolve(process.argv[2])
const file='BeachedWreck.json'
const text=readFileSync('Assets/Editor/'+file,'utf8')
const source=readFileSync('network/world/survey.ts','utf8')
const inject=t=>bind(source,t,undefined,file)
assert.equal(inject(text),readFileSync(out+'/src/survey.ts','utf8'))
assert.throws(()=>bind(source,text),/single town root/)
const invalid=JSON.parse(text)
const child=invalid[0].children[0].rule
child.id=404
assert.throws(()=>inject(JSON.stringify(invalid)),/BeachedWreck\.json\[0\]\.children\[0\]\.rule: Unknown rule 404/)
child.id=30
assert.throws(()=>inject(JSON.stringify(invalid)),/Cycle to ancestor rule 30/)

const frame=require(out+'/Frame.json')
assert.deepEqual(frame.chunks.flatMap(c=>c.tiles),[
  {id:30,x:21,z:-15,turns:1}, {id:21,x:20,z:-12,turns:2}
])
// Request the child's chunk before its parent. Neither should export a subtree.
const {materialize}=require(out+'/check/survey.js')
const cells=[-1,0].flatMap(cx=>JSON.parse(materialize('alpha',cx,7)).tiles.map(t=>[cx,t]))
assert.deepEqual(cells.filter(([,p])=>p.x===-1&&p.z===236 || p.x===0&&p.z===233),[
  [-1,{id:21,x:-1,z:236,turns:2}], [0,{id:30,x:0,z:233,turns:1}]
])
console.log('PASS wreck profile, strict town, unknown child and cycle rejected; flat child (-1,236) and parent (0,233) each owned once')
