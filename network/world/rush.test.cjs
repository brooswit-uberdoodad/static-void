// Sprints that build up speed (walk.ts paced and run, skills.ts, rules.ts
// sprint without a speed). First walk.ts and bodies.ts over hand-built cube
// columns: how fast, by which skill, what a turn costs, what ends it, and that
// what stops a walk stops a sprint at any speed there may be. Then the module's
// real reducers on in-memory tables:
//   1. a player goes by the game's skills and an NPC by its pack's, none unless
//      it says so, and with the same skills both land in the same places;
//   2. what a client is told (sprint_rules, sprint_skills, my_sprint) lands it
//      in the same place, from the start or from any tick in between;
//   3. letting go, standing, a knockdown, silence and leaving end it;
//   4. no attack during it or in the recovery after it, however fast it is, nor
//      in a wallrun on the same key;
//   5. numbers a game or a pack may not have are refused as the module loads.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/rush.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives ticks the C# StaticVoidBodies.Run must match
// exactly (tools/world/WalkParity.cs).
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')
const casesOut=process.argv[2]

const world=__dirname, RECOVERY=350_000n
// block-rules.ts with a timed sword and two camps far off, as sprint.test.cjs
// has them. rules: what else the game says; ember, tide: what else each camp's fighter has.
function build(name,rules,{ember,tide}={}) {
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'rush-'+name+'-'))
  let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
  const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
  edit("cleave?:number}>","cleave?:number, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>")
  edit("sword: {hand:'one', equipment:'sword'}","sword: {hand:'one', equipment:'sword', swing:{windupMicros:200_000n, activeMicros:150_000n, recoveryMicros:350_000n}}")
  edit("mace: {hand:'one', equipment:'sword', impact:1}","mace: {hand:'one', equipment:'sword', impact:1, swing:{windupMicros:200_000n, activeMicros:150_000n, recoveryMicros:350_000n}}")
  fs.writeFileSync(path.join(out,'rules.ts'),fixture+'\n'+rules+'\n')
  const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
  const wave=(creature,more)=>[{creature,equipment:'sword',count:1,health:20,...more}]
  pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
    {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
  pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave:wave('runner',ember),first:1,every:3600,cap:1},
    {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave:wave('plodder',tide),first:1,every:3600,cap:1}]
  fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
  require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),
    catalog:path.join(world,'fixtures/tower-tiles.json')})
  const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','bodies'].map(f=>out+'/src/'+f+'.ts'),
    {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
  const errors=ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
  program.emit()
  return {...require('./test-module.cjs')(out),bodies:require(out+'/check/bodies.js')}
}
const BUILDS=`export const sprint = {recoveryMicros:${RECOVERY}n};`
const PLAYERS={sprint:1,acceleration:0,juke:0}, ZERO={sprint:0,acceleration:0,juke:0}, MOST={sprint:10,acceleration:10,juke:10}
const game=build('on',BUILDS+' export const skills = {sprint:1, wallrun:3};',{ember:{skills:{sprint:1,wallrun:3}}})
const {walk,bodies}=game
const {move,quantize,heading,turn,rampSeconds,turnLoss,sprintTop,farthest,sprinted,ran,cellOf,topOf,heightOf,
  rideOf,RUN,SLIDE,SPRINT,JUMP,DUCK,HOLD,STEP,SPEED,RADIUS,PACE,STEP_UP,TICK_MICROS,TICK_SECONDS}=walk
const {CLEAR,other}=bodies
const notes=[]
const near=(a,b,by=1/1024)=>Math.abs(a-b)<by

// ---- The numbers ----
assert.deepEqual([0,1,3].map(rampSeconds),[4,2,1],'4 * ((4 / (1 + skill)) / 4) seconds')
assert.deepEqual([0,1,2.5].map(sprintTop),[2,3,4.5])
// speed -= degrees / (15 * (1 + juke) * tick seconds)
assert.ok(near(turnLoss(90,0),120,1e-9)&&near(turnLoss(90,1),60,1e-9)&&near(turnLoss(1.5,0),2,1e-9)&&turnLoss(0,0)===0)
for (const bad of [-1,-100,NaN,Infinity,undefined]) assert.deepEqual([rampSeconds(bad),turnLoss(3,bad),sprintTop(bad)],[4,turnLoss(3,0),2],'as if it were 0: '+bad)
assert.deepEqual([[0,1000],[1000,0],[0,-1000],[-1000,0],[707,707]].map(([x,z])=>heading(x,z)),[0,90000,180000,-90000,45000])
assert.deepEqual([[0,90000],[90000,0],[179000,-179000],[-179000,179000],[180000,-180000],[-90000,90000],[-170000,100000]].map(([a,b])=>turn(a,b)),
  [90,90,2,2,0,180,90],'the short way round')
notes.push('the numbers')

