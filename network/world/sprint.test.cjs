// Sprinting (walk.ts SPRINT, rules.ts sprint). First walk.ts move() over
// hand-built cube columns: how fast, up and down stairs, in the air, crouched,
// climbing and hanging. Then the module's real reducers on in-memory tables,
// for a player and for an NPC given the same intents:
//   1. a sprint tick goes the game's speed, letting go or stopping goes back to
//      walking at once, and both kinds of character land in the same place;
//   2. during it and for the recovery after it, swings (windUp and swingIntent),
//      shots, bashes and kicks, the old primary action, work and a raised
//      shield are refused, and none of them starts later by itself; on the
//      tick the recovery ends they all work;
//   3. starting one drops an attack still winding up and a buffered press, and
//      lowers a raised shield; a shot already loosed flies on;
//   4. input that just stops, a closed tab and "Play in this tab" end it the
//      same way, and coming straight back is no way out of the recovery;
//   5. a game without the hook walks on as before, and swings are timed the same
//      in both for anyone who doesn't sprint.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/sprint.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives move cases the C# StaticVoidWalk.Move must
// match exactly (tools/world/WalkParity.cs).
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')
const casesOut=process.argv[2]

const world=__dirname
const SPEED=6, RECOVERY=350_000n
// block-rules.ts with a timed sword that hits hard, and two camps far off, as
// character.test.cjs has them. hook: the game's sprint, or none.
function build(name,hook) {
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'sprint-'+name+'-'))
  let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
  const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
  edit("cleave?:number}>","cleave?:number, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>")
  edit("sword: {hand:'one', equipment:'sword'}","sword: {hand:'one', equipment:'sword', swing:{windupMicros:200_000n, activeMicros:150_000n, recoveryMicros:350_000n}}")
  edit("mace: {hand:'one', equipment:'sword', impact:1}","mace: {hand:'one', equipment:'sword', impact:1, swing:{windupMicros:200_000n, activeMicros:150_000n, recoveryMicros:350_000n}}")
  fs.writeFileSync(path.join(out,'rules.ts'),fixture+(hook?'\nexport const sprint = '+hook+';\n':''))
  const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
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
  return require('./test-module.cjs')(out)
}
const HOOK=`{speed:${SPEED}, recoveryMicros:${RECOVERY}n}`, game=build('on',HOOK)
const {walk}=game
const {move,sprinted,quantize,JUMP,DUCK,HOLD,SPRINT,SPRINT_MAX,SPEED:WALKING,STEP,CROUCH_STEP,RADIUS,TICK_MICROS,TICK_SECONDS,STEP_UP}=walk
const notes=[]

