// Real worker reducers: two distant claims fill the repair crew cap; a nearby
// worker takes one only after finding a route. A closer but inaccessible
// worker cannot take it. Owners, places and resource debits remain exclusive.
'use strict'
const assert=require('node:assert/strict'), homes=require('./fixtures/homes.cjs')
const stage=homes({gather:true,change:p=>{
 const t=p.towns;t.start={...t.start,gold:9000,wood:9000,stone:9000,food:1000,built:99,workers:4};t.workers=Math.max(t.workers,4);t.folk.hands=4;t.raid.first=36000;
}}), {out,towns}=stage, {packBlocks,SECTION}=stage.load('masonry'), {findPath,standAt}=stage.load('nav')
const w=stage.open('alpha'), {db}=w, name=w.sites[0].name, owner=w.room+'/'+name;
w.until('four workers',30,()=>w.people(name,'worker').length>=4)
const hands=w.people(name,'worker'), [old,other,near]=hands, hall=w.works(name,'hall')[0], farm=w.works(name,'farm')[0]
const site=db.townSite.key.find(hall.key), mid={x:(site.minX+site.maxX)>>1,z:(site.minZ+site.maxZ)>>1}, base=w.sites[0].site.base
const now=f=>db.folk.key.find(f.key), row=k=>db.townWork.key.find(k.key), state=k=>db.townBlocks.key.find(k.key+'/0').state;
const cube=(x,y,z,id=700)=>({id,x,y,z,turns:0}), scene=()=>w.api.inside.sceneOf(w.host,w.room,true)
const work=(k,blocks,states)=>{
  const full=blocks.map(b=>towns.blocks[b.id].hits.toString(36)).join('');
  db.townPlan.key.update({...db.townPlan.key.find(k.key),blocks:packBlocks(blocks),full,spots:'[]'});
  for(const r of [...db.townBlocks.iter()])if(r.work===k.key)db.townBlocks.key.delete(r.key);
  for(let i=0;i*SECTION<states.length;i++)db.townBlocks.insert({key:k.key+'/'+i,roomId:w.room,work:k.key,section:i,state:states.slice(i*SECTION,(i+1)*SECTION)});
  db.townSite.key.update({...db.townSite.key.find(k.key),sections:Math.ceil(blocks.length/SECTION)});
  const prior=row(k);db.townWork.key.update({...prior,total:blocks.length,missing:[...states].filter(c=>c==='0').length,hurt:[...states].filter((c,i)=>c!=='0'&&c!==full[i]).length,finished:true,stamp:prior.stamp+1n});
  return full;
};
const freeze=()=>{for(const t of [...db.town.iter()])db.town.key.update({...t,nextAt:w.clock+900_000_000n});for(const f of [...db.folk.iter()]){db.route.key.delete(f.key);db.folk.key.update({...f,job:'',at:'',leg:0,tries:0,shun:'',foe:'',climbing:false,nextAt:w.clock+900_000_000n})}}
const place=(f,at)=>{assert(standAt(scene(),at.x,at.z,at.y)===at.y,'actual walkable position');db.npcBody.key.update({...db.npcBody.key.find(f.key),...at,vy:0,grip:0,readyAt:0n,downUntil:0n,crouch:false});db.npc.key.update({...db.npc.key.find(f.key),x:at.x,z:at.z})}
const path=(a,b)=>findPath(scene(),a,[b],{hands:true,budget:20000,close:0})
const key=(k,i)=>k.key+'#'+i, placeOf=p=>[p.x,p.z,p.y].join(',')
function assign(f,start,end,i){
 place(f,start);const route=path(start,end);assert(route?.length>=4,'real remaining route '+JSON.stringify([start,end,route]));
 db.route.insert({key:f.key,roomId:w.room,legs:JSON.stringify(route.flatMap(n=>[n.x,n.z,n.y,n.move]))});
 db.folk.key.update({...now(f),job:'block',at:key(hall,i)+'@'+placeOf(end),leg:0,legAt:w.clock,nextAt:w.clock+900_000_000n})
 return route.length
}
const claims=()=>hands.map(f=>now(f)).filter(f=>f.job==='block'&&f.at.startsWith(hall.key+'#'));
const unique=()=>{const c=claims(),s=c.map(r=>r.at.split('@')[0]),p=c.map(r=>r.at.split('@')[1]);assert.equal(new Set(s).size,s.length,'one owner per target');assert.equal(new Set(p).size,p.length,'one reserved worker at each position');assert(c.length<=2,'repair cap')};
let a={x:mid.x-3,z:mid.z,y:base},b={x:mid.x+3,z:mid.z,y:base},ea={x:a.x,z:a.z-1,y:base},eb={x:b.x,z:b.z-1,y:base};
const options=(at,least,max)=>{const out=[];for(let x=mid.x-max;x<=mid.x+max;x++)for(let z=mid.z-max;z<=mid.z+max;z++){
 const d=Math.hypot(x-at.x,z-at.z),n={x,z,y:at.y};if(d>=least&&d<=max&&standAt(scene(),x,z,at.y)===at.y&&!scene().solid(x,z))out.push(n)
}return out.sort((p,q)=>Math.hypot(p.x-at.x,p.z-at.z)-Math.hypot(q.x-at.x,q.z-at.z))};
const pick=(at,least,max,exclude=[])=>options(at,least,max).find(n=>exclude.every(p=>Math.hypot(n.x-p.x,n.z-p.z)>1.5)&&path(n,at)?.length>=least-1)
let full;
w.lose(()=>{freeze();full=work(hall,[a,b].map(p=>cube(p.x,p.y,p.z)),'11')});
const pa=pick(ea,8,12),pb=pick(eb,8,12,[pa]);assert(pa&&pb);
const nearAt={x:a.x,z:a.z+1,y:base};
let distance;
w.lose(()=>{distance=assign(old,pa,ea,0);assign(other,pb,eb,1);place(near,nearAt);db.folk.key.update({...now(old),gold:2,wood:3});db.burden.insert({key:old.key,roomId:w.room,resource:'stone',amount:2});db.folk.key.update({...now(near),nextAt:w.clock})});
const began=w.clock, carried={...db.burden.key.find(old.key)};
assert.equal(claims().length,2);const older=now(old), second=now(other);w.books();
w.until('closer third worker replaces one claimant at cap',15,()=>now(near).at.startsWith(key(hall,0)+'@'),()=>{w.books();unique()});
assert.equal(now(old).job,'','old claim cleared immediately');assert.deepEqual([now(old).gold,now(old).wood,db.burden.key.find(old.key)],[2,3,carried],'carried materials remain with displaced worker');assert(!db.route.key.find(old.key),'old route deleted immediately');assert.equal(now(other).at,second.at);
const accepted=now(near).at, before=w.ledger.blocks;
w.until('nearer worker repairs the selected patch',10,()=>state(hall)[0]===full[0],()=>{w.books();unique()});
assert.equal(w.ledger.blocks,before+1,'exactly one paid repair');
const elapsed=Number(w.clock-began)/1e6, minimum=distance/stage.load('walk').SPEED;
assert(elapsed<minimum,'new worker repairs before the distant path could be walked: '+[elapsed,minimum]);assert.equal(state(hall)[1],'1');
assert(now(near).at===accepted||!now(near).at.startsWith(key(hall,0)+'@'),'no repeated competing claim');
w.until('displaced worker chooses useful work',30,()=>!!now(old).job&&!!db.route.key.find(old.key),()=>{w.books();unique()});
assert.notEqual(now(old).at.split('@')[0],key(hall,0),'displaced worker does not retake completed patch');
const moved={...db.npcBody.key.find(old.key)};
w.until('displaced worker makes progress on another job',12,()=>{const at=db.npcBody.key.find(old.key);return Math.hypot(at.x-moved.x,at.z-moved.z)>.5},()=>{w.books();unique()});
console.log('PASS closer worker takes capped repair in '+elapsed+'s versus distant lower bound '+minimum+'s, one debit, carries unchanged, displaced worker moves toward '+now(old).job)