// ---- walk.ts and bodies.ts on their own ----
const cases=[], seen={ran:0,legs:0,air:0,met:0,floor:0,top:0,up:0}
const none=()=>false, open=()=>undefined
const boxed=(x,z)=>x>=-10&&x<=30&&z>=-10&&z<=10
const act=(w,a)=>({x:w.x,z:w.z,y:w.y,vy:w.vy,crouch:w.crouch,grip:w.grip??0,...a})
// Ticks of [mx, mz, act], recorded for the C# copy unless keep is false.
function run(columns,start,inputs,{skills=PLAYERS,turnRate,step=0,solid=none,others,slopes,wallrun,hands=true,keep=true}={}) {
  const lines=['case','sprint '+step], all=columns, walls=solid
  if (skills) lines.push('skills '+[skills.sprint,skills.acceleration,skills.juke,turnRate??15].join(' '))
  // What the cases can say: one box of cells, open ground past it.
  columns=(x,z)=>boxed(x,z)?all(x,z):undefined; solid=(x,z)=>boxed(x,z)&&walls(x,z)
  if (slopes) lines.push('steep 1')
  if (!hands) lines.push('hands 0')
  if (wallrun) { const {ticks,damper,jump:j}=wallrun; lines.push('wr '+ticks+' '+damper,['wj',j.up,j.out,j.push,j.grace].join(' ')) }
  for (let x=-10; x<=30; x++) for (let z=-10; z<=10; z++) {
    if (solid(x,z)) lines.push('b '+x+' '+z)
    if (slopes) lines.push(['g',x,z,...slopes.corners(x,z)].join(' '))
    const c=columns(x,z)
    if (!c) continue
    lines.push('col '+x+' '+z+' '+c.base)
    for (const s of c.spans) lines.push(s.ramp ? ['rp',x,z,s.lo,s.hi,s.ramp.x,s.ramp.z,s.ramp.dx,s.ramp.dz].join(' ')
      : 'sp '+x+' '+z+' '+s.lo+' '+s.hi+(s.climb?' '+s.climb:''))
  }
  for (const o of others??[]) lines.push(['o',o.x,o.z,o.y,o.height,o.base??'open'].join(' '))
  let w={x:0,z:0,y:0,vy:0,crouch:false,grip:0,...start}
  const say=w=>[w.x,w.z,w.y,w.vy,w.crouch?1:0,w.grip??0,w.wallran??0,w.kick??0,w.ride??0,w.pace??0,w.way??0,w.feathered??0,w.speed??0,w.course??0].join(' ')
  lines.push('w '+say(w))
  const path=[]
  for (const [mx,mz,bits] of inputs) {
    const was=w; let legs=0
    w=walk.run(was,mx,mz,bits,{step,skills,turnRate},(from,act,far,mx,mz)=>{
      legs++
      const one=(mx,mz,act)=>move(from,mx,mz,act,solid,columns,hands,far,slopes?.at,wallrun)
      return others?bodies.among(from,mx,mz,act,one,others,columns,far,0):one(mx,mz,act)
    })
    w={...w,grip:w.grip??0}
    lines.push('ru '+[mx,mz,bits].join(' ')+' '+say(w))
    const sprint=sprinted(was,w,mx,mz,bits), used=(w.wallran??0)-(was.wallran??0)
    path.push({...w,ran:sprint,busy:ran(was,w,mx,mz,bits),used,legs,far:Math.hypot(w.x-was.x,w.z-was.z)})
    if (sprint) { seen.ran++; if (legs>1) seen.legs++; if (w.vy) seen.air++; if (w.y>was.y&&!w.vy) seen.up++
      assert.ok(!skills||w.pace>=1.5*PACE||bits&DUCK&&was.vy===0,'slower than a sprint starts: '+w.pace); if (was.pace>w.pace&&w.pace===1.5*PACE) seen.floor++; if (skills&&w.pace===sprintTop(skills.sprint)*PACE) seen.top++ }
    if (others&&others.some(o=>Math.hypot(o.x-w.x,o.z-w.z)<CLEAR+.05)) seen.met++
  }
  if (keep) cases.push(lines.join('\n'))
  return path
}
const repeat=(n,input)=>Array.from({length:n},()=>input)
const EAST=[1000,0,SPRINT], times=w=>(w.pace??0)/PACE
const wayTo=(dx,dz)=>{ const n=Math.hypot(dx,dz); return [Math.round(dx/n*1000),Math.round(dz/n*1000),SPRINT] }
{
  // Everybody starts at 1.5 times walking and gets to their top in their own time, exactly there.
  for (const [skills,top,ticks] of [[ZERO,2,80],[PLAYERS,3,80],[{...PLAYERS,acceleration:1},3,40],[{...ZERO,acceleration:3},2,20],
    [{sprint:-5,acceleration:NaN,juke:-1},2,80],[MOST,12,Math.ceil(80/11)]]) {
    const p=run(open,{x:-9.5},repeat(ticks+4,EAST),{skills})
    assert.equal(times(p[0]),1.5); assert.ok(near(p[0].x+9.5,1.5*STEP),'and goes that far')
    for (let i=1; i<ticks; i++) assert.ok(p[i].pace>p[i-1].pace)
    assert.ok(near(times(p[1])-1.5,(top-1.5)*TICK_SECONDS/rampSeconds(skills.acceleration),1e-6))
    assert.ok(times(p[ticks-1])<top); assert.deepEqual([p[ticks],p.at(-1)].map(times),[top,top],'the top after '+ticks+' ticks')
    assert.ok(near(p.at(-1).far,top*STEP)); assert.ok(p.every(w=>w.ran&&w.legs===Math.max(1,Math.ceil(times(w)*STEP/.325))))
  }
  // In cells per second: 6 to 8 with no skills, and 6 to 12 for a player of a game that gives them sprint 1.
  assert.deepEqual([1.5*SPEED,sprintTop(0)*SPEED,sprintTop(1)*SPEED],[6,8,12])
  // Ordinary walking is what it was, whatever the skills.
  const strolls=[ZERO,PLAYERS,MOST].map(skills=>run(open,{},[[1000,0,0],[0,-1000,0],[707,707,DUCK],[500,0,0]],{skills}).map(w=>act(w)))
  assert.deepEqual(strolls[1],strolls[0]); assert.deepEqual(strolls[2],strolls[0]); assert.equal(strolls[0][0].x,quantize(STEP))
  notes.push('the ramp at 0 and more sprint and acceleration')
}
{
  // Turning, from the top. One degree a tick costs a player of no juke 1.33 times walking.
  const fast={pace:3*PACE,way:90000}, way=d=>[Math.round(Math.sin(d*Math.PI/180)*1000),Math.round(Math.cos(d*Math.PI/180)*1000),SPRINT]
  const gain=(3-1.5)*TICK_SECONDS/4
  for (const [skills,juke] of [[PLAYERS,0],[{...PLAYERS,juke:1},1],[{...PLAYERS,juke:3},3]]) {
    const [mx,mz]=way(89), degrees=turn(90000,heading(mx,mz))
    assert.ok(near(degrees,1,.06))
    assert.ok(near(times(run(open,fast,[[mx,mz,SPRINT]],{skills})[0]),3+gain-degrees/(15*(1+juke)*TICK_SECONDS),1e-5),'juke '+juke)
  }
  // The game may make it gentler: 45 degrees a tick at a rate of 900 cost what 0.75 do at 15.
  assert.ok(near(times(run(open,fast,[way(45)],{turnRate:900})[0]),3+gain-1,2e-3)); assert.ok(near(times(run(open,fast,[way(89)],{turnRate:30})[0]),3+gain-2/3,.05))
  // At 15 a turn of two degrees in one tick is already the whole of it.
  assert.equal(times(run(open,fast,[way(88)])[0]),1.5)
  // Never under where it started, however far; straight on again it builds up from there.
  for (const d of [80,45,0,-90,-179]) assert.equal(times(run(open,fast,[way(d)])[0]),1.5)
  const back=run(open,{...fast,x:9},[[-1000,0,SPRINT],...repeat(6,[-1000,0,SPRINT])])
  assert.ok(near(back[0].far,1.5*STEP),'faster than it walks'); back.slice(1).forEach((w,i)=>assert.ok(near(times(w),1.5+gain*(i+1),1e-5)))
  // Across the seam at due south the short way is what counts.
  const seam=run(open,{pace:3*PACE,way:heading(10,-1000)},[[-10,-1000,SPRINT]],{skills:{...PLAYERS,juke:3}})[0]
  assert.ok(near(times(seam),3+gain-turn(heading(10,-1000),heading(-10,-1000))/3,1e-5)&&times(seam)>2.5)
  // A stick pushed less far the same way is no turn, nor is the wall or the person that shoves it aside.
  assert.equal(times(run(open,fast,[[500,0,SPRINT]])[0]),3)
  const wall=(x)=>({base:0,spans:x===4?[{lo:0,hi:9}]:[]})
  const along=run(wall,{x:3,pace:3*PACE,way:heading(900,435)},repeat(12,[900,435,SPRINT]))
  assert.ok(along.at(-1).z>1.5&&along.every(w=>times(w)===3),'slid along a wall at full speed')
  notes.push('turning at each juke, the short way round')
}
{
  // No turn takes a sprint under the 1.5 it starts at: the hardest there is, in one tick or in every tick for ten
  // seconds, at any skills and at any rate a game may set.
  const WEST=[-1000,0,SPRINT], from=(pace,to=EAST)=>({pace,way:heading(to[0],to[1])}), least=1.5*PACE
  const gainOf=skills=>Math.floor((sprintTop(skills.sprint)-1.5)*TICK_SECONDS/rampSeconds(skills.acceleration)*PACE+.5)
  for (const skills of [ZERO,PLAYERS,{...PLAYERS,juke:3},{...PLAYERS,acceleration:10},MOST]) for (const turnRate of [1,15,1800,100_000]) {
    const top=sprintTop(skills.sprint)*PACE, gain=gainOf(skills), loss=Math.floor(180/(turnRate*(1+skills.juke)*TICK_SECONDS)*PACE+.5)
    for (const pace of [least,least+1,2*PACE,top]) assert.equal(run(open,from(pace),[WEST],{skills,turnRate})[0].pace,Math.max(least,Math.min(top,pace+gain-loss)),'about from '+pace+' at '+turnRate)
    const spin=run(open,from(top),Array.from({length:200},(_,i)=>i%2?EAST:WEST),{skills,turnRate,keep:false}), round=run(open,from(top),Array.from({length:200},(_,i)=>wayTo(Math.cos(i*2.1),Math.sin(i*2.1))),{skills,turnRate,keep:false})
    for (const p of [spin,round]) assert.ok(p.every(w=>w.ran&&w.pace>=least&&w.far>=1.5*STEP-1/512),'round and round at '+turnRate)
    if (loss>=gain+top-least) assert.ok(spin.every(w=>w.pace===least),'held there all the while'); else if (loss>gain) assert.equal(Math.min(...spin.map(w=>w.pace)),least)
  }
  // The tick the turning ends it builds up from there, as a sprint that starts does.
  const after=run(open,{...from(3*PACE),x:-9},[...repeat(3,WEST),EAST,...repeat(100,EAST)],{keep:false}).slice(3).map(w=>w.pace)
  assert.deepEqual(after,run(open,{x:-9},repeat(101,EAST),{keep:false}).map(w=>w.pace)); assert.equal(after.at(-1),3*PACE)
  // By hand, at 1800, where 9 degrees in a tick cost a tenth: well over it, just over it and at it.
  const nine=wayTo(Math.cos(Math.PI/20),Math.sin(Math.PI/20))
  for (const [pace,next] of [[2,1.91875],[1.6,1.51875],[1.55,1.5],[1.5,1.5]]) assert.ok(near(times(run(open,from(pace*PACE),[nine],{turnRate:1800})[0]),next,1e-3),'from '+pace)
  // A speed under it, as a server from before this rule may have kept, is there from the next sprinting tick, turning or not.
  for (const skills of [ZERO,PLAYERS,MOST]) for (const pace of [1,PACE/2,PACE,1_499_999]) {
    const [first,second]=run(open,from(pace),[EAST,EAST],{skills}).map(w=>w.pace), gain=gainOf(skills)
    assert.equal(first,Math.max(least,pace+gain)); assert.equal(second,Math.min(sprintTop(skills.sprint)*PACE,first+gain)); assert.equal(run(open,from(pace),[WEST],{skills})[0].pace,least)
  }
  notes.push('never under 1.5, however hard and long it turns')
}
{
  // Any tick that is none ends it: let go, standing, on a wall. The next starts over.
  const top={pace:3*PACE,way:90000}
  for (const stop of [[1000,0,0],[0,0,SPRINT],[0,0,0]]) {
    const p=run(open,top,[EAST,stop,[1000,0,0],EAST])
    assert.deepEqual(p.map(times),[3,0,0,1.5],'ended by '+stop); assert.equal(p[1].way??0,0)
  }
  // Ducked, it goes on as a slide (skid.test.cjs) that slows by itself, and is over with that.
  { const p=run(open,top,[EAST,[1000,0,SPRINT|DUCK],[1000,0,0],EAST]); assert.equal(p[1].pace,p[0].speed-.075*PACE); assert.ok(near(times(p[1]),2.925,1e-3)); assert.deepEqual([0,2,3].map(i=>times(p[i])),[3,0,1.5]); assert.ok(p[1].crouch&&!p[1].ran&&!p[2].crouch) }
  const ledge=x=>({base:0,spans:x>=2?[{lo:0,hi:3}]:[]}), ladder=x=>({base:0,spans:x===2?[{lo:0,hi:5,climb:15}]:[]})
  for (const columns of [ledge,ladder]) {
    const inputs=held=>[[1000,0,JUMP|HOLD|held],...repeat(60,[1000,0,HOLD|held])], from={x:1.5-RADIUS,...top}
    const grips=p=>p.filter(w=>w.grip>0).map(w=>[w.grip,w.y,w.vy])
    const keyed=run(columns,from,inputs(SPRINT)), plain=run(columns,from,inputs(0))
    assert.ok(grips(keyed).length>3); assert.deepEqual(grips(keyed),grips(plain),'hands go at their own speed')
    assert.ok(keyed.every(w=>!w.grip||w.grip<0||!w.pace),'and it is over')
  }
  // A jump carries it and it goes on building up; a game of one speed keeps no pace.
  const hop=run(open,{x:-9},[[1000,0,SPRINT|JUMP],...repeat(20,EAST)])
  assert.ok(hop.every(w=>w.ran)&&hop.some(w=>w.vy)&&times(hop.at(-1))>times(hop[0])&&hop.at(-1).vy===0)
  const flat=run(open,{},repeat(5,EAST),{skills:null,step:.3})
  assert.ok(flat.every(w=>w.ran&&!w.pace&&w.legs===1&&near(w.far,.3)))
  notes.push('what ends it, and hands, jumps and a game of one speed as before')
}