// ---- walk.ts on its own ----
const cases=[], seen={ran:0,air:0,crouch:0,clinging:0,up:0}
const none=()=>false
// Ticks of [mx, mz, act] at a sprint of `speed`, recorded for the C# copy.
function run(columns,start,inputs,{speed=SPEED,solid=none,hands=true}={}) {
  const lines=['case','hands '+(hands?1:0),'sprint '+speed*TICK_SECONDS]
  // What the cases can say: columns and solid cells of one box, open ground past it.
  const boxed=(x,z)=>x>=-8&&x<=20&&z>=-8&&z<=8, all=columns, walls=solid
  columns=(x,z)=>boxed(x,z)?all(x,z):undefined; solid=(x,z)=>boxed(x,z)&&walls(x,z)
  for (let x=-8; x<=20; x++) for (let z=-8; z<=8; z++) {
    if (solid(x,z)) lines.push('b '+x+' '+z)
    const c=columns(x,z)
    if (!c) continue
    lines.push('col '+x+' '+z+' '+c.base)
    for (const s of c.spans) lines.push(s.ramp ? ['rp',x,z,s.lo,s.hi,s.ramp.x,s.ramp.z,s.ramp.dx,s.ramp.dz].join(' ')
      : 'sp '+x+' '+z+' '+s.lo+' '+s.hi+(s.climb?' '+s.climb:''))
  }
  let w={grip:0,...start}
  lines.push('w '+[w.x,w.z,w.y,w.vy,w.crouch?1:0,w.grip].join(' '))
  const path=[]
  for (const [mx,mz,act] of inputs) {
    const was=w
    w=move(w,mx,mz,act,solid,columns,hands,speed*TICK_SECONDS); w={...w,grip:w.grip??0}
    lines.push('mv '+[mx,mz,act,w.x,w.z,w.y,w.vy,w.crouch?1:0,w.grip].join(' '))
    const ran=sprinted(was,w,mx,mz,act)
    path.push({...w,ran})
    if (ran) { seen.ran++; if (w.vy) seen.air++; if (w.y>was.y&&!w.vy) seen.up++ }
    if ((act&SPRINT)&&w.crouch) seen.crouch++
    if ((act&SPRINT)&&w.grip) seen.clinging++
  }
  cases.push(lines.join('\n'))
  return path
}
const repeat=(n,input)=>Array.from({length:n},()=>input)
const open=()=>undefined
// A stair block with its top `hi` up, rising toward dx, on solid blocks.
const rise=(hi,x,z,dx)=>[...(hi>1?[{lo:0,hi:hi-1}]:[]),{lo:hi-1,hi,ramp:{x,z,dx,dz:0}}]
const stand={x:0,z:0,y:0,vy:0,crouch:false}
const near=(a,b)=>Math.abs(a-b)<1/1024
const fast=quantize(SPEED*TICK_SECONDS)
assert.ok(fast>quantize(STEP))
{
  // On the flat, then let go mid-stride, stopped with the key held, and with no speed to go at.
  const on=run(open,stand,[...repeat(4,[1000,0,SPRINT]),...repeat(2,[1000,0,0]),[0,0,SPRINT]])
  assert.equal(on[0].x,fast); assert.ok(on.slice(0,4).every(w=>w.ran))
  assert.equal(on[4].x,quantize(on[3].x+STEP),'letting go walks from the next tick'); assert.ok(!on[4].ran)
  assert.ok(on[6].x===on[5].x&&!on[6].ran,'standing still with the key held is no sprint')
  assert.equal(run(open,stand,[[1000,0,SPRINT]],{speed:0})[0].x,quantize(STEP),'no sprint speed: the bit walks')
  // Any direction, and a stick pushed part of the way goes that part.
  const back=run(open,stand,[[-707,-707,SPRINT]])[0]
  assert.ok(near(Math.hypot(back.x,back.z),fast))
  assert.ok(near(run(open,stand,[[500,0,SPRINT]])[0].x,fast/2))
  // A jump carries it, and landing goes on.
  const hop=run(open,stand,[[1000,0,SPRINT|JUMP],...repeat(20,[1000,0,SPRINT])])
  assert.ok(hop.every(w=>w.ran)&&hop.at(-1).vy===0&&Math.abs(hop.at(-1).x-21*SPEED*TICK_SECONDS)<.02)
  // Crouching wins over it, and so does having no room to stand.
  const duck=run(open,stand,repeat(3,[1000,0,SPRINT|DUCK]))
  assert.ok(duck.every(w=>w.crouch&&!w.ran)&&duck[0].x===quantize(CROUCH_STEP))
  const beam=(x,z)=>({base:0,spans:x>=1&&x<=3?[{lo:1,hi:2}]:[]})
  const under=run(beam,{...stand,x:2,crouch:true},repeat(3,[1000,0,SPRINT]))
  assert.ok(under.every(w=>w.crouch&&!w.ran)&&under[0].x===quantize(2+CROUCH_STEP),'stuck crouched it crawls')
  assert.ok(run(beam,under.at(-1),repeat(30,[1000,0,SPRINT])).at(-1).ran,'and sprints on once it can stand')
}
{
  // Stairs up and down at the fastest there may be: never off them, never stopped by them.
  const stairs=(x,z)=>({base:0,spans:x<1?[]:x<=6?rise(x,x,z,1):x<=9?[{lo:0,hi:6}]:
    x<=15?rise(16-x,x,z,-1):[]})
  for (const speed of [SPEED,SPRINT_MAX]) {
    const over=run(stairs,stand,repeat(60,[1000,0,SPRINT]),{speed})
    assert.ok(over.every(w=>w.vy===0&&w.ran),'on its feet all the way over, at '+speed)
    assert.ok(Math.max(...over.map(w=>w.y))===6&&over.at(-1).x>16&&over.at(-1).y===0)
    for (let i=1; i<over.length; i++) assert.ok(over[i].x-over[i-1].x>speed*TICK_SECONDS-1/1024)
    const slant=run(stairs,{...stand,z:-6},repeat(30,[900,435,SPRINT]),{speed})
    assert.ok(slant.every(w=>w.vy===0)&&slant.at(-1).y>5)
  }
  assert.ok(SPRINT_MAX*TICK_SECONDS<STEP_UP)
}
{
  // Into a wall and a solid cell: stopped at the face like a walker, still sprinting.
  const wall=(x,z)=>({base:0,spans:x===4?[{lo:0,hi:9}]:[]})
  const at=run(wall,stand,repeat(20,[1000,0,SPRINT])).at(-1)
  assert.ok(Math.abs(at.x-(3.5-RADIUS))<1/1024&&at.ran)
  assert.ok(Math.abs(run(open,stand,repeat(20,[1000,0,SPRINT]),{solid:x=>x===4}).at(-1).x-(3.5-RADIUS))<1/1024)
  // Over a ledge three up, up a ladder and hanging: the hands' own speed, the sprint key held or not.
  const ledge=x=>({base:0,spans:x>=2?[{lo:0,hi:3}]:[]})
  const ladder=x=>({base:0,spans:x===2?[{lo:0,hi:5,climb:15}]:[]})
  for (const [columns,start] of [[ledge,{...stand,x:1.5-RADIUS}],[ladder,{...stand,x:1.5-RADIUS}]]) {
    const inputs=held=>[[1000,0,JUMP|HOLD|held],...repeat(60,[1000,0,HOLD|held])]
    const plain=run(columns,start,inputs(0)), keyed=run(columns,start,inputs(SPRINT))
    const grips=p=>p.filter(w=>w.grip).map(w=>[w.grip,w.y,w.vy])
    assert.ok(grips(keyed).length>3)
    assert.deepEqual(grips(keyed),grips(plain),'climbing goes at its usual speed')
    assert.ok(keyed.every(w=>!(w.grip&&w.ran)),'and is no sprint')
  }
}
{
  // Seeded wandering over stairs, cubes, beams and ladders with every key held at random.
  const mixed=(x,z)=>({base:0,spans:
    x===3&&Math.abs(z)<=1?[{lo:0,hi:1}]:
    x===5?[{lo:1.1,hi:2.1}]:
    x===7&&z===0?[{lo:0,hi:4,climb:15}]:
    z===3&&x>=-4&&x<=-1?rise(x+5,x,z,1):
    z===3&&x>=0&&x<=2?[{lo:0,hi:4}]:
    x>=9&&z>=2?[{lo:0,hi:3}]:[]})
  let state=77
  const next=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296
  for (const from of [stand,{...stand,x:8},{...stand,x:-4,z:3},{...stand,x:-6,z:-5}]) {
    const inputs=[]
    for (let i=0; i<80; i++) {
      const a=next()*2*Math.PI, held=(next()<.8?SPRINT:0)|(next()<.4?HOLD:0)|(next()<.15?DUCK:0), jump=next()<.4?JUMP:0
      for (let j=0; j<8; j++) inputs.push([Math.round(Math.cos(a)*1000),Math.round(Math.sin(a)*1000),held|(j?0:jump)])
    }
    run(mixed,from,inputs,{speed:from.x===8?SPRINT_MAX:SPEED})
  }
  for (const [what,n] of Object.entries(seen)) assert.ok(n>15,'the runs covered '+what+': '+n)
  notes.push('move ('+seen.ran+' sprint ticks: stairs up and down, jumps, crouched, stuck, walls, ladders, ledges)')
}
if (casesOut) fs.writeFileSync(casesOut,cases.join('\n')+'\n')

