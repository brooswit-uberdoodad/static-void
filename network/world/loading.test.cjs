// Something that has to be loaded before it shoots (arrow.ts Shot loads), using
// the module's real reducers, clocks and views with in-memory tables and
// fixtures/block-rules.ts with a crossbow, and a sling that only winds up:
//   1. one press loads the crossbow, for everybody to see, and shoots nothing; it
//      stays loaded, and the next press lets it go at once where it is aimed then;
//   2. whoever loads walks at its part of their speed and can't sprint, a player
//      and an NPC alike, and nobody else does; what a client is told (my_loading)
//      lands it in the same place;
//   3. a hit, another weapon, another kit, holstering, dropping it,
//      going down, leaving and a new world each stop it, and none of them shoots;
//   4. each one is loaded by itself: another of the same kind, from the other kit,
//      the pack, the ground, a loadout or what they ride, is not, and moving
//      anything else about leaves it as it was;
//   5. a bow still shoots at once, and a sling leaves by itself where it was aimed;
//   6. numbers a game may not have are refused.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/loading.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives what the C# StaticVoidWalk.Laden must match
// exactly (tools/world/WalkParity.cs).
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')
const casesOut=process.argv[2]

const world=__dirname, LOAD=1_000_000n, COOL=300_000n, PART=.4
const out=fs.mkdtempSync(path.join(os.tmpdir(),'loading-'))
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("  bow: {hand:'two', equipment:'bow'},","  bow: {hand:'two', equipment:'bow'},\n  crossbow: {hand:'two', equipment:'crossbow'},\n  sling: {hand:'two', equipment:'sling'},")
edit("{item:'bow', x:1, z:3}]","{item:'bow', x:1, z:3}, {item:'crossbow', x:1, z:4}, {item:'crossbow', x:1, z:5}, {item:'sling', x:1, z:6}]")
edit("cooldownMicros:1_000_000n};\n}",`cooldownMicros:1_000_000n};
  if (player.equipment === 'crossbow') return {speed:30, range:12, damage:1, cooldownMicros:${COOL}n, windupMicros:${LOAD}n, loads:${PART}};
  if (player.equipment === 'sling') return {speed:20, range:12, damage:1, cooldownMicros:${COOL}n, windupMicros:${LOAD}n};
}`)
edit("choice === 4 ? 'bow' : undefined","choice === 4 ? 'bow' : loadout === 1 && choice === 5 ? 'crossbow' : undefined")
edit("  bow: {hand:'two', equipment:'bow'},","  bow: {hand:'two', equipment:'bow'},\n  helm: {slots:['head']},")
edit("{item:'bow', x:1, z:3}, ","{item:'bow', x:1, z:3}, {item:'helm', x:0, z:4}, ")
edit('export const kitsOnly = true;','export const kitsOnly = true;\nexport const sprint = {speed:6, recoveryMicros:350_000n};')
fs.writeFileSync(path.join(out,'rules.ts'),fixture)
// Two camps far off, each with one fighter, who holds a crossbow or a bow.
const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
const wave=(creature,equipment)=>[{creature,equipment,count:1,health:20,skills:{sprint:1}}]
pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave:wave('runner','crossbow'),first:1,every:3600,cap:1},
  {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave:wave('plodder','bow'),first:1,every:3600,cap:1}]
// Two emplacements whose rider shoots their crossbow, a cart that brings none.
const kind={pace:.5,seat:1.2,tall:2.4,health:40,rider:5}
pack.ridables={kinds:{turret:{...kind,weapon:'crossbow'},cart:kind},placed:['turret','turret','cart'].map((kind,i)=>({kind,x:-9,z:3-3*i}))}
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),catalog:path.join(world,'fixtures/tower-tiles.json')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','bodies','rules'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
const {api,client,timer,db,rules,survey,walk,rolls}=require('./test-module.cjs')(out)
const {checkShot}=require(out+'/check/arrow.js')
const {laden,move,run,cellOf,SPRINT,JUMP,DUCK,HOLD,INPUT_SCALE,TICK_MICROS,STEP}=walk
const {perform,characterOf,hitCharacter}=api.inside
const near=(a,b,by=1/1024)=>Math.abs(a-b)<by, notes=[]

// ---- The numbers ----
const crossbow={speed:30,range:12,windupMicros:LOAD,loads:PART}
assert.equal(checkShot(crossbow).loads,PART); assert.ok(checkShot({...crossbow,loads:1}))
for (const bad of [0,-.1,1.01,NaN,Infinity]) assert.equal(checkShot({...crossbow,loads:bad}),undefined,'loads '+bad)
assert.equal(checkShot({speed:30,range:12,loads:PART}),undefined,'nothing is loaded in no time')
assert.ok(!('loads' in checkShot({speed:30,range:12,windupMicros:LOAD})),'left out, it only winds up')