{
  // The same key wallruns (wallrun.test.cjs), at any speed and without one: a
  // tick of several steps is one of falling and uses one tick of the time.
  const wall=x=>({base:0,spans:x===1?[{lo:0,hi:60}]:[]}), beside={x:.5-RADIUS,z:-9,y:40,vy:-1}
  const wallrun={ticks:60,damper:.2,wall:()=>0,jump:{up:7.5,out:6,push:6,grace:3}}, less=({wallran,used,kick,ride,busy,...w})=>w
  const NORTH=[0,1000,SPRINT], OUT=[-1000,0,JUMP], fast={...beside,pace:3*PACE,way:0}
  const slow=run(wall,beside,repeat(20,[0,0,SPRINT]),{wallrun}), quick=run(wall,fast,repeat(20,NORTH),{wallrun})
  assert.ok(slow.every(w=>w.used===1&&w.x===beside.x&&w.z===beside.z&&!w.pace&&!w.ran&&w.busy),'by itself it is no sprint, though it leaves no hand free')
  assert.ok(quick.every((w,i)=>w.used===1&&w.legs===2&&w.ran&&w.busy&&times(w)===3&&near(w.far,3*STEP)&&w.vy===slow[i].vy&&w.y===slow[i].y))
  // It builds up there as on the ground, from the start if there was none before, and doesn't without a way. The crouch key is nothing to it there.
  const start=run(wall,beside,[[0,0,SPRINT],NORTH,NORTH,[0,0,SPRINT],NORTH,[0,1000,SPRINT|DUCK],[0,0,SPRINT|DUCK],NORTH],{wallrun})
  assert.deepEqual(start.map(w=>[times(w)>=1.5,w.used,w.busy]),[0,1,1,0,1,1,0,1].map(n=>[n===1,1,true])); assert.ok(start[2].pace>start[1].pace&&start[5].pace>start[4].pace)
  assert.deepEqual([start[4],start[7]].map(times),[1.5,1.5])
  // Away from any wall it does nothing in the air by itself, nor does Space beside one.
  assert.ok(run(open,beside,repeat(5,[0,0,SPRINT]),{wallrun}).every(w=>!w.used&&!w.busy))
  assert.ok(run(wall,beside,repeat(5,[0,0,JUMP|HOLD]),{wallrun}).every(w=>!w.used&&!w.busy))
  // Space pressed after running along the wall it leaps up and goes on as it is
  // asked to, at a walk, whichever way that is; the run key let go doesn't, nor Space held.
  assert.deepEqual([slow,quick].map(p=>[...new Set(p.map(w=>rideOf(w).state))]),[[SLIDE],[RUN]])
  for (const from of [beside,fast]) for (const [mx,mz] of [[-1000,0],[0,1000],[0,-1000],[1000,0],[700,700],[0,0]]) {
    const p=run(wall,from,[...repeat(5,[0,1000,SPRINT|HOLD]),[mx,mz,JUMP],...repeat(9,[mx,mz,0])],{wallrun})
    const free=run(open,act(p[4]),repeat(10,[mx,mz,0]),{keep:false})
    assert.deepEqual(p.map(w=>w.used),[1,1,1,1,1,20,0,0,0,0,0,0,0,0,0],mx+' '+mz); assert.equal(times(p[5]),0,'and the sprint is over')
    assert.equal(p[5].vy,wallrun.jump.up-1); assert.ok(Math.max(...p.slice(5).map(w=>w.y))>p[4].y+1.1,'up')
    p.slice(5).forEach((w,i)=>assert.ok(near(w.z,free[i].z)&&near(w.x,Math.min(free[i].x,beside.x))&&w.legs===1,'across as without a wall '+[mx,mz,i]))
    const spaced=[...repeat(5,[0,1000,SPRINT|HOLD]),...repeat(5,NORTH)]
    assert.deepEqual(run(wall,from,spaced,{wallrun}),run(wall,from,spaced.map(([x,z])=>[x,z,SPRINT]),{wallrun}),'held, Space has no part in it')
    const let_=run(wall,from,[...repeat(5,NORTH),...repeat(10,[mx,mz,0])],{wallrun}), fell=run(open,act(let_[4]),repeat(10,[mx,mz,0]),{keep:false})
    assert.ok(let_.slice(5).every((w,i)=>!w.used&&w.vy===fell[i].vy&&w.y===fell[i].y&&near(w.z,fell[i].z)),'let go of the run key it only falls on')
  }
  // Pressed after a slide it is carried straight out, whatever it is asked, and falls on.
  for (const [mx,mz] of [[-1000,0],[0,1000],[1000,0],[0,0]]) {
    const p=run(wall,beside,[...repeat(5,[0,0,SPRINT]),[mx,mz,JUMP],...repeat(5,[mx,mz,0]),...repeat(3,NORTH)],{wallrun})
    assert.deepEqual(p.map(w=>w.used).slice(0,7),[1,1,1,1,1,20,0])
    p.slice(5,11).forEach((w,i)=>assert.ok(near(w.x,beside.x-.3*(i+1),1/512)&&w.z===p[4].z&&w.vy<p[4+i].vy&&w.legs===1,'carried out '+i))
    assert.ok(p[11].z>p[10].z&&p[11].x===p[10].x,'then it goes where it is asked to')
  }
  // Turning to face away costs the speed, so it is still in reach of the wall as it leaps; the most agile are gone sooner.
  for (const [skills,least] of [[PLAYERS,2],[ZERO,2],[{...ZERO,juke:10},1]]) {
    const leapt=n=>run(wall,{...beside,pace:2*PACE,way:0},[...repeat(5,NORTH),...repeat(n,[-1000,0,SPRINT]),OUT],{wallrun,skills}).at(-1).used===20
    for (let n=0; n<=least; n++) assert.ok(leapt(n),JSON.stringify(skills)+' '+n+' ticks after it turned')
    assert.ok(!leapt(4))
  }
  // With something in hand it sprints past the wall as if there were none to run on.
  const keys=[...repeat(8,NORTH),...repeat(3,[0,0,SPRINT]),OUT,OUT], full=run(wall,fast,keys,{wallrun,hands:false})
  assert.deepEqual(full.map(less),run(wall,fast,keys).map(less)); assert.ok(full.every(w=>!w.used)&&!full[9].busy)
  notes.push('wallruns and leaps at every speed, and with no way asked for')
}

