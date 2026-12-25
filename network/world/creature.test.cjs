// The room's one creature is a character too: the module's real reducers on
// in-memory tables, a player, a camp's NPC and the creature side by side.
//   1. hits: a player's swing and shot at another player, at a camp NPC and at
//      the creature, tick by tick, with every reaction: the same damage,
//      reaction, clocks and knockback;
//   2. knockback: nobody, the creature included, lands on a taken cell;
//   3. the counter: a wound makes the creature choose to swing, and that goes
//      through the attack everyone's does: one wind-up, one strike with the same
//      seq at its end, a hit or a block on whoever wounded it and nobody else;
//      a reaction or its death drops it, and a step away makes it miss;
//   4. what clients and saves read of it is as it was.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/creature.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'creature-'))
// block-rules.ts with a timed sword and a 600 ms creature tell.
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("cleave?:number}>","cleave?:number, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>")
edit("  mace: {hand:'one', equipment:'sword', impact:1},\n","")
edit("sword: {hand:'one', equipment:'sword'}","sword: {hand:'one', equipment:'sword', swing:{windupMicros:200_000n, activeMicros:150_000n, recoveryMicros:350_000n}}")
fs.writeFileSync(path.join(out,'rules.ts'),fixture+'\nexport const counterWindupMicros = 600_000n;\nexport const counterActiveMicros = 120_000n;\n')
// The tower fixture's world with one camp, for an NPC with a body.
const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
pack.camps=[{name:'ember',structure:'ember-camp',muster:[{x:0,z:0}],wave:[{creature:'fighter',equipment:'sword',count:1,health:20}],first:1,every:3600,cap:1}]
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),
  catalog:path.join(world,'fixtures/tower-tiles.json')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()

const {api,client,timer,db,survey,rolls}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B'))
let clock=0n
const later=micros=>{ clock+=micros; for (const p of [a,b]) p.timestamp.microsSinceUnixEpoch=clock }
const run=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
const tick=()=>{ later(50_000n); run('attackClock',api.attackTurn); run('shotClock',api.shotTurn) }
const turn=()=>run('entityClock',api.entityTurn)
const me=p=>db.player.identity.find(p.sender)
api.joinRoom(a,{roomId:'alpha',intent:'host'}); api.joinRoom(b,{roomId:'alpha',intent:'join'})
for (let i=0; i<24; i++) { tick(); run('campClock',api.campTurn) }
const npc=[...db.campUnit.iter()][0].key

const CREATURE='creature:alpha', hexA=a.sender.toHexString()
const slime=()=>db.entity.roomId.find('alpha'), attack=()=>db.attack.key.find(CREATURE)
const hitOf=key=>db.hitState.key.find(key)
// Each by one handle: where it is, what it has left, and how it is put somewhere.
const player=p=>({key:'player:'+p.sender.toHexString(), row:()=>me(p),
  clocks:()=>db.explorer.identity.find(p.sender),
  set({x,z,health}) {
    db.player.identity.update({...me(p),x,z,health})
    db.explorer.identity.update({...db.explorer.identity.find(p.sender),x,z,readyAt:0n,downUntil:0n})
    db.motion.identity.update({...db.motion.identity.find(p.sender),x,z,y:0,vy:0,crouch:false,grip:0})
  }})
const B=player(b), A=player(a)
const N={key:'npc:'+npc, row:()=>db.npc.key.find(npc), clocks:()=>db.npcBody.key.find(npc),
  set({x,z,health}) {
    db.npc.key.update({...db.npc.key.find(npc),x,z,health})
    db.npcBody.key.update({...db.npcBody.key.find(npc),x,z,y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n})
  }}
const C={key:CREATURE, row:slime, clocks:()=>undefined, set:at=>db.entity.roomId.update({...slime(),...at})}
function hold(p,...defs) {
  for (const [def,slot] of defs) {
    const it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it,def+' on the ground')
    player(p).set({x:it.x,z:it.z,health:20})
    api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:slot})
  }
  api.setDrawn(p,{drawn:true})
}
hold(a,['sword','kit0.mainHand'],['bow','kit1.mainHand']); hold(b,['sword','kit0.mainHand'],['shield','kit0.offHand'])