const cases=[]
let state=5
const next=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296
const eased=(mx,mz,act,part)=>{ const to=laden(mx,mz,act,part); cases.push(['la',mx,mz,act,part,to.mx,to.mz,to.act].join(' ')); return to }
assert.deepEqual(eased(1000,0,SPRINT|JUMP|HOLD,PART),{mx:400,mz:0,act:JUMP|HOLD}); assert.deepEqual(eased(0,-1000,DUCK,.5),{mx:0,mz:-500,act:DUCK})
assert.deepEqual(eased(0,0,0,PART),{mx:0,mz:0,act:0}); assert.deepEqual(laden(500,0,undefined,1),{mx:500,mz:0,act:undefined},'all of its speed')
// Asked for more than a walk goes at anyway, it is slowed from what it would have walked.
assert.deepEqual(eased(1000,1000,0,PART),{mx:282,mz:282,act:0})
for (let i=0; i<4000; i++) {
  const mx=Math.round((next()*2-1)*INPUT_SCALE), mz=Math.round((next()*2-1)*INPUT_SCALE), part=i%7?next()||1:1
  const to=eased(mx,mz,Math.floor(next()*64),part)
  assert.ok(Number.isInteger(to.mx)&&Number.isInteger(to.mz)&&!(to.act&SPRINT)&&Math.hypot(to.mx,to.mz)<=part*INPUT_SCALE+1e-9)
}
if (casesOut) fs.writeFileSync(casesOut,cases.join('\n')+'\n')
notes.push('the numbers')

// ---- The server ----
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const tabs={A:client(id('A')),B:client(id('B')),C:client(id('C'))}
let clock=1_000_000n
const stamp=()=>{ for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch=clock }
stamp()
function tick(camps=false) {
  clock+=TICK_MICROS; stamp()
  const go=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
  if (camps) go('campClock',api.campTurn)
  go('attackClock',api.attackTurn); go('shotClock',api.shotTurn)
}
const wait=micros=>{ for (let t=0n; t<micros; t+=TICK_MICROS) tick() }
api.joinRoom(tabs.A,{roomId:'alpha',intent:'host'}); api.joinRoom(tabs.B,{roomId:'alpha',intent:'join'}); api.joinRoom(tabs.C,{roomId:'alpha',intent:'join'})
for (let i=0; i<24; i++) tick(true)
const load=who=>{ const seed=survey.seedFor('alpha',0)
  for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
    db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',seed,c.cx,c.cz))}) }
const EAST={ax:1000,ay:0,az:0}, WEST={ax:-1000,ay:0,az:0}
const rest=c=>{ for (const t of ['attack','aiming','hitState','rush','sprint']) db[t].key.delete(c.key) }
const player=name=>{
  const who=id(name), p=tabs[name], me=()=>db.player.identity.find(who), key='player:'+who.toHexString()
  const c={key,p,me,mine:()=>[...db.projectile.iter()].filter(s=>s.owner===who),body:()=>db.motion.identity.find(who),
    walk:(mx,mz,act=0)=>api.stepIntent(p,{sequence:c.body().sequence+1,mx,mz,act}),
    shoot:(aim=EAST)=>api.shootIntent(p,{sequence:me().actionSeq+1,...aim}),
    set(at) {
      const cell={x:cellOf(at.x),z:cellOf(at.z)}
      db.player.identity.update({...me(),...cell,health:20})
      db.explorer.identity.update({...db.explorer.identity.find(who),...cell,readyAt:0n,downUntil:0n})
      db.motion.identity.update({...c.body(),y:0,vy:0,crouch:false,grip:0,...at}); rest(c); load(who)
    },
    hold(def,slot='kit0.mainHand') {
      const back={x:c.body().x,z:c.body().z}, it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it,def)
      c.set({x:it.x,z:it.z}); api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:slot}); assert.equal(db.item.id.find(it.id).slot,slot)
      c.set(back); return it.id
    },
    sees:()=>api.myLoading(p)[0]}
  return c
}
const npc=camp=>{
  const row=[...db.campUnit.iter()].find(u=>u.camp===camp).key, key='npc:'+row, act=intent=>perform(timer(clock),characterOf(timer(clock),key),intent)
  const c={key,row,body:()=>db.npcBody.key.find(row),walk:(mx,mz,bits=0)=>act({act:'walk',mx,mz,bits}),shoot:(aim=EAST)=>act({act:'shoot',...aim}),
    set(at) {
      db.npc.key.update({...db.npc.key.find(row),x:cellOf(at.x),z:cellOf(at.z),health:20})
      db.npcBody.key.update({...c.body(),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,...at}); rest(c)
    }}
  return c
}
const A=player('A'), B=player('B'), C=player('C'), E=npc('ember'), T=npc('tide')
const row=c=>db.loading.key.find(c.key), attack=c=>db.attack.key.find(c.key), start={x:-4,z:2}
const flying=()=>[...db.projectile.iter()].length, clear=()=>{ for (const s of [...db.projectile.iter()]) { db.projectile.id.delete(s.id); db.flight.id.delete(s.id) } }
B.set({x:-7,z:-7}); C.set({x:-7,z:7}); T.set({x:-9,z:9}); E.set({x:-9,z:-9}); A.set(start)
for (const [i,r] of [...db.ridable.iter()].entries()) db.ridable.key.update({...r,x:-9,z:3-3*i,spotX:-9,spotZ:3-3*i})

