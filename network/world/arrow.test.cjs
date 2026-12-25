// arrow.ts on its own: travel order, Pierce, geometry stopping a shot, towers,
// gravity and the checks on a game's numbers. Needs only typescript.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/arrow.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const ts=require('typescript')

const load=(file,deps={})=>{
  const js=ts.transpileModule(fs.readFileSync(path.join(__dirname,file),'utf8'),
    {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText
  const exports={}
  new Function('require','exports',js)(id=>{ if(!(id in deps))throw Error(file+' imports '+id); return deps[id] },exports)
  return exports
}
const walk=load('walk.ts')
const {fly,at,space,burstPoint,inBurst,settle,checkShot,aimOf,flightTime,eyeOf,feetOf,MUZZLE}=load('arrow.ts',{'./walk':walk})

const near=(a,b,msg)=>assert.ok(Math.abs(a-b)<1e-3,msg+': '+a+' vs '+b)
const none=new Set()
const flat=space(()=>undefined,()=>0,()=>0)
const target=(key,x,z=0)=>({key,x,z,y:0,radius:.4,height:1.8})
const east={x:0,y:1,z:0}, v={x:20,y:0,z:0}
const shoot=(solid,targets,room,options={})=>fly(options.launch??east,options.velocity??v,options.gravity??0,
  options.from??0,options.to??10,options.end??1,solid,targets,options.done??none,room)

// One target, no Pierce: the arrow stops in it where it reaches its edge.
let leg=shoot(flat,[target('a',5)],1)
assert.deepEqual(leg.hits.map(h=>h.key),['a'])
near(leg.stop,(5-.4)/20,'stops at the near edge')
assert.equal(leg.reason,'target')

// Travel order, whatever order the targets are listed in. Pierce 0 hits only
// the nearest; Pierce 1 passes through it into the next; Pierce N hits N+1.
const line=[target('far',9),target('mid',6),target('near',3)]
assert.deepEqual(shoot(flat,line,1).hits.map(h=>h.key),['near'],'default bows don\'t pierce')
assert.deepEqual(shoot(flat,line,2).hits.map(h=>h.key),['near','mid'],'Pierce 1: two targets')
leg=shoot(flat,line,3)
assert.deepEqual(leg.hits.map(h=>h.key),['near','mid','far'],'Pierce 2: three targets in travel order')
assert.ok(leg.hits[0].t<leg.hits[1].t && leg.hits[1].t<leg.hits[2].t)
leg=shoot(flat,line,4)
assert.deepEqual(leg.hits.map(h=>h.key),['near','mid','far'],'more Pierce than targets: all of them')
assert.equal(leg.reason,'spent','then flies on until spent')
near(leg.stop,1,'spent at the end of its range')

// A target that was already hit is passed through, not hit twice.
leg=shoot(flat,line,1,{done:new Set(['near'])})
assert.deepEqual(leg.hits.map(h=>h.key),['mid'])

// Two targets at the same distance: one pass hits both in a fixed order.
assert.deepEqual(shoot(flat,[target('b',4,.1),target('a',4,-.1)],2).hits.map(h=>h.key),['a','b'])

// Solid geometry stops it: nothing past the wall is hit, Pierce or not.
const wall=(x,z,h)=>(k,j)=>k===x&&j===z?h:0
let walled=space(()=>undefined,()=>0,wall(4,0,2))
leg=shoot(walled,line,3)
assert.deepEqual(leg.hits.map(h=>h.key),['near'],'the wall stops it after the first target')
assert.equal(leg.reason,'wall')
near(at(east,v,0,leg.stop).x,3.5,'stops at the face of the wall cell')
// A low wall: the arrow flies over it and on into the target behind it.
walled=space(()=>undefined,()=>0,wall(4,0,.5))
assert.deepEqual(shoot(walled,line,2).hits.map(h=>h.key),['near','mid'])
// The ground stops it too: shot downward, it lands.
leg=shoot(flat,[],1,{velocity:{x:10,y:-5,z:0}})
assert.equal(leg.reason,'wall')
near(at(east,{x:10,y:-5,z:0},0,leg.stop).y,0,'lands on the ground')
// Terrain the server hasn't loaded stops it.
leg=shoot(space(()=>undefined,x=>x<2?0:undefined,()=>0),line,3)
assert.deepEqual(leg.hits.map(h=>h.key),[])
near(at(east,v,0,leg.stop).x,2,'stops where loaded ground ends')
// Launched from inside geometry, it stops at once.
assert.deepEqual(shoot(flat,line,1,{launch:{x:0,y:-1,z:0}}),{hits:[],stop:0,reason:'wall'})

// Gravity: shot level from 1.5 cells up, it lands after sqrt(2h/g).
leg=shoot(flat,[],1,{launch:{x:0,y:1.5,z:0},velocity:{x:10,y:0,z:0},gravity:9.8,end:5})
near(leg.stop,Math.sqrt(2*1.5/9.8),'falls to the ground')
near(at({x:0,y:1.5,z:0},{x:0,y:0,z:0},9.8,1).y,1.5-4.9,'at() applies gravity')

// Towers: inside a tower's cells, its cubes and its ground are solid.
// A floor slab at height 3 over cells x 2..6 stops a shot fired up into it.
const tower=(k,j)=>k>=2&&k<=6&&j===0?{base:0,spans:[{lo:3-walk.SLAB,hi:3}]}:undefined
const towered=space(tower,()=>0,()=>0)
leg=shoot(towered,[],1,{velocity:{x:10,y:5,z:0}})
assert.equal(leg.reason,'wall')
const hit=at(east,{x:10,y:5,z:0},0,leg.stop)
near(hit.y,3-walk.SLAB,'stops under the floor slab')
assert.ok(hit.x>=1.5,'over the tower')
// Standing on that floor and shooting level, it flies over the floor.
leg=shoot(towered,[{key:'up',x:5,z:0,y:3,radius:.4,height:1.8}],1,{launch:{x:2,y:4.5,z:0}})
assert.deepEqual(leg.hits.map(h=>h.key),['up'],'hits a target standing on the floor')
// A block cube is a wall at its height; a ramp is solid under its slope.
const blocks=(k,j)=>j===0&&k===3?{base:0,spans:[{lo:0,hi:2}]}:j===0&&k===1?{base:0,spans:[]}:undefined
assert.equal(shoot(space(blocks,()=>0,()=>0),[target('b',6)],1).reason,'wall')
const ramp=(k,j)=>j===0&&k===3?{base:0,spans:[{lo:0,hi:1,ramp:{x:3,z:0,dx:1,dz:0}}]}:undefined
const sloped=space(ramp,()=>0,()=>0)
assert.equal(sloped(2.6,.05,0),true,'under the ramp near its low edge')
assert.equal(sloped(2.6,.5,0),false,'over it')
assert.equal(sloped(3.4,.8,0),true,'under it near its high edge')
// A tower's ground below its base is solid.
const based=space((k,j)=>j===0&&k===3?{base:2,spans:[]}:undefined,()=>0,()=>0)
assert.equal(based(3,1.9,0),true)
assert.equal(based(3,2.1,0),false)

// One flight in pieces is the same flight: the server flies a piece a tick.
const walked=space(()=>undefined,()=>0,wall(12,0,3))
const whole=shoot(walked,line,3,{end:2})
let pieces=[], done=new Set(), stop
for(let t=0;t<2&&stop===undefined;t+=.05){
  const piece=shoot(walked,line,3-done.size,{from:t,to:t+.05,end:2,done})
  for(const h of piece.hits){pieces.push(h);done.add(h.key)}
  stop=piece.stop
}
assert.deepEqual(pieces.map(h=>h.key),whole.hits.map(h=>h.key))
near(stop,whole.stop,'stops at the same time')

// A game's numbers are checked; defaults fill the rest.
assert.deepEqual(checkShot({speed:30,range:20}),{speed:30,range:20,pierce:0,gravity:0,damage:1,cooldownMicros:0n,kind:'arrow',impact:0,mends:0})
assert.equal(checkShot({speed:30,range:20,impact:3}).impact,3,'a bow may add Impact')
assert.deepEqual(checkShot({speed:16,range:8,mends:2}),{speed:16,range:8,pierce:0,gravity:0,damage:0,cooldownMicros:0n,kind:'mend',impact:0,mends:2},'one that mends hurts nobody')
assert.equal(checkShot({speed:16,range:8,mends:2,kind:'glow'}).kind,'glow')
for(const bad of [{speed:0,range:5},{speed:30,range:0},{speed:30,range:5,pierce:1.5},{speed:30,range:5,pierce:-1},
  {speed:1e9,range:5},{speed:30,range:1e9},{speed:NaN,range:5},{speed:30,range:5,cooldownMicros:-1n},
  {speed:30,range:5,damage:.5},{speed:30,range:5,gravity:-1},
  {speed:30,range:5,impact:1.5},{speed:30,range:5,impact:-1},{speed:30,range:5,impact:17},
  {speed:16,range:8,mends:.5},{speed:16,range:8,mends:-1},{speed:16,range:8,mends:1,damage:1},{speed:16,range:8,mends:1,impact:1}])
  assert.equal(checkShot(bad),undefined,JSON.stringify(bad,(k,v)=>typeof v==='bigint'?String(v):v))
assert.equal(checkShot(undefined),undefined)
near(flightTime({speed:30,range:15}),.5,'flight time')
assert.deepEqual(aimOf(0,0,1000),{x:0,y:0,z:1})
near(Math.hypot(...Object.values(aimOf(3,4,12))),1,'unit aim')
assert.equal(aimOf(0,0,0),undefined)
assert.equal(aimOf(1.5,0,0),undefined)
assert.equal(aimOf(2_000_000,0,0),undefined)
// The eye a shot leaves from follows the walker's motion row. Flat ground at
// 3: standing 1.5 over it, up with a jump, half as high crouched.
const ground3=()=>3, open=()=>undefined
near(eyeOf(open,ground3,{x:0,z:0,y:0,vy:0,crouch:false}),4.5,'standing on open ground')
near(eyeOf(open,ground3,{x:0,z:0,y:.325,vy:6.5,crouch:false}),4.825,'in a jump on open ground')
near(eyeOf(open,ground3,{x:0,z:0,y:0,vy:0,crouch:true}),3.75,'crouched on open ground')
// A one-cube beam over a tower floor: crouched under it the eye is below the
// beam, in open space, and a level shot flies under it to the end of its
// range; the standing eye would have been inside the beam.
const beam=(k,j)=>j===0&&k>=-1&&k<=6?{base:0,spans:[{lo:1,hi:2}]}:undefined
const beamSpace=space(beam,()=>0,()=>0)
const under=eyeOf(beam,()=>0,{x:0,z:0,y:0,vy:0,crouch:true})
near(under,.75,'crouched under the beam')
assert.equal(beamSpace(MUZZLE,under,0),false,'the crouched launch is in open space')
assert.equal(beamSpace(MUZZLE,1.5,0),true,'a standing eye there is inside the beam')
leg=fly({x:MUZZLE,y:under,z:0},{x:20,y:0,z:0},0,0,1,1,beamSpace,[],none,1)
assert.equal(leg.reason,'spent','flies under the beam to the end of its range')
near(eyeOf(beam,()=>0,{x:9,z:0,y:0,vy:0,crouch:false}),1.5,'open terrain past the tower')
near(eyeOf((k,j)=>({base:2,spans:[]}),()=>0,{x:0,z:0,y:3.2,vy:2.5,crouch:false}),4.7,'in a jump in a tower: its own height')
// Mid-mantle, stepping onto a three-cube ledge (vy 0, grip set): the eye is
// over the row's feet, not reseated down to the floor below the edge.
const ledgeWall=(k,j)=>({base:0,spans:k>=2?[{lo:0,hi:3}]:[]})
near(eyeOf(ledgeWall,()=>0,{x:1.4,z:0,y:3,vy:0,crouch:false,grip:1}),4.5,'stepping onto a ledge')
// Landed there, half over the edge of what holds them up: on it, as walking
// has them (walk.ts stand), so the shot leaves from up there and what is aimed
// at them meets them there. Off it altogether, a stale row reseats to the floor.
for(const lo of [0,2.75]) { // a wall's top, and a floor's slab with a room under it
  const up=(k,j)=>({base:0,spans:k>=2?[{lo,hi:3}]:[]})
  near(feetOf(up,()=>0,{x:1.4,z:0,y:3,vy:0,crouch:false}),3,'standing half over an edge')
  near(eyeOf(up,()=>0,{x:1.4,z:0,y:3,vy:0,crouch:false}),4.5,'its eye'); near(eyeOf(up,()=>0,{x:1.4,z:0,y:3,vy:0,crouch:true}),3.75,'and crouched')
  near(feetOf(up,()=>0,{x:1.1,z:0,y:3,vy:0,crouch:false}),0,'a standing row past the edge reseats to the floor')
}

// Where a shot that bursts does so against something solid: in the open, by
// where it went in, whatever is left of its speed there.
const apart=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const bursts=(launch,velocity,gravity,solid,end=3.2)=>{
  const leg=fly(launch,velocity,gravity,0,end,end,solid,[],none,Infinity)
  assert.equal(leg.reason,'wall')
  const t=Math.round(leg.stop*1e6)/1e6, met=at(launch,velocity,gravity,t), p=burstPoint(launch,velocity,gravity,t,solid)
  assert.ok(apart(p,met)<=.1+1e-6,'within a tenth of a cell of where it went in: '+apart(p,met))
  return {t,met,p}
}
// Straight up into a ceiling just under the top of its flight, with a tenth of
// a cell a second left: a tenth of a cell back is .14 s ago, not 1 s and 5 cells.
const ceiling=(x,y)=>y>=20, up20={x:0,y:20,z:0}
let burst=bursts({x:0,y:.0005,z:0},up20,10,ceiling)
near(burst.t,1.99,'it meets the ceiling next to its top')
assert.ok(!ceiling(burst.p.x,burst.p.y)&&burst.p.y>19.89,'just below the ceiling: '+burst.p.y)
assert.ok(inBurst(burst.p,2,{key:'near',x:0,z:0,y:17.9,radius:.4,height:1.8},ceiling),'somebody right below it')
assert.ok(!inBurst(burst.p,2,{key:'low',x:0,z:0,y:12.9,radius:.4,height:1.8},ceiling),'not somebody five cells lower')
// With no speed left at all, on the way up, over the top and down onto a
// ledge, and slowly: always there, and in the open.
for(const y of [1e-9,1e-6,1e-4,.01,.5]) assert.ok(!ceiling(0,bursts({x:0,y,z:0},up20,10,ceiling).p.y),'near its top from '+y)
for(const [launch,velocity,gravity,solid] of [
  [{x:0,y:1,z:0},{x:.02,y:2,z:0},10,(x,y)=>x>=.0041],                 // a wall at its very top
  [{x:0,y:1,z:0},{x:1,y:4,z:0},10,(x,y)=>x>.41&&y<1.799],             // down onto a ledge just past it
  [{x:0,y:1,z:0},{x:20,y:0,z:0},0,x=>x>=5],                           // a level shot
  [{x:0,y:1,z:0},{x:.01,y:0,z:0},0,x=>x>=.02],                        // a very slow one
  [{x:0,y:1,z:0},{x:60,y:60,z:0},100,(x,y)=>y<0],                     // a lob into the ground
]) { const {p}=bursts(launch,velocity,gravity,solid); assert.ok(!solid(p.x,p.y,p.z),'in the open: '+JSON.stringify(p)) }
// A level one is as far off the wall as it ever was.
near(bursts(east,v,0,x=>x>=5).p.x,4.9,'a tenth of a cell off the wall')
// Something solid right where it leaves: it goes back no further than that,
// and where it left from inside a wall it stays there and reaches nobody.
burst=bursts(east,v,0,x=>x>=.03); near(burst.p.x,0,'no further back than it came from')
burst=bursts(east,v,0,()=>true); assert.deepEqual(burst.p,burst.met); assert.ok(!inBurst(burst.p,2,target('a',.5),()=>true))

// What a shot leaves behind: numbers that fit, and where it comes to rest.
const cloud={kind:'cloud',radius:2,damage:1,seconds:4,every:1}, leaving=leaves=>checkShot({speed:10,range:10,...leaves});
assert.deepEqual(leaving({leaves:cloud}).leaves,cloud); assert.equal(leaving({}).leaves,undefined);
for(const bad of [{radius:0},{radius:7},{damage:0},{damage:.5},{seconds:31},{seconds:NaN},{every:.2},{every:5},{every:undefined},{kind:''},{kind:undefined},{kind:'crescent'},{kind:'arrow'}])
  assert.equal(leaving({leaves:{...cloud,...bad}}),undefined,JSON.stringify(bad));
assert.equal(leaving({mends:1,leaves:cloud}),undefined,'one that mends leaves nothing'); assert.equal(leaving({kind:'cloud',leaves:cloud}),undefined);
// The ward one that mends may lay: only one that mends, and numbers that fit.
const light={kind:'light',radius:2,seconds:4,takes:5}, warding=more=>checkShot({speed:10,range:10,mends:1,...more});
assert.deepEqual(warding({wards:light}).wards,light); assert.equal(warding({}).wards,undefined);
for(const bad of [{radius:0},{radius:7},{takes:0},{takes:.5},{takes:undefined},{seconds:31},{seconds:.1},{seconds:NaN},{kind:''},{kind:undefined},{kind:'crescent'},{kind:'mend'}])
  assert.equal(warding({wards:{...light,...bad}}),undefined,JSON.stringify(bad));
assert.equal(warding({mends:0,wards:light}),undefined,'one that mends nobody lays none'); assert.equal(warding({kind:'light',wards:light}),undefined);
// Going unseen, only by one that mends; and what shows who is about, only by one that doesn't.
const mist={kind:'mist',seconds:6}, eye={kind:'eye',radius:9,seconds:4};
assert.deepEqual(warding({veils:mist}).veils,mist); assert.equal(leaving({veils:mist}),undefined); assert.deepEqual(leaving({reveals:eye}).reveals,eye); assert.equal(warding({reveals:eye}),undefined);
for(const bad of [{seconds:31},{seconds:.1},{seconds:undefined},{kind:''},{kind:'crescent'},{kind:'mend'}]) assert.equal(warding({veils:{...mist,...bad}}),undefined,JSON.stringify(bad));
for(const bad of [{radius:0},{radius:17},{radius:NaN},{seconds:31},{kind:'arrow'},{kind:undefined}]) assert.equal(leaving({reveals:{...eye,...bad}}),undefined,JSON.stringify(bad));
const rests=(y,solid)=>settle({x:0,y,z:0},solid).y, onGround=(_x,y)=>y<0;
for(const y of [.01,.3,1.4,9]) assert.ok(Math.abs(rests(y,onGround)-.5)<=.11,'half a cell up from '+y+': '+rests(y,onGround));
assert.ok(rests(5,(x,y)=>y<0||(y>=3&&y<4))>4.3,'on the floor below it and not the ground'); assert.ok(rests(.1,(x,y)=>y<0||y>=.3)<.3,'under a low roof');
assert.equal(rests(-1,onGround),-1,'and nowhere from inside a wall');

console.log('PASS arrows: travel order, Pierce N hits N+1, walls and ground stop them, towers, gravity, flight in pieces, checked numbers, eye height (open ground, jump, crouch, under a beam, mid-mantle, half over an edge), bursts beside what they hit whatever their speed, what one leaves, the ward one lays, going unseen and seeing')