// Everyone fresh and out of the way, with nothing of the last fight left.
const away={B:{x:-5,z:-5},N:{x:-5,z:5},C:{x:6,z:-5}}
function rest() {
  api.setGuard(b,{blocking:false,ax:0,az:0})
  for (let i=0; i<120; i++) tick()
  for (const [name,c] of Object.entries({B,N,C})) c.set({...away[name],health:20})
  A.set({x:0,z:0,health:20})
  for (const c of [A,B,N,C]) { db.attack.key.delete(c.key); db.hitState.key.delete(c.key) }
  db.reaction.roomId.delete('alpha'); rolls.length=0
  assert.equal(db.projectile.count(),0,'every shot is cleared away')
}
const swing=()=>api.windUp(a,{sequence:me(a).actionSeq+1,ax:0,az:1_000_000,strafe:0})
const floor=z=>survey.heightAt(survey.surfaceOf(db.chunk.key.find('alpha:0:0').payload),0,z)
const down=Math.atan2(floor(3)+1-(floor(0)+1.55),3)
const shoot=()=>api.shootIntent(a,{sequence:me(a).actionSeq+1,ax:0,ay:Math.round(Math.sin(down)*1e6),az:Math.round(Math.cos(down)*1e6)})

// A player's arrow only hurts a player they have a quarrel with, so B is of a
// side that holds a grudge against A.
db.allegiance.insert({key:B.key,roomId:'alpha',faction:'tide'})
db.grudge.insert({key:'alpha/tide/'+A.key,roomId:'alpha',faction:'tide',who:A.key})

// ---- 1. The same blow, whoever takes it ----
function struck(target,act,gap,roll) {
  rest(); target.set({x:0,z:gap,health:20}); rolls.push(roll)
  const start=clock, seen=[]
  act()
  for (let i=0; i<40; i++) {
    tick()
    const hit=hitOf(target.key), {x,z,health}=target.row()
    seen.push({x,z,health,hit:hit&&{state:hit.state,by:hit.by,cause:hit.cause,duration:hit.duration,seq:hit.seq,
      fromX:hit.fromX,fromZ:hit.fromZ,until:hit.until-start}})
  }
  return seen
}
for (const [what,act,gap,kit] of [['swing',swing,1,0],['shot',shoot,3,1]]) {
  api.setKit(a,{kit})
  for (const [roll,state] of [[0.99,undefined],[0.7,'flinch'],[0.4,'stagger'],[0.1,'knockdown']]) {
    const [onPlayer,onNpc,onCreature]=[B,N,C].map(c=>struck(c,act,gap,roll))
    const end=onCreature.at(-1)
    assert.ok(end.health<20,what+' wounds the creature')
    assert.equal(onCreature.find(t=>t.hit)?.hit.state,state,what+' causes '+state)
    assert.equal(end.z,gap+({stagger:1,knockdown:2}[state]??0),state+' throws it back')
    assert.deepEqual(onNpc,onPlayer,what+' '+state+': an NPC as a player')
    assert.deepEqual(onCreature,onPlayer,what+' '+state+': the creature as a player')
  }
}

// ---- 2. Knocked back only as far as there is room ----
api.setKit(a,{kit:0})
for (const [target,other] of [[C,N],[C,B],[N,C],[B,C],[B,N]]) {
  rest(); target.set({x:0,z:1,health:20}); other.set({x:0,z:2,health:20}); rolls.push(0.4,0.99)
  swing(); for (let i=0; i<10; i++) tick()
  assert.equal(hitOf(target.key)?.state,'stagger')
  assert.ok(target.row().z>=1&&target.row().z+0.6<=2,target.key+' stops at '+other.key+' behind it: '+target.row().z)
  assert.deepEqual([target.row().health,other.row().health],[18,19],'which hurts both')
}

