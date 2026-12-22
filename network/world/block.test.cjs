// Melee blocking on the world server (meleeBlockArc through swingIntent, the
// creature's counter in entityTurn, and setGuard and setBlocking), using the module's real
// reducers and views with in-memory tables and fixtures/block-rules.ts as the
// game's rules: a strike from the front into a raised shield deals no damage,
// rolls no reaction, keeps the guard and is recorded once as a block; from
// behind, with the shield lowered or with no facing it lands as usual; any
// reaction drops a raised guard, which can't be raised again until the
// reaction ends; arrows are never blocked. Two standing right against each
// other, as near as their bodies let them, guard the same way.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/block.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'block-'))
require('./stage.cjs').stage(out,{rules:path.join(world,'fixtures/block-rules.ts')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','rules'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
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

const {api,client,timer,db,rules,rolls,survey}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B')), c=client(id('C'))
let clock=0n
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const later=(micros=1_000_000n)=>{clock+=micros; for (const p of [a,b,c]) at(p,clock)}
const me=p=>db.player.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
const stance=p=>db.stance.identity.find(p.sender)
const blockOf=p=>db.block.identity.find(p.sender)
const hitOf=p=>db.hitState.key.find('player:'+p.sender.toHexString())
const go=require('./fixtures/go.cjs')
const goTo=(p,x,z)=>go({api,me,tick:()=>later(100_000n)},p,x,z)
const itemAt=(def,x,z)=>[...db.item.iter()].find(i=>i.def===def&&i.x===x&&i.z===z&&!i.owner)
function wield(p,def,x,z,slot='kit0.mainHand') {
  const it=itemAt(def,x,z); assert.ok(it,def+' at '+x+','+z)
  goTo(p,x,z); api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:slot})
  assert.equal(db.item.id.find(it.id).slot,slot,def+' in '+slot)
}
const north={ax:0,az:1_000_000}, south={ax:0,az:-1_000_000}, east={ax:1_000_000,az:0}, west={ax:-1_000_000,az:0}
const guard=(p,face,up=true)=>api.setGuard(p,{blocking:up,...face})
const facing=p=>{ const g=db.guard.identity.find(p.sender); return g&&[g.x,g.z] }
// The room's shot tick, 50 ms at a time, until every melee crescent stops:
// a swing lands only as its crescent travels.
const fly=()=>{
  for (let i=0; i<40 && [...db.projectile.iter()].some(s=>s.kind==='crescent'&&!s.stopped); i++) {
    clock+=50_000n
    api.shotTurn(timer(clock),{clock:db.shotClock.roomId.find('alpha')})
  }
}
const swing=(p,face)=>{
  later()
  api.swingIntent(p,{sequence:me(p).actionSeq+1,...face,strafe:0})
  fly()
  return db.swing.identity.find(p.sender)
}
const health=p=>me(p).health

api.joinRoom(a,{roomId:'alpha',intent:'host'})
api.joinRoom(b,{roomId:'alpha',intent:'join'})
api.joinRoom(c,{roomId:'alpha',intent:'join'})
assert.deepEqual([slime().x,slime().z],[2,0],'the slime starts east of the start')
goTo(a,-2,0)

// Arrows are never blocked, and never hit players: C shoots the slime from the
// start while B stands guarding beside the line, facing C.
wield(c,'bow',1,3); api.setDrawn(c,{drawn:true}); goTo(c,0,0)
wield(b,'sword',0,2); wield(b,'shield',0,3,'kit0.offHand'); api.setDrawn(b,{drawn:true}); goTo(b,1,1)
guard(b,{ax:-1_000_000,az:-1_000_000})
assert.equal(stance(b).blocking,true,'B raised the shield')
const height=(x,z)=>{
  const row=db.chunk.key.find('alpha:'+Math.floor(x/survey.size)+':'+Math.floor(z/survey.size))
  return survey.heightAt(survey.surfaceOf(row.payload),x,z)
}
const eye=height(0,0)+1.5, sx=slime().x, sy=height(sx,0)+0.9
const l=Math.hypot(sx,sy-eye)
later(); api.shootIntent(c,{sequence:me(c).actionSeq+1,ax:Math.round(sx/l*1000),ay:Math.round((sy-eye)/l*1000),az:0})
for (let i=1; i<=20 && db.shotClock.roomId.find('alpha'); i++)
  api.shotTurn(timer(clock+BigInt(i)*100_000n),{clock:db.shotClock.roomId.find('alpha')})
