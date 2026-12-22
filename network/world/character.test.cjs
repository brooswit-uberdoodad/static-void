// Players and NPCs are both characters (character.ts, index.ts perform): the
// module's real reducers on in-memory tables, a tower to walk in and two camps
// at war. A player's intents come through the reducers their client calls; a
// camp NPC's go to perform(), where its AI's go. From the same start, the same
// intents must come to the same thing:
//   1. walking: hundreds of ticks against walls, trees, stairs and slopes, with
//      jumps, crouches, mantles and climbs, to the same place every tick;
//   2. swings and shots, tick by tick: every pairing of player and NPC, as
//      attacker and as target, has the same wind-up, strike, crescent or arrow,
//      damage, reaction, knockback and recovery;
//      A crouched one is a lower target, for both and to an AI's aim;
//   3. allegiance: a faction works the same on either, a player's included.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/character.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'character-'))
// block-rules.ts without the slime, a sword with its own timing and Impact,
// and nothing on the ground but two of each weapon.
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};","    if (!ground) return {x, z:origin.z, health:7};")
edit("cleave?:number}>","cleave?:number, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>")
edit("  mace: {hand:'one', equipment:'sword', impact:1},\n","")
edit("sword: {hand:'one', equipment:'sword'}","sword: {hand:'one', equipment:'sword', impact:2, swing:{windupMicros:200_000n, activeMicros:150_000n, recoveryMicros:350_000n}}")
edit("{item:'shield', x:0, z:3}","{item:'bow', x:0, z:3}")
fs.writeFileSync(path.join(out,'rules.ts'),fixture)
// The tower fixture's world with two camps in it, too far off to matter here.
const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
for (const set of Object.values(pack.tilesets)) set.legend['#'].id=604   // walls with a face to climb
const wave=[{creature:'fighter',equipment:'sword',count:1,health:20}]
pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave,first:1,every:3600,cap:1},
  {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave,first:1,every:3600,cap:1}]
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),
  catalog:path.join(world,'fixtures/tower-tiles.json')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()

const {api,client,timer,db,survey,walk,rolls}=require('./test-module.cjs')(out)
const {perform,characterOf}=api.inside
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B'))
let clock=0n
const later=micros=>{ clock+=micros; for (const p of [a,b]) p.timestamp.microsSinceUnixEpoch=clock }
const me=p=>db.player.identity.find(p.sender)
// The room's attack and shot clocks, one 50 ms tick; the camps' only for the wave.
function tick(camps=false) {
  later(walk.TICK_MICROS)
  const run=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
  if (camps) run('campClock',api.campTurn)
  run('attackClock',api.attackTurn); run('shotClock',api.shotTurn)
}
api.joinRoom(a,{roomId:'alpha',intent:'host'}); api.joinRoom(b,{roomId:'alpha',intent:'join'})
for (let i=0; i<24; i++) tick(true)
const [ember,tide]=['ember','tide'].map(camp=>[...db.campUnit.iter()].find(u=>u.camp===camp)?.key)
assert.ok(ember&&tide,'each camp sent its fighter')

