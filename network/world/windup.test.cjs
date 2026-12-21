// Telegraphed melee on the world server (windUp, releaseAttack, cancelAttack
// and the creature's counter wind-up), using the module's real reducers and
// views with in-memory tables and fixtures/block-rules.ts plus a wind-up as
// the game's rules: a press shows the wind-up and holds it without striking,
// a release commits exactly one swing once the shortest wind-up has passed
// (a quick tap still shows it), a press during the swing or its recovery is
// buffered and winds up as the recovery ends, one press during a tap's
// wind-up is queued, nothing repeats while held, cancelAttack and every
// interruption (a reaction, holstering, a kit change, a change of the weapon
// in hand, a bash, leaving) drop what is readied, while moving other items
// doesn't, the legacy swingIntent is a tap, and the creature's
// counter is replicated as a wind-up before it lands on the server's clock,
// where a step away makes it miss and a reaction cancels it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/windup.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'windup-'))
// block-rules.ts with a 200 ms shortest wind-up and a 600 ms creature tell.
const rulesFile=path.join(out,'windup-rules.ts')
fs.writeFileSync(rulesFile,fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')+
  '\nexport const sweep = {windupMicros:200_000n, cooldownMicros:600_000n};\nexport const counterWindupMicros = 600_000n;\n')
require('./stage.cjs').stage(out,{rules:rulesFile})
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

const {api,client,timer,db,rolls}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B')), c=client(id('C'))
let clock=0n
const later=(micros=1_000_000n)=>{clock+=micros; for (const p of [a,b,c]) p.timestamp.microsSinceUnixEpoch=clock}
const me=p=>db.player.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
const health=p=>me(p).health
const hex=p=>p.sender.toHexString()
function goTo(p,x,z) {
  for (let i=0; i<200 && (me(p).x!==x||me(p).z!==z); i++) {
    later(100_000n)
    const dx=Math.sign(x-me(p).x)
    api.moveIntent(p,dx?{dx,dy:0}:{dx:0,dy:Math.sign(z-me(p).z)})
  }
  assert.deepEqual([me(p).x,me(p).z],[x,z],'reached '+x+','+z)
}
const itemAt=(def,x,z)=>[...db.item.iter()].find(i=>i.def===def&&i.x===x&&i.z===z&&!i.owner)
function wield(p,def,x,z,slot='kit0.mainHand') {
  const it=itemAt(def,x,z); assert.ok(it,def+' at '+x+','+z)
  goTo(p,x,z); api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:slot})
  assert.equal(db.item.id.find(it.id).slot,slot,def+' in '+slot)
}
const north={ax:0,az:1_000_000}, south={ax:0,az:-1_000_000}, east={ax:1_000_000,az:0}
const press=(p,face=north,strafe=0)=>api.windUp(p,{sequence:me(p).actionSeq+1,...face,strafe})
const release=(p,face=north,strafe=0)=>api.releaseAttack(p,{...face,strafe})
const attackOf=p=>db.attack.key.find('player:'+hex(p))
const creatureAttack=()=>db.attack.key.find('creature:alpha')
const swingSeq=p=>db.swing.identity.find(p.sender)?.seq ?? 0
// The room's attack clock at the current time, if it runs.
const tick=()=>{ const clockRow=db.attackClock.roomId.find('alpha'); if (clockRow) api.attackTurn(timer(clock),{clock:clockRow}) }
// Step the clock in 50 ms ticks, as the room's attack clock runs.
const run=micros=>{ for (let t=0n; t<micros; t+=50_000n) { later(50_000n); tick() } }

api.joinRoom(a,{roomId:'alpha',intent:'host'})
api.joinRoom(b,{roomId:'alpha',intent:'join'})
api.joinRoom(c,{roomId:'alpha',intent:'join'})
assert.deepEqual([slime().x,slime().z],[2,0],'the slime starts east of the start')

// A at (0,4) faces north at B on (0,5).
wield(a,'sword',1,2); api.setDrawn(a,{drawn:true})
wield(b,'sword',0,2); api.setDrawn(b,{drawn:true})
goTo(b,0,5); goTo(a,0,4)
later()

