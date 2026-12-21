// Telegraphed melee on the world server (windUp, cancelAttack and the
// creature's counter wind-up), using the module's real reducers and views with
// in-memory tables and fixtures/block-rules.ts plus per-weapon swing timing as
// the game's rules: one press starts the drawn weapon's wind-up and the strike
// lands by itself when it has run (an early release changes nothing, a late
// one delays nothing), then the cut and the weapon's recovery pass before the
// next wind-up can begin; a press during a wind-up, cut or recovery buffers
// exactly one next attack, a further press is dropped; a held button's press
// as each strike lands repeats back to back, and letting go (cancelAttack)
// drops a repeat not yet started; sides alternate whatever the strafe;
// cancelAttack drops only the buffered attack; each weapon's wind-up, cut and
// recovery come from its own data (a sword's shorter than a battle axe's) and
// melee_timings shows them to every client; every interruption (a reaction,
// holstering, a kit change, a change of the weapon in hand, a bash, leaving)
// drops what is winding up or buffered, while moving other items doesn't;
// the legacy swingIntent is a press; and the creature's counter is replicated
// as a wind-up before it lands on the server's clock, where a step away makes
// it miss and a reaction cancels it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/windup.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'windup-'))
// block-rules.ts with swing timing on the sword (200 ms wind-up, 100 ms cut,
// 400 ms recovery) and the battle axe (400, 150, 700), one more battle axe on
// the ground, and a 600 ms creature tell with a 120 ms strike.
const rulesFile=path.join(out,'windup-rules.ts')
const SWORD={windup:200_000n,active:100_000n,recovery:400_000n}, AXE={windup:400_000n,active:150_000n,recovery:700_000n}
const timing=t=>`swing:{windupMicros:${t.windup}n, activeMicros:${t.active}n, recoveryMicros:${t.recovery}n}`
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("cleave?:number}>","cleave?:number, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>")
edit("sword: {hand:'one', equipment:'sword'},",`sword: {hand:'one', equipment:'sword', ${timing(SWORD)}},`)
// The mace swings as a sword here, so it needs the sword's timing.
edit("mace: {hand:'one', equipment:'sword', impact:1},",`mace: {hand:'one', equipment:'sword', impact:1, ${timing(SWORD)}},`)
edit("battleaxe: {hand:'two', equipment:'battleaxe', pierce:3, cleave:4},",`battleaxe: {hand:'two', equipment:'battleaxe', pierce:3, cleave:4, ${timing(AXE)}},`)
edit("{item:'bow', x:1, z:3}]","{item:'bow', x:1, z:3}, {item:'battleaxe', x:1, z:4}]")
fs.writeFileSync(rulesFile,fixture+
  '\nexport const sweep = {cooldownMicros:600_000n};\nexport const counterWindupMicros = 600_000n;\nexport const counterActiveMicros = 120_000n;\n')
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
const readyAt=p=>db.explorer.identity.find(p.sender).readyAt
const attackOf=p=>db.attack.key.find('player:'+hex(p))
const creatureAttack=()=>db.attack.key.find('creature:alpha')
const swingSeq=p=>db.swing.identity.find(p.sender)?.seq ?? 0
// The room's attack clock at the current time, if it runs, then its shot
// clock, which flies the melee crescents a strike releases.
const tick=()=>{
  const clockRow=db.attackClock.roomId.find('alpha'); if (clockRow) api.attackTurn(timer(clock),{clock:clockRow})
  const shotRow=db.shotClock.roomId.find('alpha'); if (shotRow) api.shotTurn(timer(clock),{clock:shotRow})
}
// Step the clock in 50 ms ticks, as the room's attack clock runs.
const run=micros=>{ for (let t=0n; t<micros; t+=50_000n) { later(50_000n); tick() } }

api.joinRoom(a,{roomId:'alpha',intent:'host'})
api.joinRoom(b,{roomId:'alpha',intent:'join'})
api.joinRoom(c,{roomId:'alpha',intent:'join'})
assert.deepEqual([slime().x,slime().z],[2,0],'the slime starts east of the start')