// Four characters by one handle each: who they are, how they are told what to
// do, and where their body, clocks and health are read.
// Put down somewhere else, a player finds the chunks around them loaded.
const load=p=>{
  const seed=survey.seedFor('alpha',0)
  for (const c of survey.windowFor(db.explorer.identity.find(p.sender))) if (!db.chunk.key.find(c.key))
    db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',seed,c.cx,c.cz))})
}
const player=p=>{
  const key='player:'+p.sender.toHexString()
  let steps=db.motion.identity.find(p.sender).sequence
  return {key, body:()=>db.motion.identity.find(p.sender), health:()=>me(p).health,
    clocks:()=>db.explorer.identity.find(p.sender),
    cell:()=>me(p),
    walk:(mx,mz,bits)=>bits===undefined ? api.walkIntent(p,{sequence:++steps,mx,mz}) : api.stepIntent(p,{sequence:++steps,mx,mz,act:bits}),
    swing:(ax,az)=>api.windUp(p,{sequence:me(p).actionSeq+1,ax,az,strafe:0}),
    shoot:(ax,ay,az)=>api.shootIntent(p,{sequence:me(p).actionSeq+1,ax,ay,az}),
    set({health=me(p).health,...at}) {
      const cell={x:walk.cellOf(at.x),z:walk.cellOf(at.z)}
      db.player.identity.update({...me(p),...cell,health})
      db.explorer.identity.update({...db.explorer.identity.find(p.sender),...cell,readyAt:0n,downUntil:0n})
      db.motion.identity.update({...db.motion.identity.find(p.sender),y:0,vy:0,crouch:false,grip:0,...at})
      db.swing.identity.delete(p.sender); load(p)
    },
    hold(weapon) {
      const slot='kit0.mainHand', owner=p.sender.toHexString()
      for (const i of [...db.item.iter()]) if (i.owner===owner) api.dropItem(p,{itemId:i.id})
      if (!weapon) return
      const it=[...db.item.iter()].find(i=>i.def===weapon&&!i.owner); assert.ok(it,'a '+weapon+' on the ground')
      const back={...this.body()}
      this.set({x:it.x,z:it.z})
      api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:slot}); api.setDrawn(p,{drawn:true})
      this.set({x:back.x,z:back.z,y:back.y})
    }}
}
const npc=row=>{
  const key='npc:'+row
  // Its AI's way in: perform() on the server, with no connection behind it.
  const act=intent=>perform(timerNow(), characterOf(timerNow(),key), intent)
  return {key, body:()=>db.npcBody.key.find(row), health:()=>db.npc.key.find(row).health,
    clocks:()=>db.npcBody.key.find(row), cell:()=>db.npc.key.find(row),
    walk:(mx,mz,bits)=>act({act:'walk',mx,mz,bits}), swing:(ax,az)=>act({act:'swing',ax,az,press:true}),
    shoot:(ax,ay,az)=>act({act:'shoot',ax,ay,az}),
    set({health=db.npc.key.find(row).health,...at}) {
      db.npc.key.update({...db.npc.key.find(row),x:walk.cellOf(at.x),z:walk.cellOf(at.z),health})
      db.npcBody.key.update({...db.npcBody.key.find(row),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,side:'',...at})
    },
    hold(weapon) { db.npcBody.key.update({...db.npcBody.key.find(row),equipment:weapon??''}) }}
}
const timerNow=()=>timer(clock)
const A=player(a), B=player(b), E=npc(ember), T=npc(tide)
const bodyOf=c=>{ const {x,z,y,vy,crouch,grip}=c.body(); return {x,z,y,vy,crouch,grip} }

// ---- 1. Walking ----
let state=1234567
const rand=()=>{ state=(state*1103515245+12345)&0x7fffffff; return state/0x7fffffff }
const seen={blocked:0,up:0,air:0,grip:0,crouch:0,ticks:0}
// Both walk the same way from the same spot: each as if the other weren't there.
const without=(other,act)=>{
  const table=other===E?db.npc.key:db.player.identity, there=other.cell()
  table.update({...there,x:there.x+900}); act(); table.update(there)
}
function wander(start,ticks,towards) {
  A.set(start); E.set(start)
  let mx=1000, mz=0, bits=0
  for (let i=0; i<ticks; i++) {
    if (i%12===0) {
      // Mostly the way it was given, so it meets walls and stairs rather than open ground.
      const angle=towards&&rand()<0.7 ? Math.atan2(towards.z-A.body().z,towards.x-A.body().x)+rand()-0.5 : rand()*2*Math.PI
      const pace=rand()<0.8?1000:400
      mx=Math.round(Math.cos(angle)*pace); mz=Math.round(Math.sin(angle)*pace)
      bits=rand()<0.25 ? undefined : (rand()<0.3?1:0)|(rand()<0.2?2:0)|(rand()<0.5?4:0)
    }
    const was=bodyOf(A)
    tick(); without(E,()=>A.walk(mx,mz,bits)); without(A,()=>E.walk(mx,mz,bits))
    const now=bodyOf(A)
    assert.deepEqual(bodyOf(E),now,'tick '+i+' from '+JSON.stringify(start))
    assert.deepEqual([E.cell().x,E.cell().z],[A.cell().x,A.cell().z],'the same cell')
    seen.ticks++; if (now.x===was.x&&now.z===was.z) seen.blocked++
    if (now.y>1) seen.up++; if (now.vy) seen.air++; if (now.grip) seen.grip++; if (now.crouch) seen.crouch++
  }
}
B.set({x:0,z:0})
// Every place there is to stand in the tower, a storey's floor or a stair, and
// the open ground around it.
const inside=[], outside=[]
for (const chunk of db.chunk.iter()) for (const r of survey.towersOf(chunk.payload).regions)
  for (let x=r.minX-2; x<=r.maxX+2; x++) for (let z=r.minZ-2; z<=r.maxZ+2; z++) {
    if (chunk.key!=='alpha:'+Math.floor(x/survey.size)+':'+Math.floor(z/survey.size)) continue
    const floors=survey.floorsAt(chunk.payload,x,z)
    if (floors) inside.push(...floors.map(y=>({x,z,y}))); else outside.push({x,z,y:0})
  }
