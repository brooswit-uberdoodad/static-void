// Wallrunning (walk.ts Wallrun, Character.wallrun). First walk.ts move() over
// hand-built walls: how long 0, 1 and 3 seconds of it last, half gravity on the
// way up and the damper on the way down, jump let go and held again, a wall
// lost and found, what is a wall at the body's own height, and what gives the
// time back. Then the module's real reducers on in-memory tables:
//   1. a player with the game's seconds and an NPC whose pack gives it the same
//      are the same tick for tick; an NPC of a pack that says nothing never
//      wallruns, nor does anybody in a game without the hook;
//   2. the ticks used are in the player's own view and in no one else's, go when
//      they land, are put somewhere or leave, and survive another tab;
//   3. numbers a game or a pack may not have are refused as the module loads.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/wallrun.test.cjs [CASES_OUT]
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
// block-rules.ts with a game's wallrun, or none, and two camps far off, whose
// fighters have the seconds given, as sprint.test.cjs has them.
function build(name,hook,{ember,tide}={}) {
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'wallrun-'+name+'-'))
  fs.writeFileSync(path.join(out,'rules.ts'),fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')+
    (hook?'\nexport const wallrun = '+hook+';\n':''))
  const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
  const wave=(creature,wallrun)=>[{creature,equipment:'sword',count:1,health:20,...wallrun===undefined?{}:{wallrun}}]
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
const game=build('on','{playerSeconds:3}',{ember:3})
const {walk,bodies}=game
const {move,quantize,wallrunTicks,WALLRUN_DAMPER,WALLRUN_REACH,JUMP,DUCK,HOLD,GRAVITY,JUMP_SPEED,FALL_SPEED,RADIUS,BODY,CROUCH,SPENT,TICK_MICROS,TICK_SECONDS}=walk
const notes=[]