// Every client gets each melee weapon's timing: the sword's and battle axe's
// own (the mace swings as a sword), the game's sweep for the rest and any
// other weapon ('*'), and the creature's counter ('').
const timings=Object.fromEntries(api.meleeTimingsView(c).map(r=>[r.weapon,[r.windup,r.active,r.recovery]]))
assert.deepEqual(timings,{sword:[200_000n,100_000n,400_000n], battleaxe:[400_000n,150_000n,700_000n],
  handaxe:[0n,0n,600_000n], pike:[0n,0n,600_000n], scythe:[0n,0n,600_000n], bow:[0n,0n,600_000n],
  '*':[0n,0n,600_000n], '':[600_000n,120_000n,0n]},'melee_timings')

// A at (0,4) faces north at B on (0,5).
wield(a,'sword',1,2); api.setDrawn(a,{drawn:true})
wield(b,'sword',0,2); api.setDrawn(b,{drawn:true})
goTo(b,0,5); goTo(a,0,4)
later()

// One press: the sword's wind-up shows at once and the strike follows by itself.
const pressedAt=clock
press(a)
let row=attackOf(a)
assert.deepEqual([row.phase,row.seq,row.delay,row.windup,row.side,row.arc,row.weapon,row.target,row.who,row.strikeAt],
  ['release',1,0n,200_000n,'rl',60,'sword','player',hex(a),pressedAt+200_000n],'the press commits the attack')
const seen=api.attacksInMyRoom(c).find(r=>r.key==='player:'+hex(a))
assert.deepEqual(Object.keys(seen).sort(),['arc','delay','key','phase','roomId','seq','side','target','weapon','who','windup'],
  'the room sees the wind-up, without the server\'s clock, aim or buffer')
assert.ok(db.attackClock.roomId.find('alpha'),'the room\'s attack clock runs while a strike is due')
// Letting go early changes nothing: not a cancel, not a strike.
run(50_000n); release(a)
assert.deepEqual([attackOf(a).phase,swingSeq(a),health(b)],['release',0,20],'an early release neither cancels nor strikes')
run(100_000n)
assert.equal(swingSeq(a),0,'not before the wind-up has run (150 ms)')
run(50_000n)
assert.deepEqual([attackOf(a).phase,swingSeq(a),health(b),clock-pressedAt],['strike',1,20,200_000n],'it strikes 200 ms after the press')
const struck1=clock
// The strike releases one crescent, which the room's shot tick flies: B,
// a cell ahead, is met on the next tick.
const crescents=()=>[...db.projectile.iter()].filter(s=>s.kind==='crescent')
assert.equal(crescents().length,1,'one crescent'); assert.equal(crescents()[0].stopped,0n,'in flight')
run(50_000n)
assert.deepEqual([health(b),crescents()[0].hits,db.swing.identity.find(a.sender).reason],[19,1,'pierce'],'it lands on B and stops there')
assert.equal(readyAt(a),struck1+500_000n,'the next wind-up waits out the 100 ms cut and 400 ms recovery')
// The server never repeats a strike on its own (a held button repeats by
// pressing again as each strike lands: below), and a late release delays nothing.
release(a); run(2_000_000n)
assert.deepEqual([swingSeq(a),health(b)],[1,19],'nothing repeats')
run(100_000n)
assert.equal(db.attackClock.roomId.find('alpha'),undefined,'the clock stops when nothing is due')

// A press during the recovery waits for it, then winds up and lands by itself.
later()
press(a); run(200_000n)
assert.equal(swingSeq(a),2)
const struck2=clock
run(100_000n)
press(a)
row=attackOf(a)
assert.deepEqual([row.seq,row.phase,row.delay,row.strikeAt],[3,'release',400_000n,struck2+700_000n],
  'buffered: it winds up when the cut and recovery end, 500 ms after the strike')
press(a)
assert.deepEqual([attackOf(a).seq,attackOf(a).queued],[3,0],'a further press while it waits is dropped')
while (clock<struck2+650_000n) run(50_000n)
assert.equal(swingSeq(a),2,'not during the recovery or its wind-up')
run(50_000n)
assert.deepEqual([swingSeq(a),clock-struck2],[3,700_000n],'then it lands, recovery plus wind-up after the last strike')
run(2_000_000n)
assert.equal(swingSeq(a),3,'and nothing more')