// 1. Load, stay loaded, let go.
{
  assert.deepEqual([row(A),A.sees()],[undefined,undefined],'empty hands')
  api.setKit(A.p,{kit:1}); const bolt=A.hold('crossbow'); assert.equal(row(A),undefined,'in inactive kit 0, not in hand')
  api.setKit(A.p,{kit:0})
  const told=(loading,loaded)=>({weapon:'crossbow',part:PART,takes:LOAD,cools:COOL,loading,loaded})
  assert.deepEqual(A.sees(),told(false,false),'drawn, it has to be loaded'); assert.equal(B.sees(),undefined,'nobody else is told')
  clock+=5_000_000n; stamp(); const pressed=clock
  A.shoot(EAST)
  assert.equal(flying(),0,'a press shoots nothing'); assert.deepEqual(A.sees(),told(true,false))
  assert.deepEqual([attack(A).phase,attack(A).side,attack(A).weapon,attack(A).windup],['release','shot','crossbow',LOAD])
  assert.ok(api.attacksInMyRoom(B.p).some(a=>a.key===A.key&&a.phase==='release'),'the room sees it')
  // Pressing on does nothing: not faster, not twice.
  wait(LOAD/2n); A.shoot(EAST); A.shoot(WEST); wait(LOAD/2n-TICK_MICROS)
  assert.deepEqual([A.sees(),flying()],[told(true,false),0])
  tick(); assert.equal(clock-pressed,LOAD); assert.deepEqual(A.sees(),told(false,true),'loaded in that time'); assert.equal(attack(A).phase,'loaded')
  assert.ok(api.attacksInMyRoom(B.p).some(a=>a.key===A.key&&a.phase==='loaded'),'the room sees that too')
  // For as long as it stays in hand, walking about, sprinting and jumping included.
  wait(30_000_000n); for (let i=0; i<20; i++) { tick(); A.walk(i%2?1000:-1000,0,SPRINT|(i===4?JUMP:0)) }
  assert.deepEqual([A.sees().loaded,flying()],[true,0],'it stays loaded'); wait(600_000n)
  const from={...A.body()}, at=clock; A.shoot(WEST)
  const [shot]=A.mine(); assert.ok(shot&&A.mine().length===1,'the next press lets it go at once'); assert.ok(shot.vx<-29&&near(shot.x,from.x,.6),'where it is aimed now')
  assert.deepEqual(A.sees(),told(false,false)); assert.equal(attack(A).phase,'strike'); assert.equal(db.explorer.identity.find(A.p.sender).readyAt,at+COOL)
  // Not while it recovers; then it is loaded anew.
  A.shoot(WEST); assert.equal(A.sees().loading,false); wait(COOL); A.shoot(WEST); assert.equal(A.sees().loading,true); assert.equal(A.mine().filter(s=>s.id!==shot.id).length,0)
  wait(LOAD); assert.equal(A.sees().loaded,true)
  // Unlimited: nothing is counted or used up.
  const items=[...db.item.iter()].length
  for (let i=0; i<12; i++) { A.shoot(EAST); assert.equal(A.sees().loaded,false); wait(COOL); A.shoot(EAST); wait(LOAD); assert.equal(A.sees().loaded,true) }
  assert.equal([...db.item.iter()].length,items); assert.equal(db.item.id.find(bolt).owner,id('A').toHexString())
  const another=A.hold('crossbow','kit1.mainHand'); assert.notEqual(another,bolt); assert.equal(A.sees().loaded,true)
  api.setKit(A.p,{kit:1}); assert.equal(A.sees().loaded,false,'another crossbow is not loaded by this one'); api.setKit(A.p,{kit:0}); assert.equal(A.sees().loaded,false)
  api.dropItem(A.p,{itemId:another})
  clear(); notes.push('one press loads, it stays loaded, the next shoots where it is aimed')
}

