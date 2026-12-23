// Impact, hit reactions and the Bash control on the world server, using the
// module's real reducers and views with in-memory tables. Builds its own
// module copy with fixtures/impact-rules.ts as the game's rules and
// type-checks the whole module with them; needs no server build. The rolls
// are the test's own (test-module.cjs rolls), so every reaction is chosen.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/reactions.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'reactions-'))
require('./stage.cjs').stage(out,{rules:path.join(world,'fixtures/impact-rules.ts')})
const program=ts.createProgram([out+'/src/survey.ts',out+'/src/walk.ts',out+'/src/items.ts',out+'/src/impact.ts',out+'/src/rules.ts'],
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

const {api,client,timer,db,rules,rolls}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A'))
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const me=p=>db.player.identity.find(p.sender)
const lease=p=>db.explorer.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
const hitOf=key=>db.hitState.key.find(key)
const creatureHit=()=>hitOf('creature:alpha')
const act=(p,choice)=>api.actionIntent(p,{sequence:me(p).actionSeq+1,choice})
const bash=(p,ax,az)=>api.bashIntent(p,{sequence:me(p).actionSeq+1,ax,az})
const turn=micros=>api.entityTurn(timer(micros),{clock:db.entityClock.roomId.find('alpha')})
const lastSeen=()=>rules.seen.at(-1)
let clock=0n
function goTo(p,x,z) {
  while (me(p).x!==x||me(p).z!==z) {
    at(p,clock+=100000n)
    const dx=Math.sign(x-me(p).x)
    api.moveIntent(p,dx?{dx,dy:0}:{dx:0,dy:Math.sign(z-me(p).z)})
  }
}
const item=def=>[...db.item.iter()].find(i=>i.def===def)

// Arm with a mace (Impact 1) and a shield, drawn.
api.joinRoom(a,{roomId:'alpha',intent:'host'})
for (const [def,slot] of [['mace','kit0.mainHand'],['shield','kit0.offHand']]) {
  const it=item(def); goTo(a,it.x,it.z); api.pickUp(a,{itemId:it.id}); api.moveItem(a,{itemId:it.id,to:slot})
}
api.setDrawn(a,{drawn:true})
assert.equal(db.stance.identity.find(a.sender).drawn,true)
const start=slime()
goTo(a,start.x-1,0)

// A hit rolls from the damage over the health just before it, and its Impact
// comes on top: a mace swing for 1 of 7 that rolls nothing is still a flinch.
// Every reaction interrupts: the creature arms no counter and skips its turn.
at(a,clock+=1_000_000n)
let t0=clock
act(a,0)
assert.equal(slime().health,6)
assert.deepEqual({...lastSeen()},{ratio:1/7,impact:1,damage:1,health:7,cause:'swing',weapon:'sword'})
assert.equal(creatureHit().state,'flinch')
assert.equal(creatureHit().until,t0+2_000_000n)
assert.equal(creatureHit().seq,1)
assert.equal(db.reaction.roomId.find('alpha'),undefined,'a reacting creature arms no counter')
turn(clock+1n)
assert.equal(me(a).health,4,'a reacting creature skips its turn')
assert.deepEqual([slime().x,slime().z],[start.x,0],'a flinch knocks nothing back')

// While flinching, a fresh flinch escalates to a stagger, which throws the
// creature a cell straight back from the attacker and starts a new window.
at(a,clock+=500_000n)
act(a,0)
assert.equal(creatureHit().state,'stagger')
assert.equal(creatureHit().until,clock+3_000_000n)
assert.equal(creatureHit().seq,2)
assert.deepEqual([slime().x,slime().z],[start.x+1,0],'a stagger knocks the creature back a cell')
assert.deepEqual([creatureHit().fromX,creatureHit().fromZ],[start.x-1,0],'where the hit came from, for the animation')

// While staggered, a flinch is ignored (no downgrade, the window stays).
goTo(a,start.x,0)
at(a,clock+=500_000n)
const staggered=creatureHit()
act(a,0)
assert.equal(slime().health,4)
assert.deepEqual(creatureHit(),staggered,'a flinch while staggered changes nothing')

// A stagger on it (a flinch rolled, and the mace's Impact) escalates to a
// knockdown, two cells back.
at(a,clock+=500_000n)
rolls.push(0.2)
act(a,0)
assert.equal(creatureHit().state,'knockdown')
const downUntil=creatureHit().until
assert.equal(downUntil,clock+4_000_000n)
assert.deepEqual([slime().x,slime().z],[start.x+3,0],'a knockdown throws it back two cells')

// Another stagger leaves it, and its window, as they are, and moves nothing.
goTo(a,start.x+2,0)
at(a,clock+=500_000n)
rolls.push(0.2)
act(a,0)
assert.equal(slime().health,2)
assert.equal(slime().x,start.x+3)
assert.equal(creatureHit().state,'knockdown'); assert.equal(creatureHit().until,downUntil)

// The view shows the room's reactions without the recovery clock.
const view=api.hitStatesInMyRoom(a)
assert.equal(view.length,1)
assert.equal('until' in view[0],false)
assert.deepEqual({...view[0]},{key:'creature:alpha',roomId:'alpha',target:'creature',who:'alpha',by:'c0ffeeA',
  state:'knockdown',cause:'swing',seq:3,duration:4_000_000n,fromX:start.x,fromZ:0})

// Once the window ends the normal rules apply again: a no-reaction roll with a
// sword, which has no Impact, leaves the creature normal, so it arms its counter.
const sword=item('sword'), mace=item('mace')
goTo(a,sword.x,sword.z); api.pickUp(a,{itemId:sword.id}); api.moveItem(a,{itemId:sword.id,to:'kit0.mainHand'})
goTo(a,start.x+2,0)
if (clock<=downUntil) clock=downUntil+1n
at(a,clock+=1_000_000n)
act(a,0)
assert.equal(slime().health,1)
assert.equal(creatureHit().state,'knockdown','a no-reaction roll writes nothing')
assert.ok(db.reaction.roomId.find('alpha'),'a creature that is not reacting arms its counter')

// A player hit by the counter rolls too: a knockdown stops their walking and
// their actions until it ends, two cells from where they stood.
rolls.push(0)
turn(clock+1n)
assert.equal(me(a).health,3)
const mine=hitOf('player:c0ffeeA')
assert.equal(mine.state,'knockdown'); assert.equal(mine.cause,'counter'); assert.equal(mine.target,'player')
assert.equal(lastSeen().cause,'counter'); assert.equal(lastSeen().ratio,1/4)
assert.deepEqual([me(a).x,me(a).z],[start.x,0])
assert.equal(lease(a).downUntil,clock+1n+4_000_000n)
assert.ok(lease(a).readyAt>=lease(a).downUntil,'no actions while down')
at(a,clock+=100_000n)
assert.throws(()=>api.moveIntent(a,{dx:0,dy:1}),/Downed/)
const held=me(a).actionSeq
act(a,0)
assert.equal(slime().health,1,'no swing while down'); assert.equal(me(a).actionSeq,held+1)
at(a,clock=lease(a).downUntil)
api.moveIntent(a,{dx:0,dy:1})
assert.equal(me(a).z,1,'up again once it ends')
goTo(a,slime().x-1,0)

// A lethal hit is a death, never a reaction: the creature's reaction goes.
at(a,clock+=1_000_000n)
api.moveItem(a,{itemId:mace.id,to:'kit0.mainHand'})
act(a,0)
assert.equal(slime().health,0)
assert.equal(creatureHit(),undefined)

// The Bash control. Not blocking, on the ground: a forward kick, Impact 2,
// no damage, so a stagger, which throws the target a cell back.
act(a,11)
assert.equal(slime().health,7)
goTo(a,me(a).x,2); goTo(a,slime().x-1,2); goTo(a,slime().x-1,slime().z)
const kickFrom=slime()
at(a,clock+=1_000_000n)
bash(a,1,0)
assert.deepEqual({...lastSeen()},{ratio:0,impact:2,damage:0,health:7,cause:'kick',weapon:'kick'})
assert.equal(slime().health,7)
assert.deepEqual([slime().x,slime().z],[kickFrom.x+1,kickFrom.z],'a kick shoves the target back')
assert.equal(creatureHit().state,'stagger'); assert.equal(creatureHit().cause,'kick')
// It shares the action recovery: a second bash at once does nothing.
const kicked=rules.seen.length
bash(a,1,0)
assert.equal(rules.seen.length,kicked)
// Aimed away, it meets nobody and still spends the recovery.
goTo(a,slime().x-1,slime().z)
at(a,clock+=1_000_000n)
bash(a,-1,0)
assert.equal(rules.seen.length,kicked)
assert.ok(lease(a).readyAt>clock,'a missed bash still recovers')
// In the air there is no kick.
at(a,clock+=1_000_000n)
const m=db.motion.identity.find(a.sender)
db.motion.identity.update({...m,vy:2})
const airSeq=me(a).actionSeq
bash(a,1,0)
assert.equal(rules.seen.length,kicked); assert.equal(me(a).actionSeq,airSeq+1)
// Nor hanging on a wall with no vertical speed: a climb stopped at a capped
// face (grip 6 to 9), a mantle (1 to 4) or a hang from a ledge (10 to 13), with the target in reach as for
// the grounded kick above.
for (const grip of [6,9,1,11]) {
  at(a,clock+=1_000_000n)
  db.motion.identity.update({...db.motion.identity.find(a.sender),vy:0,grip})
  const hangSeq=me(a).actionSeq
  bash(a,1,0)
  assert.equal(rules.seen.length,kicked,'no kick while clinging, grip '+grip); assert.equal(me(a).actionSeq,hangSeq+1)
}
db.motion.identity.update({...db.motion.identity.find(a.sender),vy:2,grip:0})

// Blocking needs a drawn blocking item; holstering lowers it.
api.setBlocking(a,{blocking:true})
assert.equal(db.stance.identity.find(a.sender).blocking,true)
api.setDrawn(a,{drawn:false})
assert.equal(db.stance.identity.find(a.sender).blocking,false,'holstering lowers the shield')
api.setBlocking(a,{blocking:true})
assert.equal(db.stance.identity.find(a.sender).blocking,false,'no blocking with nothing drawn')
api.setDrawn(a,{drawn:true}); api.setBlocking(a,{blocking:true})
assert.equal(db.stance.identity.find(a.sender).blocking,true)

// Blocking, the same button is a shield bash, in the air too: Impact 1 plus
// the shield's own 1, a stagger too.
const bashFrom=slime()
at(a,clock+=1_000_000n)
bash(a,1,0)
assert.deepEqual({...lastSeen()},{ratio:0,impact:2,damage:0,health:7,cause:'bash',weapon:'shield'})
assert.equal(creatureHit().state,'stagger'); assert.equal(creatureHit().cause,'bash')
assert.deepEqual([slime().x,slime().z],[bashFrom.x+1,bashFrom.z],'a cell back')
db.motion.identity.update({...db.motion.identity.find(a.sender),vy:0})
// Reach is on the same floor: the same x, z a storey up meets nobody.
at(a,clock+=1_000_000n)
const seenLow=rules.seen.length, upSeq=me(a).actionSeq
db.motion.identity.update({...db.motion.identity.find(a.sender),y:2.5})
bash(a,1,0)
assert.equal(rules.seen.length,seenLow,'a bash a storey up misses'); assert.equal(me(a).actionSeq,upSeq+1)
db.motion.identity.update({...db.motion.identity.find(a.sender),y:0})

// A mace hit carries the mace's Impact; a sword's carries none.
at(a,clock=creatureHit().until+1n)
api.setBlocking(a,{blocking:false})
goTo(a,slime().x-1,slime().z)
act(a,0)
assert.equal(lastSeen().impact,1)
api.moveItem(a,{itemId:sword.id,to:'kit0.mainHand'})
at(a,clock+=1_000_000n)
act(a,0)
assert.equal(lastSeen().impact,0)

// Leaving clears a player's reaction.
assert.ok(hitOf('player:c0ffeeA'),'a finished reaction stays until replaced')
api.leave(a)
assert.equal(hitOf('player:c0ffeeA'),undefined)

console.log('PASS reactions: Impact and health-share odds, flinch, stagger, knockdown and how far each throws, no downgrade, window reset, view, player knockdown stops walking and actions, lethal hit is death, kick staggers, shield bash while blocking, bash recovery and miss, no bash across floors, no kick in the air or while clinging, mace Impact')