assert.ok(inside.length>100&&new Set(inside.map(p=>Math.round(p.y))).size>3,'a tower with storeys stands here')
const some=(list,n)=>Array.from({length:n},()=>list[Math.floor(rand()*list.length)])
const middle={x:inside.reduce((n,p)=>n+p.x,0)/inside.length,z:inside.reduce((n,p)=>n+p.z,0)/inside.length}
for (const weapon of [undefined,'sword']) {
  A.hold(weapon); E.hold(weapon)
  wander({x:0,z:0,y:0},300)
  for (const from of [...some(inside,10),...some(outside,6)]) wander(from,80,middle)
}
for (const [what,n] of Object.entries(seen)) assert.ok(n>20,'the walks covered '+what+': '+n)

// ---- 2. Swings and shots ----
// Everyone stands on open ground by the start, one cell apart for a swing and
// four for a shot. A and E are of ember, B and T of tide: a player in a camp's
// faction is as much its rival's foe as its own members are.
const join=(c,faction)=>{
  db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction})
}
const away={A:{x:-6,z:-6},B:{x:6,z:-6},E:{x:-6,z:6},T:{x:6,z:6}}, all={A,B,E,T}
// Between trials: everyone fresh, in a corner, with nothing of the last fight left.
function rest() {
  for (let i=0; i<200; i++) tick()   // past every recovery, reaction and shot
  for (const [name,c] of Object.entries(all)) { c.set({...away[name],health:20}); db.attack.key.delete(c.key); db.hitState.key.delete(c.key) }
  assert.equal(db.projectile.count()+db.crescent.count()+db.shotBy.count(),0,'every shot is cleared away')
  for (const s of [...db.strike.iter()]) db.strike.id.delete(s.id)
  rolls.length=0
}
const plain=(row,...drop)=>row&&Object.fromEntries(Object.entries(row).filter(([k])=>!drop.includes(k)))
// Everything a trial shows, tick by tick, with who it is about left out.
function trial(by,target,weapon,{gap,act,reaction,pose={}}) {
  rest()
  by.hold(weapon); by.set({x:0,z:0}); target.set({x:0,z:gap,...pose})
  rolls.push(reaction)
  const start=clock, since=t=>t>start ? Number(t-start) : 0, seen=[]
  act(by)
  for (let i=0; i<60; i++) {
    const shot=[...db.projectile.iter()][0], attack=db.attack.key.find(by.key), hurt=db.hitState.key.find(target.key)
    const crescent=[...db.crescent.iter()][0]
    if (shot) assert.equal(db.shotBy.id.find(shot.id).who,by.key,'the shot is whose it is')
    if (hurt) assert.equal(hurt.by,by.key.replace(/^player:/,''))
    const lag=target.body()
    seen.push({attack:attack&&weapon==='sword' ? {phase:attack.phase,strikeAt:since(attack.strikeAt),weapon:attack.weapon,side:attack.side,arc:attack.arc,windup:attack.windup} : undefined,
      shot:plain(shot,'id','owner','revision'), crescent:plain(crescent,'id','seq'),
      strikes:[...db.strike.iter()].map(s=>{ assert.equal(s.by,by.key.replace(/^player:/,'')); return {...plain(s,'id','by','swing','target'),on:s.target===target.key} }),
      ready:since(by.clocks().readyAt), health:target.health(),
      reaction:hurt&&{state:hurt.state,cause:hurt.cause,duration:hurt.duration,fromX:hurt.fromX,fromZ:hurt.fromZ,until:since(hurt.until)},
      held:since(target.clocks().readyAt), down:since(target.clocks().downUntil),
      at:bodyOf(target), cell:[target.cell().x,target.cell().z]})
    // It tries to walk off all the while: only a knockdown holds it.
    tick(); if (i>10) target.walk(0,1000)
  }
  return seen
}
const swing={gap:1,act:c=>c.swing(0,1_000_000)}
// From the eye to a chest four cells off, wherever the ground puts them.
const floor=z=>survey.heightAt(survey.surfaceOf(db.chunk.key.find('alpha:0:0').payload),0,z)
const down=Math.atan2(floor(4)+1-(floor(0)+1.55),4), aim=[0,Math.round(Math.sin(down)*1e6),Math.round(Math.cos(down)*1e6)]
const shoot={gap:4,act:c=>c.shoot(...aim)}
const same=(what,runs)=>{ for (const [who,run] of runs.slice(1)) run.forEach((t,i)=>assert.deepEqual(t,runs[0][1][i],what+' tick '+i+': '+who+' as '+runs[0][0])) }
join(A,'ember'); join(B,'tide')
const landed=run=>run.at(-1).health<20
for (const [weapon,how] of [['sword',swing],['bow',shoot]])
  for (const [reaction,state] of [[0.99,undefined],[0.7,'flinch'],[0.4,'stagger'],[0.1,'knockdown']]) {
    const runs=[['player hits player',A,B],['player hits NPC',A,T],['NPC hits player',E,B],['NPC hits NPC',E,T]]
      .map(([who,by,target])=>[who,trial(by,target,weapon,{...how,reaction})])
    const first=runs[0][1]
    assert.ok(landed(first),weapon+' lands')
    assert.ok(first.some(t=>t.reaction?.state===state)||!state&&!first.some(t=>t.reaction),weapon+' causes '+state)
    if (weapon==='sword') assert.ok(first.some(t=>t.attack?.phase==='release')&&first.some(t=>t.attack?.phase==='strike')&&first.some(t=>t.crescent),'it winds up, strikes and lets its crescent go')
    else assert.ok(first.some(t=>t.shot?.vz>0),'an arrow flies')
    assert.equal(first.some(t=>t.down>0),state==='knockdown')
    assert.equal(first[10].at.z-how.gap,state==='stagger'?1:0,'a stagger knocks it back a cell')
    same(weapon+' '+state,runs)
  }

