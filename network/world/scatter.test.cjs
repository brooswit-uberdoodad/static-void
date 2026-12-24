// One press that lets several shots go (arrow.ts Shot scatter), using the
// module's real reducers and clocks with in-memory tables and
// fixtures/block-rules.ts with a blunderbuss that has to be loaded, and a sling
// that isn't:
//   1. where each goes: one exactly on the aim, the rest spread round it, the same
//      every time, whichever way it is aimed; numbers a game may not have are refused;
//   2. one loading, one recovery and one shooting for all of them, a player and an
//      NPC alike, and nothing is used up;
//   3. up close several hit the same body, each a hit of its own, once it is down
//      no more do; further off fewer do; a wall and the ground stop each by itself;
//   4. a bow and a crossbow still let one go.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/scatter.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname, LOAD=1_000_000n, COOL=300_000n, PART=.4, MANY=7, WIDE=10
const out=fs.mkdtempSync(path.join(os.tmpdir(),'scatter-'))
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("  bow: {hand:'two', equipment:'bow'},","  bow: {hand:'two', equipment:'bow'},\n  crossbow: {hand:'two', equipment:'crossbow'},\n  sling: {hand:'two', equipment:'sling'},\n  blunderbuss: {hand:'two', equipment:'blunderbuss'},")
edit("{item:'bow', x:1, z:3}]","{item:'bow', x:1, z:3}, {item:'crossbow', x:1, z:4}, {item:'sling', x:1, z:5}, {item:'blunderbuss', x:1, z:6}]")
edit("cooldownMicros:1_000_000n};\n}",`cooldownMicros:1_000_000n};
  if (player.equipment === 'crossbow') return {speed:30, range:12, damage:1, cooldownMicros:${COOL}n, windupMicros:${LOAD}n, loads:${PART}};
  if (player.equipment === 'sling') return {speed:20, range:12, damage:1, cooldownMicros:${COOL}n, scatter:{count:3, spread:20}};
  if (player.equipment === 'blunderbuss') return {speed:30, range:12, damage:1, kind:'pellet', cooldownMicros:${COOL}n, windupMicros:${LOAD}n, loads:${PART}, scatter:{count:${MANY}, spread:${WIDE}}};
}`)
edit('export const kitsOnly = true;','export const kitsOnly = true;\nexport const sprint = {speed:6, recoveryMicros:350_000n};')
fs.writeFileSync(path.join(out,'rules.ts'),fixture)
// Two camps far off, each with one fighter, who holds a blunderbuss or a bow.
const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
const wave=(creature,equipment)=>[{creature,equipment,count:1,health:20,skills:{sprint:1}}]
pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave:wave('runner','blunderbuss'),first:1,every:3600,cap:1},
  {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave:wave('plodder','bow'),first:1,every:3600,cap:1}]
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),catalog:path.join(world,'fixtures/tower-tiles.json')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','bodies','rules'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
const {api,client,timer,db,rules,survey,walk,rolls}=require('./test-module.cjs')(out)
const {checkShot,scattered}=require(out+'/check/arrow.js')
const {cellOf,TICK_MICROS,STEP}=walk
const {perform,characterOf}=api.inside
const near=(a,b,by=1/1024)=>Math.abs(a-b)<by, notes=[]

// ---- 1. The numbers ----
const plain={speed:30,range:12}, scatter={count:MANY,spread:WIDE}
assert.deepEqual(checkShot({...plain,scatter}).scatter,scatter); assert.ok(!('scatter' in checkShot(plain)),'left out, there is one')
for (const bad of [{count:1},{count:0},{count:-3},{count:2.5},{count:13},{count:NaN},{count:undefined},{spread:0},{spread:-1},{spread:46},{spread:NaN},{spread:undefined}])
  assert.equal(checkShot({...plain,scatter:{...scatter,...bad}}),undefined,JSON.stringify(bad))
for (const [name,more] of Object.entries({mends:{mends:2},burst:{burst:{radius:1,damage:1}},leaves:{leaves:{kind:'fire',radius:1,damage:1,seconds:3,every:1}},
  reveals:{reveals:{kind:'flare',radius:3,seconds:3}},wards:{mends:1,wards:{kind:'dome',radius:2,seconds:3,takes:3}}})) {
  assert.ok(checkShot({...plain,...more}),name); assert.equal(checkShot({...plain,...more,scatter}),undefined,'not with '+name) }