// Mouse down: the wind-up shows at once and holds; nothing strikes while held.
press(a)
let row=attackOf(a)
assert.deepEqual([row.phase,row.seq,row.delay,row.windup,row.side,row.arc,row.weapon,row.target,row.who],
  ['windup',1,0n,200_000n,'rl',60,'sword','player',hex(a)],'the readied attack')
const seen=api.attacksInMyRoom(c).find(r=>r.key==='player:'+hex(a))
assert.deepEqual(Object.keys(seen).sort(),['arc','delay','key','phase','roomId','seq','side','target','weapon','who','windup'],
  'the room sees the wind-up, without the server\'s clock, aim or buffer')
assert.equal(db.attackClock.roomId.find('alpha'),undefined,'a held wind-up needs no clock')
run(2_000_000n)
assert.equal(swingSeq(a),0,'holding never swings'); assert.equal(health(b),20)
// Mouse up after the shortest wind-up: exactly one swing, now.
release(a)
assert.deepEqual([attackOf(a).phase,swingSeq(a),health(b)],['strike',1,19],'the release commits one swing')
release(a)
run(2_000_000n)
assert.deepEqual([swingSeq(a),health(b)],[1,19],'a second release or holding on does nothing')

// A quick tap still shows the shortest wind-up before it lands.
later()
press(a); release(a)
row=attackOf(a)
assert.deepEqual([row.seq,row.phase,row.side],[2,'release','lr'],'released, still winding up')
assert.ok(db.attackClock.roomId.find('alpha'),'the room\'s attack clock runs while a strike is due')
run(150_000n)
assert.deepEqual([swingSeq(a),health(b)],[1,19],'not before the shortest wind-up')
run(50_000n)
assert.deepEqual([attackOf(a).phase,swingSeq(a),health(b),db.swing.identity.find(a.sender).side],['strike',2,18,'lr'],
  'then the swing lands, alternating sides')
run(100_000n)
assert.equal(db.attackClock.roomId.find('alpha'),undefined,'the clock stops when nothing is due')

// A press during the swing's recovery waits for it, then winds up; it swings
// only when let go.
later()
press(a); run(250_000n); release(a)
assert.equal(swingSeq(a),3)
const struckAt=clock
run(100_000n)
press(a)
row=attackOf(a)
assert.deepEqual([row.seq,row.phase,row.delay],[4,'windup',500_000n],'buffered: it winds up when the recovery ends')
run(2_000_000n)
assert.equal(swingSeq(a),3,'held past the recovery and the wind-up: still no swing')
release(a)
assert.deepEqual([attackOf(a).phase,swingSeq(a)],['strike',4],'let go: it swings at once')
// Released during the recovery: it lands the shortest wind-up after the recovery ends.
later()
press(a); release(a); run(200_000n)
assert.equal(swingSeq(a),5)
const recoveryEnd=clock+600_000n
run(100_000n); press(a); run(100_000n); release(a)
assert.equal(attackOf(a).phase,'release')
while (clock<recoveryEnd+150_000n) run(50_000n)
assert.equal(swingSeq(a),5,'not during the recovery or the wind-up after it')
run(100_000n)
assert.equal(swingSeq(a),6,'then it lands')
assert.ok(struckAt<clock)

// One press during a tap's wind-up is queued: it swings next, after the
// recovery and its own wind-up. A third press is not kept.
later()
const before=swingSeq(a)
press(a); release(a); run(50_000n)
press(a); press(a); run(50_000n); release(a)
run(100_000n)
assert.equal(swingSeq(a),before+1,'the tap lands')
row=attackOf(a)
assert.deepEqual([row.seq,row.phase,row.delay],[attackOf(a).seq,'release',600_000n],'the queued press, let go, waits for the recovery')
run(750_000n)
assert.equal(swingSeq(a),before+1,'not before its own wind-up')
run(100_000n)
assert.equal(swingSeq(a),before+2,'the queued attack lands')
run(2_000_000n)
assert.equal(swingSeq(a),before+2,'and nothing more')
// A queued press still held winds up after the recovery and waits for release.
later()
press(a); release(a); run(50_000n); press(a); run(2_000_000n)
assert.equal(swingSeq(a),before+3,'the tap lands, the held press does not')
assert.equal(attackOf(a).phase,'windup','it is held')
release(a)
assert.equal(swingSeq(a),before+4,'let go: it lands')

