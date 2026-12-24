// What is connected above a block, independently of the game tables.
'use strict'
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const lib = {}
new Function('exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, 'support.ts'),'utf8'),
  {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(lib)
const {Support,riseOf,resisted,WOUND_SCALE,maxStrength} = lib
const build = list => {
  const cells = new Map(), all = list.map(([x,y,z,props]) => ({x,z,lo:y,hi:y+1,strength:maxStrength,bears:true,there:true,...props}))
  for(const p of all) { const k=p.x+','+p.z; cells.set(k,[...cells.get(k)??[],p]) }
  return {all,support:new Support((x,z)=>cells.get(x+','+z)??[],()=>0)}
}
const row=(n,f)=>Array.from({length:n},(_,i)=>f(i))
{
  const cube=(x,y,z)=>({x,z,lo:y,hi:y+1}), a=cube(0,5,0)
  for(const dx of [-1,0,1]) for (const dz of [-1,0,1]) for(const dy of [-1,0,1]) if(dx||dz||dy)
    assert.equal(riseOf(a,cube(dx,5+dy,dz)),dy>0?(dx||dz?1:2):0)
  assert.equal(riseOf(a,cube(0,7,0)),undefined)
}
{
  const {all,support}=build(row(6,y=>[0,y,0])); assert.deepEqual(all.map(p=>support.above(p)),[10,8,6,4,2,0]);
  const s=build(row(6,y=>[y,y,0])); assert.deepEqual(s.all.map(p=>s.support.above(p)),[5,4,3,2,1,0])
}
{
  // Descend and cross below the initial height to the taller, connected tower.
  // The path may descend, but never earns that height a second time.
  const {all,support}=build([...row(3,y=>[0,y,0]),[1,0,0],...row(5,y=>[2,y,0])]);
  assert.equal(support.above(all[2]),4); assert.equal(support.above(all.at(-1)),0)
  // Cache invalidates when a real piece vanishes or is rebuilt.
  const high=all.at(-1); support.fall([high]); assert.equal(support.above(all[2]),2); support.place(high); assert.equal(support.above(all[2]),4)
}
{
  const {all,support}=build([[0,0,0],[0,1,0],[0,2,0,{there:false}],[0,2,1,{bears:false}],[4,4,0]])
  assert.equal(support.above(all[0]),2); assert.equal(support.above(all[1]),0); assert.equal(support.above(all[4]),0)
  assert.equal(support.above(all[3]),0,'nonbearing furniture cannot harden anybody')
  // Side contact from the pillar top costs support: a genuinely loose arm
  // contributes no overburden even if higher pieces touch it.
  const no=build([[0,0,0],[0,1,0],[0,2,0],[1,2,0],[2,2,0,{strength:0}],[3,3,0]])
  assert.equal(no.support.stands(no.all[4]),false); assert.equal(no.support.above(no.all[0]),4)
}
{
  // East/west beams connect only at their actual arms. Its loading can be
  // carried over a free side step before climbing the next vertical block.
  const {all,support}=build([[0,0,0],[1,1,0,{ways:3}],[2,1,0,{ways:3}],[2,2,0],[1,1,1]])
  assert.equal(support.above(all[0]),3); assert.equal(riseOf(all[1],all[4]),undefined); assert.equal(support.above(all[4]),2)
  const slabs=build([[0,0,0],[0,.75,0,{hi:1}],[0,1,0]])
  assert.deepEqual(slabs.all.map(p=>slabs.support.above(p)),[4,2,0])
}
// Small independent reference: keep a best score by piece and high-water
// height; explore every possible contact, even downward, until no score rises.
function brute(all, support, start) {
  const eligible=p=>p.there&&p.bears&&support.stands(p)
  if(!eligible(start))return 0
  let best=0, todo=[{p:start,high:start.lo,score:0}], seen=new Map([[`${all.indexOf(start)}:${start.lo}`,0]])
  for(let i=0;i<todo.length;i++) {
    const {p,high,score}=todo[i]; best=Math.max(best,score)
    for(const q of all) {
      const w=riseOf(p,q); if(w===undefined||!eligible(q))continue
      const newHigh=Math.max(high,q.lo), n=score+(q.lo>high+1e-6?w:0), key=`${all.indexOf(q)}:${newHigh}`
      if((seen.get(key)??-1)>=n)continue
      seen.set(key,n);todo.push({p:q,high:newHigh,score:n})
    }
  }
  return best
}
let seed=19; const dice=()=>{seed=Math.imul(seed,1664525)+1013904223|0;return (seed>>>0)/2**32}
for(let turn=0;turn<150;turn++) {
  const cs=[]; for(let x=0;x<4;x++)for(let z=0;z<3;z++)for(let y=0;y<5;y++) if(dice()<.38)cs.push([x,y,z,{bears:dice()>.1,there:dice()>.05,strength:dice()<.1?1:16}])
  const {all,support}=build(cs)
  for(const p of all) assert.equal(support.above(p),brute(all,support,p),`merge-tree result for seed ${turn}, ${p.x},${p.lo},${p.z}`)
}
{
  const large=build(row(24,x=>row(24,z=>row(8,y=>[x,y,z]))).flat(2)), then=Date.now(), one=large.support.above(large.all[0]), looked=large.support.looked
  assert.equal(one,14); for(const p of large.all) assert.equal(large.support.above(p),14-p.lo*2)
  assert.equal(large.support.looked,looked,'one connected-component pass caches every block, not one search per damage target')
  console.log(`PASS connected component: ${large.all.length} scored pieces, ${looked} geometric probes once in ${Date.now()-then} ms`)
}
{
  let carry=0,harm=0; for(let i=0;i<5;i++) { const hit=resisted(1,20-harm,2,8,carry); carry=hit.carry; harm+=hit.harm }
  assert.equal(harm,4); assert.equal(resisted(1,20,0,8).harm,1)
  assert.equal(resisted(5,1,6,8).took,2,'a resistant block consumes force as it breaks'); assert.equal(resisted(5,1,6,8).carry,0)
  let prev=Infinity;for(let score=0;score<80;score++) {const hit=resisted(10,99,score,8);const total=hit.harm*WOUND_SCALE+hit.carry;assert.ok(total<=prev);prev=total}
}
console.log('PASS overburden: straight/diagonal/side/down costs, no cycle inflation, topology invalidation, 150 independent exhaustive-label comparisons, fixed-point damage')
