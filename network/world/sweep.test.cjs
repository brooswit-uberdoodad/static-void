// sweep.ts on its own: strike sides and strafing, contacts in sweep order,
// each target once, Pierce N hits N+1 and stops there, Cleave widens the arc
// without more reach or hits, walls stop the blade and hide what's behind.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/sweep.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const ts=require('typescript')

const lib={}
new Function('require','exports',ts.transpileModule(fs.readFileSync(path.join(__dirname,'sweep.ts'),'utf8'),
  {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{throw Error('imports '+id)},lib)
const {nextSide,swingSide,arcOf,checkSweep,defaultSweep,angleRight,direction,progress,sweep,crescentSpeed,crescentRange,crescentWall,crescentContact,crescentLeg,CRESCENT}=lib

// Sides: start R→L, then alternate whether standing or moving any way;
// strafing no longer picks a side.
assert.equal(nextSide('',0),'rl')
assert.equal(nextSide('rl',0),'lr')
assert.equal(nextSide('lr',0),'rl')
for (const strafe of [-1,1]) {
  assert.equal(nextSide('',strafe),'rl','strafing: still R→L first')
  assert.equal(nextSide('rl',strafe),'lr','strafing: still alternates to L→R')
  assert.equal(nextSide('lr',strafe),'rl','strafing: still alternates to R→L')
}
let side='', seen=[]
for (let i=0;i<4;i++) { side=nextSide(side,0); seen.push(side) }
assert.deepEqual(seen,['rl','lr','rl','lr'])

// Geometry: facing +z has +x on its right.
assert.equal(Math.round(angleRight(0,1,1,0)),90)
assert.equal(Math.round(angleRight(0,1,-1,0)),-90)
assert.equal(Math.round(angleRight(0,1,0,1)),0)
const d=direction(0,1,90); assert(Math.abs(d.x-1)<1e-9 && Math.abs(d.z)<1e-9)
assert.equal(progress('rl',60,30),0); assert.equal(progress('lr',60,-30),0)

// Cleave widens only the arc.
const rules=checkSweep(undefined)
assert.equal(swingSide(rules,'rl'),'lr')
const fixed=checkSweep({fixedSide:'rl'})
for (const last of ['', 'rl', 'lr']) assert.equal(swingSide(fixed,last),'rl')
assert.throws(()=>checkSweep({fixedSide:'up'}), /fixedSide/)
assert.deepEqual(rules,defaultSweep)
assert.equal(arcOf(rules,0),60); assert.equal(arcOf(rules,2),100); assert.equal(arcOf(rules,16),240)
for (const bad of [{reach:0},{arc:400},{arc:90,maxArc:60},{perCleave:-1},{step:0},{cooldownMicros:1}])
  assert.throws(()=>checkSweep(bad))

const open=(dx,dz,distance)=>distance
const at={x:0,z:0}, north={x:0,z:1}
const t=(key,x,z)=>({key,x,z,radius:0.3})
// Three in a row across the front, right to left: a (right), b (centre), c (left).
const row=[t('c',-0.5,1),t('a',0.5,1),t('b',0,1)]
let r=sweep(at,north,'rl',100,1.5,5,row,open)
assert.deepEqual(r.hits,['a','b','c'],'R→L meets the right one first')
assert.equal(r.reason,'end'); assert.equal(r.stop,100)
r=sweep(at,north,'lr',100,1.5,5,row,open)
assert.deepEqual(r.hits,['c','b','a'],'L→R meets the left one first')

// Pierce 0 hits one and stops on it; Pierce N hits N+1.
r=sweep(at,north,'rl',100,1.5,0,row,open)
assert.deepEqual(r.hits,['a']); assert.equal(r.reason,'pierce'); assert(r.stop<50)
r=sweep(at,north,'rl',100,1.5,1,row,open)
assert.deepEqual(r.hits,['a','b']); assert.equal(r.reason,'pierce')
// Pierce 3 hits up to four: four targets, all hit, stopping on the fourth.
const four=[t('w',0.9,0.9),t('x',0.35,1.2),t('y',-0.35,1.2),t('z',-0.9,0.9)]
r=sweep(at,north,'rl',120,1.5,3,four,open)
assert.deepEqual(r.hits,['w','x','y','z']); assert.equal(r.reason,'pierce')
// Fewer targets than the limit: all hit and the blade carries on.
r=sweep(at,north,'rl',120,1.5,3,[t('x',0.2,1)],open)
assert.deepEqual(r.hits,['x']); assert.equal(r.reason,'end')
// Each target at most once, even listed twice.
r=sweep(at,north,'rl',120,1.5,3,[t('x',0.2,1),t('x',0.2,1)],open)
assert.deepEqual(r.hits,['x'])

// Cleave: the narrow arc misses a target off to the side; a wider arc meets it.
const side90=[t('s',1,0.2)]
assert.deepEqual(sweep(at,north,'rl',arcOf(rules,0),1.5,0,side90,open).hits,[])
assert.deepEqual(sweep(at,north,'rl',arcOf(rules,4),1.5,0,side90,open).hits,['s'])
// Cleave never adds reach: too far away stays missed.
assert.deepEqual(sweep(at,north,'rl',arcOf(rules,16),1.5,0,[t('far',0,2)],open).hits,[])
// …or hits: Pierce still limits a wide arc.
assert.equal(sweep(at,north,'rl',arcOf(rules,8),1.5,0,four,open).hits.length,1)

// A wall to the left at 1 cell stops an R→L swing partway: what's left of it
// isn't hit, and the stop is where the blade met the wall.
const wallLeft=(dx,dz,distance)=>dx<-0.3 ? Math.min(distance,0.8) : distance
r=sweep(at,north,'rl',120,1.5,5,[t('a',0.5,1),t('c',-1,0.6)],wallLeft)
assert.deepEqual(r.hits,['a']); assert.equal(r.reason,'wall'); assert(r.stop>0 && r.stop<120)
// L→R starts at the wall: it stops at once and hits nothing.
r=sweep(at,north,'lr',120,1.5,5,[t('a',0.5,1)],wallLeft)
assert.deepEqual(r.hits,[]); assert.equal(r.reason,'wall'); assert.equal(r.stop,0)
// A target straight behind a low wall in front is out of reach, but the
// blade still sweeps where the wall isn't within reach.
// The wall is a real slab at z = 0.5, |x| < 0.2: a ray meets it where it
// crosses that line.
const thin=(dx,dz,distance)=>dz>0 && Math.abs(dx*0.5/dz)<0.2 ? Math.min(distance,0.5/dz) : distance
r=sweep(at,north,'rl',60,1.5,5,[t('hid',0,1.2)],thin)
assert.deepEqual(r.hits,[])

// The blade is a finite segment, not a ray. At the edge of reach a target
// whose silhouette crosses into the arc but which no blade position touches
// is missed: 1.89 cells away at +40°, radius 0.4, with a 60° arc and 1.5 reach
// the nearest any blade gets is about 0.49 cells from its centre.
const fat=(key,x,z)=>({key,x,z,radius:0.4})
const polar=(key,deg,d)=>fat(key,d*Math.sin(deg*Math.PI/180),d*Math.cos(deg*Math.PI/180))
r=sweep(at,north,'rl',60,1.5,0,[polar('edge',40,1.89)],open)
assert.deepEqual(r.hits,[],'no blade position reaches an edge target'); assert.equal(r.reason,'end')
// Straight ahead the tip still reaches a target whose near side is in reach.
assert.deepEqual(sweep(at,north,'rl',60,1.5,0,[polar('tip',0,1.8)],open).hits,['tip'])
// Near max range only the tip touches, and later than the silhouette says:
// a nearer target the blade really reaches first takes Pierce 0's hit.
r=sweep(at,north,'rl',60,1.5,0,[polar('far',20,1.85),polar('near',5,1)],open)
assert.deepEqual(r.hits,['near'],'first real contact wins near max range')
r=sweep(at,north,'rl',60,1.5,1,[polar('far',20,1.85),polar('near',5,1)],open)
assert.deepEqual(r.hits,['near','far'])
// Obstruction is checked on the ray the blade is on when it first touches:
// a post on the line to the target's centre doesn't hide its near edge.
const post=(dx,dz,distance)=>Math.abs(Math.atan2(dx,dz)*180/Math.PI-10)<5 ? Math.min(distance,0.4) : distance
r=sweep(at,north,'rl',60,1.5,0,[t('edge-seen',1*Math.sin(Math.PI/18),1*Math.cos(Math.PI/18))],post)
assert.deepEqual(r.hits,['edge-seen']); assert.equal(r.reason,'pierce')

// Facing any way: rotate the whole picture and the order holds.
r=sweep({x:5,z:5},{x:1,z:0},'rl',100,1.5,5,[t('right',6,4.5),t('left',6,5.5)],open)
assert.deepEqual(r.hits,['right','left'],'facing +x, -z is on the right')
// No facing reads as +z.
assert.deepEqual(sweep(at,{x:0,z:0},'rl',100,1.5,5,row,open).hits,['a','b','c'])

// The melee crescent: the arc at a radius that grows from the attacker.
assert.equal(CRESCENT,'crescent')
assert.equal(crescentSpeed(1.5,100_000n),15,'across the reach in the cut')
assert.equal(crescentSpeed(1.5,0n),15,'a tenth of a second with no cut')
assert.equal(crescentSpeed(1.5,300_000n),5)
// Contact: straight ahead its circle starts at d - r; off to the side only
// an edge ray can touch it; behind, never; standing in it, at once.
const near=(c,enter)=>{ assert.ok(c); assert(Math.abs(c.enter-enter)<1e-9,c.enter+' vs '+enter) }
near(crescentContact(at,north,60,t('ahead',0,1)),0.7)
const edge=crescentContact(at,north,80,t('edge',1,1))
assert.ok(edge && edge.a===40 && edge.enter>1.13 && edge.enter<1.14,'45° right of an 80° arc: met by its right edge')
assert.equal(crescentContact(at,north,60,t('edge',1,1)),undefined,'past a 60° arc\'s edge by more than its radius: never')
assert.equal(crescentContact(at,north,60,t('wide',1,0)),undefined,'90° right of a 60° arc: never')
const wide=crescentContact(at,north,150,t('wide',1,0))
assert.ok(wide && wide.a===75 && wide.enter>0.81 && wide.enter<0.82,'a Cleave-wide arc meets it on its edge')
assert.equal(crescentContact(at,north,60,t('behind',0,-1)),undefined,'behind: never')
near(crescentContact(at,north,360,t('behind',0,-1)),0.7)
near(crescentContact(at,north,60,t('on',0.1,0)),0)
// Range: the nearest wall on any of its rays, or its reach.
assert.deepEqual(crescentRange(north,60,1.5,open),{range:1.5,walled:false})
const leftWall=(dx,dz,distance)=>dx<-0.4 ? Math.min(distance,0.9) : distance
assert.deepEqual(crescentRange(north,60,1.5,leftWall),{range:0.9,walled:true},'a wall off the left edge stops all of it')
assert.deepEqual(crescentRange(north,40,1.5,leftWall),{range:1.5,walled:false},'a narrower arc misses it')
// Where that wall is: the ray that met it nearest, the straightest of equals.
assert.equal(crescentWall(north,60,1.5,open),undefined,'nothing in the way')
{ const met=crescentWall(north,60,1.5,leftWall); assert.ok(met.x<-0.4*0.9&&met.z>0); assert(Math.abs(Math.hypot(met.x,met.z)-0.9)<1e-9) }
{ const met=crescentWall(north,60,1.5,(dx,dz,distance)=>Math.min(distance,0.7)); assert.deepEqual([met.x,met.z],[0,0.7]) }
// A leg meets what its front passes, nearest first, up to `left`, never what
// is done, behind a wall, already passed or not yet reached.
const field=[t('far',0,1.3),t('near',0,0.9),t('side',-0.5,1)]
assert.deepEqual(crescentLeg(at,north,60,1.5,-1,0.75,field,open,new Set(),9).map(h=>h.key),['near'])
assert.deepEqual(crescentLeg(at,north,60,1.5,0.75,1.5,field,open,new Set(['near']),9).map(h=>h.key),['side','far'])
assert.deepEqual(crescentLeg(at,north,60,1.5,-1,1.5,field,open,new Set(),1).map(h=>h.key),['near'],'left 1')
assert.deepEqual(crescentLeg(at,north,60,1.5,1.45,1.5,[t('passed',0,0.5)],open,new Set(),9),[],'its front is past it')
assert.deepEqual(crescentLeg(at,north,60,0.4,-1,1.5,field,open,new Set(),9),[],'nothing past its range')
const slab=(dx,dz,distance)=>Math.abs(dx)<0.1 ? Math.min(distance,0.3) : distance
assert.deepEqual(crescentLeg(at,north,60,1.5,-1,1.5,[t('hidden',0,1),t('beside',0.8,0.9)],slab,new Set(),9).map(h=>h.key),['beside'],
  'behind a post on its ray: hidden; beside it: met')
// Ties go by key, so every server meets them in the same order.
assert.deepEqual(crescentLeg(at,north,120,1.5,-1,1.5,[t('b',0.5,0.8),t('a',-0.5,0.8)],open,new Set(),9).map(h=>h.key),['a','b'])

console.log('PASS sweep.ts: the crescent\'s speed, contacts ahead, on its edges, never behind, its range on walls, legs nearest first, each once, hidden behind a post, ties by key; sides alternate from R→L whatever the strafe, contacts in sweep order, Pierce N hits N+1 and stops, Cleave widens only the arc, walls stop the blade and hide targets, finite blade at the edge of reach, first real contact near max range, obstruction on the contact ray, any facing')