// What stops a walk stops it at any speed, the engine's most (48 cells per second) included.
const FAST=[[PLAYERS,3],[{...PLAYERS,sprint:4},6],[MOST,12]]
assert.equal(farthest({step:0,skills:MOST}),12*STEP); assert.equal(farthest({step:.3}),.3)
const going=(top,[mx,mz])=>({pace:top*PACE,way:heading(mx,mz)})
{
  const thin=x=>({base:0,spans:x===4?[{lo:0,hi:9}]:[]}), high=x=>({base:0,spans:x===4?[{lo:1,hi:9}]:[]}), curb=x=>({base:0,spans:x===4?[{lo:0,hi:.75}]:[]})
  for (const [skills,top] of FAST) for (const from of [0,.11,.23,.37,.49]) {
    // One cell of cubes, one that starts at head height, one solid tile, a curb: head on, slanted and in the air.
    for (const [columns,solid] of [[thin,none],[high,none],[open,x=>x===4],[curb,none]]) for (const to of [wayTo(1,0),wayTo(1,.3)]) for (const jump of [0,JUMP]) {
      const p=run(columns,{x:from,...going(top,to)},[[to[0],to[1],SPRINT|jump],...repeat(11,to)],{skills,solid,keep:from===.23})
      const over=columns===curb&&jump
      if (!over) assert.ok(p.every(w=>w.x<=3.5-RADIUS+1/1024),'through a wall at '+top)
      if (!over&&!jump) assert.ok(near(p.at(-1).x,3.5-RADIUS)&&p.at(-1).ran,'up against it, still sprinting')
    }
    // Off a roof: the wall below stops it as it falls, and it lands on the ground.
    const roof=x=>({base:0,spans:x<=0?[{lo:0,hi:6}]:x===8?[{lo:0,hi:60}]:[]}), off=run(roof,{x:-2+from,y:6,...going(top,EAST)},[EAST,EAST,[1000,0,SPRINT|JUMP],...repeat(37,EAST)],{skills,keep:from===.23})
    assert.ok(near(off.at(-1).x,7.5-RADIUS)&&off.at(-1).y===0&&off.at(-1).vy===0,'off a roof at '+top)
    // A row of posts to jump into on the way down never holds one inside it.
    const posts=x=>({base:0,spans:x>0&&x%3===0?[{lo:0,hi:1}]:[]})
    for (const w of run(posts,{x:from-3,...going(top,EAST)},repeat(60,[1000,0,SPRINT|JUMP]),{skills,keep:from===.23}))
      if (Math.abs(w.x-Math.round(w.x/3)*3)<.5+RADIUS-1/1024&&Math.round(w.x/3)>0&&boxed(cellOf(w.x),0)) assert.ok(w.y>=1,'inside a post')
  }
  // Stairs up and down: on its feet all the way, as fast as on the flat.
  const rise=(hi,x,z,dx)=>[...(hi>1?[{lo:0,hi:hi-1}]:[]),{lo:hi-1,hi,ramp:{x,z,dx,dz:0}}]
  const stairs=(x,z)=>({base:0,spans:x<1?[]:x<=6?rise(x,x,z,1):x<=9?[{lo:0,hi:6}]:x<=15?rise(16-x,x,z,-1):[]})
  for (const [skills,top] of FAST) for (const from of [0,.13,.31]) {
    const over=run(stairs,{x:from-1,...going(top,EAST)},repeat(Math.ceil(20/(top*STEP)),EAST),{skills})
    assert.ok(over.every(w=>w.vy===0&&w.ran&&near(w.far,top*STEP,1/256)),'over the stairs at '+top)
    assert.ok(Math.max(...over.map(w=>w.y))>=(top<12?6:4)&&over.at(-1).y===0&&over.at(-1).x>16)
  }
  // Into somebody: stopped at contact or past them, never through, at any height of the run.
  for (const [skills,top] of FAST) for (const side of [0,.05,.3,.55]) {
    const others=[other(open,'a',{x:5,z:0},{x:5,z:0,y:0,vy:0,crouch:false})]
    const p=run(open,{z:side,...going(top,EAST)},repeat(30,EAST),{skills,others})
    assert.ok(p.every(w=>Math.hypot(w.x-5,w.z)>=CLEAR-1/2048),'into somebody at '+top)
    if (!side) assert.ok(p.at(-1).x<5&&p.at(-1).x>5-CLEAR-.02,'stopped at contact: '+p.at(-1).x); else if (side>.2) assert.ok(p.at(-1).x>6,'round them')
  }
  notes.push('walls, curbs, tiles, roofs, posts, stairs and people at 12, 24 and 48 cells per second')
}
{
  // Ground too steep to stand on: a ring of it round a flat floor holds a sprint in, and one who gets onto it slides off.
  const height=(x,z)=>Math.max(0,Math.max(Math.abs(x-4),Math.abs(z))-4)*3, corner=(x,z)=>Math.fround(height(x-.5,z-.5))
  const corners=(x,z)=>[corner(x,z),corner(x+1,z),corner(x,z+1),corner(x+1,z+1)]
  const slopes={corners,at:(x,z)=>boxed(x,z)?{y:corner(x,z),steep:game.survey.tooSteep(...corners(x,z),1)}:undefined}
  for (const [skills,top] of FAST) for (const to of [EAST,wayTo(1,.4),wayTo(-1,-1),wayTo(0,1)]) {
    const p=run(open,{x:4,...going(top,to)},repeat(40,to),{skills,slopes})
    assert.ok(p.every(w=>Math.max(Math.abs(cellOf(w.x)-4),Math.abs(cellOf(w.z)))<=5),'up a slope at '+top)
  }
  notes.push('no way up ground too steep')
}
{
  // Seeded running about inside one-cell walls, over stairs, cubes, beams, ladders and past people, keys at random:
  // nobody gets out, into a cube or into anybody.
  let state=77
  const next=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296
  const mixed=(x,z)=>({base:0,spans:x===-9||x===20||z===-9||z===9?[{lo:0,hi:60}]:
    x===3&&Math.abs(z)<=1?[{lo:0,hi:1}]:x===5?[{lo:1.1,hi:2.1}]:x===7&&z===0?[{lo:0,hi:4,climb:15}]:
    z===3&&x>=-4&&x<=-1?[...(x>-4?[{lo:0,hi:x+4}]:[]),{lo:x+4,hi:x+5,ramp:{x,z,dx:1,dz:0}}]:z===3&&x>=0&&x<=2?[{lo:0,hi:4}]:
    x===12&&z<4?[{lo:0,hi:3}]:x>=15&&z>=2?[{lo:0,hi:3}]:[]})
  const crowd=[[1,-5],[9,-3],[9,5],[14,0],[-6,-2]].map(([x,z],i)=>other(mixed,'o'+i,{x,z},{x,z,y:0,vy:0,crouch:false}))
  const wallrun={ticks:60,damper:.5,wall:()=>0,jump:{up:7,out:6,push:8,grace:3}}
  for (const [skills] of [[ZERO],[{...ZERO,acceleration:10,juke:10}],...FAST.map(([s])=>[s]),[{...MOST,juke:0}],[{...PLAYERS,sprint:4,acceleration:10,juke:10}]])
    for (const others of [undefined,crowd]) for (const kept of [true,false]) {
      const inputs=[]; let a=next()*7
      for (let i=0; i<(kept?25:150); i++) {
        a+=next()<.5?(next()-.5)*.2:next()*7
        const held=(next()<.85?SPRINT:0)|(next()<.4?HOLD:0)|(next()<.1?DUCK:0), jump=next()<.4?JUMP:0
        for (let j=0; j<8; j++) inputs.push([Math.round(Math.cos(a)*1000),Math.round(Math.sin(a)*1000),held|(j?0:jump)])
      }
      let was
      for (const w of run(mixed,{x:0,z:-3},inputs,{skills,others,keep:kept,wallrun:kept?undefined:wallrun})) {
        assert.ok(w.x>-8.5&&w.x<19.5&&w.z>-8.5&&w.z<8.5&&w.y>=0,'out of the box: '+JSON.stringify(w))
        const c=mixed(cellOf(w.x),cellOf(w.z)), h=heightOf(w)
        for (const s of c.spans) if (!s.ramp) assert.ok(quantize(s.hi)<=w.y||s.lo>=w.y+h-1e-9,'inside a cube: '+JSON.stringify([was,w]))
        assert.ok(w.far<=farthest({step:0,skills})+1/512,'further than it may go')
        if (others) for (const o of others) if (o.y<w.y+h&&w.y<o.y+o.height) assert.ok(Math.hypot(o.x-w.x,o.z-w.z)>=CLEAR-1/1024,'into somebody: '+JSON.stringify([was,w]))
        was=w
      }
    }
  for (const [what,n] of Object.entries(seen)) assert.ok(n>15,'the runs covered '+what+': '+n)
  notes.push('random runs in a walled yard ('+seen.ran+' sprint ticks, '+seen.legs+' of several steps, '+seen.met+' beside somebody)')
}
if (casesOut) fs.writeFileSync(casesOut,cases.join('\n')+'\n')

