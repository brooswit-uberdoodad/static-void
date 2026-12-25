// What lasts on a character that changes how it moves (walk.ts Ways), on its
// own: seeded running about a walled yard of stairs, ledges, ladders and people
// with one of them on, then with several, each tick made of what was asked as
// index.ts stride makes it. Nobody rooted or asleep leaves where they are,
// nobody grounded gets off the ground or takes hold of anything, a quick one
// goes further than another could, a springy one twice as high, one with no grip slides on, nobody gets
// out of the yard or into a cube, and each does what it is for. And a leap that an
// item gave (walk.ts soars): it goes the way it was thrown at that speed, whatever is
// asked for, until it lands, catches a ledge or has run into something. What players
// and NPCs do under them in a room is in usables.test.cjs.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/ways.test.cjs [CASES_OUT]
// CASES_OUT, if given, receives the ticks as they were asked, and where the C#
// WalkWays, StaticVoidWalk and StaticVoidBodies must land (tools/world/WalkParity.cs).
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')
const casesOut=process.argv[2]

const out=fs.mkdtempSync(path.join(os.tmpdir(),'ways-'))
for (const name of ['walk','bodies'])
  fs.writeFileSync(path.join(out,name+'.js'),ts.transpileModule(fs.readFileSync(path.join(__dirname,name+'.ts'),'utf8'),
    {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)
const walk=require(path.join(out,'walk.js')), bodies=require(path.join(out,'bodies.js'))
const {move,cellOf,quantize,heightOf,clinging,farthest,WAYS,SPRINT,JUMP,DUCK,HOLD,STEP,SPEED,JUMP_SPEED,SPRINGY_SPEED,BRISK_PACE,PACE,ENDLESS,SKIDS,riding,soars}=walk
const {CLEAR,other,among}=bodies

const boxed=(x,z)=>x>=-10&&x<=21&&z>=-10&&z<=10
const yard=(x,z)=>!boxed(x,z)?undefined:{base:0,spans:x===-9||x===20||z===-9||z===9?[{lo:0,hi:60}]:
  x===3&&Math.abs(z)<=1?[{lo:0,hi:1}]:x===5?[{lo:1.1,hi:2.1}]:x===7&&z===0?[{lo:0,hi:4,climb:15}]:
  z===3&&x>=-4&&x<=-1?[...(x>-4?[{lo:0,hi:x+4}]:[]),{lo:x+4,hi:x+5,ramp:{x,z,dx:1,dz:0}}]:z===3&&x>=0&&x<=2?[{lo:0,hi:4}]:
  x===12&&z<4?[{lo:0,hi:3}]:x>=15&&z>=2?[{lo:0,hi:3}]:[]}
const crowd=[[1,-5],[9,-3],[9,5],[14,0],[-6,-2]].map(([x,z],i)=>other(yard,'o'+i,{x,z},{x,z,y:0,vy:0,crouch:false}))
const OWN={ticks:20,damper:.5,wall:()=>0,jump:{up:7,out:6,push:8,grace:3}}
const cases=[]
// Ticks of [mx, mz, act] under these ways, as index.ts stride has it.
function go(names,start,inputs,{skills,step=0,others,feather=0,columns=yard,keep=true}={}) {
  const ways=Object.fromEntries(names.map(n=>[n,true])), lines=['case','sprint '+step,'ways '+(names.join(',')||'none')]
  if (skills) lines.push(['skills',skills.sprint,skills.acceleration,skills.juke,15].join(' '))
  const j=OWN.jump
  lines.push('wr '+OWN.ticks+' '+OWN.damper,['wj',j.up,j.out,j.push,j.grace].join(' '))
  if (feather) lines.push('fe '+feather)
  for (let x=-10; x<=21; x++) for (let z=-10; z<=10; z++) {
    const c=columns(x,z)
    if (!c) continue
    lines.push('col '+x+' '+z+' '+c.base)
    for (const s of c.spans) lines.push(s.ramp ? ['rp',x,z,s.lo,s.hi,s.ramp.x,s.ramp.z,s.ramp.dx,s.ramp.dz].join(' ')
      : 'sp '+x+' '+z+' '+s.lo+' '+s.hi+(s.climb?' '+s.climb:''))
  }
  const near=ways.ghostly?undefined:others
  for (const o of near??[]) lines.push(['o',o.x,o.z,o.y,o.height,o.base??'open'].join(' '))
  let w={x:0,z:0,y:0,vy:0,crouch:false,grip:0,...start}
  const say=w=>[w.x,w.z,w.y,w.vy,w.crouch?1:0,w.grip??0,w.wallran??0,w.kick??0,w.ride??0,w.pace??0,w.way??0,w.feathered??0,w.speed??0,w.course??0].join(' ')
  lines.push('w '+say(w))
  const sprint=walk.sprintUnder({step,skills},ways), free=walk.handy(ways), runs=walk.wallrunUnder(OWN,ways,()=>OWN), floats=walk.featherUnder(feather,ways)
  const path=[]
  for (const [askedX,askedZ,asked] of inputs) {
    const was=w, {mx,mz,act}=walk.underWays(askedX,askedZ,asked,ways)
    w=walk.run(walk.halted(was,ways),mx,mz,act,sprint,(from,act,far,mx,mz)=>{
      const one=(mx,mz,act)=>move(from,mx,mz,act,()=>false,columns,free,far,undefined,runs,floats)
      return near?among(from,mx,mz,act,one,near,columns,far,0):one(mx,mz,act)
    })
    w={...w,grip:w.grip??0}
    lines.push('ru '+[askedX,askedZ,asked].join(' ')+' '+say(w))
    path.push({...w,was,far:Math.hypot(w.x-was.x,w.z-was.z)})
  }
  if (keep) cases.push(lines.join('\n'))
  return path
}
const repeat=(n,input)=>Array.from({length:n},()=>input)
const notes=[], near=(a,b,by=1/512)=>Math.abs(a-b)<=by
const open=(x,z)=>boxed(x,z)?{base:0,spans:[]}:undefined
const PLAYER={sprint:1,acceleration:0,juke:0}

{
  // What each is for, on open ground.
  const top=names=>Math.max(...go(names,{},[[0,0,JUMP],...repeat(30,[0,0,0])],{columns:open}).map(w=>w.y))
  assert.ok(near(top([]),1.225)&&near(top(['springy']),2.5,1/16)&&top(['springy','grounded'])===0&&top(['springy','rooted'])===0)
  const pace=(names,act=0,more={})=>go(names,{x:-8},repeat(4,[1000,0,act]),{columns:open,...more}).at(-1).far
  assert.ok(near(pace([]),STEP)&&near(pace(['quick']),STEP*BRISK_PACE)&&near(pace(['quick'],DUCK),pace([],DUCK)*BRISK_PACE))
  assert.ok(near(pace(['quick'],SPRINT,{step:STEP*1.2}),STEP*BRISK_PACE),'no sprint slower than its walk')
  assert.ok(near(pace(['quick'],SPRINT,{step:STEP*2}),STEP*2)&&near(pace(['swift'],SPRINT,{step:STEP*2}),STEP*2.5)&&near(pace(['swift'],SPRINT),STEP),'a game with no sprint has none')
  // Swift is one more of both skills, nimble loses nothing in a turn.
  const built=(names,skills)=>go(names,{x:-8},[...repeat(30,[1000,0,SPRINT]),[-1000,0,SPRINT]],{columns:open,skills}).map(w=>w.pace)
  assert.deepEqual(built(['swift'],PLAYER),built([],{sprint:2,acceleration:1,juke:0}))
  const turned=built(['nimble'],PLAYER), lost=built([],PLAYER)
  assert.ok(turned[30]>turned[29]&&lost[30]===1.5*PACE)
  // Rooted or asleep in the middle of a sprint or a slide: there and then.
  for (const way of ['rooted','asleep']) for (const start of [{pace:2*PACE,way:90000},{speed:2*PACE,course:90000,crouch:true}])
    assert.ok(go([way],start,repeat(4,[1000,0,SPRINT|DUCK]),{columns:open,skills:PLAYER}).every(w=>w.far===0&&!w.pace&&!w.speed),way)
  // Feathered for as long as it falls with the key held, whatever it has itself.
  const fall=(names,feather)=>go(names,{y:18,vy:-1/1024},repeat(80,[0,0,HOLD]),{columns:open,feather}).findIndex(w=>w.y===0)
  assert.ok(fall(['feathered'],0)>fall([],10)&&fall([],10)>fall([],0)&&fall(['feathered','grounded'],10)===fall([],0))
  // Through somebody, where another is stopped or goes round.
  const past=names=>go(names,{x:-2,z:-5},repeat(30,[1000,0,0]),{others:crowd})
  assert.ok(past(['ghostly']).every(w=>near(w.z,-5)&&near(w.far,STEP))&&past([]).every(w=>Math.hypot(w.x-1,w.z+5)>=CLEAR-1/1024))
  notes.push('what each is for')
}
{
  // With no grip: a second to get up to a walk and one to stop, two cells on; a turn goes wide; and a wall ends it.
  const way=['slippery'], sum=path=>path.reduce((n,w)=>n+w.far,0), east=[1000,0,0], still=[0,0,0], walked={speed:PACE,course:90000}
  const off=go(way,{x:-8},repeat(20,east),{columns:open})
  assert.ok(off.every((w,i)=>near(w.far,STEP*Math.min(1,(i+1)/20)))&&near(off.at(-1).far,STEP),'sets off slowly: '+off.map(w=>w.far))
  const on=go(way,{x:-8,...walked},repeat(25,still),{columns:open})
  assert.ok(near(sum(on),1.9,.05)&&on.slice(1).every((w,i)=>w.far<=on[i].far)&&on.slice(-4).every(w=>w.far===0&&!w.speed),'slides on: '+sum(on))
  assert.equal(sum(go([],{x:-8,...walked},repeat(5,still),{columns:open})),0,'with a grip it stops')
  const round=go(way,{x:-8,...walked},repeat(40,[0,1000,0]),{columns:open})
  assert.ok(round.at(-1).x>-8+1&&near(round.at(-1).far,STEP)&&near(round.at(-1).x,round.at(-2).x)&&round.every(w=>w.far<=STEP+1/256),'goes wide: '+round.at(-1).x)
  assert.ok(go(way,{x:7,z:-4,...walked},repeat(60,still)).at(-1).x<10,'comes to rest'); { const all=go(way,{x:9.5,z:-4,speed:3*PACE,course:90000},repeat(20,still)), w=all.at(-1); assert.ok(w.x<11.21&&w.x>11.1&&all.findIndex(w=>w.far===0)<6,'a wall ends it: '+JSON.stringify(w)) }
  // Along a wall only what is lost on it goes.
  { const w=go(way,{x:11.2,z:-6,speed:PACE,course:45000},repeat(3,still)).at(-1); assert.ok(w.z>-5.7&&near(w.x,11.2,.05)&&w.speed>PACE*.4,'along a wall: '+JSON.stringify(w)) }
  // Its feet leave the ground as they went, and in the air it steers like anybody; crouched it walks as ever.
  { const w=go(way,{x:-8,...walked},[[0,0,JUMP],...repeat(3,still)],{columns:open}); assert.ok(near(w[0].far,STEP*.95)&&w[1].vy&&w[1].far===0) }
  assert.ok(near(go(way,{x:-8,crouch:true},repeat(3,[1000,0,DUCK]),{columns:open}).at(-1).far,go([],{x:-8,crouch:true},repeat(3,[1000,0,DUCK]),{columns:open}).at(-1).far))
  // A sprint builds up behind it, and what it had stays on the walker when the key is let go.
  for (const more of [{step:STEP*2},{skills:PLAYER}]) {
    const all=go(way,{x:-9},[...repeat(50,[1000,0,SPRINT]),...repeat(60,still)],{columns:open,...more})
    assert.ok(all[49].far>STEP*1.9&&all[50].far>STEP*1.8&&!all[50].pace&&all[50].speed&&all.slice(51,60).every((w,i)=>w.far<all[50+i].far),'from a sprint: '+all[49].far)
  }
  // Somebody in the way stops it, never entered; held where it is, it stays.
  { const w=go(way,{x:-1,z:-5,speed:2*PACE,course:90000},repeat(40,still),{others:crowd}); assert.ok(w.every(w=>Math.hypot(w.x-1,w.z+5)>=CLEAR-1/1024)&&w.at(-1).x<1.01,'somebody: '+w.at(-1).x) }
  for (const held of ['rooted','asleep']) assert.ok(go(['slippery',held],{x:-8,...walked},repeat(4,east),{columns:open}).every(w=>w.far===0),held)
  notes.push('no grip')
}
{
  // Slight: as low as when crouched on the ground, and in nothing else any different from somebody who stands.
  const way=['slight'], east=[1000,0,0], still=[0,0,0], line=path=>path.map(w=>[w.x,w.z,w.y,w.vy,w.far,w.speed,w.pace])
  const both=(why,start,inputs,more={},besides=[])=>{ const lithe=go([...way,...besides],start,inputs,{columns:open,...more}), other=go(besides,start,inputs,{columns:open,...more}); assert.deepEqual(line(lithe),line(other),why); return lithe }
  for (const more of [{step:STEP*2},{skills:PLAYER}]) for (const besides of [[],['quick'],['slippery'],['nimble','swift']]) {
    const said=JSON.stringify(more)+besides
    assert.ok(both('walks '+said,{x:-8},[...repeat(20,east),still],more,besides).every(w=>w.crouch&&heightOf(w)===.9),said)
    assert.ok(both('runs '+said,{x:-9},[...repeat(30,[1000,0,SPRINT]),...repeat(5,[0,1000,SPRINT]),...repeat(5,still)],more,besides).every(w=>w.crouch),said)
    // Up to jump, up in the air as anybody is, and low from the tick after it lands.
    const up=both('jumps '+said,{x:-8},[[1000,0,JUMP],...repeat(25,east)],more,besides); assert.ok(up.every(w=>w.crouch===(w.y===0&&w.was.y===0&&!w.was.vy&&!w.vy))&&up.at(-1).crouch,said)
  }
  // Under what somebody standing can't pass, at a walk; standing up there waits until it is out.
  { const [under,over]=[go(way,{x:3.8,z:-5},repeat(20,east)),go([],{x:3.8,z:-5},repeat(20,east))]; assert.ok(near(under.at(-1).x,3.8+20*STEP)&&over.at(-1).x<4.75,'under it: '+[under.at(-1).x,over.at(-1).x]) }
  { const w=go(way,{x:5.5,z:-5,crouch:true},[[0,0,JUMP|HOLD],still]); assert.ok(w.every(w=>w.crouch&&w.y===0),'no room to stand up in: '+JSON.stringify(w.at(-1))) }
  { const w=go([],{x:5.5,z:-5,crouch:true},repeat(8,east)); assert.ok(w[0].crouch&&!w.at(-1).crouch,'and up once it is out') }
  // With its hands: what it climbs and hangs from as anybody does.
  for (const [start,inputs] of [[{x:6.6,z:.5},repeat(30,[1000,0,HOLD])],[{x:2.6,z:.5},[[1000,0,JUMP|HOLD],...repeat(30,[1000,0,HOLD])]],[{x:11.6,z:-5},[[1000,0,JUMP|HOLD|SPRINT],...repeat(30,[1000,0,HOLD|SPRINT])]]]) both('with its hands',start,inputs,{columns:yard})
  // Crouched on purpose it is slow, and slides from a sprint, like anybody.
  { const inputs=[...repeat(20,[1000,0,SPRINT]),...repeat(30,[1000,0,DUCK])], w=both('slides',{x:-9},inputs,{step:STEP*2}); assert.ok(w[21].far>STEP*1.2&&near(w.at(-1).far,STEP/2,1/256),'a slide: '+[w[21].far,w.at(-1).far]) }
  assert.ok(near(go(way,{x:-8},repeat(3,[1000,0,DUCK]),{columns:open}).at(-1).far,STEP/2,1/256))
  assert.ok(!go([...way,'asleep'],{x:-8,crouch:true},[still],{columns:open})[0].crouch,'nobody asleep')
  notes.push('slight')
}
{
  // Seeded, keys at random, each of them alone and then several together.
  let state=77
  const next=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296
  const seen={asked:0,up:0,slid:0,wall:0,held:0,quick:0,through:0,floated:0,still:0}
  const mixes=[[],...WAYS.map(w=>[w]),['quick','springy'],['swift','nimble','quick'],['wallborne','feathered'],['quick','ghostly','springy'],
    ['rooted','feathered'],['grounded','quick','wallborne'],['asleep','springy','quick'],['swift','wallborne','feathered','springy'],['slippery','quick','springy'],['slippery','swift','wallborne','feathered'],['slippery','ghostly','nimble'],['slight','quick','slippery'],['slight','wallborne','springy','swift']]
  for (const names of mixes) for (const skills of [undefined,PLAYER]) for (const others of [undefined,crowd]) {
    const inputs=[], has=n=>names.includes(n), step=skills?0:STEP*1.5; let a=next()*7
    for (let i=0; i<60; i++) {
      a+=next()<.5?(next()-.5)*.2:next()*7
      const held=(next()<.6?SPRINT:0)|(next()<.5?HOLD:0)|(next()<.1?DUCK:0), jump=next()<.5?JUMP:0
      for (let j=0; j<8; j++) inputs.push([Math.round(Math.cos(a)*1000),Math.round(Math.sin(a)*1000),held|(j?0:jump)])
    }
    const said=names.join('+')||'none', far=farthest(walk.sprintUnder({step,skills},Object.fromEntries(names.map(n=>[n,true]))),has('quick'))
    for (const w of go(names,{x:0,z:-3},inputs,{skills,step,others,feather:10})) {
      assert.ok(w.x>-8.5&&w.x<19.5&&w.z>-8.5&&w.z<8.5&&w.y>=0,said+', out of the yard: '+JSON.stringify(w))
      const h=heightOf(w)
      for (const s of yard(cellOf(w.x),cellOf(w.z)).spans) if (!s.ramp) assert.ok(quantize(s.hi)<=w.y||s.lo>=w.y+h-1e-9,said+', inside a cube: '+JSON.stringify(w))
      if (!clinging(w.grip)&&!clinging(w.was.grip)&&!w.kick&&!w.was.kick) assert.ok(w.far<=far+1/256,said+', further than it may go: '+JSON.stringify(w))
      if (has('rooted')||has('asleep')) { assert.equal(w.far,0,said); assert.equal(w.y,0); seen.still++ }
      if (has('grounded')) assert.ok(!clinging(w.grip)&&w.vy<=0&&!w.feathered&&!w.wallran,said+', off the ground: '+JSON.stringify(w))
      const into=crowd.some(o=>o.y<w.y+h&&w.y<o.y+o.height&&Math.hypot(o.x-w.x,o.z-w.z)<CLEAR-1/1024)
      if (others&&has('ghostly')) { if (into) seen.through++ } else if (others) assert.ok(!into,said+', into somebody: '+JSON.stringify(w))
      seen.asked++; if (w.vy>JUMP_SPEED) seen.up++; if (clinging(w.grip)) seen.held++; if (w.wallran>OWN.ticks+1) seen.wall++
      if (w.feathered>10) seen.floated++; if (has('quick')&&w.far>STEP*1.4) seen.quick++; if (has('slippery')&&w.far&&w.was.speed&&Math.abs(w.far/STEP-w.was.speed/PACE)<=1/16) seen.slid++
      assert.ok(w.vy<=SPRINGY_SPEED&&(w.wallran??0)<ENDLESS&&(w.feathered??0)<ENDLESS)
    }
  }
  for (const [what,n] of Object.entries(seen)) assert.ok(n>(what==='through'?0:10),'the runs covered '+what+': '+n)
  notes.push('random runs in a yard ('+JSON.stringify(seen).replace(/["{}]/g,'').replace(/,/g,', ')+')')
}
// A leap up and out, so many cells a second, that way (places.ts leap).
const leap=(up,out,way,more={})=>({vy:up+1/4096,...out?{pace:Math.round(out/SPEED*PACE),way,ride:riding(SKIDS,0,0)}:{},...more})
{
  const flown=path=>{ const i=path.findIndex(w=>!w.vy); return i<0?path:path.slice(0,i+1) }
  // That far each tick whatever is pressed, and up as far as anything thrown up.
  const own=flown(go([],leap(5,9,90000,{x:-9}),repeat(60,[0,0,0]),{columns:open})), end=own.at(-1)
  assert.ok(end.x+9>9*(own.length-1)/20&&end.x+9<9*own.length/20+.05&&near(end.z,0)&&end.y===0&&!end.pace&&!end.ride,'lands and is over: '+JSON.stringify(end))
  assert.ok(own.slice(0,-1).every(w=>near(w.far,9/20)&&soars(w)),'at that speed')
  for (const [mx,mz,act] of [[-1000,0,SPRINT],[0,1000,JUMP|HOLD],[1000,0,SPRINT|HOLD]]) for (const skills of [undefined,PLAYER]) for (const names of [[],['quick','swift','wallborne']])
    assert.deepEqual(flown(go(names,leap(5,9,90000,{x:-9}),repeat(60,[mx,mz,act]),{columns:open,skills})).map(w=>[w.x,w.z,w.y]),own.map(w=>[w.x,w.z,w.y]),'nor steered, nor sped up')
  assert.equal(flown(go([],leap(5,0,0),repeat(60,[0,0,0]),{columns:open})).at(-1).x,0); assert.ok(Math.abs(flown(go([],leap(5,0,0),repeat(60,[1000,0,0]),{columns:open})).at(-1).x)>1,'straight up it steers as in a jump')
  // Down with Duck held it is crouched and slides no further; crouched it goes as fast.
  { const low=flown(go([],leap(5,9,90000,{x:-9,crouch:true}),repeat(60,[0,0,DUCK]),{columns:open})), n=low.at(-1); assert.ok(n.crouch&&near(low[3].far,9/20)&&!n.pace) }
  // Held where it is, it only comes down.
  for (const way of ['rooted','asleep']) assert.ok(go([way],leap(5,9,90000),repeat(40,[0,0,HOLD]),{columns:open}).every(w=>w.far===0))
  // Against a wall the speed is gone; at a ledge in reach with the key held it hangs, and that ends it; somebody in the way stops it.
  { const w=go([],leap(4,9,90000,{x:7.6,z:-4}),repeat(40,[0,0,0])).at(-1); assert.ok(w.x<11&&w.x>10.4&&w.y===0&&!w.pace,'the wall: '+JSON.stringify(w)) }
  { const all=go([],leap(9,5,90000,{x:8,z:-4}),repeat(30,[1000,0,HOLD])), w=all.find(w=>clinging(w.grip)); assert.ok(w&&!w.pace&&!soars(w),'catches it: '+JSON.stringify(all.at(-1))) }
  { const w=flown(go([],leap(3,9,90000,{x:-3,z:-5}),repeat(40,[0,0,0]),{others:crowd})).at(-1); assert.ok(w.x<1+.01&&Math.hypot(w.x-1,w.z+5)>=CLEAR-1/1024,'somebody: '+JSON.stringify(w)) }
  // Thrown anywhere in the yard, by any amount a game may have.
  let state=91, caught=0, stopped=0
  const next=()=>(state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296
  for (let i=0; i<240; i++) {
    const up=1+Math.floor(next()*12), out=1+Math.floor(next()*13), way=Math.floor(next()*360000), a=next()*7, act=[0,HOLD,SPRINT|HOLD,DUCK][i%4]
    const names=i%5?[]:['springy','wallborne','feathered'], others=i%2?crowd:undefined
    for (const w of go(names,leap(up,out,way,{x:-2,z:-3}),repeat(50,[Math.round(Math.cos(a)*1000),Math.round(Math.sin(a)*1000),act]),{others,feather:10,step:STEP*1.5,keep:i<80})) {
      assert.ok(w.x>-8.5&&w.x<19.5&&w.z>-8.5&&w.z<8.5&&w.y>=0,'out of the yard: '+JSON.stringify(w))
      const h=heightOf(w), carried=soars(w.was)
      for (const s of yard(cellOf(w.x),cellOf(w.z)).spans) if (!s.ramp) assert.ok(quantize(s.hi)<=w.y||s.lo>=w.y+h-1e-9,'inside a cube: '+JSON.stringify(w))
      if (others) assert.ok(!crowd.some(o=>o.y<w.y+h&&w.y<o.y+o.height&&Math.hypot(o.x-w.x,o.z-w.z)<CLEAR-1/1024),'into somebody: '+JSON.stringify(w))
      if (!carried) continue
      assert.ok(clinging(w.grip)||w.far<=carried.pace/PACE*STEP+1/256,'faster than thrown: '+JSON.stringify(w)); assert.ok((w.pace??0)<=carried.pace)
      if (clinging(w.grip)) caught++; else if (w.vy&&(w.pace??0)<carried.pace*.9) stopped++
    }
  }
  assert.ok(caught>5&&stopped>5,[caught,stopped]+''); notes.push('leaps ('+caught+' caught a ledge, '+stopped+' were stopped by something)')
}
if (casesOut) fs.writeFileSync(casesOut,cases.join('\n')+'\n')
console.log('PASS ways of moving: '+notes.join('; '))