// On a building that is still going up, a nearer worker takes the block that nobody has spoken for, though the claimed one
// is right beside it; with no such block left it takes over the claimed one, as in a repair.
for(const open of [true,false]){
 const cubes=[a,b].map(p=>cube(p.x,p.y,p.z)), whole=towns.blocks[700].hits.toString(36);
 w.lose(()=>{freeze();work(hall,cubes,'0'+(open?'0':whole));db.townWork.key.update({...row(hall),finished:false})
  assign(old,pa,ea,0);place(near,nearAt);db.folk.key.update({...now(near),nextAt:w.clock})});
 const held=now(old).at;w.books();
 if(open)w.until('the nearer worker takes the free block',15,()=>now(near).at.startsWith(key(hall,1)+'@'),()=>{w.books();unique();assert.equal(now(old).at,held,'whoever had spoken for one keeps it')})
 else w.until('with none free it takes over the claimed one',15,()=>now(near).at.startsWith(key(hall,0)+'@')&&now(old).at!==held,()=>{w.books();unique()});
}
console.log('PASS on a building going up, a free block comes before one somebody is on their way to')

// Two actual route owners on a high floor. The third worker is closer in
// plan view, but the platform has no stairs or ladders, hence no route.
const up=base+8, highA={x:mid.x-3,z:mid.z,y:up},highB={x:mid.x+3,z:mid.z,y:up},highEA={...highA,z:highA.z-1},highEB={...highB,z:highB.z-1};
const platform=[];for(let x=mid.x-9;x<=mid.x+9;x++)for(let z=mid.z-2;z<=mid.z+2;z++)platform.push(cube(x,up-1,z));
const roof=[cube(highA.x,up,highA.z),cube(highB.x,up,highB.z),...platform];
const states='11'+platform.map(q=>towns.blocks[q.id].hits.toString(36)).join('');
w.lose(()=>{freeze();work(hall,roof,states)})
const fromA={x:mid.x-8,z:mid.z-1,y:up},fromB={x:mid.x+8,z:mid.z-1,y:up},below={x:highA.x,z:highA.z+1,y:base}
assert(!path(below,highEA),'no path from below to the real upper work position')
w.lose(()=>{assign(old,fromA,highEA,0);assign(other,fromB,highEB,1);place(near,below);db.folk.key.update({...now(near),nextAt:w.clock})})
const farClaim=now(old).at,otherClaim=now(other).at, oldRoute=db.route.key.find(old.key).legs;
w.books();w.run(10,()=>{w.books();unique()});
assert.equal(now(old).at,farClaim,'unreachable nearer worker cannot take claim');assert.equal(now(other).at,otherClaim);assert.equal(db.route.key.find(old.key).legs,oldRoute,'old active path remains');assert.equal(state(hall).slice(0,2),'11')
console.log('PASS no closer-but-unreachable takeover, both original owners and path preserved')