// ---- The server ----
// A room of a built module: two players and an NPC of each camp.
function room({api,client,timer,db,survey}) {
  const {perform,characterOf}=api.inside
  const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
  const tabs={A:client(id('A')),B:client(id('B'))}
  let clock=1_000_000n
  const stamp=()=>{ for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch=clock }
  stamp()
  const now=()=>timer(clock)
  function tick(camps=false) {
    clock+=TICK_MICROS; stamp()
    const go=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
    if (camps) go('campClock',api.campTurn)
    go('attackClock',api.attackTurn); go('shotClock',api.shotTurn)
  }
  api.joinRoom(tabs.A,{roomId:'alpha',intent:'host'}); api.joinRoom(tabs.B,{roomId:'alpha',intent:'join'})
  for (let i=0; i<24; i++) tick(true)
  const load=who=>{ const seed=survey.seedFor('alpha',0)
    for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
      db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',seed,c.cx,c.cz))}) }
  const player=name=>{
    const who=id(name), me=()=>db.player.identity.find(who), key='player:'+who.toHexString()
    const seq=()=>({sequence:me().actionSeq+1})
    const c={key,name,me,body:()=>db.motion.identity.find(who),stance:()=>db.stance.identity.find(who),
      walk:(mx,mz,act)=>{ const sequence=c.body().sequence+1
        return act===undefined?api.walkIntent(tabs[name],{sequence,mx,mz}):api.stepIntent(tabs[name],{sequence,mx,mz,act}) },
      press:()=>api.windUp(tabs[name],{...seq(),ax:1_000_000,az:0,strafe:0}),
      swing:()=>api.swingIntent(tabs[name],{...seq(),ax:1_000_000,az:0,strafe:0}),
      shoot:()=>api.shootIntent(tabs[name],{...seq(),ax:1_000_000,ay:0,az:0}),
      bash:()=>api.bashIntent(tabs[name],{...seq(),ax:1_000_000,az:0}),
      act:()=>api.actionIntent(tabs[name],{...seq(),choice:0}),
      guard:(blocking=true)=>api.setGuard(tabs[name],{blocking,ax:0,az:1_000_000}),
      set(at) {
        const cell={x:walk.cellOf(at.x),z:walk.cellOf(at.z)}
        db.player.identity.update({...me(),...cell,health:20})
        db.explorer.identity.update({...db.explorer.identity.find(who),...cell,readyAt:0n,downUntil:0n})
        db.motion.identity.update({...c.body(),y:0,vy:0,crouch:false,grip:0,...at}); load(who)
      },
      hold(...defs) {
        const p=tabs[name], back={...c.body()}
        for (const i of [...db.item.iter()]) if (i.owner===who.toHexString()) api.dropItem(p,{itemId:i.id})
        for (const def of defs) {
          const it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it,'a '+def+' on the ground')
          c.set({x:it.x,z:it.z})
          api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:def==='shield'?'kit0.offHand':'kit0.mainHand'})
        }
        if (defs.length) api.setDrawn(p,{drawn:true})
        c.set({x:back.x,z:back.z,y:back.y})
      },
      leave:()=>api.leave(tabs[name]),
      open:()=>{ tabs[name]=client(who); stamp(); return tabs[name] },
    }
    return c
  }
  const npc=camp=>{
    const row=[...db.campUnit.iter()].find(u=>u.camp===camp)?.key; assert.ok(row,camp+' sent its fighter')
    const key='npc:'+row, act=intent=>perform(now(),characterOf(now(),key),intent)
    return {key,name:'an NPC',body:()=>db.npcBody.key.find(row),act,
      walk:(mx,mz,bits)=>act({act:'walk',mx,mz,bits}),
      press:()=>act({act:'swing',ax:1_000_000,az:0,press:true}), swing:()=>act({act:'swing',ax:1_000_000,az:0}),
      shoot:()=>act({act:'shoot',ax:1_000_000,ay:0,az:0}),
      set(at) {
        db.npc.key.update({...db.npc.key.find(row),x:walk.cellOf(at.x),z:walk.cellOf(at.z),health:20})
        db.npcBody.key.update({...db.npcBody.key.find(row),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,...at})
      },
      hold(weapon) { db.npcBody.key.update({...db.npcBody.key.find(row),equipment:weapon??''}) }}
  }
  const swings=c=>c.key.startsWith('player:')?db.swing.identity.find(id(c.name))?.seq??0:db.attack.key.find(c.key)?.phase==='strike'?1:0
  return {api,db,tabs,tick,A:player('A'),B:player('B'),E:npc('ember'),T:npc('tide'),
    attack:c=>db.attack.key.find(c.key),armed:c=>db.attack.key.find(c.key)?.phase==='release',swings,shots:()=>[...db.projectile.iter()].length,
    clock:()=>clock,until:c=>db.sprint.key.find(c.key)?.until}
}
const on=room(game), {A,B,E,T}=on
B.set({x:-6,z:-6}); T.set({x:-6,z:6})
const at=c=>{ const {x,z,y,vy,crouch,grip}=c.body(); return {x,z,y,vy,crouch,grip} }
// A sprinting tick for both, from where they stand.
const start={x:-4,z:2}
const RUN=[1000,0,SPRINT]
assert.deepEqual(game.api.sprintRulesView(on.tabs.B),[{speed:SPEED,recovery:RECOVERY}],'every client gets the numbers')