// ---- 3. The counter ----
// A wounds it; from there each tick's phase, seq and A's health. N stands as
// near the creature as A does.
function counter({roll=0.99,during=()=>{}}={}) {
  rest(); A.set({x:0,z:1,health:20}); C.set({x:0,z:2,health:20}); N.set({x:1,z:2,health:20}); rolls.push(roll,0.99,0.99,0.99)
  const seq=(attack()?.seq??0)+1
  swing()
  for (let i=0; i<20 && slime().health===20; i++) tick()
  const start=clock, steps=[]
  for (let i=0; i<=16; i++) {
    const row=attack()
    if (row && row.phase!==steps.at(-1)?.phase) steps.push({phase:row.phase,at:Number(clock-start)/1000,seq:row.seq-seq,health:me(a).health})
    during(i); turn(); tick()
  }
  assert.equal(N.row().health,20,'nobody else is hit')
  assert.equal(db.crescent.count(),0,'and nothing flies')
  return steps
}
assert.deepEqual(counter(),[{phase:'windup',at:0,seq:0,health:20},{phase:'strike',at:600,seq:0,health:19}],'a wound, its tell, its blow')
// Whom the blow landed on, and where they stood, is a strike of its own.
const landed=()=>[...db.strike.iter()].filter(s=>!s.by).map(({swing,place,target,outcome,x,z})=>({swing,place,target,outcome,x,z}))
assert.deepEqual(landed(),[{swing:attack().seq,place:0,target:A.key,outcome:'hit',x:0,z:1}])
const told=()=>[...api.blowsInMyRoom(b)].filter(r=>r.target==='creature').sort((x,y)=>x.seq-y.seq).slice(-1).map(({key,part,outcome,swing})=>[key,part,outcome,swing])
assert.deepEqual(told(),[[CREATURE,'main','hit',attack().seq]],'and so is the blow itself')
assert.deepEqual([hitOf(A.key),db.block.identity.find(a.sender),db.reaction.roomId.find('alpha')],[undefined,undefined,undefined],'spent')
// The blow is a hit like any other: it can stagger, from where the creature stands.
let steps=counter({during:i=>{ if (i===1) { rolls.length=0; rolls.push(0.4) } }})
assert.equal(steps.at(-1).phase,'strike')
{ const {state,cause,by,fromX,fromZ}=hitOf(A.key); assert.deepEqual([state,cause,by,fromX,fromZ],['stagger','counter','',0,2]) }
assert.deepEqual([me(a).x,me(a).z],[0,0],'and knocks A back a cell')
// A reaction to the hit that would have set it off, or to a later one, drops it.
assert.deepEqual(counter({roll:0.7}),[],'reeling, it plans nothing')
steps=counter({during:i=>{ if (i===4) { db.explorer.identity.update({...A.clocks(),readyAt:0n}); db.attack.key.delete(A.key); rolls.length=0; rolls.push(0.7); swing() } }})
assert.deepEqual(steps.map(s=>[s.phase,s.seq,s.health]),[['windup',0,20],['cancel',0,20]],'a flinch interrupts it')
assert.equal(me(a).health,20)
// A step out of its reach: it still swings, at nothing.
assert.deepEqual(counter({during:i=>{ if (i===3) A.set({x:0,z:-1,health:20}) }}).map(s=>[s.phase,s.health]),[['windup',20],['strike',20]],'a miss')
assert.deepEqual(landed(),[],'which strikes nobody')
assert.deepEqual(told(),[[CREATURE,'main','miss',attack().seq]])
// Killed while it winds up: nothing of it is left to land.
steps=counter({during:i=>{ if (i===4) { C.set({x:0,z:2,health:1}); db.explorer.identity.update({...A.clocks(),readyAt:0n}); db.attack.key.delete(A.key); swing() } }})
assert.equal(slime().health,0,'it dies')
assert.ok(!steps.some(s=>s.phase==='strike')&&me(a).health===20&&!db.reaction.roomId.find('alpha')&&!db.entityClock.roomId.find('alpha'),'and its counter with it')
// B wounds it and raises a shield to it: the shield takes the blow.
rest(); C.set({x:0,z:1,health:20}); B.set({x:0,z:0,health:20}); A.set({x:-3,z:0,health:20}); rolls.push(0.99)
api.windUp(b,{sequence:me(b).actionSeq+1,ax:0,az:1_000_000,strafe:0})
for (let i=0; i<20 && slime().health===20; i++) tick()
assert.equal(attack().phase,'windup')
for (let i=0; i<16; i++) { api.setGuard(b,{blocking:true,ax:0,az:1_000_000}); tick() }
{ const {by,cause,swing,fromX,fromZ}=db.block.identity.find(b.sender); assert.deepEqual([attack().phase,me(b).health,by,cause,swing,fromX,fromZ],['strike',20,'','counter',0,0,1],'blocked') }
assert.deepEqual(landed().map(s=>[s.target,s.outcome]),[[B.key,'blocked']]); assert.deepEqual(told()[0].slice(0,3),[CREATURE,'main','blocked'])

// ---- 4. Its rows and views ----
const [seen]=api.attacksInMyRoom(b).filter(r=>r.key===CREATURE)
assert.deepEqual({...seen,seq:0,phase:''},{key:CREATURE,roomId:'alpha',target:'creature',who:'alpha',seq:0,phase:'',delay:0n,windup:600_000n,weapon:'',side:'',arc:0})
struck(C,swing,1,0.7)
const [felt]=api.hitStatesInMyRoom(b).filter(r=>r.key===CREATURE)
assert.deepEqual([felt.target,felt.who,felt.by,felt.state,felt.cause],['creature','alpha',hexA,'flinch','swing'])
{ const {target,by,outcome,x,z}=api.strikesInMyRoom(b).at(-1); assert.deepEqual([target,by,outcome,x,z],['creature',hexA,'hit',0,1],'the strike names it as before') }
assert.ok(![...db.npc.iter()].some(n=>n.name==='creature')&&api.npcsInMyRoom(b).every(n=>n.key!==CREATURE),'it is still no NPC to clients')
console.log('PASS the room\'s creature: hit, reeling and knocked back as a player and a camp NPC are, and its counter is one swing it chooses, with its tell, a hit, a block, a miss, an interruption and its death')