// ---- walk.ts on its own ----
const cases=[], seen={up:0,down:0,crouched:0,spent:0,tiles:0,crowded:0}
const none=()=>false, open=()=>undefined, nothing=()=>0
const boxed=(x,z)=>x>=-8&&x<=20&&z>=-8&&z<=8
// Ticks of [mx, mz, act] with so many seconds, recorded for the C# copy. tiles:
// how high the solid tile over a cell is.
function run(columns,start,inputs,{seconds=3,damper=WALLRUN_DAMPER,tiles=nothing,hands=true,slopes,others}={}) {
  const lines=['case','hands '+(hands?1:0)]
  // What the cases can say: one box of cells, open ground past it.
  const all=columns, high=tiles, ticks=wallrunTicks(seconds)
  columns=(x,z)=>boxed(x,z)?all(x,z):undefined; tiles=(x,z)=>boxed(x,z)?high(x,z):0
  const solid=(x,z)=>tiles(x,z)>0
  if (slopes) lines.push('steep 1')
  if (seconds>0) lines.push('wr '+ticks+' '+damper)
  for (let x=-8; x<=20; x++) for (let z=-8; z<=8; z++) {
    if (solid(x,z)) lines.push('b '+x+' '+z,'tw '+x+' '+z+' '+tiles(x,z))
    if (slopes) lines.push(['g',x,z,...slopes.corners(x,z)].join(' '))
    const c=columns(x,z)
    if (!c) continue
    lines.push('col '+x+' '+z+' '+c.base)
    for (const s of c.spans) lines.push(s.ramp ? ['rp',x,z,s.lo,s.hi,s.ramp.x,s.ramp.z,s.ramp.dx,s.ramp.dz].join(' ')
      : 'sp '+x+' '+z+' '+s.lo+' '+s.hi+(s.climb?' '+s.climb:''))
  }
  for (const o of others??[]) lines.push(['o',o.x,o.z,o.y,o.height,'open'].join(' '))
  let w={vy:0,crouch:false,grip:0,z:0,...start}
  const say=w=>[w.x,w.z,w.y,w.vy,w.crouch?1:0,w.grip,w.wallran??0].join(' ')
  lines.push('w '+say(w))
  const wallrun=seconds>0?{ticks,damper,wall:tiles}:undefined
  const path=[]
  for (const [mx,mz,act] of inputs) {
    const was=w, step=(mx,mz,act)=>move(was,mx,mz,act,solid,columns,hands,0,slopes?.at,wallrun)
    w=others?bodies.among(was,mx,mz,act,step,others,columns,0,0):step(mx,mz,act)
    w={...w,grip:w.grip??0}
    if (others) lines.push('w '+say(was),'am '+[mx,mz,act].join(' ')+' '+say(w))
    else lines.push('mv '+[mx,mz,act].join(' ')+' '+say(w))
    const used=(w.wallran??0)-(was.wallran??0)
    path.push({...w,wallran:w.wallran??0,used})
    if (used>0) {
      if (was.vy>0) seen.up++; else seen.down++
      if (w.crouch) seen.crouched++
      if (w.grip===SPENT) seen.spent++
      if (Array.from({length:3},(_,i)=>i-1).some(d=>tiles(walk.cellOf(w.x)+d,walk.cellOf(w.z)))) seen.tiles++
      if (others) seen.crowded++
    }
  }
  cases.push(lines.join('\n'))
  return path
}
const repeat=(n,input)=>Array.from({length:n},()=>input)
const STILL=[0,0,HOLD], LET=[0,0,0], LEAP=[0,0,JUMP|HOLD]
const drop=GRAVITY*TICK_SECONDS
const EAST=.5-RADIUS                                       // touching the face of the cells at x 1
const bluff=(lo,hi)=>(x)=>({base:0,spans:x===1?[{lo,hi}]:[]})  // a wall of cubes there, sheer and too high to reach the top of
const sheer=bluff(0,40), floor=()=>({base:0,spans:[]})
const at={x:EAST,y:20,vy:-1}                                 // falling beside it
const used=p=>p.reduce((n,w)=>n+Math.max(0,w.used),0)
{
  // How long: a tick for each twentieth of a second, and none at 0.
  assert.deepEqual([0,.02,.05,1,1.5,3].map(wallrunTicks),[0,0,1,20,30,60])
  const plain=run(sheer,at,repeat(18,STILL),{seconds:0}), away=run(floor,at,repeat(18,STILL))
  assert.equal(used(plain),0); assert.deepEqual(plain,away,'0 seconds: a wall is nothing to it')
  for (const [seconds,ticks] of [[1,20],[3,60]]) {
    const p=run(sheer,{...at,y:36},repeat(ticks+8,STILL),{seconds})
    assert.equal(used(p),ticks,seconds+' s'); assert.ok(p.slice(0,ticks).every(w=>w.used===1))
    for (let i=ticks; i<p.length; i++) assert.equal(p[i].vy,p[i-1].vy-drop,'spent, it falls as anybody does')
    assert.equal(p.at(-1).wallran,ticks,'and has none back in the air, wall or not')
  }
  notes.push('0, 1 and 3 seconds')
}
{
  // Up: half gravity from the speed it had, never a push. Down: the damper.
  const leap=run(sheer,{x:EAST,y:0},[LEAP,...repeat(100,STILL)]), usual=run(floor,{x:EAST,y:0},[LEAP,...repeat(100,STILL)])
  assert.deepEqual(leap[0],usual[0],'the tick a jump starts is a jump'); assert.equal(leap[0].used,0)
  const up=leap.findIndex((w,i)=>i>0&&w.vy<=0)
  for (let i=1; i<up; i++) assert.equal(leap[i].vy,leap[i-1].vy-drop/2)
  let v=leap[up].vy
  for (let i=up+1; leap[i].used&&leap[i].vy; i++) { v=quantize((v-drop)*(1-WALLRUN_DAMPER)); assert.equal(leap[i].vy,v) }
  assert.ok(leap.every((w,i)=>!i||w.vy===0||w.vy<leap[i-1].vy||w.vy>leap[i-1].vy&&w.vy<0&&leap[i-1].vy<v),'nothing speeds it up')
  v=run(sheer,{...at,y:36},repeat(50,STILL)).at(-1).vy
  assert.ok(Math.abs(v+drop*(1-WALLRUN_DAMPER)/WALLRUN_DAMPER)<.01,'it settles at 4 cells a second: '+v)
  const top=p=>Math.max(...p.map(w=>w.y))
  notes.push('a jump of '+top(usual).toFixed(2)+' is '+top(leap).toFixed(2)+' up a wall')
  assert.ok(top(leap)<2*top(usual)&&leap.every(w=>w.x===EAST&&w.z===0),'and it goes nowhere sideways')
  // A fast fall is slowed over some ticks, not stopped; a damper of 0 leaves it, one of 1 holds it.
  const fast=run(sheer,{...at,vy:FALL_SPEED},repeat(4,STILL))
  assert.deepEqual(fast.map(w=>w.vy),[-16.8,-14.24,-12.192,-10.5536].map(quantize).map((n,i,all)=>i?quantize((all[i-1]-drop)*.8):n))
  assert.deepEqual(run(sheer,at,repeat(6,STILL),{damper:0}).map(w=>w.vy),[-2,-3,-4,-5,-6,-7])
  const held=run(sheer,at,repeat(30,STILL),{damper:1}); assert.ok(held.every(w=>w.vy===-1/4096&&at.y-w.y<.01),'in the air all the while')
  // Its top speed is still the fall's.
  assert.ok(run(sheer,{...at,vy:FALL_SPEED},repeat(8,STILL),{damper:0}).every(w=>w.vy===FALL_SPEED))
}
{
  // Let go: gravity as usual and nothing used. Held again: on from there.
  const feather=run(sheer,{...at,y:36},Array.from({length:44},(_,i)=>i%4<2?STILL:LET),{seconds:1})
  assert.equal(used(feather),20); assert.ok(feather.every((w,i)=>w.used===(i%4<2&&i<40?1:0)))
  assert.ok(feather.slice(1,40).every((w,i)=>(i+1)%4<2||w.vy===Math.max(FALL_SPEED,feather[i].vy-drop)))
  // A jump key pressed in the air without being held is no hold.
  assert.equal(used(run(sheer,at,repeat(5,[0,0,JUMP]))),0)
  // Away from the wall and back, held all along.
  const swerve=run(sheer,{...at,y:36},[...repeat(5,STILL),...repeat(5,[-1000,0,HOLD]),...repeat(8,[1000,0,HOLD]),...repeat(4,STILL)])
  const beside=w=>w.x+RADIUS+WALLRUN_REACH>.5
  assert.ok(swerve.every(w=>w.used===(beside(w)?1:0))&&swerve.some(w=>!beside(w))&&swerve.at(-1).used)
  assert.equal(swerve.at(-1).wallran,used(swerve),'the wall gives nothing back')
  // Within a sixteenth of it, and no farther.
  assert.equal(run(sheer,{...at,x:EAST-1/32},[STILL])[0].used,1); assert.equal(run(sheer,{...at,x:EAST-1/8},[STILL])[0].used,0)
  // On every side, along the wall as well as still; a corner it only touches by the edge is none.
  for (const [x,z] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const side=(k,j)=>({base:0,spans:k===x&&j===z||k===x&&x&&Math.abs(j)<5||j===z&&z&&Math.abs(k)<5?[{lo:0,hi:40}]:[]})
    assert.ok(run(side,{x:x*EAST,z:z*EAST,y:20,vy:-1},repeat(12,[z*1000,x*1000,HOLD])).every(w=>w.used===1),x+' '+z)
  }
  assert.equal(run((x,z)=>({base:0,spans:x===1&&z===1?[{lo:0,hi:40}]:[]}),{x:EAST-1/4,z:EAST-1/4,y:20,vy:-1},[STILL])[0].used,0)
  notes.push('let go, held again, off the wall and back')
}
{
  // What is a wall, at the body's own height: feet at 20, head at 20 + BODY.
  const one=(columns,extra)=>run(columns,{...at,vy:-1/4,...extra?.start},[STILL],extra)[0].used
  for (const [lo,hi,is,what] of [[0,20,0,'its top level with the feet'],[0,20.25,1,'just over the feet'],[20.5,21,1,'at the middle'],
    [20+BODY,25,0,'its underside level with the head'],[20+BODY-1/4,25,1,'down to the head'],[22.5,30,0,'overhead'],[0,10,0,'far below']])
    assert.equal(one(bluff(lo,hi)),is,what)
  const low=bluff(20+CROUCH,25)
  assert.equal(one(low),1); assert.equal(run(low,{...at,crouch:true},[[0,0,HOLD|DUCK]])[0].used,0,'a crouched body is shorter')
  assert.equal(run(sheer,{...at,crouch:true},[[0,0,HOLD|DUCK]])[0].used,1,'but may wallrun')
  // Solid tiles on open ground, as high as they are drawn; the ground under them is none.
  const tile=h=>({tiles:x=>x===1?h:0})
  for (const [h,y,is] of [[3,2.5,1],[3,3,0],[3,8,0],[1.5,1,1],[0,1,0]]) assert.equal(one(open,{...tile(h),start:{y}}),is,h+' high, feet at '+y)
  // From open ground beside a building, whose heights count from its own base, and the other way.
  const built=x=>x>=1?{base:7,spans:x===1?[{lo:9,hi:12}]:[]}:undefined
  for (const [y,is] of [[2.5,1],[.5,1],[.1,0],[5,0]]) assert.equal(one(built,{start:{y:quantize(y)}}),is,'a floor from 2 to 5 up, feet at '+y)
  const inside=x=>x===0?{base:7,spans:[]}:undefined
  for (const [y,is] of [[8,1],[10.5,0]]) assert.equal(one(inside,{...tile(3),start:{y}}),is,'a tile 3 high beside a building, feet at '+y)
  // A solid cell with no height of its own: a chunk that hasn't come, deep
  // water, the creature's cell and the world's edge are no walls.
  const s=move({...at,z:0,crouch:false},0,0,HOLD,x=>x===1,open,true,0,undefined,{ticks:60,damper:.2,wall:nothing})
  assert.equal(s.wallran,undefined)
  // Nor is somebody standing there.
  assert.equal(run(floor,{x:0,y:3,vy:-1},[STILL],{others:[{x:.7,z:0,y:3,height:BODY}]})[0].used,0)
  notes.push('walls only at its own height')
}
{
  // The time comes back on the ground, all of it, the tick it lands.
  const p=run(sheer,{...at,y:3},[...repeat(40,STILL)],{seconds:1}), land=p.findIndex(w=>w.vy===0)
  assert.ok(land>5&&p[land-1].wallran>0); assert.ok(p.slice(land).every(w=>w.wallran===0&&w.y===0))
  // Spent and landed, the next jump has it all again; not without landing.
  const again=run(sheer,{x:EAST,y:0},[LEAP,...repeat(60,STILL),LEAP,...repeat(20,STILL)],{seconds:.5})
  assert.equal(used(again.slice(0,61)),10); assert.equal(used(again.slice(61)),10)
  // A cube's top is ground, and so is a ledge it pulled itself up on.
  const shelf=x=>({base:0,spans:x===1?[{lo:0,hi:40}]:x===0?[{lo:0,hi:5}]:[]})
  const lands=run(shelf,{...at,y:7},repeat(30,STILL)); assert.ok(lands.at(-1).y===5&&lands.at(-1).wallran===0&&used(lands)>0)
  const onto=run(x=>({base:0,spans:x>=1?[{lo:0,hi:3}]:[]}),{x:EAST,y:0},[LEAP,...repeat(3,STILL),...repeat(60,[1000,0,HOLD])])
  assert.ok(used(onto)>0&&onto.some(w=>w.grip>=1&&w.grip<=4)&&onto.at(-1).y===3&&onto.at(-1).wallran===0)
  assert.ok(onto.every((w,i)=>!i||!w.grip||w.grip===SPENT||w.used<=0),'nothing is used with the hands on the ledge')
  // A slope it slides down is no stable ground, a level one is.
  const ground=(x,z)=>x<=0?-x*2:0, corners=(x,z)=>[ground(x),ground(x+1),ground(x),ground(x+1)]
  const steep={corners,at:(x,z)=>{ const c=corners(x,z); return {y:c[0],steep:Math.abs(c[1]-c[0])>1} }}
  const fence={tiles:(x,z)=>z===1?30:0}
  const slide=run(open,{x:-4,z:EAST,y:2,vy:-1},repeat(40,STILL),{...fence,slopes:steep})
  const touched=slide.findIndex(w=>w.vy===0)
  assert.ok(touched>0&&slide[touched].wallran>0&&slide[touched+2].wallran===slide[touched].wallran,'sliding gives nothing back')
  assert.ok(slide.at(-1).wallran===0&&slide.at(-1).x>-1,'the foot of it does')
  // Nor is somebody's head, which it slips off.
  const crowd=[{x:EAST,z:.1,y:1,height:BODY}]
  const head=run(sheer,{x:EAST,z:0,y:4,vy:-2},repeat(10,STILL),{others:crowd,seconds:1})
  const rests=head.findIndex((w,i)=>i&&Math.abs(w.y-1-BODY)<.01)
  assert.ok(rests>0&&head[rests].wallran>=head[rests-1].wallran&&head[rests].wallran>0)
  notes.push('time back only on ground that holds it')
}
{
  // With no wall beside it a jump, a fall and a crouch are what they were, and
  // on a wall so is all the hands do: a ledge, a ladder and hanging come first.
  const all=[...repeat(4,[1000,0,JUMP|HOLD]),...repeat(20,[700,700,HOLD]),...repeat(10,[0,1000,DUCK|HOLD]),...repeat(12,[-1000,0,JUMP|HOLD])]
  for (const from of [{x:-3,y:0},{x:-3,y:9,vy:-3}]) assert.deepEqual(run(floor,from,all),run(floor,from,all,{seconds:0}))
  const ladder=x=>({base:0,spans:x===1?[{lo:0,hi:6,climb:15}]:[]}), up=[[1000,0,JUMP|HOLD],...repeat(80,[1000,0,HOLD])]
  const clung=run(ladder,{x:EAST,y:0},up); assert.deepEqual(clung,run(ladder,{x:EAST,y:0},up,{seconds:0}))
  assert.ok(clung.some(w=>w.grip>5)&&clung.at(-1).y===6)
  // Falling past an edge catches it, wallrunning or not.
  const edge=x=>({base:0,spans:x>=1?[{lo:0,hi:9}]:[]}), fall=repeat(20,[1000,0,HOLD])
  const caught=run(edge,{x:EAST,y:7.5,vy:-1},fall), usual=run(edge,{x:EAST,y:7.5,vy:-1},fall,{seconds:0})
  assert.ok(caught.some(w=>w.grip>=10)===usual.some(w=>w.grip>=10)&&caught.at(-1).y===usual.at(-1).y)
  // What it does change: from a standing jump, how high a ledge the hands reach.
  const reached=(hi,seconds)=>run(x=>({base:0,spans:x>=1?[{lo:0,hi}]:[]}),{x:EAST,y:0},[LEAP,...repeat(70,[1000,0,HOLD])],{seconds}).some(w=>w.y===hi)
  assert.deepEqual([3,4,5].map(hi=>[reached(hi,0),reached(hi,3)]),[[true,true],[false,true],[false,false]])
  notes.push('ledges, ladders and plain jumps as before, but a held jump up a wall reaches a ledge 4 up, not 3')
}
{
  // Seeded wandering over walls, stairs, shafts, tiles and a ladder, keys at random.
  const columns=(x,z)=>x>8?undefined:({base:0,spans:
    x===3&&Math.abs(z)<=2?[{lo:0,hi:9}]:x===5&&Math.abs(z)<=2?[{lo:0,hi:9}]:x===4&&z===0?[]:
    z===4&&x>=-4&&x<=2?[{lo:1,hi:12}]:x===-6?[{lo:0,hi:3}]:x===-3&&z===-4?[{lo:0,hi:8,climb:15}]:[]})
  const tiles=(x,z)=>x===12?6:x===15&&z>0?2.4:0
  let state=1977
  const next=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296
  for (let n=0; n<24; n++) {
    const from=[{x:4,z:1,y:next()*8},{x:0,z:3.2,y:next()*9},{x:11,z:0,y:next()*5},{x:14,z:3,y:0},{x:-5,z:0,y:0},{x:-3,z:-3,y:4}][n%6]
    const inputs=[]
    for (let i=0; i<30; i++) {
      const a=next()*2*Math.PI, full=next()<.8?1000:0, act=(next()<.8?HOLD:0)|(next()<.15?DUCK:0), jump=next()<.7?JUMP:0
      for (let j=0; j<10; j++) inputs.push([Math.round(Math.cos(a)*full),Math.round(Math.sin(a)*full),act|(j?0:jump)])
    }
    const start={...from,y:quantize(from.y),vy:from.y?-1:0}
    const others=n%3===0?[{x:from.x+.9,z:from.z+.4,y:0,height:BODY}]:undefined
    run(columns,start,inputs,{tiles,seconds:[1,3,.4][n%3],damper:[.2,.5,0,1][n%4],hands:n%5!==0,others})
  }
  for (const [what,n] of Object.entries(seen)) assert.ok(n>9,'the runs covered '+what+': '+n)
  notes.push(Object.entries(seen).map(([k,n])=>n+' '+k).join(', ')+' wallrun ticks')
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
    return {key:'player:'+who.toHexString(),name,me,body,
      walk:(mx,mz,act)=>api.stepIntent(tabs[name],{sequence:body().sequence+1,mx,mz,act}),
      set(at) {
        const cell={x:walk.cellOf(at.x),z:walk.cellOf(at.z)}
        db.player.identity.update({...me(),...cell,health:20})
        db.explorer.identity.update({...db.explorer.identity.find(who),...cell,readyAt:0n,downUntil:0n})
        db.motion.identity.update({...body(),y:0,vy:0,crouch:false,grip:0,...at}); load(who)
      },
      mine:()=>api.myWallrun(tabs[name]), leave:()=>api.leave(tabs[name]),
      open:()=>{ tabs[name]=client(who); stamp(); return tabs[name] }}
  }
  const npc=camp=>{
    const row=[...db.campUnit.iter()].find(u=>u.camp===camp)?.key; assert.ok(row,camp+' sent its fighter')
    const key='npc:'+row
    return {key,row,body:()=>db.npcBody.key.find(row),walk:(mx,mz,bits)=>perform(now(),characterOf(now(),key),{act:'walk',mx,mz,bits}),
      set(at) {
        db.npc.key.update({...db.npc.key.find(row),x:walk.cellOf(at.x),z:walk.cellOf(at.z),health:20})
        db.npcBody.key.update({...db.npcBody.key.find(row),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,...at})
      }}
  }
  return {api,db,tabs,tick,now,A:player('A'),B:player('B'),E:npc('ember'),T:npc('tide'),
    scene:()=>sceneOf(now(),'alpha'),character:c=>characterOf(now(),c.key),used:c=>db.wallrun.key.find(c.key)?.used??0}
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
// The west side of the tower that stands there on this seed, from the open
// ground beside it, and a solid tile two cells high laid by the spawn.
const beside={x:-19+EAST,z:-28}
{
  A.set(beside)
  const wall=on.scene().columns(-18,-28); assert.ok(!on.scene().columns(-19,-28)&&wall.spans.some(p=>p.lo===wall.base&&p.hi-p.lo===3),'a wall there')
}
const tile=(r,x,z)=>{
  const row=r.db.chunk.key.find('alpha:0:0'), chunk=JSON.parse(row.payload)
  chunk.tiles.push({id:20,x,z,turns:0}); r.db.chunk.key.update({...row,payload:JSON.stringify(chunk)})
}
tile(on,3,3)
assert.deepEqual([on.scene().wall(3,3),on.scene().wall(4,3),on.scene().wall(-18,-28)],[2,0,0])