// What it strikes is on record where it stood, once, only from the release on.
for (const [who,by,target] of [['player',A,B],['NPC',E,T]]) {
  const run=trial(by,target,'sword',{...swing,reaction:0.99})
  assert.ok(run.every(t=>t.attack?.phase==='strike'||!t.strikes.length),who+': nothing while it winds up')
  assert.deepEqual(run.at(-1).strikes.map(s=>[s.outcome,s.on,s.x,s.z]),[['hit',true,0,1]],who)
}
// A wall that stops the crescent is on record alike, whoever swung at it.
{ const chunk=db.chunk.key.find('alpha:0:0'), walled=JSON.parse(chunk.payload)
  walled.tiles=[...(walled.tiles??[]),{id:20,x:0,z:1,turns:0}]
  db.chunk.key.update({...chunk,payload:JSON.stringify(walled)})
  const runs=[['a player',A,B],['an NPC',E,T]].map(([who,by,target])=>[who,trial(by,target,'sword',{...swing,gap:2,reaction:0.99})])
  db.chunk.key.update({...db.chunk.key.find('alpha:0:0'),payload:chunk.payload})
  const last=runs[0][1].at(-1)
  assert.deepEqual([last.health,last.strikes.map(s=>[s.outcome,s.on,s.x,Math.round(s.z*1e6)/1e6])],[20,[['wall',false,0,0.5]]],'the wall takes it')
  same('at a wall',runs) }

// A second press, or a shot before the bow is ready again, is refused alike.
const twice=c=>{ c.shoot(...aim); c.shoot(...aim); assert.equal([...db.projectile.iter()].length,1,'one arrow at a time') }
same('two shots at once',[['a player',trial(A,B,'bow',{...shoot,act:twice,reaction:0.99})],['an NPC',trial(E,T,'bow',{...shoot,act:twice,reaction:0.99})]])