assert.equal(slime().health,6,'the arrow still lands on the slime')
assert.equal(health(b),20,'and never on a player'); assert.equal(blockOf(b),undefined,'an arrow is no block')
later(3_000_000n)

// A at (0,4) faces north at B on (0,5).
guard(b,south,false)
wield(a,'sword',1,2); api.setDrawn(a,{drawn:true})
goTo(b,0,5); goTo(a,0,4)
const hex=p=>p.sender.toHexString()

// From the front into a raised shield: no damage, no reaction roll, the guard
// stays up, and one block row naming that swing.
guard(b,south)
assert.deepEqual([stance(b).blocking,facing(b)],[true,[0,-1]],'raised, facing south')
rules.seen.length=0; rolls.push(0.1)
let row=swing(a,north)
assert.equal(row.hits,1,'the blade met the shield')
assert.equal(health(b),20,'a blocked strike deals no damage')
assert.equal(rules.seen.length,0,'and rolls no reaction'); assert.deepEqual(rolls.splice(0),[0.1])
assert.equal(hitOf(b),undefined,'no reaction row')
assert.equal(stance(b).blocking,true,'a clean block keeps the guard')
let blk=blockOf(b)
assert.deepEqual({...blk,identity:'B'},{identity:'B',roomId:'alpha',seq:1,by:hex(a),cause:'swing',swing:row.seq,fromX:0,fromZ:4})
assert.deepEqual(api.blocksInMyRoom(c).map(r=>r.seq),[1],'the room sees the block')
const struck=()=>api.strikesInMyRoom(c).filter(r=>r.by===hex(a)).map(r=>r.target+' '+r.outcome+' '+r.swing)
assert.deepEqual(struck(),['player:'+hex(b)+' blocked '+row.seq],'the strike row says the shield took it')
// The next strike is a new block; each strike counts once.
row=swing(a,north)
assert.equal(blockOf(b).seq,2); assert.equal(blockOf(b).swing,row.seq)
assert.equal(health(b),20)
// Just inside the arc (B turned 45 degrees) still blocks; outside it (90) does not.
guard(b,{ax:1_000_000,az:-1_000_000})
row=swing(a,north); assert.equal(blockOf(b).seq,3); assert.equal(health(b),20)
guard(b,east)
row=swing(a,north); assert.equal(health(b),19,'from the side, outside the arc, it lands')
assert.deepEqual(struck(),['player:'+hex(b)+' hit '+row.seq],'a strike that lands is a hit')
assert.equal(blockOf(b).seq,3)

// From behind: the shield faces north, away from A, and the strike lands.
guard(b,north)
assert.equal(stance(b).blocking,true)
row=swing(a,north)
assert.equal(row.hits,1); assert.equal(health(b),18,'struck from behind'); assert.equal(blockOf(b).seq,3)
// Lowered: it lands.
guard(b,south,false)
assert.deepEqual([stance(b).blocking,facing(b)],[false,undefined],'lowered, no facing')
row=swing(a,north); assert.equal(health(b),17,'struck with the shield lowered')
// Raised with no facing sent: it blocks nothing.
guard(b,{ax:0,az:0})
assert.equal(stance(b).blocking,true)
row=swing(a,north); assert.equal(health(b),16,'a shield with no facing blocks nothing')
assert.equal(blockOf(b).seq,3)

// Older clients call the one-argument setBlocking, unchanged: it still raises
// and lowers the shield, with no facing, so a front strike lands. It also
// clears a facing setGuard sent, and lowers a shield setGuard raised.
guard(b,south,false)
api.setBlocking(b,{blocking:true})
assert.deepEqual([stance(b).blocking,facing(b)],[true,undefined],'the old call raises with no facing')
row=swing(a,north); assert.equal(health(b),15,'so a front strike lands'); assert.equal(blockOf(b).seq,3)
guard(b,south); assert.deepEqual(facing(b),[0,-1])
api.setBlocking(b,{blocking:true}); assert.deepEqual([stance(b).blocking,facing(b)],[true,undefined],'the old raise clears the facing')
guard(b,south); api.setBlocking(b,{blocking:false})
assert.deepEqual([stance(b).blocking,facing(b)],[false,undefined],'the old call lowers a shield setGuard raised')