// 1. The same rule for both kinds.
assert.deepEqual([A,E,T].map(c=>on.character(c).wallrun),[3,3,0],"a player's from the rules, an NPC's from its pack or none")
const path1=[LEAP,...repeat(6,STILL),LET,LET,...repeat(3,[0,1000,HOLD]),...repeat(5,STILL),...repeat(12,STILL),...repeat(20,LET),LEAP,...repeat(4,STILL)]
let most=0, high={}
for (const c of [A,E,T]) {
  c.set(beside); high[c.key]=0
}
path1.forEach((input,i)=>{
  on.tick()
  for (const c of [A,E,T]) { alone(on,c,()=>c.walk(...input)); high[c.key]=Math.max(high[c.key],c.body().y) }
  assert.deepEqual(body(E),body(A),'tick '+i); assert.equal(on.used(E),on.used(A)); assert.equal(on.used(T),0,'an NPC that has none')
  assert.deepEqual(A.mine(),on.used(A)?[{used:on.used(A)}]:[]); assert.deepEqual(B.mine(),[],'nobody else is told')
  most=Math.max(most,on.used(A))
})
assert.ok(most>12&&on.used(A)===4&&high[A.key]>2&&high[A.key]===high[E.key]&&high[T.key]<1.3,JSON.stringify([most,on.used(A),high]))
// Beside the tile: up to its top, and no higher than that a wall.
for (const c of [A,E]) {
  c.set({x:2+EAST,z:3}); const ticks=[]
  for (const input of [LEAP,...repeat(14,STILL)]) { on.tick(); const was=on.used(c), {y}=c.body(); alone(on,c,()=>c.walk(...input)); ticks.push([y,on.used(c)>was]) }
  assert.ok(ticks.some(([,u])=>u)&&ticks.every(([y,u])=>!u||y<2),'the tile is one while the feet are under its top')
}
notes.push('a player and an NPC the same on the server, one without the time as before')