// The same shot, level at a standing head: a crouch lets it pass over, whoever
// shoots and whoever crouches. One at the chest of someone crouched still lands.
const aimAt=up=>{ const t=Math.atan2(floor(4)+up-(floor(0)+1.5),4); return c=>c.shoot(0,Math.round(Math.sin(t)*1e6),Math.round(Math.cos(t)*1e6)) }
for (const [by,target] of [[A,B],[A,T],[E,B],[E,T]]) {
  const shot=(up,crouch)=>landed(trial(by,target,'bow',{gap:4,act:aimAt(up),reaction:0.99,pose:{crouch}}))
  assert.deepEqual([shot(1.4,false),shot(1.4,true),shot(0.5,true)],[true,false,true],by.key+' at '+target.key+': standing, crouched, crouched and aimed low')
}

// ---- 3. Allegiance ----
const hits=(by,target)=>[['sword',swing],['bow',shoot]].map(([weapon,how])=>landed(trial(by,target,weapon,{...how,reaction:0.99})))
join(B,'ember')
for (const [by,target] of [[A,B],[A,E],[E,A]]) assert.deepEqual(hits(by,target),[false,false],'nobody hurts their own side: '+by.key+' '+target.key)
for (const [by,target] of [[T,A],[T,E],[A,T],[E,T]]) assert.deepEqual(hits(by,target),[true,true],'rivals do: '+by.key+' '+target.key)
join(A); join(B)
for (const camp of [E,T]) {
  assert.deepEqual(hits(camp,A),[false,false],'a camp leaves a player of no side alone')
  assert.deepEqual(hits(A,camp),[true,true],'who may still pick the fight')
}
// A grudge is held against whoever it names, player or NPC, and comes first.
const grudge=(faction,who)=>db.grudge.insert({key:'alpha/'+faction+'/'+who.key,roomId:'alpha',faction,who:who.key})
grudge('ember',A)
assert.deepEqual([hits(E,A),hits(E,B),hits(T,A)],[[true,true],[false,false],[false,false]],'only that camp, only that player')
join(A,'ember')
assert.deepEqual(hits(E,A),[true,true],'even one of its own')
db.grudge.key.delete('alpha/ember/'+A.key)

// Its AI picks its foes by the same allegiance: a player of tide is ember's
// foe and one of ember is tide's, each hunted only by the rival.
rest(); join(A,'tide'); join(B,'ember')
E.hold('sword'); T.hold('sword')
A.set({x:-4,z:4}); E.set({x:-6,z:4}); B.set({x:4,z:4}); T.set({x:6,z:4})
const hunted=()=>[ember,tide].map(key=>db.campUnit.key.find(key).foe)
tick(true); assert.deepEqual(hunted(),[A.key,B.key])
for (let i=0; i<100; i++) tick(true)
assert.ok(A.health()<20&&B.health()<20,'and each reaches theirs and hurts them')

// An AI archer lowers its aim to a foe who crouches, and hits them.
rest(); join(B); join(A,'ember'); T.hold('bow'); E.set({x:-6,z:6}); db.npc.key.update({...db.npc.key.find(ember),health:0})
const slope=[false,true].map(crouch=>{
  A.set({x:0,z:4,health:20,crouch}); T.set({x:0,z:0})
  let aimed
  for (let i=0; i<30 && A.health()===20; i++) { tick(true); for (const s of db.projectile.iter()) aimed??=s.vy/Math.hypot(s.vx,s.vz) }
  assert.ok(A.health()<20,'its arrow lands on a '+(crouch?'crouched':'standing')+' player')
  for (let i=0; i<200; i++) tick()
  return aimed
})
// Half of 1.8 cells lower at the same share of the body, four cells away.
assert.ok(Math.abs(slope[0]-slope[1]-0.9*0.55/4)<1e-3,'aimed at where the chest is: '+slope)
console.log('PASS characters: a player and a camp NPC walk '+seen.ticks+' ticks to the same place through a tower, and swing, shoot, are hit, react, are knocked back and recover alike; a faction works the same on either')