// Both walk the same way from the same spot: each as if the other weren't there.
const without=(other,act)=>{
  const table=other===E?on.db.npc.key:on.db.player.identity, there=other===E?table.find(E.body().key):other.me()
  table.update({...there,x:there.x+900}); act(); table.update(there)
}

// 1. Speed, the same for both, and back to walking.
A.set(start); E.set(start)
const path1=[RUN,RUN,RUN,[1000,0,0],[1000,0],[0,0,SPRINT],[0,1000,SPRINT|JUMP],...repeat(16,[0,1000,SPRINT]),[1000,0,SPRINT|DUCK],[0,0,0]]
let before=at(A)
path1.forEach((input,i)=>{
  on.tick(); without(E,()=>A.walk(...input)); without(A,()=>E.walk(...input))
  const p=at(A)
  assert.deepEqual(at(E),p,'tick '+i)
  if (i<3) assert.equal(p.x,quantize(before.x+SPEED*TICK_SECONDS))
  if (i===3||i===4) assert.equal(p.x,quantize(before.x+STEP),'walking again at once')
  if (i===5) assert.deepEqual(p,before,'standing with the key held')
  before=p
})
assert.throws(()=>A.walk(0,0,128),/Invalid walk/)
notes.push('speed, release and stop, the same for an NPC')