// 2. Whose it is and when it goes.
const airborne=(c=A,r=on)=>{ c.set(beside); for (const input of [LEAP,...repeat(8,STILL)]) { r.tick(); alone(r,c,()=>c.walk(...input)) } }
airborne(); assert.equal(on.used(A),8)
{
  // Another tab, or the same one back, is put on the ground, and has it all.
  on.tick(); on.api.playHere(A.open(),{roomId:'alpha'}); on.tick()
  assert.equal(A.body().vy,0); assert.deepEqual(A.mine(),[])
  airborne(); A.leave(); assert.equal(on.used(A),0); assert.deepEqual(A.mine(),[])
  on.tick(); on.api.joinRoom(A.open(),{roomId:'alpha',intent:'resume'})
  assert.equal(A.body().vy,0); assert.deepEqual(A.mine(),[])
  // Dropped onto the ground, it is gone the tick it stands.
  airborne(); for (let i=0; i<40&&A.body().vy; i++) { assert.ok(on.used(A)); on.tick(); alone(on,A,()=>A.walk(0,0,0)) }
  assert.equal(on.used(A),0)
  // An NPC that leaves takes its row along, and so does one put on the ground.
  airborne(E); assert.equal(on.used(E),8)
  assert.deepEqual([...on.db.wallrun.iter()].map(r=>r.key),[E.key],'rows only while there is something to keep')
}
notes.push('used ticks kept for its own client, gone on landing, leaving and coming back')

