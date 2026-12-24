// Real reducer helpers, actual persisted rows and the regular worker repair path.
'use strict'
const assert=require('node:assert/strict')
const homes=require('./fixtures/homes.cjs')
const on=homes({change(p){for(const b of Object.values(p.towns.blocks)) b.strength=6;p.towns.overburden=8}})
const {SECTION,packBlocks}=require(on.out+'/check/masonry.js'), {resisted}=require(on.out+'/check/support.js')
for(const overburden of [0,-1,65,1.5,'8']) assert.throws(()=>on.check({...on.towns,overburden}),/overburden/)
let w=on.open('alpha'); w.run(3)
const work=w.works('ember','farm')[0].key, site=w.db.townSite.key.find(work), base=w.sites.find(t=>t.name==='ember').site.base, x=(site.minX+site.maxX)>>1,z=(site.minZ+site.maxZ)>>1
const blocks=Array.from({length:4},(_,i)=>({id:700,x,z,y:base+i,turns:0})), hp=on.towns.blocks[700].hits
w.lose(()=>{
  const {db}=w;db.townPlan.key.update({...db.townPlan.key.find(work),blocks:packBlocks(blocks),full:String(hp).repeat(blocks.length)})
  for(const r of [...db.townBlocks.iter()])if(r.work===work)db.townBlocks.key.delete(r.key)
  db.townBlocks.insert({key:work+'/0',roomId:'alpha',work,section:0,state:String(hp).repeat(blocks.length)})
  db.townSite.key.update({...site,sections:1})
  const row=db.townWork.key.find(work);db.townWork.key.update({...row,total:blocks.length,missing:0,hurt:0,finished:true,stamp:row.stamp+1n})
})
const by={key:'npc:enemy',faction:'tide',sparing:true}, player={key:'player:c0ffeeA',faction:'',sparing:false}
const ctx=()=>{w.clock+=50_000n;return w.timer(w.clock)}
const hpAt=i=>parseInt(w.db.townBlocks.key.find(work+'/0').state[i],36)
const scuff=i=>w.db.townScuff.key.find(work+'/'+i)?.units??0
const smash=(i,blows=1,from=by)=>w.api.inside.people.smash(ctx(),from,{work,block:i},blows)
const {harm,carry}=resisted(1,hp,6,8)
assert.equal(harm,0); assert.equal(smash(0).broke,false);assert.equal(hpAt(0),hp);assert.equal(scuff(0),carry)
// A save before the fractional blow becomes a whole hit and a new caller.
w=on.open('alpha',{from:w}); assert.equal(scuff(0),carry)
assert.equal(smash(0,1,player).broke,false);assert.equal(hpAt(0),hp-1);assert.ok(scuff(0)>0)
assert.equal(smash(3).broke,false);assert.equal(hpAt(3),hp-1);assert.equal(scuff(3),0,'the exposed block takes a full hit')
// A worker's real repair removes the whole wound, including its fractional part.
const f=w.people('ember','worker')[0]??w.people('ember')[0], block=blocks[0], body=w.db.npcBody.key.find(f.key)
w.db.npcBody.key.update({...body,x:block.x+1.5,z:block.z,y:base-.6,vy:0,grip:0,readyAt:0n,downUntil:0n})
const c=ctx(), actor=w.api.inside.characterOf(c,'npc:'+f.key), scene=w.api.inside.sceneOf(c,'alpha',true)
assert(w.api.inside.people.work(c,actor,{on:'block',work,block:0},scene),'real worker repaired')
assert.equal(hpAt(0),hp);assert.equal(scuff(0),0)
// The actual melee ray and siege splash path use the same resistance: the
// first one-blow hit leaves a fraction; the next does a whole point.
{
  const c=ctx(), over=w.api.inside.sceneOf(c,'alpha',true), at={x,y:base+.5,z}
  assert.equal(w.api.inside.people.struck(c,'alpha',player,{x:x-1,z},{x:1,z:0},[at.y],1.5,over),'ember')
  assert.equal(hpAt(0),hp); assert.equal(scuff(0),carry)
  const second=ctx(), after=resisted(1,hp,6,8,carry)
  assert.deepEqual([...w.api.inside.people.breach(second,by,at,{blows:1,burst:.1},over)],['ember'])
  assert.equal(hpAt(0),hp-after.harm); assert.equal(scuff(0),after.carry)
}
// Enemy-only rule still applies, and removing the top reduces the next blow's resistance.
assert.equal(smash(0,1,{key:'npc:ally',faction:'ember',sparing:true}),undefined)
assert.equal(smash(3,hp).broke,true);assert.equal(hpAt(3),0);assert.equal(scuff(3),0)
const prior=hpAt(0), expected=resisted(1,prior,4,8,scuff(0))
smash(0);assert.equal(hpAt(0),prior-expected.harm);assert.equal(scuff(0),expected.carry)
// A strong force breaks the base and spends the actual needed force; all of
// the pillar then collapses through the ordinary support reducer.
const before=hpAt(0), fraction=scuff(0), blow=resisted(80,before,4,8,fraction)
const done=smash(0,80)
assert.equal(done.broke,true);assert.equal(done.took,blow.took);assert.equal(hpAt(0),0);assert.equal(scuff(0),0)
assert.equal(w.db.townScuff.count(),0,'gone blocks leave no residual state')
console.log('PASS town overburden: integer HP, fractional saves, player/NPC attacks, siege splash, repair reset, topology and force/collapse')