// An equally distant worker may not cause churn; an owner in its action
// cooldown cannot be transferred either, even when the newcomer stands by it.
w.lose(()=>{freeze();work(hall,[a,b].map(p=>cube(p.x,p.y,p.z)),'11')});
const {Fabric,workReach}=stage.load('masonry'),{BODY,RADIUS}=stage.load('walk'),{spanOf}=stage.load('survey');
const fab=new Fabric([cube(a.x,a.y,a.z),cube(b.x,b.y,b.z)],Uint8Array.from([...full].map(c=>parseInt(c,36))),spanOf);
const best=from=>findPath(scene(),from,[a],{hands:true,budget:20000,done:n=>fab.within(0,n.x,n.z,n.y+BODY*.9,workReach-.5)&&!fab.meets(0,n.x,n.z,n.y,RADIUS+.2,BODY)&&!fab.meets(1,n.x,n.z,n.y,RADIUS,BODY)});
const length=(from,path)=>path?.reduce((sum,n,i)=>{const p=path[i-1]??from;return sum+Math.hypot(n.x-p.x,n.z-p.z,n.y-p.y)},0);
let tieOld,tiePath,tieAt;
for(const p of options(ea,9,12)){
 const route=best(p);
 if(!route||route.length<4)continue;
 const cost=length(p,route);const near=options(ea,9,12).find(n=>Math.hypot(n.x-p.x,n.z-p.z)>1.5&&Math.hypot(n.x-pb.x,n.z-pb.z)>1.5&&Math.abs(length(n,best(n))-cost)<.75&&Math.hypot(n.x-eb.x,n.z-eb.z)>=Math.hypot(pb.x-eb.x,pb.z-eb.z));
 if(near){tieOld=p;tiePath=route;tieAt=near;break}
}
assert(tieAt,'two actual equivalent routes to valid work positions');
w.lose(()=>{assign(old,tieOld,tiePath.at(-1),0);assign(other,pb,eb,1);place(near,tieAt);db.folk.key.update({...now(near),nextAt:w.clock})});
const tieClaim=now(old).at;
w.books();w.run(1.1,()=>{w.books();unique()});
assert.equal(now(old).at,tieClaim,'tie retains current owner')
w.lose(()=>{freeze();assign(old,pa,ea,0);assign(other,pb,eb,1);place(near,nearAt);db.npcBody.key.update({...db.npcBody.key.find(old.key),readyAt:w.clock+15_000_000n});db.folk.key.update({...now(near),nextAt:w.clock})});
w.books();w.run(3,()=>{w.books();unique()});
assert.equal(now(old).at,key(hall,0)+'@'+placeOf(ea),'active stroke or cooldown keeps original owner');
console.log('PASS stable ties and active owner are not displaced')

