// Actual town reducers: opponents on opposite sides of standing masonry are
// not acquired; visible opponents in sight are acquired; faction hostility
// and pre-existing range still apply. No town tables or state schema changes.
'use strict'
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path'), ts=require('typescript')
const out=fs.mkdtempSync(path.join(os.tmpdir(),'town-los-'))
require('./fixtures/towns.cjs')(out,pack=>{
  const t=pack.towns;t.order=['hall','farm','barracks','farm'];t.start={gold:5000,wood:5000,built:6,workers:2};t.workers=2
  t.raid={size:2,first:36000,for:600};t.towns.forEach(n=>n.units=n.units.slice(0,2))
})
ts.createProgram(['survey','walk','items','arrow','impact','sweep','rules','nav','masonry','towns'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'}).emit()
const {api,client,timer,db,survey}=require('./test-module.cjs')(out)
const a=client({name:'A',isEqual(o){return o===this},toHexString(){return 'c0ffeeA'}})
let clock=1_000_000n
a.timestamp.microsSinceUnixEpoch=clock;api.joinRoom(a,{roomId:'alpha',intent:'host'})
const turn=()=>{clock+=100_000n;a.timestamp.microsSinceUnixEpoch=clock;api.campTurn(timer(clock),{clock:db.campClock.roomId.find('alpha')})}
const folk=(n)=>[...db.folk.iter()].find(f=>f.unit===n&&db.npc.key.find(f.key)?.health)
let e,t
for(let i=0;i<300;i++){turn();e=folk('ember-worker');t=folk('tide-worker');if(e&&t)break}
assert(e&&t,'initial workers spawned')
// Fixture setup: use an existing NPC identity/body/faction, giving it the
// soldier class and its sword without waiting for unrelated training.
for(const [f,n] of [[e,'ember'],[t,'tide']]){
  db.folk.key.update({...db.folk.key.find(f.key),unit:n+'-fighter'})
  db.npc.key.update({...db.npc.key.find(f.key),creature:n+'-fighter',health:40})
  db.npcBody.key.update({...db.npcBody.key.find(f.key),equipment:'sword'})
}
for(const f of [...db.folk.iter()]) if(f.key!==e.key&&f.key!==t.key)db.npc.key.update({...db.npc.key.find(f.key),health:0})
for(const r of db.town.iter())db.town.key.update({...r,gold:0,wood:0,warGold:0,warWood:0,nextAt:clock+90_000_000_000n})
const body=f=>db.npcBody.key.find(f.key), state=f=>db.folk.key.find(f.key)
const actor=f=>api.inside.characterOf(timer(clock),'npc:'+f.key)
const scene=()=>api.inside.sceneOf(timer(clock),'alpha',true)
const set=(f,p,stop=false)=>{ db.npc.key.update({...db.npc.key.find(f.key),x:p.x,z:p.z,health:40})
  db.npcBody.key.update({...body(f),...p,vy:0,grip:0,readyAt:0n,downUntil:0n})
  db.folk.key.update({...state(f),job:'',at:'',foe:'',leg:0,raid:false,shun:'',tries:0,nextAt:stop?clock+90_000_000_000n:clock})
  if(db.route.key.find(f.key))db.route.key.delete(f.key)
}
const world=scene().world, sc=scene(), here=survey.townsOf(survey.seedFor('alpha',0)).find(t=>t.name==='ember').site
const point=(x,z)=>({x,z,y:sc.columns(x,z)?world.floor(x,z):0})
const free=p=>!world.solid(p.x,world.floor(p.x,p.z)+.8,p.z)&&!world.solid(p.x,world.floor(p.x,p.z)+1.5,p.z)
let pair
for(let x=here.x+1;x<here.x+here.size-1&&!pair;x++)for(let z=here.z+1;z<here.z+here.size-1&&!pair;z++){
  if(!world.solid(x,world.floor(x,z)+1.5,z))continue
  for(const [dx,dz] of [[1,0],[0,1]]) {
    const left=point(x-dx,z-dz),right=point(x+dx,z+dz)
    if(!free(left)||!free(right))continue
    set(e,left);set(t,right,true)
    if(!api.inside.canSee(scene().world,actor(e),api.inside.targetOf(scene().world,actor(t)))){pair=[left,right];break}
  }
}
assert(pair,'real constructed wall separating two open cells')
for(let i=0;i<8;i++){set(e,pair[0]);set(t,pair[1],true);turn();assert.equal(state(e).foe,'','no town fighter acquires unseen hostile through wall')}
let open
for(let r=2;r<9&&!open;r++)for(let i=-r;i<=r&&!open;i++)for(let j=-r;j<=r&&!open;j++){
  if(Math.max(Math.abs(i),Math.abs(j))!==r)continue
  const p=point(pair[0].x+i,pair[0].z+j);if(!free(p))continue
  set(e,pair[0]);set(t,p,true)
  if(api.inside.canSee(scene().world,actor(e),api.inside.targetOf(scene().world,actor(t))))open=p
}
assert(open,'visible opposing unit within sight')
let acquired=false
for(let i=0;i<20&&!acquired;i++){set(e,pair[0]);set(t,open,true);turn();acquired=state(e).foe==='npc:'+t.key}
assert(acquired,'town fighter acquires same faction enemy on open line')
console.log('PASS town solver actual constructed wall: blocked faction enemy not acquired, visible enemy acquired',JSON.stringify(pair),JSON.stringify(open))
fs.rmSync(out,{recursive:true,force:true})