// A press during a wind-up is the one buffered next attack: it winds up as
// that strike's recovery ends. A third press is dropped.
later()
let before=swingSeq(a)
press(a); run(50_000n)
press(a); press(a)
assert.deepEqual([attackOf(a).queued,attackOf(a).seq],[1,4],'one press buffered while winding up')
run(150_000n)
const struck3=clock
assert.equal(swingSeq(a),before+1,'the first lands')
row=attackOf(a)
assert.deepEqual([row.seq,row.phase,row.delay,row.queued],[5,'release',500_000n,0],'the buffered one waits for the cut and recovery')
while (clock<struck3+700_000n) run(50_000n)
assert.deepEqual([swingSeq(a),clock-struck3],[before+2,700_000n],'then lands after its own wind-up')
run(2_000_000n)
assert.equal(swingSeq(a),before+2,'and the third press never does')

// cancelAttack (focus or pointer lock lost) drops a buffered attack, never one
// already winding up, and a later release fires nothing.
later()
let n=swingSeq(a)
press(a); run(200_000n); assert.equal(swingSeq(a),n+1)
run(50_000n); press(a); api.cancelAttack(a,{})
assert.equal(attackOf(a).phase,'cancel','an attack waiting out the recovery is dropped')
release(a); run(2_000_000n)
assert.equal(swingSeq(a),n+1,'and never lands')
press(a); run(50_000n); press(a); api.cancelAttack(a,{})
assert.deepEqual([attackOf(a).phase,attackOf(a).queued],['release',0],'one winding up keeps going; its buffered press goes')
run(1_500_000n)
assert.equal(swingSeq(a),n+2,'the one winding up lands, the buffered one never does')

// Holding the button repeats (StaticVoidMeleeHold on the client): it presses
// again as each strike lands, and the server starts that wind-up the moment
// the cut and recovery end, so held strikes come one wind-up + cut + recovery
// apart (700 ms for the sword) with no gap and no backlog. Letting go cancels
// a repeat still waiting out the recovery; one already winding up completes.
later(); n=swingSeq(a)
press(a)
const held=[]
for (let i=0; i<12*14; i++) {
  const was=swingSeq(a)
  run(50_000n)
  if (swingSeq(a)>was) { held.push(clock); if (held.length<4) press(a) }
}
assert.deepEqual(held.slice(1).map((t,i)=>t-held[i]),[700_000n,700_000n,700_000n],'held: back to back, 700 ms apart')
assert.equal(swingSeq(a),n+4,'four strikes for one press and three repeats, nothing more')
// Taps and held repeats alternate the same way whether standing or strafing
// either way: the strafe sent with a press never picks the side.
later()
const sides=[]
const west={ax:-1_000_000,az:0}, hpB=health(b)
for (const strafe of [0,-1,-1,1,1,-1,0,1]) { press(a,west,strafe); sides.push(attackOf(a).side); run(700_000n) }
assert.equal(health(b),hpB,'(swung away from B)')
assert.deepEqual(sides.slice(1).map((s,i)=>s!==sides[i]),Array(7).fill(true),'cuts alternate R→L and L→R while strafing left or right')
// Let go during the recovery: the waiting repeat is cancelled.
later(); n=swingSeq(a)
press(a); run(200_000n); assert.equal(swingSeq(a),n+1)
press(a); assert.deepEqual([attackOf(a).phase,attackOf(a).delay>0n],['release',true],'the repeat waits out the recovery')
run(100_000n); api.cancelAttack(a,{}); release(a)
assert.equal(attackOf(a).phase,'cancel','letting go drops the repeat not yet started')
run(2_000_000n); assert.equal(swingSeq(a),n+1,'and it never lands')
// Let go once the repeat is winding up: it completes.
later(); n=swingSeq(a)
press(a); run(200_000n); press(a)
while (clock<readyAt(a)+50_000n) run(50_000n)
api.cancelAttack(a,{}); release(a)
assert.equal(attackOf(a).phase,'release','a repeat already winding up keeps going')
run(1_000_000n); assert.equal(swingSeq(a),n+2,'and lands')