// A horizontal impassable wall is different from a height mismatch:
// the third worker is inside the old reach radius but cannot interact through
// a closed, six-cell-high wall. The original workers are inside and have
// actual paths; neither claim is stolen from a place outside it.
const insideA={x:mid.x+3,z:mid.z,y:base},insideB={x:mid.x-3,z:mid.z,y:base};
const boundary=[];for(let x=mid.x-7;x<=mid.x+7;x++)for(let z=mid.z-3;z<=mid.z+3;z++)if(Math.abs(x-mid.x)===7||Math.abs(z-mid.z)===3)for(let y=base;y<base+6;y++)boundary.push(cube(x,y,z));
w.lose(()=>{freeze();work(hall,[cube(insideA.x,base,insideA.z),cube(insideB.x,base,insideB.z),...boundary],'11'+boundary.map(q=>towns.blocks[q.id].hits.toString(36)).join(''))});
const inA={x:insideA.x,z:insideA.z+1,y:base},inB={x:insideB.x,z:insideB.z-1,y:base},outside={x:insideA.x,z:insideA.z+4,y:base};
const oldIn={x:mid.x-6,z:mid.z+1,y:base},otherIn={x:mid.x+6,z:mid.z-1,y:base};
assert(!path(outside,inA),'outside cannot reach the inside work cell');
w.lose(()=>{assign(old,oldIn,inA,0);assign(other,otherIn,inB,1);place(near,outside);db.folk.key.update({...now(near),nextAt:w.clock})});
w.books();w.run(4,()=>{w.books();unique()});
assert.equal(now(old).at,key(hall,0)+'@'+placeOf(inA));assert.equal(now(other).at,key(hall,1)+'@'+placeOf(inB));assert.equal(state(hall).slice(0,2),'11')
console.log('PASS nearer worker outside an impassable horizontal wall cannot steal a reachable inside claim')

// A tree claim is also safe to hand off: no paid recipe or carried load is
// associated with it. Route owners still have to be on the same posting domain.
w.lose(()=>{freeze();work(hall,[a,b].map(p=>cube(p.x,p.y,p.z)),full);
  const t=w.town(name);db.town.key.update({...t,gold:9000,wood:0,warGold:0,warWood:0});
  for(const resource of ['stone','ore','metal','gems','food','fiber','cloth']){
    const key=owner+'/stock/'+resource,row=db.townStock.key.find(key),amount=9000;
    if(row)db.townStock.key.update({...row,amount,war:0});else db.townStock.insert({key,roomId:w.room,town:owner,resource,amount,war:0});
  }
  for(const f of [old,near]){db.folk.key.update({...now(f),gold:0,wood:0});db.burden.key.delete(f.key)}
});
const here=w.sites[0];let tree,treeEnd,treeOld,treeNear,treeRoute;
for(const q of here.trees.slice(0,12)){
 if(!scene().tree(q.x,q.z))continue;
 const around=[{x:q.x+1,z:q.z},{x:q.x-1,z:q.z},{x:q.x,z:q.z+1},{x:q.x,z:q.z-1}].map(p=>({...p,y:standAt(scene(),p.x,p.z,0)})).filter(n=>n.y!==undefined)
 for(const end of around){
  const near=around.find(n=>Math.hypot(n.x-end.x,n.z-end.z)>1);
  if(!near)continue;
  for(const dx of [-8,8])for(const dz of [-8,8]){
   const x=end.x+dx,z=end.z+dz,y=standAt(scene(),x,z,0);if(y===undefined)continue;
   const from={x,z,y},r=path(from,end);if(r?.length>=6){tree=q;treeEnd=end;treeOld=from;treeNear=near;treeRoute=r;break}
  }
  if(tree)break;
 }if(tree)break
}
assert(tree,'reachable genuine tree and nearer worker');
const timber=tree.x+','+tree.z;
w.lose(()=>{place(old,treeOld);place(near,treeNear);db.route.insert({key:old.key,roomId:w.room,legs:JSON.stringify(treeRoute.flatMap(n=>[n.x,n.z,n.y,n.move]))});db.folk.key.update({...now(old),job:'tree',at:timber+'@'+placeOf(treeEnd),leg:0,legAt:w.clock});db.folk.key.update({...now(near),nextAt:w.clock})});
w.books();w.until('near worker takes reachable tree claim',20,()=>now(near).job==='tree'&&now(near).at.startsWith(timber+'@'),w.books);
assert.equal(now(old).job,'');assert(!db.route.key.find(old.key));
w.until('new lumber worker gathers real wood',10,()=>now(near).wood>0,w.books);
console.log('PASS closer worker transfers a tree claim and gathers real wood')
