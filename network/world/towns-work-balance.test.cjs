// The real reducer must distribute general workers between a natural hall's
// work and a true outpost, not mistake all high-numbered natural lots for
// outposts. A posted worker remains local. Each placement is paid normally.
'use strict'
const assert=require('node:assert/strict'),homes=require('./fixtures/homes.cjs')({gather:true,coast:true,outposts:true,grows:true,grades:true,fences:true,natural:true,hall:2,change:p=>{
 const t=p.towns;t.start={...t.start,gold:9000,wood:9000,stone:9000,food:1000,workers:4};t.workers=Math.max(t.workers,4);t.folk.hands=4;t.raid.first=36000;
}}),{open,towns,out}=homes;
const c=homes.load('country'),{packBlocks,SECTION,unpackBlocks}=homes.load('masonry'),{blockOf}=homes.load('towns'),{standAt}=homes.load('nav');
const w=open('alpha'),{db}=w,room=w.room,name=w.sites[0].name,owner=room+'/'+name;
w.until('first day of the natural town',60,()=>!!w.town(name)?.born);
assert(w.natural);
const all=w.sites.map(raw=>{
 const rows=[...db.lot.iter()].filter(r=>r.town===room+'/'+raw.name);
 const here=c.settle(room,w.seed,raw,rows);
 return c.withOutposts(here,rows,i=>{const p=db.townPlan.key.find(room+'/'+raw.name+'/'+i);return p&&c.underPlan(unpackBlocks(p.blocks))},(x,z)=>c.groundAt(room,w.seed,x,z));
}),here=all[0],post=c.outpostsOf(here);
assert.equal(post.length,0);
const core=w.works(name,'farm')[0],coreRow=db.lot.key.find(core.key);
assert(core.index>=c.OUT&&coreRow.post===c.HALL&&!c.centreOf(here,core.index),'natural hall-root work is high-numbered but is not an outpost');
const found=require('./fixtures/roots.cjs')(homes).posted(w.seed,here,all,[{what:'wood',spots:here.trees,need:2}]);
assert(found,'an actual outpost site');
const {row,raised}=found,index=c.hallAt(row.n),key=owner+'/'+index,workers=w.people(name,'worker');
assert(workers.length>=4);
const root={key,roomId:room,town:owner,...row},cubes=raised.cubes,full=cubes.map(q=>blockOf(towns,w.town(name).index,q.id).hits.toString(36)).join('');
const span=axis=>[Math.min(...cubes.map(q=>q[axis])),Math.max(...cubes.map(q=>q[axis]))],[minX,maxX]=span('x'),[minZ,maxZ]=span('z');
w.lose(()=>{
 // Setup only: use the real planned outpost and the town's genuine hall-root farm.
 // Freeze purchases/training so only the work assignment and action are tested.
 for(const t of [...db.town.iter()])db.town.key.update({...t,nextAt:w.clock+600_000_000n});
 for(const f of [...db.folk.iter()])db.folk.key.update({...f,nextAt:w.clock+600_000_000n});
 db.outpost.insert(root);
 db.townSite.insert({key,roomId:room,town:owner,name:'outpost',index,minX,minZ,maxX,maxZ,sections:Math.ceil(cubes.length/SECTION)});
 db.townPlan.insert({key,roomId:room,blocks:packBlocks(cubes),full,spots:JSON.stringify(raised.spots)});
 db.townWork.insert({key,roomId:room,town:owner,index,name:'outpost',total:cubes.length,missing:cubes.length,hurt:0,stamp:w.clock,finished:false});
 w.raze(core);const a=db.townWork.key.find(core.key);db.townWork.key.update({...a,finished:false,stamp:a.stamp+1n});
 // The worker's post is an existing assignment, not decided by the scheduler.
 db.posted.insert({key:workers[3].key,roomId:room,town:owner,work:key});
 for(const f of workers.slice(0,4)){db.route.key.delete(f.key);db.folk.key.update({...db.folk.key.find(f.key),job:'',at:'',tries:0,leg:0,shun:'',nextAt:w.clock});}
});
// Keep both works alive for this short run, and start each character on real
// walkable ground near the site. No placement is performed by the test.
const scene=w.api.inside.sceneOf(w.host,room,true),positions=[];
function place(f,door,i){
 const options=[];for(let x=door.doorX-5;x<=door.doorX+5;x++)for(let z=door.doorZ-5;z<=door.doorZ+5;z++){
  const y=standAt(scene,x,z,0);if(y===undefined||scene.solid(x,z)||positions.some(p=>Math.hypot(x-p.x,z-p.z)<2))continue;options.push({x,z,y});
 }
 const at=options.sort((p,q)=>Math.hypot(p.x-door.doorX,p.z-door.doorZ)-Math.hypot(q.x-door.doorX,q.z-door.doorZ))[0];assert(at,'stand by the real site');positions.push(at);
 db.npcBody.key.update({...db.npcBody.key.find(f.key),...at,vy:0,grip:0,readyAt:0n,downUntil:0n});db.npc.key.update({...db.npc.key.find(f.key),x:at.x,z:at.z});
}
w.lose(()=>{place(workers[0],coreRow,0);place(workers[1],coreRow,1);place(workers[2],root,2);place(workers[3],root,3)});
const before=[db.townWork.key.find(core.key).missing,db.townWork.key.find(key).missing],seen=new Map();let split=false;
const claim=f=>{const r=db.folk.key.find(f.key);return (r.job==='block'||r.job==='gate'&&r.at.startsWith('block '))&&r.at.match(/(?:block )?(alpha\/[^#]+)#/)?.[1];};
const paid=()=>{w.books();for(const f of workers.slice(0,4)){const target=claim(f);if(target)seen.set(f.key,target);if(f.key===workers[3].key&&target)assert.equal(target,key,'posted worker stays at its own outpost')}
 const now=workers.slice(0,3).map(claim);split ||= now.filter(t=>t===core.key).length===2&&now.filter(t=>t===key).length===1;
 const a=db.townWork.key.find(core.key),b=db.townWork.key.find(key);
 return split&&a.missing<before[0]&&b.missing<before[1]&&workers.slice(0,3).some(f=>seen.get(f.key)===core.key)&&workers.slice(0,3).some(f=>seen.get(f.key)===key)&&seen.get(workers[3].key)===key;
};
w.until('general workers paid for blocks at both roots, with the posted worker local',160,paid);
assert(w.ledger.blocks>=2&&w.ledger.ticks>0,'every real placement and resource is on the books');
assert.equal(db.posted.key.find(workers[3].key).work,key,'posted assignment is preserved');
console.log('PASS hall-root and outpost both raised paid blocks with the three general workers split 2/1, posted worker remained local');