// 2. The walk meanwhile.
const at=c=>{ const {x,z,y,vy,crouch,grip}=c.body(); return {x,z,y,vy,crouch,grip} }
const NORTH=[0,1000,0], inputs=[NORTH,[0,1000,SPRINT],[600,800,SPRINT],[-1000,0,0],[1000,0,JUMP],[1000,0,SPRINT],[1000,0,0],[0,-1000,DUCK],[0,-1000,0],[0,0,0],NORTH]
{
  const trail=(c,shoot)=>{ (c===A?E:A).set({x:-9,z:-9}); if (c===A) db.loading.key.update({...row(A),loaded:false}); c.set(start); clock+=2_000_000n; stamp()
    if (shoot) c.shoot(); return inputs.map(i=>{ tick(); c.walk(...i); return at(c) }) }
  const player=trail(A,true)
  assert.deepEqual([row(E)],[undefined]); const other=trail(E,true)
  assert.deepEqual(other,player,'a player and an NPC alike'); assert.equal(attack(E).phase,'release'); assert.equal(row(E).weapon,'crossbow')
  assert.ok(near(player[0].z-start.z,STEP*PART),'at its part of a walk: '+(player[0].z-start.z)); assert.ok(near(player[1].z-player[0].z,STEP*PART),'and no sprint')
  assert.equal(db.sprint.key.find(A.key)??undefined,undefined)
  const free=trail(A,false); assert.ok(near(free[0].z-start.z,STEP)&&near(free[1].z-free[0].z,.3),'nothing being loaded, all of it')
  // Once loaded it walks and sprints as ever, still loaded.
  A.set(start); clock+=2_000_000n; stamp(); A.shoot(); wait(LOAD); assert.equal(A.sees().loaded,true)
  const loaded=inputs.map(i=>{ tick(); A.walk(...i); return at(A) }); assert.deepEqual(loaded,free,'loaded, as fast as ever')
  // What its client is told lands it in the same place, tick by tick, over the change.
  A.set({x:-4,z:0}); db.loading.key.update({...row(A),loaded:false}); clock+=2_000_000n; stamp()
  let mine={...at(A)}, over=0
  const flat=()=>({base:0,spans:[]}), client=(mx,mz,act)=>run(mine,mx,mz,act,{step:.3},(w,act,step)=>move(w,mx,mz,act,()=>false,flat,true,step))
  for (let i=0; i<40; i++) {
    if (i===4) A.shoot()
    const input=i%9===8?[1000,0,SPRINT]:[0,i<25?1000:-1000,i>4&&i%5?SPRINT:0]
    tick(); const {loading,part}=A.sees(), to=loading?laden(...input,part):{mx:input[0],mz:input[1],act:input[2]}; over+=loading?1:0
    A.walk(...input); mine=client(to.mx,to.mz,to.act)
    assert.deepEqual([A.body().x,A.body().z,A.body().y],[mine.x,mine.z,mine.y],'tick '+i)
  }
  assert.equal(over,19,'20 ticks to load, the last of them loaded')
  // Nobody else is slowed by it.
  const z=(B.set({x:-7,z:-7}),A.set(start),db.loading.key.update({...row(A),loaded:false}),clock+=2_000_000n,stamp(),A.shoot(),tick(),B.walk(...NORTH),B.body().z)
  assert.ok(near(z,-7+STEP))
  notes.push('slower meanwhile, player and NPC alike, as their client predicts it')
}
// An NPC loads and lets go by the same presses.
{
  A.set({x:-9,z:-9}); E.set(start); clear(); clock+=2_000_000n; stamp()
  E.shoot(EAST); assert.equal(flying(),0); wait(LOAD); assert.equal(row(E).loaded,true); assert.equal(flying(),0)
  E.shoot(WEST); assert.equal(flying(),1); assert.ok([...db.projectile.iter()][0].vx<0); assert.equal(row(E).loaded,false); assert.equal(attack(E).phase,'strike')
  // Left to itself, against a foe in range, it goes on loading and shooting.
  const bow=T.body().equipment; db.npcBody.key.update({...T.body(),equipment:''}); clear(); E.set({x:-4,z:-4}); T.set({x:0,z:-4}); let shots=0, loads=0, was=false
  for (let i=0; i<200; i++) { tick(true); const now=row(E)?.loaded??false; if (now&&!was) loads++; if (!now&&was) shots++; was=now
    T.set({x:0,z:-4}); db.npc.key.update({...db.npc.key.find(E.row),health:20}) }
  assert.ok(loads>=3&&shots>=3,'it fights with it: '+[loads,shots]); assert.ok(shots>=loads-1); clear(); db.npcBody.key.update({...T.body(),equipment:bow}); E.set({x:-9,z:-9}); T.set({x:-9,z:9})
  notes.push('an NPC fights with it')
}