// cancelAttack (focus or pointer lock lost) drops a held or buffered attack;
// a later release fires nothing.
later()
let n=swingSeq(a)
press(a); run(300_000n); api.cancelAttack(a,{})
assert.equal(attackOf(a).phase,'cancel','a held attack is dropped')
release(a); run(1_000_000n)
assert.equal(swingSeq(a),n,'a stale release fires nothing')
press(a); release(a); run(200_000n); n=swingSeq(a)
run(100_000n); press(a); api.cancelAttack(a,{})
assert.equal(attackOf(a).phase,'cancel','a buffered attack is dropped')
release(a); run(2_000_000n)
assert.equal(swingSeq(a),n,'and never lands')
// A released attack already winding up still lands; the queued press goes.
press(a); release(a); run(50_000n); press(a); api.cancelAttack(a,{})
run(1_500_000n)
assert.equal(swingSeq(a),n+1,'the released attack lands, the queued one is dropped')

// Holstering or switching kits drops a held attack.
later(); n=swingSeq(a)
press(a); api.setDrawn(a,{drawn:false})
assert.equal(attackOf(a).phase,'cancel','holstering drops it')
api.setDrawn(a,{drawn:true}); release(a); run(500_000n)
assert.equal(swingSeq(a),n,'nothing lands after redrawing')
press(a); api.setKit(a,{kit:1})
assert.equal(attackOf(a).phase,'cancel','a kit change drops it')
api.setKit(a,{kit:0}); api.setDrawn(a,{drawn:true}); release(a); run(500_000n)
assert.equal(swingSeq(a),n,'nothing lands after switching back')

// Changing the weapon in hand drops what is readied, released or buffered, so
// the tell never shows one weapon and the strike lands with another; moving
// something else in the backpack leaves it.
const bow=itemAt('bow',1,3); assert.ok(bow,'the bow lies at 1,3')
const sword=[...db.item.iter()].find(i=>i.owner===hex(a)&&i.slot==='kit0.mainHand')
goTo(a,1,3); api.pickUp(a,{itemId:bow.id}); goTo(a,0,4)
assert.match(db.item.id.find(bow.id).slot,/^pack:/,'the bow is in the backpack')
later(); n=swingSeq(a)
press(a); release(a)
assert.equal(attackOf(a).phase,'release','a tap waits out its wind-up')
api.moveItem(a,{itemId:bow.id,to:'kit0.mainHand'})
assert.equal(attackOf(a).phase,'cancel','putting the bow in hand drops the released tap')
run(500_000n)
assert.equal(swingSeq(a),n,'and no swing lands')
api.moveItem(a,{itemId:sword.id,to:'kit0.mainHand'}); api.setDrawn(a,{drawn:true})
assert.equal(db.item.id.find(sword.id).slot,'kit0.mainHand','the sword is back in hand')
later()
press(a)
const freeSlot='pack:'+[...Array(8).keys()].find(i=>![...db.item.iter()].some(it=>it.owner===hex(a)&&it.slot==='pack:'+i))
api.moveItem(a,{itemId:bow.id,to:freeSlot})
assert.equal(db.item.id.find(bow.id).slot,freeSlot,'the bow moved within the backpack')
assert.equal(attackOf(a).phase,'windup','which leaves the held attack readied')
release(a); run(250_000n)
assert.equal(swingSeq(a),n+1,'and it still swings once')
press(a)
assert.ok(attackOf(a).delay>0n,'a press in the recovery is buffered')
api.dropItem(a,{itemId:sword.id})
assert.equal(attackOf(a).phase,'cancel','dropping the sword drops the buffered press')
run(1_000_000n); release(a); run(500_000n)
assert.equal(swingSeq(a),n+1,'and nothing more lands')
api.pickUp(a,{itemId:sword.id}); api.moveItem(a,{itemId:sword.id,to:'kit0.mainHand'}); api.setDrawn(a,{drawn:true})
assert.equal(db.item.id.find(sword.id).slot,'kit0.mainHand','the sword is back in hand')

