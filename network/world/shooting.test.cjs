// Shooting on the world server, using the module's real reducers, clock and
// view with in-memory tables: a bow's arrow flies over the room's real
// terrain, hits the creature through the combat path, stops in it unless it
// pierces, sticks in the ground, and is cleared away. Builds its own module
// copy with fixtures/archery-rules.ts and type-checks it as the real build does.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/shooting.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'shooting-'))
require('./stage.cjs').stage(out,{rules:path.join(world,'fixtures/archery-rules.ts')})
const program=ts.createProgram(['survey','walk','items','arrow','rules'].map(f=>out+'/src/'+f+'.ts'),{strict:true,skipLibCheck:true,
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
const sdk=process.env.STATIC_VOID_SDK_ROOT||(process.env.NODE_PATH||'').split(path.delimiter)[0]
assert.ok(sdk&&fs.existsSync(path.join(sdk,'spacetimedb')),'set STATIC_VOID_SDK_ROOT or NODE_PATH to the locked dependencies')
fs.symlinkSync(sdk,out+'/node_modules','dir')
const moduleCheck=ts.createProgram([out+'/src/index.ts'],{strict:true,skipLibCheck:true,noEmit:true,isolatedModules:true,
  target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  lib:['lib.es2021.d.ts','lib.dom.d.ts']})
const moduleErrors=ts.getPreEmitDiagnostics(moduleCheck)
assert.equal(moduleErrors.length,0,ts.formatDiagnostics(moduleErrors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))

const {api,client,timer,db,survey}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B')), c=client(id('C'))
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const me=p=>db.player.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
const act=(p,choice)=>api.actionIntent(p,{sequence:me(p).actionSeq+1,choice})
const shots=()=>[...db.projectile.iter()].filter(s=>s.roomId==='alpha')
const tick=micros=>{const clock=db.shotClock.roomId.find('alpha'); if(clock)api.shotTurn(timer(micros),{clock})}

// The terrain's height at a cell, from the room's loaded chunks.
const height=(x,z)=>{
  const row=db.chunk.key.find('alpha:'+Math.floor(x/survey.size)+':'+Math.floor(z/survey.size))
  return survey.heightAt(survey.surfaceOf(row.payload),x,z)
}
// Aim from the shooter's eye (1.5 over the ground at the origin) at a point.
const aimAt=(x,y,z)=>{const dx=x,dy=y-(height(0,0)+1.5),dz=z,l=Math.hypot(dx,dy,dz)
  return {ax:Math.round(dx/l*1000),ay:Math.round(dy/l*1000),az:Math.round(dz/l*1000)}}
const shoot=(p,aim)=>api.shootIntent(p,{sequence:me(p).actionSeq+1,...aim})
const atCreature=()=>aimAt(slime().x,height(slime().x,slime().z)+0.9,slime().z)

api.joinRoom(a,{roomId:'alpha',intent:'host'})
api.joinRoom(b,{roomId:'alpha',intent:'join'})
api.joinRoom(c,{roomId:'beta',intent:'host'})
const start=slime()
assert.ok(start && start.health===2 && start.x>=2)

// Nothing that shoots: the press uses its sequence number and nothing else.
act(a,1)
assert.equal(me(a).equipment,'sword')
shoot(a,atCreature())
assert.equal(me(a).actionSeq,2)
assert.equal(shots().length,0,'a sword doesn\'t shoot')
assert.equal(db.shotClock.roomId.find('alpha'),undefined)

// A bow releases one arrow, from the shooter's eye toward the aim. The room
// sees it; the other room doesn't. Recovery starts at the release.
act(a,4)
let clock=1_000_000n
at(a,clock)
shoot(a,atCreature())
assert.equal(shots().length,1)
let arrow=shots()[0]
assert.ok(arrow.owner===ids.A && arrow.kind==='arrow' && arrow.stopped===0n && !arrow.stuck)
assert.ok(Math.abs(arrow.y-(height(0,0)+1.5))<0.5,'leaves from the shooter\'s eye')
assert.ok(arrow.vx>19,'flies east at the bow\'s speed')
assert.deepEqual(api.projectilesInMyRoom(b).map(s=>s.id),[arrow.id],'the room sees the arrow')
assert.deepEqual(api.projectilesInMyRoom(c),[],'another room doesn\'t')
assert.equal(db.explorer.identity.find(a.sender).readyAt,clock+1_000_000n)
assert.ok(db.shotClock.roomId.find('alpha'),'a room with arrows runs a clock')
const seq=me(a).actionSeq
shoot(a,atCreature())
assert.equal(shots().length,1,'recovering: no second arrow')
assert.equal(me(a).actionSeq,seq+1)
assert.equal(slime().health,2,'the release hits nothing by itself')

// It flies a tick at a time and stops in the creature: one hit, through the
// combat path (a revision, and no reaction from this far away).
let t=clock
while(!shots()[0].stopped&&t<clock+2_000_000n)tick(t+=50_000n)
arrow=shots()[0]
assert.equal(slime().health,1,'the arrow took one health')
assert.equal(slime().revision,start.revision+1)
assert.equal(arrow.hits,1)
assert.equal(arrow.stuck,false)
const flight=Number(arrow.stopped)/1e6
assert.ok(Math.abs(flight-(start.x-0.4-0.35)/20)<0.03,'stops where it reached the creature: '+flight)
assert.equal(db.reaction.roomId.find('alpha'),undefined,'no counter from range')
// A stopped arrow stays a moment for clients to see, then goes, with its clock.
tick(t+=50_000n)
assert.equal(shots().length,1)
tick(clock+arrow.stopped+300_000n)
assert.equal(shots().length,0)
assert.equal(db.flight.id.find(arrow.id),undefined)
tick(clock+arrow.stopped+350_000n)
assert.equal(db.shotClock.roomId.find('alpha'),undefined,'no arrows, no clock')

// Shot at the ground, it sticks there and stays longer.
clock+=2_000_000n
at(a,clock)
shoot(a,aimAt(2,height(2,0)-0.5,0))
t=clock
while(!shots()[0].stopped&&t<clock+2_000_000n)tick(t+=50_000n)
arrow=shots()[0]
assert.equal(arrow.stuck,true,'stuck in the ground')
assert.equal(arrow.hits,0)
assert.equal(slime().health,1)
tick(clock+arrow.stopped+2_000_000n)
assert.equal(shots().length,1,'still there')
tick(clock+arrow.stopped+3_000_000n)
assert.equal(shots().length,0)

// A longbow's arrow pierces one target: it hits the creature and flies on.
act(a,5)
assert.equal(me(a).equipment,'longbow')
clock+=4_000_000n
at(a,clock)
const level=atCreature()
shoot(a,level)
t=clock
while(shots().length&&!shots()[0].stopped&&t<clock+2_000_000n)tick(t+=50_000n)
arrow=shots()[0]
assert.equal(slime().health,0,'hit')
assert.equal(arrow.hits,1)
assert.ok(Number(arrow.stopped)/1e6>(start.x+0.4)/20,'and flew on past it')
assert.equal(db.entityClock.roomId.find('alpha'),undefined,'a defeated creature stops its clock')

// A new world clears every arrow in the room.
act(a,11)
assert.equal(slime().health,2)
clock+=4_000_000n
at(a,clock)
shoot(a,atCreature())
assert.equal(shots().filter(s=>!s.stopped).length,1)
act(a,100)
assert.equal(shots().length,0,'a new world clears the arrows')
assert.equal(db.shotClock.roomId.find('alpha'),undefined)

// The shooter leaving doesn't stop an arrow already in flight.
clock+=4_000_000n
at(a,clock)
shoot(a,atCreature())
const before=slime().health
api.leave(a)
// SpacetimeDB's lookup gives null, not undefined, for a missing row.
const lookup=db.player.identity.find
db.player.identity.find=key=>lookup(key)??null
t=clock
while(shots().length&&!shots()[0].stopped&&t<clock+2_000_000n)tick(t+=50_000n)
db.player.identity.find=lookup
assert.equal(slime().health,before-1,'it still lands')
assert.equal(db.reaction.roomId.find('alpha'),undefined,'and no counter against a missing player')

// A malformed aim, or none, is refused without an arrow.
for(const aim of [{ax:0,ay:0,az:0},{ax:2_000_000,ay:0,az:0}]){
  b.timestamp.microsSinceUnixEpoch=clock+=4_000_000n
  act(b,1); act(b,4)
  const n=shots().length
  shoot(b,aim)
  assert.equal(shots().length,n)
}
// The arrow leaves from the eye where the shooter really is: half as high
// over the feet crouched, and up with the feet in a jump.
const motion=p=>db.motion.identity.find(p.sender)
const step=(p,act)=>api.stepIntent(p,{sequence:motion(p).sequence+1,mx:0,mz:0,act})
const eyeShot=()=>{
  b.timestamp.microsSinceUnixEpoch=clock+=4_000_000n
  const n=shots().length
  shoot(b,{ax:1000,ay:0,az:0})
  assert.equal(shots().length,n+1,'b shoots')
  return shots().reduce((x,s)=>s.id>x.id?s:x).y
}
const ground=height(motion(b).x,motion(b).z)
const standing=eyeShot()
assert.ok(Math.abs(standing-(ground+1.5))<1e-9,'standing: 1.5 over the ground '+standing)
step(b,2)
assert.equal(motion(b).crouch,true)
const low=eyeShot()
assert.ok(Math.abs(standing-low-0.75)<1e-9,'crouched: the eye is 0.75 lower '+low)
step(b,0)
assert.equal(motion(b).crouch,false,'stands up again')
step(b,1)
assert.ok(motion(b).vy>0&&motion(b).y>0,'in a jump')
const high=eyeShot()
assert.ok(Math.abs(high-standing-motion(b).y)<1e-9,'in a jump: up with the feet '+high)
console.log('PASS shooting: bows release travelling arrows, hits go through combat, Pierce flies on, ground sticks, rooms and new worlds, eye height follows jump and crouch')