const aims=[[1,0,0],[-1,0,0],[0,0,1],[0,1,0],[0,-1,0],[.6,0,-.8],[.48,.6,.64],[1e-9,1,0]].map(([x,y,z])=>({x,y,z}))
const angle=(a,b)=>Math.acos(Math.min(1,a.x*b.x+a.y*b.y+a.z*b.z))*180/Math.PI
for (const aim of aims) for (const count of [2,3,MANY,12]) for (const spread of [.5,WIDE,45]) {
  const ways=scattered(aim,{count,spread}), why=JSON.stringify([aim,count,spread])
  assert.deepEqual(ways,scattered({...aim},{count,spread}),'the same every time'); assert.equal(ways.length,count); assert.deepEqual(ways[0],aim,'one where it is aimed')
  for (const w of ways) assert.ok(near(Math.hypot(w.x,w.y,w.z),1,1e-9),why)
  const off=ways.map(w=>angle(w,aim)); for (let i=1; i<count; i++) assert.ok(off[i]>off[i-1]&&off[i]<=spread+1e-4,why); assert.ok(near(off[count-1],spread,1e-4),'as wide as it says')
  for (const [i,w] of ways.entries()) for (const v of ways.slice(i+1)) assert.ok(angle(w,v)>spread/count,why+': no two together')
}
// Evenly round it: to each side, above and below.
{ const ways=scattered({x:1,y:0,z:0},scatter).slice(1); for (const side of [w=>w.y,w=>-w.y,w=>w.z,w=>-w.z]) assert.ok(ways.some(w=>side(w)>.03)) }
assert.deepEqual(scattered(aims[5]),[aims[5]],'nothing to spread, one')
notes.push('one on the aim and the rest round it, the same every time')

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
const flying=()=>[...db.projectile.iter()].length, clear=()=>{ for (const s of [...db.projectile.iter()]) { db.projectile.id.delete(s.id); db.flight.id.delete(s.id); db.shotBy.id.delete(s.id) } }
B.set({x:-7,z:-7}); C.set({x:-7,z:7}); T.set({x:-9,z:9}); E.set({x:-9,z:-9}); A.set(start)
const shots=()=>[...db.projectile.iter()], all=(list,f)=>new Set(list.map(f)).size===1
const way=({vx,vy,vz})=>[vx,vy,vz], health=c=>c.row?db.npc.key.find(c.row).health:c.me().health

// 2. One loading, one recovery, one shooting for all of them.
{
  const gun=A.hold('blunderbuss'); api.setDrawn(A.p,{drawn:true}); clock+=5_000_000n; stamp()
  A.shoot(EAST); assert.equal(flying(),0,'a press loads it'); assert.deepEqual([A.sees().loading,A.sees().part],[true,PART])
  tick(); A.walk(0,1000); assert.ok(near(A.body().z-start.z,STEP*PART),'slower meanwhile')
  wait(LOAD); assert.deepEqual([A.sees().loaded,flying()],[true,0]); A.set(start)
  const items=[...db.item.iter()].length, seq=attack(A)?.seq; A.shoot(WEST)
  const let_=shots(); assert.equal(let_.length,MANY,'all of them at one press'); assert.equal(A.sees().loaded,false); assert.equal(attack(A)?.seq,seq,'shown as one')
  for (const f of ['x','y','z','owner','kind','roomId']) assert.ok(all(let_,s=>s[f]),'the same '+f); assert.equal(let_[0].kind,'pellet')
  assert.ok(all(let_,s=>db.flight.id.find(s.id).launchedAt)&&let_.every(s=>db.flight.id.find(s.id).damage===1&&near(Math.hypot(...way(s)),30,1e-6)))
  assert.deepEqual(way(let_[0]).map(Math.round),[-30,0,0],'the first where it is aimed'); assert.equal(api.projectilesInMyRoom(B.p).length,MANY,'the room sees them')
  assert.equal(db.explorer.identity.find(A.p.sender).readyAt,clock+COOL,'one recovery'); A.shoot(WEST); assert.equal(flying(),MANY)
  const again=()=>{ clear(); A.set(start); wait(COOL); A.shoot(WEST); assert.equal(flying(),0); wait(LOAD); A.set(start); A.shoot(WEST); return shots().map(way) }
  const first=let_.map(way); for (let i=0; i<4; i++) assert.deepEqual(again(),first,'the same again')
  assert.equal([...db.item.iter()].length,items); assert.equal(db.item.id.find(gun).slot,'kit0.mainHand')
  // An NPC's.
  clear(); A.set({x:-9,z:-3}); E.set(start); clock+=2_000_000n; stamp()
  E.shoot(WEST); assert.equal(flying(),0); wait(LOAD); assert.equal(row(E).loaded,true); E.set(start); E.shoot(WEST)
  assert.deepEqual(shots().map(way),first,'a player and an NPC alike'); assert.deepEqual([shots()[0].x,shots()[0].z],[let_[0].x,let_[0].z]); assert.equal(row(E).loaded,false)
  // Left to itself, against a foe in range, it fights with it.
  const bow=T.body().equipment; db.npcBody.key.update({...T.body(),equipment:''}); clear(); E.set({x:-4,z:-4}); let loads=0, was=false, most=0, hurt=0
  for (let i=0; i<200; i++) { T.set({x:0,z:-4}); db.npc.key.update({...db.npc.key.find(E.row),health:20}); tick(true); hurt+=20-health(T)
    const now=row(E)?.loaded??false; if (now&&!was) loads++; was=now; const launched=new Map(); for (const s of shots()) { const at=db.flight.id.find(s.id).launchedAt; launched.set(at,(launched.get(at)??0)+1) } most=Math.max(most,...launched.values()) }
  assert.ok(loads>=3&&hurt>=3&&most===MANY,'it fights with it: '+[loads,hurt,most]); db.npcBody.key.update({...T.body(),equipment:bow}); clear()
  E.set({x:-9,z:-9}); T.set({x:-9,z:9}); A.set(start); notes.push('one loading and one recovery for all of them, a player and an NPC alike')
}

