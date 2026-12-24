// Feathering (walk.ts featherTicks, Character.skills): half the gravity in the
// air while jump is held. First walk.ts move() over hand-built walls: how long
// 0, 1 and 3 seconds of it last, up and down, let go and held again, what gives
// the time back and what doesn't, that it is off on the ground and with the
// hands on a ledge or a ladder, and how it goes with a wallrun: a quarter of the
// gravity up a wall, the damper down it, and two times that run out apart. Then
// the module's real reducers on in-memory tables:
//   1. a player with the game's seconds and an NPC whose pack gives it the same
//      are the same tick for tick; an NPC of a pack that says nothing never
//      feathers, nor does a player in a game that says nothing;
//   2. the ticks used are in the player's own view and in no one else's, and go
//      when they land, are put somewhere or leave;
//   3. where falls hurt, a feathered one costs what its own slower speed does;
//   4. numbers a game or a pack may not have are refused as the module loads.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/feather.test.cjs [CASES_OUT]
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
// block-rules.ts with a game's skills, or none, and two camps far off, whose
// fighters have the feather seconds given.
function build(name,skills,{ember,tide}={},hooks='') {
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'feather-'+name+'-'))
  fs.writeFileSync(path.join(out,'rules.ts'),fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')+
    (skills?'\nexport const skills = '+skills+';\n':'')+hooks)
  const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
  const wave=(creature,skills)=>[{creature,equipment:'sword',count:1,health:20,...skills===undefined?{}:{skills}}]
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
  return {...require('./test-module.cjs')(out),bodies:require(out+'/check/bodies.js'),impact:require(out+'/check/impact.js')}
}
const game=build('on','{wallrun:3, feather:3}',{ember:{wallrun:3,feather:3}})
const {walk,bodies}=game
const {move,quantize,wallrunTicks,featherTicks,rideOf,RUN,SLIDE,WALLJUMP_TICKS,LEAP:JUMPS,WALLRUN_DAMPER,SPRINT,JUMP,DUCK,HOLD,GRAVITY,FALL_SPEED,RADIUS,BODY,SPENT,TICK_MICROS,TICK_SECONDS,climbing,hanging,STEPPED}=walk
const notes=[]