// 3. What stops it.
{
  const [weapon]=[...db.item.iter()].filter(i=>i.def==='crossbow'&&i.owner===id('A').toHexString())
  const ready=loaded=>{ A.set(start); clear(); clock+=9_000_000n; stamp()
    if (!A.sees()) { if (db.item.id.find(weapon.id).slot!=='kit0.mainHand') { if (!db.item.id.find(weapon.id).owner) api.pickUp(A.p,{itemId:weapon.id}); api.moveItem(A.p,{itemId:weapon.id,to:'kit0.mainHand'}) }
      if (db.stance.identity.find(A.p.sender)?.activeKit) api.setKit(A.p,{kit:0}); api.setDrawn(A.p,{drawn:true}) }
    if (A.sees().loaded) db.loading.key.update({...row(A),loaded:false})
    A.shoot(); if (loaded) wait(LOAD); else wait(LOAD/2n); assert.deepEqual([A.sees().loading,A.sees().loaded],[!loaded,!!loaded]) }
  const sword=A.hold('sword','kit1.mainHand')
  const ways={
    'another kit':()=>api.setKit(A.p,{kit:1}), 'dropping it':()=>api.dropItem(A.p,{itemId:weapon.id}),
    'another weapon':()=>{ const it=db.item.id.find(sword); api.moveItem(A.p,{itemId:it.id,to:'kit0.mainHand'}) }}
  for (const [name,stop] of Object.entries(ways)) for (const loaded of [false,true]) {
    if (name!=='another weapon'&&db.item.id.find(sword).slot!=='kit1.mainHand') api.moveItem(A.p,{itemId:sword,to:'kit1.mainHand'})
    ready(loaded); stop(); assert.equal(row(A),undefined,name+' takes it out of hand'); assert.equal(A.sees(),undefined)
    if (!loaded) { assert.equal(attack(A)?.phase,'cancel',name+' stops the loading'); tick(); A.set(start); tick(); A.walk(...NORTH); assert.ok(near(A.body().z-start.z,STEP),'and it walks as ever') }
    wait(LOAD*2n); assert.equal(flying(),0,name+' shoots nothing')
    if (name==='another weapon') { const pack='pack:'+[...Array(8).keys()].find(i=>![...db.item.iter()].some(it=>it.owner===id('A').toHexString()&&it.slot==='pack:'+i)); api.moveItem(A.p,{itemId:sword,to:pack}) }
    if (name==='another kit') { api.setKit(A.p,{kit:0}); api.setDrawn(A.p,{drawn:true}); assert.deepEqual([A.sees().loading,A.sees().loaded],[false,false],'back in hand it has to be loaded') }
  }
  // Moving something else about leaves it.
  ready(true); api.setDrawn(A.p,{drawn:false}); assert.equal(A.sees().loaded,true,'deprecated holster cannot drop a loaded weapon'); api.moveItem(A.p,{itemId:sword,to:'kit1.mainHand'}); assert.equal(A.sees().loaded,true)
  // Hurt, it has to begin again, thrown off its feet or not; what is loaded stays so, until it goes down.
  const hurt=(c,damage,roll,more)=>{ if (roll!==undefined) rolls.push(roll); return hitCharacter(timer(clock),characterOf(timer(clock),c.key),damage,{walkable:()=>true},
    {who:B.key,impact:0,cause:'swing',weapon:'sword',from:{x:c.body().x-1,z:c.body().z},...more}) }
  for (const [roll,reaction] of [[.99,undefined],[.6,'flinch'],[.4,'stagger'],[.1,'knockdown']]) for (const loaded of [false,true]) {
    ready(loaded); assert.equal(hurt(A,1,roll),'hit'); assert.equal(db.hitState.key.find(A.key)?.state,reaction)
    assert.deepEqual([A.sees().loading,A.sees().loaded],[false,loaded],reaction); assert.equal(attack(A).phase,loaded?'loaded':'cancel')
    if (reaction) { A.shoot(); assert.deepEqual([flying(),A.sees().loading,A.sees().loaded],[0,false,loaded],'nothing is loaded or let go while it reels') }
    wait(5_000_000n); A.shoot(); assert.deepEqual([flying(),A.sees().loading],loaded?[1,false]:[0,true],'then it goes on, or begins anew')
  }
  // A burn that goes on, or a hit that takes nothing, doesn't.
  ready(false); hurt(A,1,undefined,{steady:true}); hurt(A,0,.99); assert.equal(A.sees().loading,true); wait(LOAD); assert.equal(A.sees().loaded,true)
  for (const loaded of [false,true]) { ready(loaded); assert.equal(hurt(A,50),'kill'); assert.deepEqual([A.sees()?.loading??false,A.sees()?.loaded??false],[false,false],'down, it is neither')
    A.shoot(); wait(LOAD); assert.equal(flying(),0); A.set(start) }
  // An NPC's goes with it.
  E.set(start); clock+=2_000_000n; stamp(); if (row(E)) db.loading.key.update({...row(E),loaded:false}); E.shoot(); assert.equal(row(E).loaded,false); assert.ok(row(E)); hurt(E,50); tick(true); assert.equal(row(E),undefined); assert.equal([...db.aiming.iter()].length,0); wait(LOAD); assert.equal(flying(),0)
  notes.push('a hit, another weapon or kit, holstering, dropping it and going down stop it')
}