// 3. Without the hook, and with numbers a game or a pack may not have.
assert.deepEqual(on.api.wallrunRulesView(on.tabs.B),[{seconds:3,damper:WALLRUN_DAMPER}])
for (const [name,hook,npc] of [['off',undefined,0],['zero','{playerSeconds:0}',undefined],['pack',undefined,1]]) {
  const r=room(build(name,hook,{ember:npc}))
  assert.deepEqual(r.api.wallrunRulesView(r.tabs.A),[])
  airborne(r.A,r); assert.equal(r.used(r.A),0); assert.deepEqual(r.A.mine(),[])
  airborne(r.E,r); assert.equal(r.used(r.E),npc?8:0,'a pack may give an NPC some in a game whose players have none')
}
{
  const one=room(build('one','{playerSeconds:1, damper:.5}'))
  assert.deepEqual(one.api.wallrunRulesView(one.tabs.A),[{seconds:1,damper:.5}]); assert.equal(one.character(one.A).wallrun,1)
}
for (const [hook,pack,why] of [['{playerSeconds:-1}',{},/playerSeconds/],['{playerSeconds:61}',{},/playerSeconds/],['{playerSeconds:NaN}',{},/playerSeconds/],
  ['{playerSeconds:3, damper:1.1}',{},/damper/],['{playerSeconds:3, damper:-.1}',{},/damper/],[undefined,{ember:-1},/runner wallrun/],[undefined,{tide:'3'},/plodder wallrun/]])
  assert.throws(()=>build('bad',hook,pack),why)
notes.push('nothing in a game without it')
console.log('PASS wallrun: '+notes.join('; '))