// ---- walk.ts on its own ----
const cases=[], seen={up:0,down:0,ducking:0,spent:0,busy:0,both:0,crowded:0,over:0,out:0}
const open=()=>undefined, nothing=()=>0
const boxed=(x,z)=>x>=-8&&x<=20&&z>=-8&&z<=8
// Ticks of [mx, mz, act] with so many seconds of feather and of wallrun,
// recorded for the C# copy; a fourth says whether the hands are free from there
// on. others: who else is there, slopes: the ground's.
function run(columns,start,inputs,{feather=3,wallrun:runs=0,damper=WALLRUN_DAMPER,hands=true,slopes,others,step=0,jump}={}) {
  const lines=['case','hands '+(hands?1:0)]
  const all=columns, ticks=featherTicks(feather), solid=()=>false
  columns=(x,z)=>boxed(x,z)?all(x,z):undefined
  if (slopes) lines.push('steep 1')
  if (step) lines.push('sprint '+step)
  if (runs>0) lines.push('wr '+wallrunTicks(runs)+' '+damper)
  if (runs>0&&jump) lines.push(['wj',jump.up,jump.out,jump.push,jump.grace].join(' '))
  if (ticks) lines.push('fe '+ticks)
  for (let x=-8; x<=20; x++) for (let z=-8; z<=8; z++) {
    if (slopes) lines.push(['g',x,z,...slopes.corners(x,z)].join(' '))
    const c=columns(x,z)
    if (!c) continue
    lines.push('col '+x+' '+z+' '+c.base)
    for (const s of c.spans) lines.push('sp '+x+' '+z+' '+s.lo+' '+s.hi+(s.climb?' '+s.climb:''))
  }
  for (const o of others??[]) lines.push(['o',o.x,o.z,o.y,o.height,'open'].join(' '))
  let w={vy:0,crouch:false,grip:0,z:0,...start}
  const now=w=>[w.x,w.z,w.y,w.vy,w.crouch?1:0,w.grip,w.wallran??0,w.kick??0,w.ride??0]
  const from=w=>['w',...now(w),0,0,w.feathered??0].join(' '), say=w=>[...now(w),w.feathered??0].join(' ')
  lines.push(from(w))
  const wallrun=runs>0?{ticks:wallrunTicks(runs),damper,wall:nothing,jump}:undefined
  const path=[]
  for (const [mx,mz,act,free=hands] of inputs) {
    if (free!==hands) lines.push('hands '+((hands=free)?1:0))
    const was=w, tick=(mx,mz,act)=>move(was,mx,mz,act,solid,columns,hands,step,slopes?.at,wallrun,ticks)
    w=others?bodies.among(was,mx,mz,act,tick,others,columns,step,0):tick(mx,mz,act)
    w={...w,grip:w.grip??0}
    if (others) lines.push(from(was),'am '+[mx,mz,act].join(' ')+' '+say(w))
    else lines.push('mv '+[mx,mz,act].join(' ')+' '+say(w))
    const used=(w.feathered??0)-(was.feathered??0), ran=(w.wallran??0)-(was.wallran??0)
    path.push({...w,feathered:w.feathered??0,wallran:w.wallran??0,used,ran})
    const leapt=rideOf(w).leaps>rideOf(was).leaps
    assert.ok(used<=1&&(ran<=1||leapt)); if (leapt&&!climbing(was.grip)) assert.ok(jump&&ran===WALLJUMP_TICKS)
    if (leapt&&used===1) walk.leaping(w.kick)?seen.out++:seen.over++
    if (used===1) {
      // Only ever in the air, with jump held and nothing in its grip as it began.
      assert.ok(was.vy!==0&&act&HOLD&&([0,SPENT,STEPPED].includes(was.grip)||walk.dropping(was.grip)),JSON.stringify([was,act]))
      if (was.vy>0) seen.up++; else seen.down++
      if (act&DUCK) seen.ducking++
      if (w.grip===SPENT) seen.spent++
      if (!hands) seen.busy++
      if (ran===1) seen.both++
      if (others) seen.crowded++
    }
  }
  cases.push(lines.join('\n'))
  return path
}
const repeat=(n,input)=>Array.from({length:n},()=>input)
const SPACE=[0,0,HOLD], LET=[0,0,0], SHIFT=[0,0,SPRINT], BOTH=[0,0,HOLD|SPRINT], LEAP=[0,0,JUMP|HOLD], HOP=[0,0,JUMP]
const drop=GRAVITY*TICK_SECONDS, EAST=.5-RADIUS                     // touching the face of the cells at x 1
const bluff=(lo,hi)=>x=>({base:0,spans:x===1?[{lo,hi}]:[]})
const sheer=bluff(0,60), floor=()=>({base:0,spans:[]})
const used=p=>p.reduce((n,w)=>n+Math.max(0,w.used),0), ran=p=>p.reduce((n,w)=>n+Math.max(0,w.ran),0)
const plain=p=>p.map(({feathered,used,...w})=>w), top=p=>Math.max(...p.map(w=>w.y))
const fall={x:0,y:50,vy:-1}
{
  // How long: a tick for each twentieth of a second, and none at 0, which is
  // the jump and the fall there were before.
  assert.deepEqual([0,.02,.05,1,3].map(featherTicks),[0,0,1,20,60])
  for (const [columns,from] of [[floor,{x:0,y:0}],[sheer,{x:EAST,y:0}],[floor,fall]]) {
    const held=run(columns,from,[LEAP,...repeat(50,SPACE)],{feather:0}), not=run(columns,from,[HOP,...repeat(50,LET)],{feather:0})
    assert.equal(used(held),0); assert.deepEqual(held,not,'0 seconds: holding jump is nothing')
  }
  for (const [seconds,ticks] of [[1,20],[3,60]]) {
    const p=run(floor,fall,repeat(ticks+6,SPACE),{feather:seconds}).filter(w=>w.y>0)
    assert.ok(p.slice(0,ticks).every((w,i)=>w.used===1&&w.vy===Math.max(FALL_SPEED,(i?p[i-1].vy:-1)-drop/2)),seconds+' s')
    p.slice(ticks).forEach((w,i)=>{ assert.equal(w.used,0); assert.equal(w.vy,Math.max(FALL_SPEED,p[ticks+i-1].vy-drop),'spent, it falls as anybody does') })
  }
  assert.equal(used(run(floor,fall,repeat(80,SPACE),{feather:1})),20)
  notes.push('0, 1 and 3 seconds')
}
{
  // A jump: the tick it starts is a jump's; from there half of gravity while it
  // is held. It adds no speed, and pressing again in the air is nothing more.
  const hop=run(floor,{x:0,y:0},[HOP,...repeat(80,LET)]), held=run(floor,{x:0,y:0},[LEAP,...repeat(80,SPACE)])
  assert.deepEqual(plain(hop),plain(run(floor,{x:0,y:0},[HOP,...repeat(80,LET)],{feather:0})),'a jump let go at once is what it was')
  assert.equal(used(hop),0); assert.equal(held[0].vy,hop[0].vy); assert.equal(held[0].used,0)
  const land=held.findIndex(w=>w.vy===0)
  held.slice(1,land).forEach((w,i)=>{ assert.equal(w.used,1); assert.ok(w.vy<held[i].vy); if (held[i].vy>drop/2) assert.equal(w.vy,held[i].vy-drop/2) })
  assert.ok(land<60,'back on the ground with time left')
  const again=run(floor,{x:0,y:0},[LEAP,...repeat(80,LEAP)]).slice(0,land), one=held.slice(0,land)
  assert.deepEqual(again,one,'no second jump')
  notes.push('a jump of '+top(hop).toFixed(2)+' is '+top(held).toFixed(2)+' with it held all the way, for '+(land*TICK_SECONDS).toFixed(2)+' s and not '+(hop.findIndex(w=>w.vy===0)*TICK_SECONDS).toFixed(2))
}
{
  // Let go: gravity whole and nothing used. Held again: on from there.
  const p=run(floor,fall,Array.from({length:52},(_,i)=>i%4<2?SPACE:LET),{feather:1})
  assert.equal(used(p),20)
  p.forEach((w,i)=>{ if (w.vy) { assert.equal(w.used,i%4<2&&i<40?1:0); assert.equal(w.vy,Math.max(FALL_SPEED,(i?p[i-1].vy:-1)-(w.used?drop/2:drop))) } })
  // Whatever it is asked besides, whatever is in its hands, the crouch key held or not.
  for (const input of [[1000,0,HOLD],[0,-700,HOLD|DUCK],[0,0,HOLD|DUCK],[600,600,HOLD|SPRINT],[0,0,HOLD,false]])
    assert.equal(used(run(floor,fall,repeat(5,input))),5,JSON.stringify(input))
  for (const act of [0,JUMP,DUCK,SPRINT]) assert.equal(used(run(floor,fall,repeat(5,[0,0,act]))),0,'only jump held does it')
  // Its top speed is still the fall's, reached in twice the ticks.
  const fast=run(floor,{...fall,vy:FALL_SPEED},repeat(5,SPACE)); assert.ok(fast.every(w=>w.vy===FALL_SPEED&&w.used))
  notes.push('let go and held again')
}
{
  // The time comes back on ground that holds it, all of it, the tick it lands.
  const p=run(floor,{x:0,y:4,vy:-1},repeat(40,SPACE),{feather:1}), land=p.findIndex(w=>w.vy===0)
  assert.ok(land>5&&p[land-1].feathered>5); assert.ok(p.slice(land).every(w=>w.feathered===0&&w.y===0),'and standing with jump held uses none')
  const twice=run(floor,{x:0,y:0},[LEAP,...repeat(40,SPACE),LEAP,...repeat(40,SPACE)],{feather:.5})
  assert.equal(used(twice.slice(0,41)),10); assert.equal(used(twice.slice(41)),10)
  // Never from a wall it touches, runs or pushes into.
  const wall=run(sheer,{x:EAST,y:50,vy:-1},repeat(50,[700,0,SPRINT|HOLD]),{feather:1,wallrun:1,hands:false})
  assert.equal(used(wall),20); assert.equal(wall.at(-1).feathered,20)
  // A cube's top is ground, somebody's head and a slope it slides down are not.
  const shelf=x=>({base:0,spans:x===0?[{lo:0,hi:5}]:[]}), on=run(shelf,{x:0,y:7,vy:-1},repeat(30,SPACE))
  assert.ok(on.at(-1).y===5&&on.at(-1).feathered===0&&used(on)>0)
  const head=run(floor,{x:0,y:4,vy:-2},repeat(8,SPACE),{others:[{x:0,z:.1,y:1,height:BODY}],feather:1})
  const rests=head.findIndex((w,i)=>i&&Math.abs(w.y-1-BODY)<.01)
  assert.ok(rests>0&&head[rests].feathered>=head[rests-1].feathered&&head[rests].feathered>0,JSON.stringify(head))
  const ground=(x,z)=>x<=0?-x*2:0, corners=(x,z)=>[ground(x),ground(x+1),ground(x),ground(x+1)]
  const steep={corners,at:(x,z)=>{ const c=corners(x,z); return {y:c[0],steep:Math.abs(c[1]-c[0])>1} }}
  const slide=run(open,{x:-4,y:2,vy:-1},repeat(40,SPACE),{slopes:steep}), touched=slide.findIndex(w=>w.vy===0)
  assert.ok(touched>0&&slide[touched].feathered>0&&slide[touched+2].feathered===slide[touched].feathered,'sliding neither gives back nor uses')
  assert.ok(slide.at(-1).feathered===0&&slide.at(-1).x>-1,'the foot of it does')
  notes.push('time back only on ground that holds it')
}
{
  // Off while the hands hold on. A ladder: nothing goes on the way up, and one
  // that comes off it with jump still held feathers from the next tick, with
  // the time it had left.
  const ladder=x=>({base:0,spans:x===1?[{lo:0,hi:30,climb:15}]:[]}), INTO=[1000,0,HOLD]
  const up=run(ladder,{x:EAST,y:4,vy:-1,feathered:7},[...repeat(30,INTO),...repeat(6,SPACE)],{feather:1})
  const holds=up.findIndex(w=>climbing(w.grip)), off=up.findIndex((w,i)=>i>holds&&w.grip===SPENT)
  assert.ok(holds>=0&&off===30,JSON.stringify([holds,off])); assert.ok(up.slice(holds,off+1).every(w=>w.used===0),'none on the ladder or the tick it lets go')
  assert.deepEqual(up.slice(off+1).map(w=>w.used),repeat(5,1)); assert.equal(up.at(-1).feathered,up[holds].feathered+5,'on from what it had used, none given back')
  // Hanging from a ledge, then dropping off it by crouching, jump held all along.
  const edge=x=>({base:0,spans:x===1?[{lo:0,hi:20},{lo:20.5,hi:40}]:[]})
  const hung=run(edge,{x:EAST,y:18.6,vy:-1},[...repeat(12,[1000,0,0]),...repeat(6,[0,0,HOLD]),[0,0,DUCK|HOLD],...repeat(6,[0,0,HOLD])],{feather:1})
  const hangs=hung.filter(w=>hanging(w.grip)); assert.ok(hangs.length>6,'it hangs'); assert.ok(hangs.every(w=>w.used===0))
  const loose=hung.findIndex((w,i)=>i>12&&!hanging(w.grip)); assert.ok(loose>12); assert.deepEqual(hung.slice(loose).map(w=>w.used),[0,...repeat(hung.length-loose-1,1)],'off it, from the next tick')
  // Pulled up onto a ledge: none on the way, all of it back on the top.
  const step=x=>({base:0,spans:x>=1?[{lo:0,hi:3}]:[]})
  const onto=run(step,{x:EAST,y:0},[LEAP,...repeat(30,INTO),[1000,0,JUMP|HOLD],...repeat(30,INTO)]), first=onto.findIndex(w=>hanging(w.grip))
  assert.ok(first>0&&onto.slice(first).every(w=>w.used<=0)&&onto.at(-1).y===3&&onto.at(-1).feathered===0)
  // What it changes for the hands: a jump held into a wall now reaches higher. It hangs there, and the next press goes up.
  const reached=(hi,more)=>{
    const into=[1000,0,more.act??HOLD], wall=x=>({base:0,spans:x>=1?[{lo:0,hi}]:[]}), first=run(wall,{x:EAST,y:0},[LEAP,...repeat(20,[0,0,into[2]]),...repeat(50,into)],{feather:3,...more})
    const on=hanging(first.at(-1).grip)?run(wall,first.at(-1),[[1000,0,JUMP|into[2]],...repeat(30,into)],{feather:3,...more}):[]
    return [...first,...on].some(w=>w.y===hi&&w.vy===0)
  }
  const reach=more=>[2,3,4,5,6,7,8].filter(hi=>reached(hi,more)).at(-1)
  const reaches=[reach({feather:0}),reach({}),reach({feather:0,wallrun:3,act:HOLD|SPRINT}),reach({wallrun:3,act:HOLD|SPRINT})]
  notes.push('ledges a standing jump reaches: '+reaches[0]+' up, '+reaches[1]+' feathered, '+reaches[2]+' up a wall, '+reaches[3]+' with both')
  assert.ok(reaches[1]>reaches[0]&&reaches[3]>reaches[2],JSON.stringify(reaches))
}
{
  // Down a step of a cube with jump held: falling like any other, so slower, and
  // still no leap: no wall is run on and it lands where it would have. Jump held
  // all along, from standing on: no press, no jump.
  const steps=(x,z)=>({base:0,spans:z>1?[{lo:0,hi:30}]:x<=0?[{lo:0,hi:2}]:x===1?[{lo:0,hi:1}]:[]}), start={x:-1,z:1.5-RADIUS,y:2}
  const down=act=>run(steps,start,repeat(40,[1000,0,act]),{feather:1,wallrun:1}), held=down(HOLD), not=down(0), all=down(HOLD|SPRINT)
  for (const p of [held,all]) {
    const off=p.findIndex(w=>w.grip===STEPPED), on=p.findIndex((w,i)=>i>off&&w.vy===0)
    assert.ok(off>0&&on>off+5,'it steps off: '+JSON.stringify([off,on])); assert.equal(p[off].used,0,'the tick it walks off is one of walking')
    p.slice(off+1,on).forEach((w,i)=>assert.deepEqual([w.used,w.ran,w.grip,w.vy],[1,0,STEPPED,quantize(p[off+i].vy-drop/2)]))
    assert.deepEqual([p[on].feathered,p.at(-1).y],[0,0]); assert.ok(p.every(w=>w.y<=2),'never up')
  }
  assert.equal(used(not),0); assert.equal(not.at(-1).y,0)
  // Ducked off a deeper edge with the hands free: into the hang, and none of it there.
  const edge=x=>({base:0,spans:x<=0?[{lo:0,hi:8}]:[]}), low=run(edge,{x:-.3,y:8},[...repeat(20,[1000,0,DUCK]),...repeat(4,[0,0,DUCK|HOLD])],{feather:1})
  assert.ok(hanging(low.at(-1).grip)||low.at(-1).grip>0); assert.equal(used(low.filter(w=>hanging(w.grip))),0)
  assert.ok(low.some(w=>hanging(w.grip)),JSON.stringify(low.at(-1)))
  notes.push('a small step down slower, and no hang')
}
{
  // With a wallrun: a quarter of the gravity up, and each uses its own time.
  const from={x:EAST,y:0}, tall=n=>[LEAP,...repeat(n,BOTH)]
  const both=run(sheer,from,tall(60),{wallrun:3}), rise=both.findIndex((w,i)=>i&&w.vy<=0)
  for (let i=1; i<rise; i++) { assert.equal(both[i].vy,both[i-1].vy-drop/4); assert.deepEqual([both[i].used,both[i].ran],[1,1]) }
  // Down: the damper as it is, on a fall under half of the gravity.
  let v=both[rise].vy
  for (let i=rise+1; both[i]?.used&&both[i].vy; i++) { v=quantize((v-drop/2)*(1-WALLRUN_DAMPER)); assert.equal(both[i].vy,v) }
  const end=run(sheer,{x:EAST,y:50,vy:-9},repeat(55,BOTH),{wallrun:3}).at(-1).vy
  assert.ok(Math.abs(end+drop/2*(1-WALLRUN_DAMPER)/WALLRUN_DAMPER)<.01,'it settles at 2 cells a second: '+end)
  const alone=[[LEAP,...repeat(60,SPACE)],[HOP,...repeat(60,SHIFT)]].map(keys=>top(run(sheer,from,keys,{wallrun:3})))
  notes.push('up a wall '+alone[0].toFixed(2)+' with jump, '+alone[1].toFixed(2)+' with run, '+top(both).toFixed(2)+' with both')
  // Each by itself uses only its own, and is what it was without the other.
  const only=(keys,more)=>run(sheer,{x:EAST,y:40,vy:3},keys,{wallrun:3,...more})
  assert.deepEqual([used(only(repeat(20,SPACE))),ran(only(repeat(20,SPACE)))],[20,0]); assert.deepEqual([used(only(repeat(20,SHIFT))),ran(only(repeat(20,SHIFT)))],[0,20])
  assert.deepEqual(only(repeat(20,SPACE)),run(floor,{x:EAST,y:40,vy:3},repeat(20,SPACE))); assert.deepEqual(only(repeat(20,SHIFT)),only(repeat(20,SHIFT),{feather:0}))
  // One runs out before the other, whichever: what is left goes on as it would.
  for (const [feather,wallrun] of [[.5,1],[1,.5]]) {
    const p=run(sheer,{x:EAST,y:50,vy:7},repeat(30,BOTH),{feather,wallrun})
    assert.deepEqual([used(p),ran(p)],[feather*20,wallrun*20])
    p.forEach((w,i)=>{ const was=i?p[i-1].vy:7, pull=i<feather*20?drop/2:drop, on=i<wallrun*20
      if (was>pull) assert.equal(w.vy,on?was-pull/2:was-pull)
      else if (was<0) assert.equal(w.vy,on?quantize((was-pull)*(1-WALLRUN_DAMPER)):Math.max(FALL_SPEED,was-pull)) })
  }
  // One let go and held again while the other goes on.
  const p=run(sheer,{x:EAST,y:50,vy:-1},Array.from({length:40},(_,i)=>i%6<3?BOTH:i%12<6?SHIFT:SPACE),{wallrun:3})
  p.forEach((w,i)=>assert.deepEqual([w.used,w.ran],[i%6<3||i%12>=6?1:0,i%6<3||i%12<6?1:0]))
  // Something drawn ends the wallrun and not this.
  const drawn=run(sheer,{x:EAST,y:50,vy:-1},[...repeat(4,BOTH),...repeat(4,[0,0,HOLD|SPRINT,false])],{wallrun:3})
  assert.deepEqual(drawn.map(w=>[w.used,w.ran]),[...repeat(4,[1,1]),...repeat(4,[1,0])])
  notes.push('its own time and the wall\'s run out apart')
}
{
  // Space pressed leaps off the wall as it does without this, up
  // from a run and out from a slide, for wallrun time alone; jump held on
  // through it feathers, a tick of its own time each, the leap's first too.
  const more={wallrun:3,jump:JUMPS}, from={x:EAST,y:40,vy:-1}
  for (const [start,state] of [[{...from,vy:6},RUN],[from,SLIDE]]) {
    const on=repeat(6,BOTH), off=[[SPACE[0],SPACE[1],SPACE[2]|JUMP],...repeat(11,SPACE)], p=run(sheer,start,[...on,...off],more), was=p[5], leap=p[6]
    assert.equal(rideOf(was).state,state); assert.equal(ran(p),6+WALLJUMP_TICKS); assert.deepEqual(p.map(w=>w.used),repeat(18,1))
    assert.equal(rideOf(leap).leaps,1); assert.ok(p.slice(7).every(w=>rideOf(w).leaps===1&&w.ran===0),'one leap')
    assert.equal(leap.vy,(state===RUN?JUMPS.up:was.vy)-drop/2)
    p.slice(7).forEach((w,i)=>assert.equal(w.vy,p[6+i].vy-drop/2)); assert.equal(p.at(-1).x<EAST-1,state===SLIDE)
    // Across it goes as it does without, and up as one with jump let go, slower.
    const let_=run(sheer,start,[...on,[LET[0],LET[1],LET[2]|JUMP],...repeat(11,LET)],more), none=run(sheer,start,[...repeat(6,SHIFT),...off],{...more,feather:0})
    assert.deepEqual(let_.map(w=>w.x),p.map(w=>w.x)); assert.equal(let_[6].vy,leap.vy-drop/2); assert.equal(used(let_),6)
    assert.deepEqual([ran(none),ran(let_)],[ran(p),ran(p)]); assert.ok(p.at(-1).y>let_.at(-1).y)
    // With its own time gone the wall's still leaps; with the wall's gone there is no leap and it feathers on.
    const spent=run(sheer,{...start,feathered:60},[...on,...off],more); assert.equal(used(spent),0); assert.equal(rideOf(spent[6]).leaps,1); assert.equal(spent[6].vy,(state===RUN?JUMPS.up:spent[5].vy)-drop)
    const poor=run(sheer,{...start,wallran:35},[...on,...off],more); assert.equal(ran(poor),6); assert.equal(used(poor),18); assert.ok(poor.every(w=>rideOf(w).leaps===0&&w.x===EAST))
  }
  // At any speed, asked any way, after a wallrun of any length.
  for (const vy of [-9,-4,-1,2,5,7]) for (const n of [1,3,8]) for (const [mx,mz] of [[1000,0],[-600,500]])
    run(sheer,{...from,vy},[...repeat(n,BOTH),[mx,mz,JUMP|HOLD],...repeat(7,[mx,mz,HOLD]),...repeat(4,[mx,mz,HOLD|SPRINT])],more)
  // Jump held beside a wall without the run key is on no wall: no ride, no leap.
  const beside=run(sheer,{...from,vy:6},[...repeat(20,SPACE),...repeat(5,LET)],more)
  assert.ok(beside.every(w=>!w.ride&&!w.kick)); assert.equal(ran(beside),0)
  notes.push('leaps off a wall with jump held cost it none of the other')
}
{
  // Seeded wandering over walls, shafts and a ladder, among somebody, keys at random.
  const columns=(x,z)=>x>8?undefined:({base:0,spans:
    x===3&&Math.abs(z)<=2?[{lo:0,hi:9}]:x===5&&Math.abs(z)<=2?[{lo:0,hi:9}]:x===4&&z===0?[]:
    z===4&&x>=-4&&x<=2?[{lo:1,hi:12}]:x===-6?[{lo:0,hi:3}]:x===-3&&z===-4?[{lo:0,hi:8,climb:15}]:[]})
  let state=4021
  const next=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296
  for (let n=0; n<24; n++) {
    const from=[{x:4,z:1,y:next()*8},{x:0,z:3.2,y:next()*9},{x:7,z:0,y:next()*5},{x:-5,z:0,y:0},{x:-3,z:-3,y:4}][n%5], inputs=[]
    for (let i=0; i<30; i++) {
      const a=next()*2*Math.PI, full=next()<.8?1000:0, act=(next()<.7?HOLD:0)|(next()<.5?SPRINT:0)|(next()<.15?DUCK:0), jump=next()<.7?JUMP:0
      for (let j=0; j<10; j++) inputs.push([Math.round(Math.cos(a)*full),Math.round(Math.sin(a)*full),act|(j?0:jump),n%4!==1||i%7<5])
    }
    const start={...from,y:quantize(from.y),vy:from.y?-1:0}, others=n%3===0?[{x:from.x+.9,z:from.z+.4,y:0,height:BODY}]:undefined
    run(columns,start,inputs,{feather:[1,3,.4][n%3],wallrun:[3,0,2][n%3],jump:n%4?JUMPS:undefined,damper:[.2,.5,0,1][n%4],others,step:n%2?.3:0})
  }
  for (const [what,n] of Object.entries(seen)) assert.ok(n>9,'the runs covered '+what+': '+n)
  notes.push(Object.entries(seen).map(([k,n])=>n+' '+k).join(', ')+' ticks')
}
if (casesOut) fs.writeFileSync(casesOut,cases.join('\n')+'\n')