// 4. Each one by itself.
{
  const mine=def=>[...db.item.iter()].filter(i=>i.def===def&&i.owner===id('A').toHexString()), slot=i=>db.item.id.find(i).slot
  const move=(i,to)=>{ api.moveItem(A.p,{itemId:i,to}); assert.equal(slot(i),to) }
  A.set(start); clear()
  if (db.stance.identity.find(A.p.sender).activeKit) api.setKit(A.p,{kit:0})
  const bolt=mine('crossbow')[0]?.id??A.hold('crossbow'), sword=mine('sword')[0].id; move(sword,'pack:7'); if (slot(bolt)!=='kit0.mainHand') move(bolt,'kit0.mainHand')
  api.setDrawn(A.p,{drawn:true}); const another=A.hold('crossbow','kit1.mainHand'), helm=A.hold('helm','head'); assert.notEqual(another,bolt)
  const state=()=>[A.sees().weapon,A.sees().loading,A.sees().loaded]
  // As in play: nothing but the reducers brings it there.
  const ready=(it,loaded)=>{ const kit=slot(it)==='kit1.mainHand'?1:0; if (!slot(it).startsWith('kit')) move(it,'kit0.mainHand')
    A.set(start); clear(); wait(COOL); if (db.stance.identity.find(A.p.sender).activeKit!==kit) api.setKit(A.p,{kit})
    if (A.sees().loaded) { A.shoot(); clear(); wait(COOL) }
    A.shoot(); wait(loaded?LOAD:LOAD/2n); assert.deepEqual(state(),['crossbow',!loaded,loaded]); assert.equal(row(A).held,'item:'+it) }
  const anew=(why,first,wasLoaded)=>{
    assert.deepEqual(state(),['crossbow',false,false],why+': the other is not loaded'); assert.notEqual(row(A).held,'item:'+first); assert.equal(attack(A).phase,'cancel',why)
    assert.equal(db.aiming.key.find(A.key)??undefined,undefined)
    tick(); A.walk(...NORTH); assert.ok(near(A.body().z-start.z,STEP),why+': nothing slows it')
    wait(LOAD*2n); assert.deepEqual([state(),flying()],[['crossbow',false,false],0],why+': what was begun loads nothing, and nothing leaves')
    A.shoot(EAST); assert.deepEqual([flying(),A.sees().loading],[0,true],why+': it has a loading of its own'); wait(LOAD-TICK_MICROS); assert.equal(A.sees().loaded,false,why+': all of it')
    tick(); assert.equal(A.sees().loaded,true); A.shoot(EAST); assert.equal(flying(),1); clear() }
  const swaps={
    'the other kit':()=>api.setKit(A.p,{kit:1}),
    'the two kits change places':()=>move(another,'kit0.mainHand'),
    'one from the pack':()=>move(another,'kit0.mainHand')}
  for (const [why,swap] of Object.entries(swaps)) for (const loaded of [false,true]) {
    api.setKit(A.p,{kit:0}); if (slot(bolt)!=='kit0.mainHand') move(bolt,'kit0.mainHand'); const place=why==='one from the pack'?'pack:3':'kit1.mainHand'; if (slot(another)!==place) move(another,place)
    ready(bolt,loaded); swap(); anew(why,bolt,loaded)
    // Nor is the first one, back in hand.
    if (why==='the other kit') api.setKit(A.p,{kit:0}); else move(bolt,'kit0.mainHand')
    assert.equal(row(A).held,'item:'+bolt); assert.deepEqual(state(),['crossbow',false,false],why+': nor the first one again')
  }
  // Laid down and taken up again, it has to be loaded too.
  ready(bolt,true); api.dropItem(A.p,{itemId:bolt}); assert.equal(A.sees(),undefined); api.pickUp(A.p,{itemId:bolt}); move(bolt,'kit0.mainHand'); assert.deepEqual(state(),['crossbow',false,false])
  // Moving anything else about leaves it be, loading and loaded.
  if (slot(another)!=='pack:3') move(another,'pack:3')
  for (const loaded of [false,true]) {
    ready(bolt,loaded); const still=why=>{ assert.deepEqual([...state(),row(A).held,attack(A).phase],['crossbow',!loaded,loaded,'item:'+bolt,loaded?'loaded':'release'],why) }
    move(another,'pack:4'); still('another about the pack'); move(another,'kit1.mainHand'); still('another into the other kit'); move(another,'pack:3'); still('and out of it')
    move(helm,'pack:5'); still('armour off'); move(helm,'head'); still('armour on'); move(sword,'kit1.mainHand'); still('a sword into the other kit'); move(sword,'pack:7')
    api.setKit(A.p,{kit:9}); api.moveItem(A.p,{itemId:another,to:'head'}); still('what is refused')
    api.dropItem(A.p,{itemId:another}); still('another laid down'); api.pickUp(A.p,{itemId:another}); still('and taken up'); if (slot(another)!=='pack:3') move(another,'pack:3')
    if (!loaded) wait(LOAD/2n); assert.equal(A.sees().loaded,true); assert.equal(flying(),0); A.shoot(WEST); assert.equal(flying(),1)
  }
  // An NPC with items: by the item it holds. One with only a weapon's name has
  // no other of that name, until it is given an item.
  const crossbows=[bolt,another]; for (const i of crossbows) api.dropItem(A.p,{itemId:i}); A.set({x:-7,z:-7}); clear(); clock+=2_000_000n; stamp()
  const lie=(i,c)=>{ const it=db.item.id.find(i); db.item.id.update({...it,x:c.body().x,z:c.body().z}) }
  const take=(c,i)=>{ lie(i,c); perform(timer(clock),characterOf(timer(clock),c.key),{act:'take',item:i,to:'kit0.mainHand'}); assert.equal(db.item.id.find(i).owner,c.key) }
  const plodder=T.body().equipment
  T.set(start); for (const loaded of [false,true]) {
    db.npcBody.key.update({...T.body(),equipment:'crossbow',readyAt:0n}); db.attack.key.delete(T.key); db.loading.key.delete(T.key); clock+=2_000_000n; stamp()
    T.shoot(EAST); assert.equal(row(T).held,'name:crossbow'); wait(loaded?LOAD:LOAD/2n); assert.equal(row(T).loaded,loaded)
    if (loaded) { T.shoot(EAST); assert.equal(flying(),1,'by its name alone it loads and shoots'); clear(); wait(COOL); T.shoot(EAST); wait(LOAD); assert.equal(row(T).loaded,true) }
    for (const i of crossbows) { take(T,i); assert.deepEqual([row(T).held,row(T).loaded,attack(T).phase],['item:'+i,false,'cancel'],'an NPC\'s other one is not loaded either')
      wait(LOAD*2n); assert.deepEqual([row(T).loaded,flying()],[false,0]); T.shoot(EAST); wait(loaded?LOAD:LOAD/2n); assert.equal(row(T).loaded,loaded) }
    for (const i of crossbows) if (db.item.id.find(i).owner) perform(timer(clock),characterOf(timer(clock),T.key),{act:'drop',item:i})
    assert.equal(row(T)??undefined,undefined,'laid down, it is gone')
  }
  db.npcBody.key.update({...T.body(),equipment:plodder}); T.set({x:-9,z:9})
  // What they ride brings one of its own: neither theirs nor the next one's.
  A.set(start); for (const i of crossbows) { const it=db.item.id.find(i); A.set({x:it.x,z:it.z}); api.pickUp(A.p,{itemId:i}) }
  move(bolt,'kit0.mainHand'); api.setDrawn(A.p,{drawn:true})
  const ride=(kind,n=0)=>[...db.ridable.iter()].filter(r=>r.kind===kind).sort((a,b)=>a.key<b.key?-1:1)[n], up=r=>{ A.set({x:r.x-1,z:r.z}); wait(COOL); api.mountIntent(A.p,{sequence:A.me().actionSeq+1,ridable:r.key}); assert.equal(db.riding.key.find(A.key)?.on,r.key) }
  const off=()=>{ api.dismountIntent(A.p,{sequence:A.me().actionSeq+1}); assert.equal(db.riding.key.find(A.key)??undefined,undefined) }
  assert.equal([...db.ridable.iter()].length,3)
  const own=loaded=>{ if (A.sees().loaded) { A.shoot(); clear(); wait(COOL) } A.shoot(); wait(loaded?LOAD:LOAD/2n); assert.deepEqual(state(),['crossbow',!loaded,loaded]) }
  for (const loaded of [false,true]) {
    A.set(start); wait(COOL); own(loaded); const [one,two]=[ride('turret',0),ride('turret',1)]
    // Beside it as if they had walked there: set would drop what they are loading.
    const at={x:one.x-1,z:one.z}; db.motion.identity.update({...A.body(),...at,y:0}); db.player.identity.update({...A.me(),x:cellOf(at.x),z:cellOf(at.z)}); db.explorer.identity.update({...db.explorer.identity.find(A.p.sender),x:cellOf(at.x),z:cellOf(at.z)})
    api.mountIntent(A.p,{sequence:A.me().actionSeq+1,ridable:one.key}); assert.equal(db.riding.key.find(A.key)?.on,one.key)
    assert.deepEqual([row(A).held,...state()],['ridable:'+one.key,'crossbow',false,false],'its own is not loaded by theirs'); assert.equal(attack(A).phase,'cancel')
    wait(LOAD*2n); assert.deepEqual([A.sees().loaded,flying()],[false,0]); own(loaded)
    // Moving their own things about up there is nothing to it.
    move(another,'kit1.mainHand'); api.moveItem(A.p,{itemId:another,to:'pack:3'}); assert.deepEqual([row(A).held,...state()],['ridable:'+one.key,'crossbow',!loaded,loaded])
    off(); assert.deepEqual([row(A).held,...state()],['item:'+bolt,'crossbow',false,false],'nor theirs by its'); wait(LOAD*2n); assert.equal(flying(),0)
    up(two); assert.deepEqual([row(A).held,...state()],['ridable:'+two.key,'crossbow',false,false],'nor the next one\'s'); off()
  }
  // Up on what brings none they keep their own, loaded as it was.
  up(ride('cart')); own(true); off(); assert.deepEqual([row(A).held,...state()],['item:'+bolt,'crossbow',false,true])
  // A loadout's has only its name, and is not the item of that name (games without kitsOnly).
  rules.kitsOnly=false
  { const pick=choice=>api.actionIntent(A.p,{sequence:A.me().actionSeq+1,choice}); A.set(start); api.setKit(A.p,{kit:1}); move(another,'pack:3'); assert.equal(A.sees(),undefined); pick(1); pick(5); assert.equal(A.me().equipment,'crossbow')
    for (const loaded of [false,true]) { api.setKit(A.p,{kit:1}); assert.deepEqual([row(A).held,...state()],['name:crossbow','crossbow',false,false]); wait(COOL); own(loaded)
      move(another,'pack:4'); move(another,'pack:3'); assert.deepEqual(state(),['crossbow',!loaded,loaded]); api.setKit(A.p,{kit:0}); assert.deepEqual([row(A).held,...state()],['item:'+bolt,'crossbow',false,false]); wait(LOAD*2n); assert.equal(flying(),0) } }
  rules.kitsOnly=true
  // The rest of the test wants them where they lay.
  A.set({x:-9,z:-9}); for (const i of crossbows) api.dropItem(A.p,{itemId:i}); clear(); wait(COOL)
  notes.push('another of the same kind has to be loaded itself, whoever holds it and wherever it comes from')
}