// Holstering or switching kits drops an attack winding up.
later(); n=swingSeq(a)
press(a); api.setDrawn(a,{drawn:false})
assert.equal(attackOf(a).phase,'cancel','holstering drops it')
api.setDrawn(a,{drawn:true}); run(500_000n)
assert.equal(swingSeq(a),n,'nothing lands after redrawing')
press(a); api.setKit(a,{kit:1})
assert.equal(attackOf(a).phase,'cancel','a kit change drops it')
api.setKit(a,{kit:0}); api.setDrawn(a,{drawn:true}); run(500_000n)
assert.equal(swingSeq(a),n,'nothing lands after switching back')

// Changing the weapon in hand drops what is winding up or buffered, so the
// tell never shows one weapon and the strike lands with another; moving
// something else in the backpack leaves it.
const bow=itemAt('bow',1,3); assert.ok(bow,'the bow lies at 1,3')
const sword=[...db.item.iter()].find(i=>i.owner===hex(a)&&i.slot==='kit0.mainHand')
goTo(a,1,3); api.pickUp(a,{itemId:bow.id}); goTo(a,0,4)
assert.match(db.item.id.find(bow.id).slot,/^pack:/,'the bow is in the backpack')
later(); n=swingSeq(a)
press(a)
api.moveItem(a,{itemId:bow.id,to:'kit0.mainHand'})
assert.equal(attackOf(a).phase,'cancel','putting the bow in hand drops the wind-up')
run(500_000n)
assert.equal(swingSeq(a),n,'and no swing lands')
api.moveItem(a,{itemId:sword.id,to:'kit0.mainHand'}); api.setDrawn(a,{drawn:true})
assert.equal(db.item.id.find(sword.id).slot,'kit0.mainHand','the sword is back in hand')
later()
press(a)
const freeSlot='pack:'+[...Array(8).keys()].find(i=>![...db.item.iter()].some(it=>it.owner===hex(a)&&it.slot==='pack:'+i))
api.moveItem(a,{itemId:bow.id,to:freeSlot})
assert.equal(db.item.id.find(bow.id).slot,freeSlot,'the bow moved within the backpack')
assert.equal(attackOf(a).phase,'release','which leaves the wind-up going')
run(200_000n)
assert.equal(swingSeq(a),n+1,'and it still swings once')
press(a)
assert.ok(attackOf(a).delay>0n,'a press in the recovery is buffered')
api.dropItem(a,{itemId:sword.id})
assert.equal(attackOf(a).phase,'cancel','dropping the sword drops the buffered press')
run(1_500_000n)
assert.equal(swingSeq(a),n+1,'and nothing more lands')
api.pickUp(a,{itemId:sword.id}); api.moveItem(a,{itemId:sword.id,to:'kit0.mainHand'}); api.setDrawn(a,{drawn:true})
assert.equal(db.item.id.find(sword.id).slot,'kit0.mainHand','the sword is back in hand')

// Each weapon's own timing: the battle axe winds up 400 ms, then its 150 ms
// cut and 700 ms recovery pass before the next wind-up.
const axe=itemAt('battleaxe',1,4); assert.ok(axe,'the battle axe lies at 1,4')
goTo(a,1,4); api.pickUp(a,{itemId:axe.id}); api.moveItem(a,{itemId:axe.id,to:'kit1.mainHand'})
api.setKit(a,{kit:1}); api.setDrawn(a,{drawn:true}); goTo(a,0,4)
later(); n=swingSeq(a)
const axeAt=clock
press(a)
assert.deepEqual([attackOf(a).weapon,attackOf(a).windup],['battleaxe',400_000n],'the axe\'s wind-up')
run(350_000n)
assert.equal(swingSeq(a),n,'not at the sword\'s 200 ms, nor at 350')
run(50_000n)
assert.deepEqual([swingSeq(a),clock-axeAt,db.swing.identity.find(a.sender).weapon],[n+1,400_000n,'battleaxe'],'it lands at 400 ms')
assert.equal(readyAt(a),clock+850_000n,'the axe recovers 150 + 700 ms')
const axeStruck=clock
run(100_000n); press(a)
assert.equal(attackOf(a).strikeAt,axeStruck+1_250_000n,'the next axe strike: 850 ms recovery and a 400 ms wind-up later')
run(1_300_000n)
assert.equal(swingSeq(a),n+2)
api.setKit(a,{kit:0}); api.setDrawn(a,{drawn:true})