// ---- The server ----
// A room of a built module: two players and an NPC of each camp.
function room({api,client,timer,db,survey}) {
  const {perform,characterOf,sceneOf}=api.inside
  const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
  const tabs={A:client(id('A')),B:client(id('B'))}
  let clock=1_000_000n
  const stamp=()=>{ for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch=clock }
  stamp()
  const now=()=>timer(clock)
  const turn=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
  const tick=camps=>{ clock+=TICK_MICROS; stamp(); if (camps) turn('campClock',api.campTurn) }
  api.joinRoom(tabs.A,{roomId:'alpha',intent:'host'}); api.joinRoom(tabs.B,{roomId:'alpha',intent:'join'})
  for (let i=0; i<24; i++) tick(true)
  const load=who=>{ const seed=survey.seedFor('alpha',0)
    for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
      db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',seed,c.cx,c.cz))}) }
  const player=name=>{
    const who=id(name), me=()=>db.player.identity.find(who), body=()=>db.motion.identity.find(who)
    return {key:'player:'+who.toHexString(),me,body,
      walk:(mx,mz,act)=>api.stepIntent(tabs[name],{sequence:body().sequence+1,mx,mz,act}),
      set(at) {
        const cell={x:walk.cellOf(at.x),z:walk.cellOf(at.z)}
        db.player.identity.update({...me(),...cell,health:20})
        db.explorer.identity.update({...db.explorer.identity.find(who),...cell,readyAt:0n,downUntil:0n})
        db.motion.identity.update({...body(),y:0,vy:0,crouch:false,grip:0,...at}); load(who)
      },
      mine:()=>api.myFeather(tabs[name]), leave:()=>api.leave(tabs[name]), open:()=>{ tabs[name]=client(who); stamp(); return tabs[name] }}
  }
  const npc=camp=>{
    const row=[...db.campUnit.iter()].find(u=>u.camp===camp)?.key; assert.ok(row,camp+' sent its fighter')
    const key='npc:'+row
    return {key,row,body:()=>db.npcBody.key.find(row),walk:(mx,mz,bits)=>perform(now(),characterOf(now(),key),{act:'walk',mx,mz,bits}),
      set(at) {
        db.npc.key.update({...db.npc.key.find(row),x:walk.cellOf(at.x),z:walk.cellOf(at.z),health:20})
        db.npcBody.key.update({...db.npcBody.key.find(row),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,equipment:'',...at})
      }}
  }
  return {api,db,tabs,tick,now,A:player('A'),B:player('B'),E:npc('ember'),T:npc('tide'),
    skills:c=>characterOf(now(),c.key).skills,used:c=>db.feather.key.find(c.key)?.used??0,ran:c=>db.wallrun.key.find(c.key)?.used??0}
}
const on=room(game), {A,B,E,T}=on
const body=c=>{ const {x,z,y,vy,crouch,grip}=c.body(); return {x,z,y,vy,crouch,grip} }
// Each as if the others weren't there.
const alone=(r,c,act)=>{
  const {db}=r, others=[r.A,r.B,r.E,r.T].filter(o=>o!==c), rows=others.map(o=>o.row?db.npc.key.find(o.row):o.me())
  others.forEach((o,i)=>(o.row?db.npc.key:db.player.identity).update({...rows[i],x:rows[i].x+900}))
  act()
  others.forEach((o,i)=>(o.row?db.npc.key:db.player.identity).update(rows[i]))
}
// The west side of the tower that stands there on this seed (wallrun.test.cjs), and open ground.
const beside={x:-19+EAST,z:-28}, ground={x:-22,z:-28}

// 1. The same rule for both kinds.
assert.deepEqual([A,E,T].map(c=>on.skills(c).feather),[3,3,0],"a player's from the rules, an NPC's from its pack or none")
for (const at of [ground,beside]) {
  const high={}
  for (const c of [A,E,T]) { c.set(at); high[c.key]=0 }
  const keys=[LEAP,...repeat(8,SPACE),LET,LET,...repeat(6,BOTH),...repeat(3,SHIFT),...repeat(30,LET),LEAP,...repeat(4,SPACE)]
  let most=0
  keys.forEach((input,i)=>{
    on.tick()
    for (const c of [A,E,T]) { alone(on,c,()=>c.walk(...input)); high[c.key]=Math.max(high[c.key],c.body().y) }
    assert.deepEqual(body(E),body(A),'tick '+i); assert.deepEqual([on.used(E),on.ran(E)],[on.used(A),on.ran(A)]); assert.deepEqual([on.used(T),on.ran(T)],[0,0],'an NPC that has none')
    assert.deepEqual(A.mine(),on.used(A)?[{used:on.used(A)}]:[]); assert.deepEqual(B.mine(),[],'nobody else is told')
    // What others hear and see: the same rows for both players, a player's and an NPC's alike.
    for (const tab of [on.tabs.A,on.tabs.B]) assert.deepEqual(on.api.feathersInMyRoom(tab).sort((a,b)=>a.key<b.key?-1:1),
      [E,A].filter(c=>on.used(c)).map(c=>({key:c.key,used:on.used(c)})).sort((a,b)=>a.key<b.key?-1:1),'everybody in the room is told who feathers')
    most=Math.max(most,on.used(A))
  })
  assert.ok(most===14&&on.used(A)===4&&high[A.key]>1.7&&high[T.key]<1.3,JSON.stringify([most,on.used(A),high]))
}
// Feathering keeps nobody from anything, as sprinting and wallrunning do.
assert.equal(on.db.sprint.key.find(A.key),undefined,'no recovery after it in a game without a sprint')
notes.push('a player and an NPC the same on the server, one without the time as before')

// 2. Whose it is and when it goes.
const airborne=(c=A,r=on)=>{ c.set(ground); for (const input of [LEAP,...repeat(8,SPACE)]) { r.tick(); alone(r,c,()=>c.walk(...input)) } }
airborne(); assert.equal(on.used(A),8)
const others=(tab='B',c=A)=>on.api.feathersInMyRoom(on.tabs[tab]).filter(r=>r.key===c.key)
assert.deepEqual(others(),[{key:A.key,used:8}])
{
  on.tick(); on.api.playHere(A.open(),{roomId:'alpha'}); on.tick()
  assert.equal(A.body().vy,0); assert.deepEqual(A.mine(),[])
  airborne(); assert.equal(others().length,1); A.leave(); assert.equal(on.used(A),0); assert.deepEqual([A.mine(),others(),on.api.feathersInMyRoom(on.tabs.A)],[[],[],[]],'nor whoever is in no room')
  on.tick(); on.api.joinRoom(A.open(),{roomId:'alpha',intent:'resume'}); assert.deepEqual(A.mine(),[])
  airborne(); for (let i=0; i<40&&A.body().vy; i++) { assert.ok(on.used(A)); on.tick(); alone(on,A,()=>A.walk(0,0,0)) }
  assert.equal(on.used(A),0); assert.deepEqual(others(),[],'nobody is told of it on the ground')
  airborne(E); for (const tab of ['A','B']) assert.deepEqual(others(tab,E),[{key:E.key,used:8}]); assert.deepEqual([...on.db.feather.iter()].map(r=>[r.key,r.used]),[[E.key,8]],'rows only while there is something to keep')
}
notes.push('used ticks kept for its own client and told to the room, gone on landing, leaving and coming back')

// 3. Where falls hurt (rules.fall): by the speed it really comes down at, on the
// ground or on somebody, whom it still puts down.
{
  const built=build('falls','{feather:3}',{ember:{feather:3}},'\nexport const fall = {safe:10, damage:8};\n')
  const r=room(built), rule=built.impact.checkFall({safe:10,damage:8},-FALL_SPEED), {db}=r, told=[]
  const health=c=>(c.row?db.npc.key.find(c.row):c.me()).health
  const down=(c,y,act)=>{ // the speed it lands at, with this held
    for (const s of [...db.hitState.iter()]) db.hitState.key.delete(s.key)
    c.set({...ground,y,vy:-1/4096})
    for (let i=0; i<200; i++) {
      const {vy}=c.body(); r.tick(); c.walk(0,0,act)
      if (c.body().vy===0||(vy<-1.5&&c.body().vy===-1/4096)) return -vy
    }
    assert.fail('it never comes down')
  }
  const away=(c,i)=>c.set({x:ground.x-9-3*i,z:ground.z})
  for (const c of [r.A,r.E]) {
    ;[r.A,r.B,r.E,r.T].forEach(away)
    const row=[]
    for (const y of [2,4,6,8,12,16]) {
      const fast=down(c,y,0), whole=20-health(c), slow=down(c,y,HOLD), less=20-health(c)
      assert.equal(whole,built.impact.fallDamage(rule,fast)); assert.equal(less,built.impact.fallDamage(rule,slow))
      assert.ok(slow<fast&&less<=whole&&(y<4||less<whole),JSON.stringify([y,fast,slow,whole,less]))
      row.push(y+' cubes '+whole+' or '+less+' (at '+fast.toFixed(1)+' or '+slow.toFixed(1)+')')
    }
    told.push(row)
    const under=c===r.A?r.E:r.A, lands=act=>{ under.set(ground); return down(c,10,act) }
    for (const act of [0,HOLD]) {
      const speed=lands(act)
      assert.deepEqual([health(c),20-health(under)],[20,built.impact.fallDamage(rule,speed)]); assert.equal(db.hitState.key.find(under.key)?.state,'knockdown')
    }
  }
  assert.deepEqual(told[0],told[1],'an NPC as a player')
  // From level ground a jump doesn't reach a standing person's head, and a feathered one does.
  for (const act of [0,HOLD]) {
    ;[r.A,r.B,r.E,r.T].forEach(away); r.A.set(ground); r.E.set({x:ground.x+1.5,z:ground.z})
    for (const s of [...db.hitState.iter()]) db.hitState.key.delete(s.key)
    let high=0
    for (let i=0; i<40; i++) { r.tick(); r.A.walk(r.A.body().x<ground.x+1.3?1000:0,0,i?act:JUMP|act); high=Math.max(high,r.A.body().y); if (!r.A.body().vy) break }
    assert.deepEqual([db.hitState.key.find(r.E.key)?.state,health(r.E)],[act?'knockdown':undefined,20],high+' up')
  }
  notes.push('a fall and a feathered one take '+told[0].join(', '))
}

// 4. Without it, with one and not the other, and with numbers nobody may have.
assert.deepEqual([on.api.featherRulesView(on.tabs.B),on.api.wallrunRulesView(on.tabs.B).length],[[{seconds:3}],1])
for (const [name,skills,npc] of [['off',undefined,undefined],['zero','{feather:0, wallrun:3}',undefined],['pack',undefined,{feather:1}]]) {
  const r=room(build(name,skills,{ember:npc}))
  assert.deepEqual(r.api.featherRulesView(r.tabs.A),[]); airborne(r.A,r); assert.equal(r.used(r.A),0); assert.deepEqual(r.A.mine(),[])
  airborne(r.E,r); assert.equal(r.used(r.E),npc?8:0,'a pack may give an NPC some in a game whose players have none')
}
for (const [skills,pack,why] of [['{feather:-1}',{},/a player skills.feather/],['{feather:61}',{},/a player skills.feather/],['{feather:NaN}',{},/a player skills.feather/],
  ['{feathers:3}',{},/no skill feathers/],[undefined,{ember:{feather:-1}},/runner skills.feather/],[undefined,{tide:{feather:'3'}},/plodder skills.feather/]])
  assert.throws(()=>build('bad',skills,pack),why)
notes.push('nothing in a game without it')
console.log('PASS feather: '+notes.join('; '))
