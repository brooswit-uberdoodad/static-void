// Melee swings on the world server (swingIntent launching a crescent that
// the shot tick flies, sweep.ts), using the module's real reducers and views
// with in-memory tables and fixtures/sweep-rules.ts as the game's rules:
// strike sides and strafing, contacts nearest first across players, the
// slime and NPCs, each once, Pierce N hits N+1 and stops there, only on the same floor, Cleave widens the arc on its own,
// friendly NPCs pass by, damage and the replicated swing row.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/swings.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'swings-'))
require('./stage.cjs').stage(out,{rules:path.join(world,'fixtures/sweep-rules.ts')})
const program=ts.createProgram(['survey','walk','items','impact','sweep','rules'].map(f=>out+'/src/'+f+'.ts'),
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

const {api,client,timer,db,rules}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B')), c=client(id('C')), d=client(id('D'))
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const me=p=>db.player.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
let clock=0n
function goTo(p,x,z) {
  for (let i=0; i<200 && (me(p).x!==x||me(p).z!==z); i++) {
    at(p,clock+=100000n)
    // Along z first: the slime sits east of the start on z=0.
    const dz=Math.sign(z-me(p).z)
    api.moveIntent(p,dz?{dx:0,dy:dz}:{dx:Math.sign(x-me(p).x),dy:0})
  }
  assert.deepEqual([me(p).x,me(p).z],[x,z],'reached '+x+','+z)
}
const item=def=>[...db.item.iter()].find(i=>i.def===def)
let held, stowed=0
function wield(def) {
  const back={x:me(a).x,z:me(a).z}
  if (held) {
    const to='pack:'+stowed++
    api.moveItem(a,{itemId:held.id,to})
    assert.equal(item(held.def).slot,to,'stowed '+held.def)
  }
  const it=item(def); goTo(a,it.x,it.z); api.pickUp(a,{itemId:it.id})
  api.moveItem(a,{itemId:it.id,to:'kit0.mainHand'})
  assert.equal(item(def).slot,'kit0.mainHand',def+' in hand')
  held=item(def)
  goTo(a,back.x,back.z)
}
const north={ax:0,az:1_000_000}
// The room's shot tick, every 50 ms, until no crescent is in flight: a swing
// lands only as its crescent travels.
const flying=()=>[...db.projectile.iter()].filter(p=>p.kind==='crescent'&&!p.stopped)
function fly() {
  for (let i=0; i<40 && flying().length; i++) {
    clock+=50_000n
    const shotClock=db.shotClock.roomId.find('alpha')
    if (shotClock) api.shotTurn(timer(clock),{clock:shotClock})
  }
  assert.equal(flying().length,0,'every crescent stops')
}
const swing=(strafe=0,face=north)=>{
  at(a,clock+=1_000_000n)
  rules.swept.length=0
  api.swingIntent(a,{sequence:me(a).actionSeq+1,ax:face.ax,az:face.az,strafe})
  fly()
  return db.swing.identity.find(a.sender)
}
const health=p=>me(p).health
// Who A's latest swing met, in the order its crescent met them, and how it went (strike rows).
const strikes=()=>{
  const rows=[...db.strike.iter()].filter(r=>r.by==='c0ffeeA').sort((x,y)=>x.place-y.place)
  const last=db.swing.identity.find(a.sender)
  rows.forEach((r,i)=>{ assert.equal(r.place,i); assert.equal(r.swing,last.seq); assert.equal(r.id,'c0ffeeA:'+i); assert.equal(r.roomId,'alpha') })
  return rows.map(r=>r.target+' '+r.outcome)
}
const B='player:c0ffeeB', C='player:c0ffeeC', D='player:c0ffeeD'

api.joinRoom(a,{roomId:'alpha',intent:'host'})
for (const p of [b,c,d]) api.joinRoom(p,{roomId:'alpha',intent:'join'})
const s0=slime()
assert.deepEqual([s0.x,s0.z],[2,0],'the slime starts east of the start')
// A at (1,0) facing +z: B front-right, C straight ahead, D front-left, the
// slime hard right (outside the narrow arc, inside a cleaved one).
goTo(b,2,1); goTo(c,1,1); goTo(d,0,1)
wield('sword'); api.setDrawn(a,{drawn:true}); goTo(a,1,0)
// Kits only (kitsOnly): holstered, an old loadout string (as a resume can
// keep) swings nothing; the sequence is spent and no swing is recorded.
api.setDrawn(a,{drawn:false})
db.player.identity.update({...me(a),loadout:1,equipment:'sword'})
const holsteredSeq=me(a).actionSeq
assert.equal(swing(),undefined,'a holstered player never swings a loadout weapon')
assert.equal(me(a).actionSeq,holsteredSeq+1); assert.deepEqual([health(b),health(c),health(d)],[4,4,4])
db.player.identity.update({...me(a),loadout:0,equipment:''})
api.setDrawn(a,{drawn:true})

// Pierce 0: the crescent meets the nearest target and stops on it, C
// straight ahead, whichever way the cut goes. Each hit takes 1.
let row=swing()
assert.equal(row.side,'rl'); assert.equal(row.seq,1); assert.equal(row.reason,'pierce'); assert.equal(row.hits,1)
assert.equal(row.arc,60); assert.equal(row.weapon,'sword'); assert.equal(row.stop,60)
assert.deepEqual([health(b),health(c),health(d)],[4,3,4])
assert.deepEqual(strikes(),[C+' hit'],'the strike row names the one target it met')
const c0=[...db.strike.iter()][0]; assert.deepEqual([c0.x,c0.z],[1,1],'where it stood'); assert(c0.y>-0.5 && c0.y<1,'on the ground floor')
row=swing()
assert.equal(row.side,'lr'); assert.equal(row.seq,2)
assert.deepEqual(strikes(),[C+' hit'],'a new swing replaces the last one\'s rows; L→R still meets the nearest first')
assert.deepEqual([health(b),health(c),health(d)],[4,2,4])
// Strafing left or right doesn't pick a side: cuts keep alternating.
assert.equal(swing(-1).side,'rl'); assert.equal(swing(1).side,'lr')
assert.equal(health(c),0,'a player at 0 is down')
assert.deepEqual(strikes(),[C+' kill'],'the finishing blow is a kill, on C alone with B and D beside it')
// Standing again: it alternates on. With C down, B and D are equally far
// (each touched by the arc's edge): the one first by name is met.
row=swing()
assert.equal(row.side,'rl'); assert.deepEqual(strikes(),[B+' hit'])
assert.deepEqual([health(b),health(d)],[3,4])
// Recovery: a swing before it ends does nothing but spend the sequence.
const seq=db.swing.identity.find(a.sender).seq
api.swingIntent(a,{sequence:me(a).actionSeq+1,ax:0,az:1_000_000,strafe:0})
assert.equal(db.swing.identity.find(a.sender).seq,seq,'no swing inside recovery')
assert.equal(flying().length,0,'and no crescent')

// Fresh targets: C recovers (choice 10) and walks back; everyone back to 4.
at(c,clock+=100000n); api.actionIntent(c,{sequence:me(c).actionSeq+1,choice:10})
goTo(c,1,1)
const heal=()=>{ for (const p of [b,c,d]) db.player.identity.update({...me(p),health:4}) }
heal()
const hp=()=>[health(b),health(c),health(d),slime().health]

// Pierce 1 (a hand axe): passes through C, stops on the next, B.
wield('handaxe')
let before=hp(); row=swing()
assert.equal(row.reason,'pierce'); assert.equal(row.hits,2)
assert.deepEqual(hp(),[before[0]-1,before[1]-1,before[2],before[3]],'C then B')
assert.deepEqual(strikes(),[C+' hit',B+' hit'])

// Pierce 3, no Cleave (a pike): all three ahead, never the slime off to the
// side; three is under the limit of four, so it flies out to its reach.
wield('pike')
heal()
before=hp(); row=swing()
assert.equal(row.arc,60); assert.equal(row.hits,3); assert.equal(row.reason,'end'); assert.equal(row.stop,60)
assert.deepEqual(hp(),[before[0]-1,before[1]-1,before[2]-1,before[3]])
assert.deepEqual(strikes(),[C+' hit',B+' hit',D+' hit'],'nearest first')
// Reach is on the same floor: C a storey up is passed over, the other two hit.
heal()
const cm=db.motion.identity.find(c.sender)
db.motion.identity.update({...cm,y:2.5})
before=hp(); row=swing()
assert.equal(row.hits,2); assert.deepEqual(hp(),[before[0]-1,before[1],before[2]-1,before[3]],'a storey up is out of reach')
db.motion.identity.update({...db.motion.identity.find(c.sender),y:0})
// Upstairs: A and C a storey up, D standing right under C. The strike row
// names C alone and carries its feet height, so its effect lands upstairs.
heal()
const lift=(p,y,x,z)=>{ const m=db.motion.identity.find(p.sender); db.motion.identity.update({...m,y,...(x===undefined?{}:{x,z})}) }
const dHome=db.motion.identity.find(d.sender)
lift(a,2.5); lift(c,2.5); lift(d,0,1,1)
row=swing()
assert.deepEqual(strikes(),[C+' hit'],'only the target on the attacker\'s floor')
const up=[...db.strike.iter()][0]
assert.deepEqual([up.x,up.z],[1,1]); assert(Math.abs(up.y-2.5)<.05,'the strike row carries the feet height upstairs, not the floor under it')
lift(a,0); lift(c,0); lift(d,0,dHome.x,dHome.z)

// Cleave 4, no Pierce (a scythe): the arc is wider (140), but it still hits
// only the nearest thing it meets, C. With C out of the way the wide arc
// meets the slime off to the right before B and D; the sword's narrow arc
// passes the slime by and meets B.
wield('scythe')
before=hp(); row=swing()
assert.equal(row.arc,140); assert.equal(row.hits,1)
assert.deepEqual(hp(),[before[0],before[1]-1,before[2],before[3]],'the nearest, C')
const cHome=db.motion.identity.find(c.sender)
lift(c,0,1,6)
before=hp(); row=swing()
assert.deepEqual(hp(),[before[0],before[1],before[2],before[3]-1],'the slime, off to the side')
assert.deepEqual(strikes(),['creature hit'])

// Pierce 3 and Cleave 4 (a battle axe): C, the slime, B and D, nearest
// first, stopping on the fourth.
wield('battleaxe')
lift(c,0,cHome.x,cHome.z)
heal()
before=hp(); row=swing()
assert.equal(row.hits,4); assert.equal(row.reason,'pierce')
assert.deepEqual(hp(),before.map(h=>h-1))
assert.deepEqual(strikes(),[C+' hit','creature hit',B+' hit',D+' hit'],'C, the slime, then B and D')
assert.deepEqual(rules.swept.map(s=>s.target.kind).sort(),['creature','player','player','player'],'every candidate in reach asked once, nothing out of reach')
assert.equal(rules.swept[0].attacker,'battleaxe')

// NPCs: a friendly one in front is passed by; a hostile one behind it is hit.
api.leave(b); api.leave(c); api.leave(d)
const npc=(key,stance,x,z)=>db.npc.insert({key:'alpha/'+key,roomId:'alpha',spawn:key,chunk:'alpha:0:0',creature:'villager',
  stance,structure:0,x,z,health:3,revision:1})
npc('friend','friendly',1,1); npc('foe','hostile',0,1)
wield('sword')
row=swing()
assert.equal(row.hits,1)
assert.equal(db.npc.key.find('alpha/friend').health,3,'friendly NPC untouched')
assert.equal(db.npc.key.find('alpha/foe').health,2,'hostile NPC hit through the friendly one')
assert.deepEqual(strikes(),['npc:alpha/foe hit'],'the friendly NPC is never a strike')
// A miss leaves no strike rows; a kill of an NPC is a kill.
row=swing(0,{ax:0,az:-1_000_000})
assert.equal(row.hits,0); assert.deepEqual(strikes(),[],'a miss names nobody')
db.npc.key.update({...db.npc.key.find('alpha/foe'),health:1})
row=swing(); assert.deepEqual(strikes(),['npc:alpha/foe kill'])

// The replicated row: everyone in the room sees it; leaving removes it.
const e=client(id('E')); api.joinRoom(e,{roomId:'alpha',intent:'join'})
const seen=api.swingsInMyRoom(e)
assert.equal(seen.length,1); assert.equal(seen[0].identity,ids.A)
assert(Math.abs(seen[0].fz-1)<1e-9 && Math.abs(seen[0].fx)<1e-9)
assert.deepEqual(api.strikesInMyRoom(e).map(r=>r.target+' '+r.outcome),['npc:alpha/foe kill'],'strikes are replicated to the room')
api.leave(a)
assert.equal(db.swing.identity.find(a.sender),undefined)
assert.equal(api.swingsInMyRoom(e).length,0)
assert.equal(api.strikesInMyRoom(e).length,0,'leaving clears the strike rows')

console.log('PASS swings: R→L then L→R from R→L, alternating sides while strafing either way, contacts nearest first across players, the slime and NPCs, Pierce 0/1/3 hit 1/2/up to 4, kit only (no loadout fallback), only on the same floor, Cleave widens the arc on its own, both together, friendly NPCs pass by, recovery, damage and downed, replicated swing row, strike rows naming each target in the order met with hit or kill and its height, upstairs over a bystander (a miss names nobody), leave')