// A reaction interrupts: B's legacy swing (a press, before A's) lands first
// and flinches A, which drops A's wind-up.
later(3_000_000n)
const legacy=swingSeq(b)
api.swingIntent(b,{sequence:me(b).actionSeq+1,...south,strafe:0})
assert.equal(attackOf(b).phase,'release','the legacy swing is a press: it winds up first')
assert.equal(health(a),20,'and lands nothing yet')
run(100_000n)
press(a, north)
assert.deepEqual([attackOf(a).phase,attackOf(a).weapon],['release','sword'],'A winds up its sword')
rolls.push(0.6)
run(150_000n)
assert.deepEqual([swingSeq(b),health(a)],[legacy+1,19],'B lands: its strike at 200 ms, its crescent a tick later')
assert.equal(db.hitState.key.find('player:'+hex(a)).state,'flinch')
assert.equal(attackOf(a).phase,'cancel','the flinch drops A\'s wind-up')
n=swingSeq(a)
press(a)
assert.equal(attackOf(a).phase,'cancel','no wind-up while flinching')
run(3_000_000n)
assert.equal(swingSeq(a),n,'nothing stale lands')

// A bash takes the place of an attack winding up.
later()
press(a)
api.bashIntent(a,{sequence:me(a).actionSeq+1,...north})
assert.equal(attackOf(a).phase,'cancel','a bash drops the wind-up')
run(1_000_000n)
assert.equal(swingSeq(a),n,'and nothing lands')

// The creature's counter is telegraphed: A presses from (1,0) into the slime
// on (2,0), the slime winds up in front of everyone and lands 600 ms later on
// the attack clock; meanwhile its own turns do nothing.
goTo(b,0,8); goTo(a,1,0); later()
const s0=slime().health
press(a, east); run(250_000n)
assert.equal(slime().health,s0-1,'A hits the slime (its crescent a tick after the strike)')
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
press(a, east); run(250_000n)
assert.equal(creatureAttack().phase,'windup')
goTo(a,0,0)
run(600_000n)
assert.deepEqual([creatureAttack().phase,creatureAttack().seq,health(a)],['strike',2,18],'it swings at the air')
// A reaction cancels it: B swings at the slime during its wind-up and flinches
// it. A's crescent meets the slime, a cell ahead, before B beside it.
goTo(b,2,1); goTo(a,1,0); later()
press(a, east); run(250_000n)
assert.equal(creatureAttack().phase,'windup')
press(b, south); rolls.push(0.6); run(250_000n)
assert.equal(db.hitState.key.find('creature:alpha').state,'flinch','the slime flinches')
assert.equal(creatureAttack().phase,'cancel','its counter is cancelled')
run(1_000_000n)
assert.equal(health(a),18,'and never lands')

// Leaving clears the player's attack row.
later(3_000_000n)
press(a, east)
api.leave(a)
assert.equal(attackOf(a),undefined,'leaving clears it')

console.log('PASS windup: one press commits the strike (an early release neither cancels nor strikes, a late one delays nothing, no repeat without a new press), it lands when the weapon\'s wind-up has run (sword 200 ms, battle axe 400 ms), the next wind-up waits out cut + recovery (sword 100 + 400 ms, axe 150 + 700 ms), one buffered press (in a wind-up or a recovery; a further press dropped), cancelAttack drops only the buffered one, held repeats back to back with letting go dropping a repeat not yet started, sides alternating while strafing, melee_timings for every weapon and the creature, holster/kit/weapon-in-hand/reaction/bash interrupts (a backpack move leaves it), legacy swingIntent as a press, creature tell (holds still, lands on the clock, misses when dodged, cancelled by a reaction), leave')
