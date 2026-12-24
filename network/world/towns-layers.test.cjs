// Real room + reducer checks for unsorted saved blueprints, strict initial
// layers, top-down repairs (even when previously claiming a low repair),
// and the actual raider strike choosing the highest reachable block.
'use strict'
const assert = require('node:assert/strict')
const homes=require('./fixtures/homes.cjs')
const game=homes({change:p=>{p.towns.start={gold:9000,wood:9000,built:2,workers:3};p.towns.raid.first=3600}})
const {SECTION,packBlocks,Fabric,highestWall,highestLob}=require(game.out+'/check/masonry.js')
// Logical paint stays a paid work record, even if it lies at an unrelated
// terrain height or shares (x,z) with an actual ramp or its footing. Only
// the physical blocks obey strict initial construction layers and siege aim.
{
 const cubes=[{id:890,x:0,z:0,y:-2,turns:0},{id:701,x:1,z:0,y:0,turns:0},
   {id:890,x:1,z:0,y:1,turns:0},{id:703,x:1,z:0,y:1,turns:0},{id:891,x:2,z:0,y:4,turns:0}];
 const realSpan=require(game.out+'/check/survey.js').spanOf, isPaint=id=>id===890||id===891;
 const f=new Fabric(cubes,Uint8Array.from([1,3,1,3,1]),b=>isPaint(b.id)?({lo:b.y-.25,hi:b.y}):realSpan(b),id=>isPaint(id)?1:0);
 const gated=()=>f.needsLayer(), placement=()=>f.todo(10,gated(),'build');
 assert.deepEqual(cubes.map((_,i)=>gated()(i)),[false,false,false,true,false]);
 assert(placement().includes(0)&&placement().includes(2)&&placement().includes(4),'all paint remains available for paid worker actions');
 f.set(1,3);assert.equal(gated()(3),false,'missing lower paint does not block a real ramp over its footing');
 f.set(3,3);f.set(2,1);f.set(4,1);
 assert.deepEqual(f.targets(()=>true,()=>0),[3,1],'physical siege targeting never chooses a paint record');
 assert.deepEqual(f.spansAt(1,0).map(s=>s.lo),[0,1],'paint on a physical ramp column adds no extra collider');
 assert(f.spansAt(1,0)[1].ramp,'the remaining collider is the real catalog ramp');
 assert.deepEqual(f.spansAt(2,0),[],'paid paint on native terrain has no collision');
}

const w=game.open('alpha'),{db,api}=w
w.run(2)
const freeze=()=>{for(const t of ['folk','town'])for(const r of [...db[t].iter()])db[t].key.update({...r,nextAt:w.clock+9_000_000_000n})}
freeze()
const work=w.works('ember','hall')[0], enemy=w.works('tide','hall')[0], worker=w.people('ember','worker')[0]
assert(work&&enemy&&worker)
const on=(work)=>db.townWork.key.find(work.key)
function replan(work,coords,hits,finished){
 const site=db.townSite.key.find(work.key), town=w.sites.find(t=>work.town.endsWith('/'+t.name))
 const base=town.site.base,x=(site.minX+site.maxX)>>1,z=(site.minZ+site.maxZ)>>1,full=coords.map(()=>game.towns.blocks[701].hits)
 const blocks=coords.map(([dx,y,dz])=>({id:701,x:x+dx,y:base+y,z:z+dz,turns:0}))
 w.lose(()=>{
 db.townPlan.key.update({...db.townPlan.key.find(work.key),blocks:packBlocks(blocks),full:full.map(n=>n.toString(36)).join('')})
 for(const r of [...db.townBlocks.iter()])if(r.work===work.key)db.townBlocks.key.delete(r.key)
 db.townBlocks.insert({key:work.key+'/0',roomId:'alpha',work:work.key,section:0,state:hits.map(n=>n.toString(36)).join('')})
 db.townSite.key.update({...site,sections:1})
 const row=on(work);db.townWork.key.update({...row,total:hits.length,missing:hits.filter(n=>!n).length,hurt:hits.filter((n,i)=>n&&n!==full[i]).length,finished,stamp:row.stamp+1n})
 })
 return {x,z,base,blocks,full}
}
const state=work=>[...db.townBlocks.key.find(work.key+'/0').state].map(c=>parseInt(c,36))
function body(at,dy=0){
 const p=db.npcBody.key.find(worker.key)
 db.npcBody.key.update({...p,x:at.x+2,z:at.z,y:at.base+dy,vy:0,crouch:false,grip:0,downUntil:0n,readyAt:0n})
}
function stroke(i,at){
 body(at);w.clock+=100_000n;const ctx=w.timer(w.clock)
 api.inside.perform(ctx,api.inside.characterOf(ctx,'npc:'+worker.key),{act:'work',task:{on:'block',work:work.key,block:i}})
}
const coords=[[0,1,0],[0,0,0],[1,1,0],[1,0,0]]
let at=replan(work,coords,[0,0,0,0],false)
const wood=w.town('ember').wood
stroke(0,at);assert.deepEqual(state(work),[0,0,0,0],'cannot skip lower layer even though high block comes first in old save');assert.equal(w.town('ember').wood,wood)
stroke(1,at);assert.deepEqual(state(work),[0,3,0,0])
stroke(0,at);assert.deepEqual(state(work),[0,3,0,0],'whole lower layer must stand before a higher block')
stroke(3,at);assert.deepEqual(state(work),[0,3,0,3])
stroke(0,at);stroke(2,at)
assert.deepEqual(state(work),[3,3,3,3]);assert(on(work).finished)
console.log('PASS real initial construction: old unsorted blueprint, strict complete lower layer then upper; only four paid placements')