// A reaction interrupts: B's legacy swing (a tap) flinches A while A holds.
later()
const legacy=swingSeq(b)
press(a, north)
api.swingIntent(b,{sequence:me(b).actionSeq+1,...south,strafe:0})
assert.equal(attackOf(b).phase,'release','the legacy swing is a tap: it winds up first')
assert.equal(health(a),20,'and lands nothing yet')
rolls.push(0.6)
run(200_000n)
assert.deepEqual([swingSeq(b),health(a)],[legacy+1,19],'then lands')
assert.equal(db.hitState.key.find('player:'+hex(a)).state,'flinch')
assert.equal(attackOf(a).phase,'cancel','the flinch drops the held attack')
n=swingSeq(a)
release(a); press(a)
assert.equal(attackOf(a).phase,'cancel','no readying while flinching')
run(3_000_000n)
assert.equal(swingSeq(a),n,'nothing stale lands')

// A bash takes the place of a held attack.
later()
press(a)
api.bashIntent(a,{sequence:me(a).actionSeq+1,...north})
assert.equal(attackOf(a).phase,'cancel','a bash drops the held attack')
release(a); run(1_000_000n)
assert.equal(swingSeq(a),n,'and nothing lands')

// The creature's counter is telegraphed: A taps from (1,0) into the slime on
// (2,0), the slime winds up in front of everyone and lands 600 ms later on
// the attack clock; meanwhile its own turns do nothing.
goTo(b,0,8); goTo(a,1,0); later()
const s0=slime().health
press(a, east); release(a, east); run(200_000n)
assert.equal(slime().health,s0-1,'A hits the slime')
let tell=creatureAttack()
assert.deepEqual([tell.phase,tell.seq,tell.target,tell.who,tell.windup,tell.delay],['windup',1,'creature','alpha',600_000n,0n],
  'the slime\'s counter winds up')
assert.equal(api.attacksInMyRoom(c).find(r=>r.key==='creature:alpha').phase,'windup','the room sees it')
const spot=[slime().x,slime().z]
api.entityTurn(timer(clock+1n),{clock:db.entityClock.roomId.find('alpha')})
assert.deepEqual([slime().x,slime().z],spot,'it holds still while winding up')
run(500_000n)
assert.equal(health(a),19,'not yet')
run(100_000n)
assert.deepEqual([creatureAttack().phase,creatureAttack().seq,health(a)],['strike',1,18],'then it lands')
assert.equal(db.reaction.roomId.find('alpha'),undefined,'the counter is spent')
// Stepping away during the wind-up makes it miss.
later()
press(a, east); release(a, east); run(200_000n)
assert.equal(creatureAttack().phase,'windup')
goTo(a,0,0)
run(600_000n)
assert.deepEqual([creatureAttack().phase,creatureAttack().seq,health(a)],['strike',2,18],'it swings at the air')
// A reaction cancels it: B taps the slime during its wind-up and flinches it.
// A swings right to left (strafing left), so the blade meets the slime before B.
goTo(b,2,1); goTo(a,1,0); later()
press(a, east, -1); release(a, east, -1); run(200_000n)
assert.equal(creatureAttack().phase,'windup')
press(b, south); release(b, south); rolls.push(0.6); run(200_000n)
assert.equal(db.hitState.key.find('creature:alpha').state,'flinch','the slime flinches')
assert.equal(creatureAttack().phase,'cancel','its counter is cancelled')
run(1_000_000n)
assert.equal(health(a),18,'and never lands')

// Leaving clears the player's attack row.
later(3_000_000n)
press(a, east)
api.leave(a)
assert.equal(attackOf(a),undefined,'leaving clears it')

console.log('PASS windup: press shows and holds the wind-up, release commits one swing after the shortest wind-up, a tap still shows it, recovery buffering, one queued press, no repeat, cancelAttack, holster/kit/weapon-in-hand/reaction/bash interrupts (a backpack move leaves it), legacy swingIntent as a tap, creature tell (holds still, lands on the clock, misses when dodged, cancelled by a reaction), leave')
