// Compact lots use the same real road/terrain/blueprint solver as primary lots.
// A reservation forced into a smaller space survives a new module load; an
// older unmarked reservation with the same bounds still selects its legacy skin.
'use strict'
const assert=require('node:assert/strict'), homes=require('./fixtures/homes.cjs')
const stage=homes({gather:true,coast:true,outposts:true,grows:true,grades:true,fences:true,natural:true,stations:true,change:p=>{
  const t=p.towns, base=t.structures.farm
  t.structures['market-large']={...base,width:4,depth:4};t.structures['market-small']={...base};t.structures['market-old']={...base};
  t.buildings.market={structure:'market-large'};t.compactStructures={'market-large':'market-small'};t.legacyStructures={'market-large':'market-old'};
}}), {towns,out,NATURAL}=stage
stage.check(towns)
const load=n=>require(out+'/check/'+n+'.js'), c=load('country'), sv=load('survey'), streets=load('streets'), seed=NATURAL[0], raw=sv.townsOf(seed), first=raw[0], hall=c.hallFor('alpha',seed,first), raisedHall=c.raiseLot('alpha',seed,first,hall), h=(x,z)=>c.groundAt('alpha',seed,x,z)
assert(hall&&raisedHall);const bare=c.settle('alpha',seed,first,[hall]), under=new Map([[c.hallAt(hall.n),c.underPlan(raisedHall.cubes)]]), here=c.withOutposts(bare,[hall],n=>under.get(n),h), all=raw.map(t=>t===first?here:c.settle('alpha',seed,t,[])), root=c.rootAt('alpha',seed,here)
// Locate a compact-fitting route (skip primary only in this setup pass), then
// explicitly reserve a one-cell obstruction where a full-size square must be.
const example=c.chooseLot('alpha',seed,here,all,root,'market',[],0);assert(example);const small=example.at(-1);assert.equal(c.structureAt(small),'market-small')
const dx=small.doorX>small.maxX?-1:small.doorX<small.minX?1:0,dz=small.doorZ>small.maxZ?-1:small.doorZ<small.minZ?1:0,x=small.x+dx*9,z=small.z+dz*9;
const blocker={name:'reserved',n:9999,post:root.n,x,z,minX:x,minZ:z,maxX:x,maxZ:z,base:small.base,doorX:x+dx,doorZ:z+dz,way:c.packWay([{x:x+dx,z:z+dz}])}
const centers=new Set([small.x+','+small.z,...example.slice(0,-1).filter(r=>r.name==='road').map(r=>r.x+','+r.z)])
const constrained={...root,near:(x,z)=>centers.has(x+','+z)}
assert.equal(c.chooseLot('alpha',seed,here,all,constrained,'market',[blocker],900000,0),undefined,'bounded full-size choice cannot fit the physical reservation');
const chosen=c.chooseLot('alpha',seed,here,all,constrained,'market',[blocker]);assert(chosen,'real smaller lot still fits beside blocker');const lot=chosen.at(-1);assert.equal(c.structureAt(lot),'market-small');assert.equal(lot.name,'market');assert.deepEqual(c.unpackWay(lot.way),[{x:lot.doorX,z:lot.doorZ}]);
const planned=c.withOutposts(bare,[hall,...chosen],n=>under.get(n),h), built=c.raiseLot('alpha',seed,planned,lot);assert(built?.cubes.length&&built.stations.length)
const saved=JSON.parse(JSON.stringify({hall,chosen,raisedHall,built}));for(const k of Object.keys(require.cache))if(k.startsWith(out+'/check/'))delete require.cache[k];const c2=load('country'),sv2=load('survey'),raw2=sv2.townsOf(seed)[0],bare2=c2.settle('alpha',seed,raw2,[saved.hall]),h2=(x,z)=>c2.groundAt('alpha',seed,x,z),fresh=c2.withOutposts(bare2,[saved.hall,...saved.chosen],n=>n===c2.hallAt(saved.hall.n)?c2.underPlan(saved.raisedHall.cubes):undefined,h2),row=saved.chosen.at(-1)
assert.equal(c2.structureAt(row),'market-small');assert.deepEqual(c2.raiseLot('alpha',seed,fresh,row),saved.built);assert.equal(c2.structureAt({...row,way:c2.packWay(c2.unpackWay(row.way))}),'market-old');assert.equal(c2.structureAt({...row,maxX:row.maxX+1}),undefined);assert.equal(c2.structureAt({...row,way:c2.packWay(c2.unpackWay(row.way))+',unapproved'}),undefined)
console.log('PASS real compact placement, full-size obstructed, original building identity, same saved blocks/stations, legacy alias and corrupt marker handling')