// Existing finished work: low damage and high damage, lower block already
// claimed by this worker. The next real worker turn must repair high first.
at=replan(work,coords,[1,1,3,3],true);body(at)
function wake(i){
 const f=db.folk.key.find(worker.key)
 db.route.key.delete(worker.key)
 db.folk.key.update({...f,job:'block',at:work.key+'#'+i+'@'+(at.x+2)+','+at.z+','+at.base,leg:0,nextAt:w.clock,legAt:w.clock,tries:0,shun:''})
}
wake(1)
w.until('first repair',5,()=>state(work)[0]===3||state(work)[1]===3)
assert.deepEqual(state(work),[3,1,3,3],'actual worker chooses highest reachable repair over claimed lower one')
console.log('PASS worker repairs the higher reachable damaged block before its old low claim')

// A high damaged block out of physical work reach doesn't prevent a low repair.
at=replan(work,[[0,50,0],[0,0,0],[1,0,0]],[1,1,3],true)
body(at);wake(1)
w.until('reachable low fallback',5,()=>state(work)[1]===3)
assert.deepEqual(state(work),[1,3,3],'unreachable upper repair is left while reachable low one is repaired')
console.log('PASS unreachable-high repair falls back to reachable low block')

// The first 48 same-layer blocks can all be outside a worker's reach; an
// already claimed local block later in the list must still be selectable.
// There is a higher layer nearby too: broad selection must not skip ahead.
const distant=Array.from({length:48},(_,i)=>[-14+i%6,0,-4+Math.floor(i/6)]);
at=replan(work,[...distant,[0,0,0],[0,1,0]],Array(50).fill(0),false);
body(at);wake(48);
w.until('reachable same layer after first 48 save indices',5,()=>state(work)[48]===3);
assert.equal(state(work)[49],0,'broad job selection never skips the next layer');
console.log('PASS worker uses reachable same-layer block beyond first 48; upper layer remains absent')

// When the only currently eligible block is spoken for, another empty-handed
// worker should wait off the active plot instead of walking away for surplus.
// A genuine wood shortage must still send that worker for material.
at=replan(work,[[0,0,0],[0,1,0]],[0,0],false);
const mate=w.people('ember','worker').find(f=>f.key!==worker.key);assert(mate);
const fmate=db.folk.key.find(mate.key);
db.folk.key.update({...fmate,job:'block',at:work.key+'#0@'+(at.x-2)+','+at.z+','+at.base,nextAt:w.clock+9_000_000_000n});
body(at);wake(1);
const alternate=w.works('ember').find(o=>o.key!==work.key&&!o.finished);assert(alternate);
w.until('reachable alternative work before standby',5,()=>db.folk.key.find(worker.key).at.startsWith(alternate.key+'#'));
for(const other of w.works('ember').filter(o=>o.key!==work.key&&!o.finished))w.raise(other);
body(at);wake(1);
w.until('nearby standby for next construction cell',5,()=>db.folk.key.find(worker.key).job==='rest');
assert.deepEqual(state(work),[0,0]);
const stores=w.town('ember');db.town.key.update({...stores,wood:0});
// Frozen fixture workers may retain old tree claims, which would mean the
// shortage is already being fetched. Clear only their unrelated old claims.
for(const f of w.people('ember','worker'))if(f.key!==worker.key&&f.key!==mate.key)db.folk.key.update({...f,job:'',at:'',wood:0});
body(at);wake(1);
w.until('real wood shortage still gathers',10,()=>db.folk.key.find(worker.key).job==='tree');
assert.deepEqual(state(work),[0,0]);
db.town.key.update({...w.town('ember'),wood:stores.wood});
db.folk.key.update(fmate);
console.log('PASS active-work standby stays nearby on covered demand; actual shortage still gathers');
;


// A real raider's resolved swing probes the highest reachable physical wall.
const target=replan(enemy,[[0,0,0],[0,1,0]],[3,3],true), side={key:'npc:'+worker.key,faction:'ember',sparing:true}
const doHit=heights=>{
 w.clock+=100_000n;const ctx=w.timer(w.clock), scene=api.inside.sceneOf(ctx,'alpha',true)
 api.inside.people.struck(ctx,'alpha',side,{x:target.x-1,z:target.z},{x:1,z:0},heights,2,scene)
}
doHit([target.base+.4,target.base+1.5])
assert.deepEqual(state(enemy),[3,2],'highest reachable enemy block hit, independent of input probe order')
doHit([target.base+.4,target.base+8])
assert.deepEqual(state(enemy),[2,2],'unreachable high ray falls back to the physically reachable lower block')
console.log('PASS real raider strike hits high block first, then reachable low fallback')

// Test the actual impact (not an aimed-at block) for siege, including a high
// target obstructed by a lower hit and lower targets when high ones cannot land.
const cubes=[{id:701,x:0,z:0,y:0,turns:0},{id:701,x:1,z:0,y:4,turns:0},{id:701,x:2,z:0,y:4,turns:0},{id:701,x:0,z:1,y:2,turns:0}]
const fabric=new Fabric(cubes,Uint8Array.from([3,3,3,3]),b=>({lo:b.y,hi:b.y+1}))
fabric.state.set(fabric.full)
const candidates=fabric.targets(()=>true,i=>Math.hypot(cubes[i].x,cubes[i].z))
assert.deepEqual(candidates,[1,2,3,0])
assert.equal(highestLob(fabric,candidates,i=>i===1?{shot:'low obstruction',height:0}:i===2?{shot:'high wall',height:4}:undefined),'high wall')
assert.equal(highestLob(fabric,candidates,i=>i===3?{shot:'reachable middle',height:2}:undefined),'reachable middle')
console.log('PASS siege chooses highest actual reachable impact and falls back if needed')