// 3. What they meet.
{
  const fire=(aim=EAST)=>{ clear(); A.set(start); clock+=2_000_000n; stamp(); if (!A.sees().loaded) { A.shoot(aim); wait(LOAD) } A.set(start); A.shoot(aim); assert.equal(flying(),MANY) }
  // Rolls that make nobody reel, so it stays where it is.
  const taken=(far,many=20,flown=500_000n)=>{ fire(); E.set({x:start.x+far,z:start.z}); db.npc.key.update({...db.npc.key.find(E.row),health:many}); for (let i=0; i<MANY; i++) rolls.push(.99); wait(flown); rolls.length=0; return many-health(E) }
  const close=taken(1.2), off=taken(6); assert.ok(close>=MANY-1,'up close nearly all of them: '+close); assert.ok(off>=1&&off<=3,'further off few, but the first is on it: '+off)
  const hits=()=>shots().reduce((n,s)=>n+s.hits,0)
  assert.equal(taken(1.2,20,150_000n),close,'the same again'); assert.equal(hits(),close,'each once')
  // Down at the second, no more is taken from it, and the rest still fly on or hit it as nothing.
  assert.equal(taken(1.2,2),2); assert.equal(health(E),0)
  E.set({x:-9,z:-9})
  // Aimed at the ground, each stops where it meets it, by itself.
  fire({ax:1000,ay:-700,az:0}); wait(1_000_000n); const ended=shots(); assert.equal(ended.length,MANY)
  assert.ok(ended.every(s=>s.stuck&&s.stopped>0n)); assert.ok(new Set(ended.map(s=>s.stopped)).size>2,'each in its own time'); wait(5_000_000n); assert.equal(flying(),0,'and all are cleared away')
  assert.deepEqual([[...db.flight.iter()].length,[...db.shotBy.iter()].length],[0,0])
  notes.push('each meets what is in its way by itself')
}

// 4. Everything else as it was.
{
  const press=(def,aim=EAST)=>{ clear(); const slot='kit0.mainHand', old=[...db.item.iter()].find(i=>i.owner===id('A').toHexString()&&i.slot===slot); if (old) api.dropItem(A.p,{itemId:old.id})
    A.hold(def); api.setDrawn(A.p,{drawn:true}); clock+=2_000_000n; stamp(); A.shoot(aim) }
  press('bow'); assert.equal(flying(),1); assert.equal(shots()[0].kind,'arrow')
  press('crossbow'); assert.equal(flying(),0); wait(LOAD); A.shoot(EAST); assert.equal(flying(),1)
  press('sling'); assert.equal(flying(),3,'one that needs no loading scatters at once')
  notes.push('a bow and a crossbow let one go')
}
console.log('PASS scatter: '+notes.join('; '))