// 5. A bow and a sling are as they were.
{
  const hands=def=>{ const it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it,def); C.set({x:it.x,z:it.z}); api.pickUp(C.p,{itemId:it.id})
    api.moveItem(C.p,{itemId:it.id,to:'kit0.mainHand'}); api.setDrawn(C.p,{drawn:true}); C.set(start); clear(); clock+=5_000_000n; stamp(); return it.id }
  A.set({x:-9,z:-9}); hands('bow'); assert.equal(C.sees(),undefined,'nothing to load')
  C.shoot(EAST); assert.equal(C.mine().length,1,'a bow shoots on the press'); tick(); C.walk(...NORTH); assert.ok(near(C.body().z-start.z,STEP)); assert.equal(row(C),undefined)
  const bow=[...db.item.iter()].find(i=>i.def==='bow'); api.dropItem(C.p,{itemId:bow.id})
  const sling=hands('sling'); assert.equal(C.sees(),undefined); C.shoot(EAST); assert.equal(flying(),0); assert.equal(attack(C).phase,'release')
  tick(); C.walk(...NORTH); assert.ok(near(C.body().z-start.z,STEP),'winding up slows nobody'); wait(LOAD-TICK_MICROS)
  assert.equal(C.mine().length,1,'it leaves by itself'); assert.ok(C.mine()[0].vx>0); assert.equal(attack(C).phase,'strike'); assert.equal(row(C),undefined)
  api.dropItem(C.p,{itemId:sling}); notes.push('a bow and a sling are as they were')
}

// A new world, leaving and coming back.
{
  const it=[...db.item.iter()].find(i=>i.def==='crossbow'&&!i.owner)??assert.fail('one lies there')
  C.set({x:it.x,z:it.z}); api.pickUp(C.p,{itemId:it.id}); api.moveItem(C.p,{itemId:it.id,to:'kit0.mainHand'}); api.setDrawn(C.p,{drawn:true}); C.set(start)
  clock+=5_000_000n; stamp(); C.shoot(); assert.equal(C.sees().loading,true)
  api.leave(C.p); assert.deepEqual([row(C),db.aiming.key.find(C.key),attack(C)].map(r=>r??undefined),[undefined,undefined,undefined],'leaving takes it along')
  api.actionIntent(A.p,{sequence:A.me().actionSeq+1,choice:100}); assert.ok([...db.loading.iter()].every(r=>!r.loaded),'nothing is loaded in a new world')
  wait(LOAD); assert.equal(flying(),0)
  api.leave(A.p); api.leave(B.p); assert.deepEqual([...db.loading.iter()].filter(r=>r.key.startsWith('player:')),[])
  notes.push('leaving and a new world leave nothing behind')
}
console.log('PASS loading: '+notes.join('; '))
