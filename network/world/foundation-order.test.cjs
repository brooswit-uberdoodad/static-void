// Actual construction state and the structural-support filter, with stone run out.
const assert = require('node:assert/strict'), ts = require('typescript'), fs = require('fs');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {Fabric} = require('./masonry.ts'), {Support} = require('./support.ts');
const footing = 700, floor = 702;
const blocks = [
 {id:footing,x:0,z:0,y:0,turns:0}, {id:footing,x:1,z:0,y:0,turns:0},
 {id:floor,x:0,z:0,y:1,turns:0}, {id:floor,x:1,z:0,y:1,turns:0}
];
const spanOf = b => b.id === footing ? {lo:b.y,hi:b.y+1} : {lo:b.y-.25,hi:b.y};
const fabric = new Fabric(blocks, Uint8Array.from([5,5,3,3]), spanOf);
fabric.set(0,5);
const pieces = blocks.map((b,i)=>({...b,...spanOf(b),strength:b.id===footing?4:6,bears:true,there:!!fabric.state[i]}));
const support = new Support((x,z)=>pieces.filter(p=>p.x===x&&p.z===z),()=>0);
const stock={stone:0,wood:4};
const affordable=i=>blocks[i].id===footing ? stock.stone>0 : stock.wood>0;
const able=i=>fabric.state[i]||support.stands(pieces[i]);
const old=fabric.todo(24,i=>!able(i)).filter(affordable);
assert.deepEqual(old,[2,3], 'old order incorrectly offers both floor cells despite missing footing');
assert.equal(support.cost(pieces[3]),1,'the unsupported floor is a valid cantilever');
const pending=()=>fabric.todo(24,i=>fabric.needsLayer()(i)||!able(i));
const wanted=()=>pending().filter(affordable);
assert.deepEqual(pending(),[1], 'the missing stone remains visible to the worker resource-demand calculation');
assert.deepEqual(wanted(),[],'new order waits while stone is depleted');
stock.stone=1;
assert.deepEqual(wanted(),[1],'stone recovery makes only the missing footing actionable');
fabric.set(1,5);support.place(pieces[1]);stock.stone=0;
assert.deepEqual(wanted(),[2,3],'wood floor is actionable when every footing stands');
console.log('PASS foundation order: old offered',old,'while stone missing; fixed waits then resumes');

// A cellar has a lowest floor slab, basement walls made of the same stone
// as its foundation, and a fused surface cap at base-1. The old ID/plot
// gate misidentified its basement walls as footing and refused the slab.
// The ordinary saved vertical layer order needs no classification.
const cellarBlocks=[
 {id:footing,x:0,z:0,y:-2,turns:0},
 {id:700,x:0,z:0,y:-3,turns:0},
 {id:floor,x:0,z:0,y:-4,turns:0},
 {id:800,x:0,z:0,y:-1,turns:0},
 {id:701,x:0,z:0,y:0,turns:0}
];
const cellar=new Fabric(cellarBlocks,Uint8Array.from([5,5,3,5,3]),b=>b.id===floor?{lo:b.y-.25,hi:b.y}:{lo:b.y,hi:b.y+1});
for(const i of [2,1,0,3,4]){
 const gate=cellar.needsLayer();
 assert.deepEqual(cellar.todo(24,gate,'build'),[i]);
 cellar.set(i,cellar.full[i]);
}
assert.equal(cellar.tally().missing,0);
console.log('PASS cellar bottom slab, stone basement walls, fused cap, and above-ground layers without a footing-ID deadlock');