// ---- The server ----
function room({api,client,timer,db,survey}) {
  const {perform,characterOf,delay}=api.inside
  const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
  const tabs={A:client(id('A')),B:client(id('B'))}
  let clock=1_000_000n
  const stamp=()=>{ for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch=clock }
  stamp()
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
    const c={key,name,me,body:()=>db.motion.identity.find(who),
      walk:(mx,mz,bits)=>api.stepIntent(tabs[name],{sequence:c.body().sequence+1,mx,mz,act:bits}),
      press:()=>api.windUp(tabs[name],{sequence:me().actionSeq+1,ax:1_000_000,az:0,strafe:0}),
      set(at) {
        const cell={x:cellOf(at.x),z:cellOf(at.z)}
        db.player.identity.update({...me(),...cell,health:20})
        db.explorer.identity.update({...db.explorer.identity.find(who),...cell,readyAt:0n,downUntil:0n})
        db.motion.identity.update({...c.body(),y:0,vy:0,crouch:false,grip:0,...at}); db.rush.key.delete(key); db.momentum.key.delete(key); db.sprint.key.delete(key); db.wallrun.key.delete(key); load(who)
      },
      hold(def) {
        const back={...c.body()}, it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it)
        c.set({x:it.x,z:it.z}); api.pickUp(tabs[name],{itemId:it.id}); api.moveItem(tabs[name],{itemId:it.id,to:'kit0.mainHand'}); api.setDrawn(tabs[name],{drawn:true})
        c.set({x:back.x,z:back.z})
      },
      sees:()=>api.mySprint(tabs[name]),feels:()=>api.myMomentum(tabs[name])}
    return c
  }
  const npc=camp=>{
    const row=[...db.campUnit.iter()].find(u=>u.camp===camp).key, key='npc:'+row, act=intent=>perform(timer(clock),characterOf(timer(clock),key),intent)
    return {key,body:()=>db.npcBody.key.find(row),arm:equipment=>db.npcBody.key.update({...db.npcBody.key.find(row),equipment}),walk:(mx,mz,bits)=>act({act:'walk',mx,mz,bits}),press:()=>act({act:'swing',ax:1_000_000,az:0,press:true}),
      set(at) {
        db.npc.key.update({...db.npc.key.find(row),x:cellOf(at.x),z:cellOf(at.z),health:20})
        db.npcBody.key.update({...db.npcBody.key.find(row),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,...at}); db.rush.key.delete(key); db.momentum.key.delete(key); db.sprint.key.delete(key); db.wallrun.key.delete(key)
      }}
  }
  return {api,db,tabs,tick,id,A:player('A'),B:player('B'),E:npc('ember'),T:npc('tide'),clock:()=>clock,
    armed:c=>db.attack.key.find(c.key)?.phase==='release',rush:c=>db.rush.key.find(c.key),momentum:c=>db.momentum.key.find(c.key),
    down:c=>delay(timer(clock),characterOf(timer(clock),c.key),clock+1_000_000n,clock+1_000_000n)}
}
const r=room(game), {A,B,E,T}=r, start={x:-4,z:2}
B.set({x:-6,z:-6})
const at=c=>{ const {x,z,y,vy,crouch,grip}=c.body(); return {x,z,y,vy,crouch,grip} }
const paceOf=c=>(r.rush(c)?.pace??0)/PACE
{
  // 1. A player by the rules' skills, an NPC by its pack's: the same skills, the same places.
  assert.deepEqual(r.api.sprintRulesView(r.tabs.B),[{speed:6,recovery:RECOVERY}],'every client is told what it starts at')
  assert.deepEqual(r.api.sprintSkillsView(r.tabs.B),[{...PLAYERS,turnRate:15}],'and the players’ skills')
  assert.deepEqual(r.api.wallrunRulesView(r.tabs.B).map(w=>w.seconds),[3],'a wallrun of three seconds is a skill too')
  const inputs=[...repeat(24,EAST),[995,100,SPRINT],[0,1000,SPRINT],[-1000,0,SPRINT],...repeat(20,[-1000,0,SPRINT]),[0,-1000,SPRINT|JUMP],...repeat(18,[0,-1000,SPRINT]),[0,-1000,0],
    [0,0,0],[1000,0,SPRINT],[1000,0,SPRINT|DUCK],[0,0,0],EAST]
  const trail=c=>{ T.set({x:-6,z:6}); (c===A?E:A).set({x:-9,z:-9}); c.set(start); return inputs.map(input=>{ r.tick(); c.walk(...input); return {...at(c),pace:paceOf(c),way:r.rush(c)?.way??0} }) }
  const player=trail(A)
  assert.deepEqual(trail(E),player,'a player and an NPC alike')
  assert.ok(near(player[23].pace,1.5+23*.01875,1e-5)&&player[25].pace===1.5&&player[23].x-player[22].x>6*TICK_SECONDS)
  assert.deepEqual(player.slice(26,30).map(w=>w.pace),[1.5,1.51875,1.5375,1.55625],'and up again from where a sprint starts')
  // The other camp's says nothing: none, whatever players have.
  E.set({x:-9,z:-9}); A.set({x:-9,z:-6}); T.set({...start,x:-7})
  const first=T.body().x; r.tick(); T.walk(...EAST)
  assert.ok(near(T.body().x-first,.3)); assert.equal(paceOf(T),1.5)
  r.db.rush.key.update({...r.rush(T),pace:1_995_000}); for (let i=0; i<3; i++) { r.tick(); T.walk(...EAST) }
  assert.equal(paceOf(T),2,'an NPC of no skill gets to twice its walk and no more')
  notes.push('the same for a player and an NPC, each by its own skills')

  // 2. What a client is told lands it in the same place: from the start, and from the server's row at any tick.
  const [rule]=r.api.sprintSkillsView(r.tabs.A), flat=()=>undefined
  const ahead=(w,[mx,mz,bits])=>walk.run(w,mx,mz,bits,{step:0,skills:rule,turnRate:rule.turnRate},(from,act,far)=>move(from,mx,mz,act,none,flat,true,far))
  const told=()=>{ const [own]=A.sees(); return {...at(A),...own??{}} }
  const clean=w=>({...act(w),pace:w.pace??0,way:w.way??0})
  // On the open ground east of the start, clear of the fixture's cubes.
  A.set(start); const turns=[...repeat(12,EAST),[998,60,SPRINT],...repeat(6,[998,60,SPRINT]),[0,1000,SPRINT],...repeat(10,[0,1000,SPRINT]),[0,0,0],EAST,EAST]
  const server=[told()], shown=[clean(told())]
  for (const input of turns) { r.tick(); A.walk(...input); server.push(told()); shown.push(clean(told())) }
  for (let from=0; from<turns.length; from++) {
    let w=server[from]
    for (let i=from; i<turns.length; i++) { w=ahead(w,turns[i]); assert.deepEqual(clean(w),shown[i+1],'replayed from tick '+from+' at '+i) }
  }
  assert.ok(A.sees().length===1&&B.sees().length===0,'their own alone')
  notes.push('a client replays it from any tick')
}
{
  // 3. What ends it.
  const off=()=>{ E.set({x:-9,z:-9}); T.set({x:-6,z:6}); A.set(start); for (let i=0; i<4; i++) { r.tick(); A.walk(...EAST) } assert.ok(paceOf(A)>1.5) }
  const starts=why=>{ r.tick(); A.walk(...EAST); assert.equal(paceOf(A),1.5,'starts over '+why) }
  // Walking on, what is kept is how fast and where to its feet took it, for a slide to go on with; standing, nothing.
  const walks=why=>{ const row=r.momentum(A); assert.equal(r.rush(A),undefined,why); assert.deepEqual(A.sees(),[],why); assert.ok(near(row.speed/PACE,1,.01)&&row.course===90000,why); assert.deepEqual(A.feels(),[{speed:row.speed,course:row.course}],why) }
  const rests=why=>{ for (const kept of [r.rush(A),r.momentum(A)]) assert.equal(kept,undefined,why); assert.deepEqual([A.sees(),A.feels()],[[],[]],why) }
  off(); r.tick(); A.walk(1000,0,0); walks('let go'); starts('let go')
  off(); r.tick(); A.walk(0,0,SPRINT); rests('standing'); starts('standing')
  // Crouched it slides on, slower by the tick, and is told so too (skid.test.cjs); letting go of both ends it.
  off(); const was=paceOf(A); r.tick(); A.walk(1000,0,SPRINT|DUCK); assert.ok(paceOf(A)>1&&paceOf(A)<was&&A.body().crouch,'sliding'); assert.equal(A.sees()[0].pace,r.rush(A).pace)
  r.tick(); A.walk(1000,0,0); walks('stood up'); starts('after a slide')
  off(); assert.ok(r.momentum(A)); r.down(A); rests('a knockdown'); A.set(start); starts('after a knockdown')
  // Input that comes late goes on; none for half a second is a stop.
  off(); const before=paceOf(A); for (let i=0; i<9; i++) r.tick(); A.walk(...EAST); assert.ok(paceOf(A)>before,'a late tick goes on')
  off(); for (let i=0; i<11; i++) r.tick(); starts('after silence')
  // So is how fast they last went: crouched after it, they set off on no slide.
  off(); for (let i=0; i<11; i++) r.tick(); { const {x}=A.body(); A.walk(0,0,DUCK); assert.ok(A.body().x===x&&A.body().crouch,'silence, then crouched') } rests('silence, then crouched')
  off(); for (let i=0; i<9; i++) r.tick(); { const {x}=A.body(); A.walk(0,0,DUCK); assert.ok(A.body().x>x,'a late crouch slides') }
  off(); r.api.leave(r.tabs.A); assert.deepEqual([r.rush(A),r.momentum(A)],[undefined,undefined],'leaving')
  r.api.joinRoom(r.tabs.A,{roomId:'alpha',intent:'resume'})
  off(); off(); assert.deepEqual([[...r.db.rush.iter()].length,[...r.db.momentum.iter()].length],[1,1])
  notes.push('letting go, standing, crouching, a knockdown, silence and leaving end it')
}
{
  // 4. No attack in it or for the recovery after it, at any pace.
  A.hold('sword'); B.set({x:-9,z:-9})
  for (const c of [A,E]) for (const pace of [1.5*PACE,3*PACE]) {
    (c===A?E:A).set({x:-9,z:9}); for (let i=0; i<30; i++) r.tick()
    r.db.attack.key.delete(c.key); c.set(start); r.tick(); c.walk(...EAST); r.db.rush.key.update({...r.rush(c),pace})
    r.tick(); c.walk(...EAST); c.press(); assert.ok(!r.armed(c),'none as it sprints')
    const last=r.clock()
    while (r.clock()+TICK_MICROS<last+RECOVERY) { r.tick(); c.press(); assert.ok(!r.armed(c),'nor as it recovers') }
    r.tick(); c.press(); assert.ok(r.armed(c),'and one as that ends')
    c.walk(...EAST); assert.ok(!r.armed(c),'which a new sprint drops')
  }
  // Nor in a wallrun on the same key with no way asked for, or for as long after
  // it: hands free, as it takes, and a weapon drawn right after. It is no sprint otherwise.
  const sword=[...r.db.item.iter()].find(i=>i.def==='sword'&&i.owner), arm=(c,on)=>c===A?r.api.setDrawn(r.tabs.A,{drawn:on}):c.arm(on?'sword':'')
  assert.ok(sword)
  const beside={x:-19+.5-RADIUS,z:-28,y:6,vy:-1}, used=c=>r.db.wallrun.key.find(c.key)?.used??0, until=c=>r.db.sprint.key.find(c.key)?.until
  for (const c of [A,E]) for (const bits of [SPRINT,SPRINT|DUCK]) {
    (c===A?E:A).set({x:-9,z:9}); for (let i=0; i<30; i++) r.tick()
    r.db.attack.key.delete(c.key); arm(c,false); c.set(beside)
    r.tick(); c.walk(0,0,HOLD); assert.deepEqual([used(c),until(c)],[0,undefined],'Space alone is neither')
    for (let i=1; i<=4; i++) { r.tick(); c.walk(0,0,bits); assert.deepEqual([used(c),until(c),paceOf(c)],[i,r.clock()+RECOVERY,0]) }
    const last=r.clock(); arm(c,true); c.press(); assert.ok(!r.armed(c),'none on the wall')
    while (r.clock()+TICK_MICROS<last+RECOVERY) { r.tick(); c.walk(0,0,bits); assert.equal(used(c),4); c.press(); assert.ok(!r.armed(c),'nor right after') }
    r.tick(); c.press(); assert.ok(r.armed(c),'and one as that ends')
    // In the open air the key alone takes nothing from it.
    c.walk(0,0,bits); assert.ok(r.armed(c))
  }
  notes.push('no attack in it or for 0.35 s after, a wallrun on the same key included')
}
{
  // Skills no game gave: everybody has none.
  const none=room(build('bare',BUILDS))
  assert.deepEqual(none.api.sprintSkillsView(none.tabs.A),[{...ZERO,turnRate:15}]); assert.deepEqual(none.api.wallrunRulesView(none.tabs.A),[])
  // A gentler turn is the game's to say, and its clients'.
  const mild=room(build('mild',`export const sprint = {recoveryMicros:${RECOVERY}n, turnRate:3600};`))
  assert.equal(mild.api.sprintSkillsView(mild.tabs.A)[0].turnRate,3600)
  const pace=()=>mild.db.rush.key.find(mild.A.key).pace/PACE
  mild.A.set(start); mild.tick(); mild.A.walk(...EAST); mild.db.rush.key.update({...mild.db.rush.key.find(mild.A.key),pace:2*PACE})
  mild.tick(); mild.A.walk(0,1000,SPRINT); assert.ok(near(pace(),2+.5/80-.5,1e-5))
  // A game that names a speed goes at it, whatever its skills, and says nothing of them.
  const flat=room(build('flat',`export const sprint = {speed:6, recoveryMicros:${RECOVERY}n}; export const skills = {sprint:5};`))
  assert.deepEqual(flat.api.sprintSkillsView(flat.tabs.A),[])
  flat.A.set(start); for (let i=0; i<10; i++) { const x=flat.A.body().x; flat.tick(); flat.A.walk(...EAST); assert.ok(near(flat.A.body().x-x,.3)) }
  assert.equal([...flat.db.rush.iter()].length,0)
  // 5. What may not be.
  for (const [rules,camps,why] of [['export const skills = {sprint:-1};',{},/a player skills\.sprint/],['export const skills = {juke:NaN};',{},/a player skills\.juke/],
    ['export const skills = {acceleration:11};',{},/a player skills\.acceleration/],['export const skills = {spint:1} as {};',{},/no skill spint/],
    ['export const skills = {wallrun:3}; export const wallrun = {playerSeconds:3};',{},/wallrun twice/],
    ['export const sprint = {recoveryMicros:0n, turnRate:0};',{},/turnRate/],
    ['',{ember:{skills:{sprint:'1'}}},/sprint/],['',{tide:{skills:{jump:1}}},/no skill jump/]]) assert.throws(()=>build('bad',rules,camps),why)
  notes.push('a game of one speed, and numbers it may not have')
}
console.log('PASS rush: '+notes.join('; '))