// 2. Refused during and after, and nothing kept; working again as it ends.
// The slime stands east of the start: next to it the old primary action lands.
const slime=()=>on.db.entity.roomId.find('alpha')
assert.ok(slime(),'the room has its creature')
const rest=(...them)=>{ for (let i=0; i<60; i++) on.tick()
  on.db.projectile&&[...on.db.projectile.iter()].forEach(p=>on.db.projectile.delete(p))
  for (const c of them) { on.db.attack.key.delete(c.key); c.set(start) } }
const deeds={
  press:{hold:'sword',did:c=>on.armed(c)},
  swing:{hold:'sword',did:c=>on.armed(c)},
  shoot:{hold:'bow',did:()=>on.shots()>0},
}
for (const c of [A,E]) for (const [deed,{hold,did}] of Object.entries(deeds)) {
  const label=deed+' by '+c.name
  c.hold(hold); rest(c)
  on.tick(); c.walk(...RUN); c[deed](); assert.ok(!did(c),label+' as it sprints')
  on.tick(); c.walk(...RUN)
  const last=on.clock()
  assert.equal(on.until(c),last+RECOVERY,'the recovery runs from the last sprinting tick')
  // Walking, standing or sending nothing at all, it runs out by itself.
  while (on.clock()+TICK_MICROS<last+RECOVERY) {
    on.tick(); if (on.clock()%100_000n===0n) c.walk(1000,0,0)
    c[deed](); assert.ok(!did(c),label+' '+(on.clock()-last)+' µs after')
  }
  for (let i=0; i<20; i++) { on.tick(); assert.ok(!did(c),label+': a refused one never starts later') }
  // The same again, and this time asked for on the tick it ends.
  c.walk(...RUN)
  for (let t=0n; t<RECOVERY; t+=TICK_MICROS) { assert.ok(!did(c)); on.tick() }
  c[deed](); assert.ok(did(c),label+' as the recovery ends')
}
// A person's action numbers go on through it: a refused one is used up, as any other is.
{
  A.hold('sword'); rest(A); on.tick(); A.walk(...RUN)
  const seq=A.me().actionSeq; A.press(); assert.equal(A.me().actionSeq,seq+1)
}
// The kick, the shield bash and the old primary action, on the slime itself.
for (const [deed,holding] of [['bash',['mace']],['bash',['mace','shield']],['act',['mace']]]) {
  // The fixture leaves swords and a shield about; the mace hits as a sword does.
  if (!A.maced) { on.db.item.insert({...[...on.db.item.iter()].find(i=>!i.owner),id:9001n,def:'mace',x:0,z:0}); A.maced=true }
  A.hold(...holding); rest(A)
  const s=slime(), beside={x:s.x-1,z:s.z}
  on.db.entity.roomId.update({...s,health:7})
  const lease=()=>on.db.explorer.identity.find(on.tabs.A.sender).readyAt
  const label=deed+' with '+holding
  A.set({x:beside.x-.45,z:beside.z}); on.tick(); A.walk(...RUN)
  const last=on.clock()
  if (holding[1]) { A.guard(); assert.ok(!A.stance().blocking,'no shield goes up') }
  while (on.clock()<last+RECOVERY) { A[deed](); assert.deepEqual([lease(),slime().health],[0n,7],label); on.tick() }
  if (holding[1]) { A.guard(); assert.ok(A.stance().blocking,'the shield goes up again') }
  A[deed](); assert.ok(lease()>on.clock(),label+' after')
  if (deed==='act') assert.equal(slime().health,6)
  A.guard(false); on.db.entity.roomId.update({...slime(),x:s.x,z:s.z,health:7})
}
// Work: an axe or a hammer stroke is an act like the rest (towns).
{
  rest(E); on.tick(); E.walk(...RUN)
  const rows=JSON.stringify([...on.db.npcBody.iter()],(_,v)=>typeof v==='bigint'?String(v):v)
  E.act({act:'work',x:0,z:0,kind:'chop'})
  assert.equal(JSON.stringify([...on.db.npcBody.iter()],(_,v)=>typeof v==='bigint'?String(v):v),rows)
}
notes.push('no swing, shot, bash, kick, primary action or guard during it or for 0.35 s, and none kept')