// Any reaction from a hit the shield didn't take breaks the guard, and the
// guard can't be raised again, even facing the attacker, until it ends.
for (const [roll,state,lasts] of [[0.6,'flinch',2_000_000n],[0.3,'stagger',3_000_000n],[0.1,'knockdown',4_000_000n]]) {
  goTo(b,0,5); guard(b,north)
  assert.equal(stance(b).blocking,true,'guarding before the '+state)
  const before=health(b)
  rolls.push(roll); row=swing(a,north)
  assert.equal(health(b),before-1)
  assert.equal(hitOf(b).state,state,'a hit from behind rolled a '+state)
  assert.equal(stance(b).blocking,false,state+' breaks the guard')
  guard(b,south)
  assert.equal(stance(b).blocking,false,'no guard during the '+state)
  api.setBlocking(b,{blocking:true})
  assert.equal(stance(b).blocking,false,'nor through the old call')
  later(lasts/2n); guard(b,south)
  assert.equal(stance(b).blocking,false,'still none halfway through the '+state)
  // During the reaction a front strike lands too: nothing raised.
  row=swing(a,north)
  if (me(b).z===5) assert.equal(blockOf(b).seq,3)
  later(lasts); guard(b,south)
  assert.equal(stance(b).blocking,true,'raised again after the '+state)
  guard(b,south,false)
}

// As near as two can get: they are solid (bodies.ts), so A walks up to B until
// B stops them. The shield still takes a strike from the front, and one from
// behind or into a lowered shield still lands. Nobody ends up inside the
// shield, where front and behind mean nothing.
const spot=p=>db.motion.identity.find(p.sender)
const press=(p,mz)=>{ for (let i=0; i<30; i++) { later(50_000n); api.stepIntent(p,{sequence:spot(p).sequence+1,mx:0,mz,act:0}) } }
later(5_000_000n); goTo(b,0,5); goTo(a,0,3); guard(b,south)
const held={x:spot(b).x,z:spot(b).z}; press(a,1000)
const gap=spot(b).z-spot(a).z
assert.ok(gap>=.6-1/64&&gap<.7,'A stands right against B, in front: '+gap)
assert.deepEqual({x:spot(b).x,z:spot(b).z},held,'and B is not pushed')
let kept=health(b), taken=blockOf(b).seq
row=swing(a,north); assert.equal(row.hits,1)
assert.deepEqual([health(b),blockOf(b).seq,stance(b).blocking],[kept,taken+1,true],'touching, the shield takes a strike from the front')
guard(b,north); swing(a,north); assert.deepEqual([health(b),blockOf(b).seq],[kept-1,taken+1],'touching, a strike from behind lands')
goTo(b,0,5); guard(b,south,false); swing(a,north); assert.deepEqual([health(b),blockOf(b).seq],[kept-2,taken+1],'touching, a strike into a lowered shield lands')

// The creature's counter is a melee strike too. B hits the slime from the
// west, it arms one counter, and B raises the shield toward it.
const turn=micros=>api.entityTurn(timer(micros),{clock:db.entityClock.roomId.find('alpha')})
const counter=face=>{
  goTo(b,1,0); later(5_000_000n)
  const before=slime().health
  swing(b,east); assert.equal(slime().health,before-1,'B hit the slime')
  assert.ok(db.reaction.roomId.find('alpha'),'the slime armed its counter')
  guard(b,face)
  later(); turn(clock)
  assert.equal(db.reaction.roomId.find('alpha'),undefined,'the counter is spent')
}
let hp=health(b), seq=blockOf(b).seq
counter(east)
assert.equal(health(b),hp,'a counter into the raised shield deals nothing')
blk=blockOf(b)
assert.deepEqual([blk.seq,blk.by,blk.cause,blk.swing,blk.fromX,blk.fromZ],[seq+1,'','counter',0,2,0])
assert.equal(stance(b).blocking,true)
counter(west)
assert.equal(health(b),hp-1,'a counter from behind lands'); assert.equal(blockOf(b).seq,seq+1)

// Leaving clears the block row. (A game without meleeBlockArc blocks
// nothing: reactions.test.cjs raises its shields that way.)
api.leave(b); assert.equal(blockOf(b),undefined,'leaving clears the block row'); assert.equal(facing(b),undefined,'and the facing')
console.log('PASS block: front strike into a raised shield blocks (no damage, no reaction, guard kept, one block row per strike, a blocked strike row), inside vs outside the arc, behind, lowered and no facing land, the one-argument setBlocking keeps working with no facing, flinch/stagger/knockdown break the guard and refuse raising it until recovery, creature counter front and behind, arrows never blocked, the same standing right against each other, leave')