// 3. Starting one gives up what was readied.
for (const c of [A,E]) {
  c.hold('sword'); rest(c)
  const swung=on.swings(c)
  c.press(); c.press(); on.tick()
  assert.equal(on.attack(c).phase,'release'); assert.equal(on.attack(c).queued,1,'and one buffered')
  c.walk(1000,0,0); assert.ok(on.armed(c),'walking keeps it')
  c.walk(...[1000,0,SPRINT|DUCK]); assert.ok(on.armed(c),'and so does the key held in a crouch')
  c.walk(0,0,0); on.tick(); c.walk(...RUN)
  assert.equal(on.attack(c).phase,'cancel','a sprint drops it, and the room sees it go')
  for (let i=0; i<40; i++) { on.tick(); assert.ok(!on.armed(c)&&on.swings(c)===swung) }
  // One that has already struck keeps its row and its recovery; the press buffered behind it goes.
  c.press(); for (let i=0; i<4; i++) on.tick()
  assert.equal(on.attack(c).phase,'strike'); c.press(); assert.equal(on.attack(c).queued||on.attack(c).startsAt>on.clock(),true)
  c.walk(...RUN)
  for (let i=0; i<40; i++) { on.tick(); assert.ok(!on.armed(c)) }
}
{
  A.hold('bow'); rest(A); A.shoot(); assert.equal(on.shots(),1)
  A.walk(...RUN); assert.equal(on.shots(),1,'an arrow already loosed flies on')
  A.hold('sword','shield'); rest(A); A.guard(); assert.ok(A.stance().blocking)
  on.tick(); A.walk(1000,0,0); assert.ok(A.stance().blocking,'walking keeps the shield up')
  A.walk(...RUN); assert.ok(!A.stance().blocking,'sprinting lowers it')
  assert.equal(on.db.guard.identity.find(on.tabs.A.sender),undefined)
}
notes.push('starting one drops a wind-up, a buffered press and a raised shield')

// 4. A connection that goes away. Leaving and coming straight back, or taking
// over in another tab, keeps what is left of the recovery and no more.
{
  A.hold('sword'); rest(A); on.tick(); A.walk(...RUN)
  const until=on.until(A), sword=()=>on.api.setDrawn(on.tabs.A,{drawn:true})
  A.leave(); on.tick(); on.api.joinRoom(A.open(),{roomId:'alpha',intent:'resume'}); sword()
  A.press(); assert.ok(!on.armed(A),'coming back is no way out of it')
  on.tick(); on.api.playHere(A.open(),{roomId:'alpha'}); sword()
  A.press(); assert.ok(!on.armed(A),'nor is another tab')
  assert.equal(on.until(A),until)
  while (on.clock()<until) on.tick()
  A.press(); assert.ok(on.armed(A),'and it ends when it would have')
  // Back much later, it walks and swings as anyone does.
  rest(A); A.walk(...RUN); A.leave(); for (let i=0; i<40; i++) on.tick()
  on.api.joinRoom(A.open(),{roomId:'alpha',intent:'resume'}); sword()
  A.press(); assert.ok(on.armed(A))
}
// Rows whose time is up go when somebody new starts.
rest(A,E); T.walk(...RUN); assert.deepEqual([...on.db.sprint.iter()].map(r=>r.key),[T.key])
notes.push('input that stops, a closed tab and another tab')

// 5. Without the hook.
const plain=room(build('off'))
assert.deepEqual(plain.api.sprintRulesView(plain.tabs.A),[])
{
  const {A,E}=plain
  for (const c of [A,E]) {
    plain[c===A?'E':'A'].set({x:-4,z:8})
    c.hold('sword'); c.set(start); plain.tick(); c.press(); c.walk(...RUN)
    assert.equal(c.body().x,quantize(start.x+STEP),'it walks'); assert.ok(plain.armed(c),'and may swing')
  }
  assert.equal([...plain.db.sprint.iter()].length,0)
}
// The same presses and steps in both games, nobody sprinting, tick for tick.
{
  // Fresh rooms, as each attacker's sides alternate from its first swing.
  const log=[], game2=build('on',HOOK), plain2=room(build('off'))
  for (const r of [room(game2),plain2]) {
    const lines=[]
    for (const c of [r.A,r.E]) { c.hold('sword'); for (let i=0; i<60; i++) r.tick(); r.db.attack.key.delete(c.key); c.set(start) }
    const zero=r.clock()
    for (let i=0; i<120; i++) {
      r.tick()
      for (const c of [r.A,r.E]) {
        c.walk(...[[1000,0,0],[0,1000,JUMP],[-1000,0,DUCK],[0,-1000,HOLD]][i%4])
        if (i%7===0) c.press()
        const a=r.attack(c), {x,z,y}=c.body()
        lines.push([i,x,z,y,a?.phase,a&&String(a.startsAt>zero?a.startsAt-zero:0),a?.queued,a?.side].join())
      }
    }
    log.push(lines)
  }
  assert.ok(log[0].some(l=>l.includes('strike'))); assert.deepEqual(log[0],log[1])
}
// Numbers a game may not have.
for (const [hook,why] of [['{speed:4, recoveryMicros:0n}',/sprint\.speed/],['{speed:7, recoveryMicros:0n}',/sprint\.speed/],
  ['{speed:6, recoveryMicros:6_000_000n}',/sprint\.recoveryMicros/]]) assert.throws(()=>build('bad',hook),why)
// No recovery at all still keeps hands off weapons until the next tick is due.
{
  const r=room(build('short','{speed:6, recoveryMicros:0n}')), c=r.A
  c.hold('sword'); c.set(start); r.tick(); c.walk(...RUN); c.press(); assert.ok(!r.armed(c))
  r.tick(); c.press(); assert.ok(r.armed(c))
}
assert.ok(WALKING===4&&TICK_MICROS===50_000n)
notes.push('unchanged without the hook and for anyone not sprinting')
console.log('PASS sprint: '+notes.join('; '))
