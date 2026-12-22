// The melee crescent on the world server (sweep.ts crescentRange and
// crescentLeg through swingIntent and shotTurn), using the module's real
// reducers and views with in-memory tables and fixtures/sweep-rules.ts as the
// game's rules: a swing releases exactly one crescent, a projectile row the
// room sees, and lands nothing by itself; the room's shot tick flies it, so a
// near target is met on the first tick and a far one later; it stops at its
// reach, on a wall (and never meets what is behind it) or on its last target
// (Pierce N meets N+1); each target takes damage once per crescent however
// many ticks it overlaps; Impact, the cause, the weapon and where it came
// from reach the reaction roll; a swinger who leaves takes their crescent
// with them; spent crescents are cleared and the shot clock stops.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/crescent.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'crescent-'))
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

const {api,client,timer,db,rules,survey}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B')), c=client(id('C')), d=client(id('D'))
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const me=p=>db.player.identity.find(p.sender)
const health=p=>me(p).health
let clock=0n
function goTo(p,x,z) {
  for (let i=0; i<200 && (me(p).x!==x||me(p).z!==z); i++) {
    at(p,clock+=100000n)
    const dz=Math.sign(z-me(p).z)
    api.moveIntent(p,dz?{dx:0,dy:dz}:{dx:Math.sign(x-me(p).x),dy:0})
  }
  assert.deepEqual([me(p).x,me(p).z],[x,z],'reached '+x+','+z)
}
const item=def=>[...db.item.iter()].find(i=>i.def===def)
let held, stowed=0
function wield(def) {
  const back={x:me(a).x,z:me(a).z}
  if (held) api.moveItem(a,{itemId:held.id,to:'pack:'+stowed++})
  const it=item(def); goTo(a,it.x,it.z); api.pickUp(a,{itemId:it.id})
  api.moveItem(a,{itemId:it.id,to:'kit0.mainHand'})
  assert.equal(item(def).slot,'kit0.mainHand',def+' in hand')
  held=item(def)
  goTo(a,back.x,back.z)
}
// Stand a player anywhere, between cell centres too.
const place=(p,x,z,y=0)=>{ const m=db.motion.identity.find(p.sender); db.motion.identity.update({...m,x,z,y}) }
const north={ax:0,az:1_000_000}
const crescents=()=>[...db.projectile.iter()].filter(s=>s.kind==='crescent')
const swingRow=()=>db.swing.identity.find(a.sender)
const strikes=()=>[...db.strike.iter()].filter(r=>r.by==='c0ffeeA').sort((x,y)=>x.place-y.place).map(r=>r.target+' '+r.outcome)
const swing=(face=north)=>{
  at(a,clock+=1_000_000n)
  api.swingIntent(a,{sequence:me(a).actionSeq+1,ax:face.ax,az:face.az,strafe:0})
  return crescents().at(-1)
}
// One shot tick, 50 ms on.
const tick=()=>{
  clock+=50_000n
  const row=db.shotClock.roomId.find('alpha')
  if (row) api.shotTurn(timer(clock),{clock:row})
}
const B='player:c0ffeeB', C='player:c0ffeeC', D='player:c0ffeeD'
const heal=()=>{ for (const p of [b,c,d]) db.player.identity.update({...me(p),health:4}) }

api.joinRoom(a,{roomId:'alpha',intent:'host'})
for (const p of [b,c,d]) api.joinRoom(p,{roomId:'alpha',intent:'join'})
wield('pike'); api.setDrawn(a,{drawn:true}); goTo(a,1,0)
// Out of the way until each case places them.
place(b,5,5); place(c,6,5); place(d,7,5)

// Near and far, Pierce 3 (a pike): B a cell ahead, C 1.8 ahead. The swing
// releases one crescent and lands nothing by itself.
place(b,1,1); place(c,1,1.8)
let shot=swing()
assert.equal(crescents().length,1,'exactly one crescent')
assert.deepEqual([shot.owner,shot.roomId,shot.stopped,shot.stuck,shot.hits,shot.gravity,shot.vy],[ids.A,'alpha',0n,false,0,0,0])
assert.deepEqual([shot.x,shot.z],[1,0],'released where the swinger stands')
assert(shot.y>0.5 && shot.y<1.5,'at chest height')
assert(Math.abs(shot.vx)<1e-9 && Math.abs(shot.vz-15)<1e-9,'along the facing, across the 1.5 reach in a tenth of a second')
assert.equal(shot.until,100_000n,'bounded at its reach, so clients never draw it past')
assert.deepEqual(api.projectilesInMyRoom(b).map(r=>r.kind),['crescent'],'the room sees it as a projectile')
let row=swingRow()
assert.deepEqual([row.seq,row.reason,row.hits,row.arc,row.stop,row.weapon],[1,'',0,60,60,'pike'],'the swing row while it flies')
assert.deepEqual([health(b),health(c),strikes()],[4,4,[]],'no instant hit')
// First tick: the front is 0.75 out, far enough for B (whose circle starts
// at 0.6) but not C (1.4).
tick()
assert.deepEqual([health(b),health(c),strikes()],[3,4,[B+' hit']],'near first')
assert.deepEqual([crescents()[0].hits,crescents()[0].stopped],[1,0n],'still flying')
// Second tick: out to its reach, meeting C; it stops there.
tick()
assert.deepEqual([health(b),health(c),strikes()],[3,3,[B+' hit',C+' hit']],'then far')
shot=crescents()[0]
assert.deepEqual([shot.hits,shot.stopped,shot.stuck],[2,100_000n,false],'spent at its reach')
row=swingRow()
assert.deepEqual([row.reason,row.hits],['end',2],'the swing row says how it ended')
// No duplicate hits: it overlapped B on both ticks and stays where it
// stopped, but each target took one point, once.
for (let i=0; i<3; i++) tick()
assert.deepEqual([health(b),health(c),strikes()],[3,3,[B+' hit',C+' hit']],'each target once per crescent')
// Spent crescents are cleared 300 ms after they stop, and the clock with them.
for (let i=0; i<3; i++) tick()
assert.deepEqual([crescents().length,db.flight.count(),db.crescent.count()],[0,0,0],'cleared away')
assert.equal(db.shotClock.roomId.find('alpha'),undefined,'the shot clock stops')

// Out of reach: C 2 ahead is never met.
heal(); place(c,1,2)
swing(); for (let i=0; i<4; i++) tick()
assert.deepEqual([health(b),health(c),strikes()],[3,4,[B+' hit']],'beyond reach')

// Pierce 0 (a sword): it stops on B, the nearest, at B's circle (0.6 out,
// 40 ms), and never reaches C behind.
heal(); wield('sword'); place(b,1,1); place(c,1,1.8)
shot=swing(); for (let i=0; i<4; i++) tick()
shot=db.projectile.id.find(shot.id)
assert.deepEqual([health(b),health(c),strikes()],[3,4,[B+' hit']],'Pierce 0 meets one')
assert.deepEqual([shot.stopped,shot.hits,swingRow().reason],[40_000n,1,'pierce'],'stopped on B')
// Pierce 1 (a hand axe): through B, stopping on C (1.4 out, 93 ms), with D
// further on untouched.
heal(); wield('handaxe'); place(b,1,1); place(c,1,1.8); place(d,0.9,1.85)
shot=swing(); for (let i=0; i<4; i++) tick()
shot=db.projectile.id.find(shot.id)
assert.deepEqual([health(b),health(c),health(d),strikes()],[3,3,4,[B+' hit',C+' hit']],'Pierce 1 meets two')
assert.deepEqual([shot.stopped,shot.hits,swingRow().reason],[93_333n,2,'pierce'],'stopped on C')
place(d,7,5)

// A wall: a solid tile across the cells a row ahead stops the crescent where
// its rays meet it, and C just behind is never met.
heal(); wield('pike'); place(b,5,5); place(c,1,1.8)
const key='alpha:0:0', chunk=db.chunk.key.find(key), plain=chunk.payload
const walled=JSON.parse(plain); walled.tiles.push({id:101,x:1,z:1,turns:0})
db.chunk.key.update({...chunk,payload:JSON.stringify(walled)})
assert.ok(survey.solidCells(db.chunk.key.find(key).payload).has('1,1'),'the wall stands on the row ahead')
shot=swing(); for (let i=0; i<4; i++) tick()
shot=db.projectile.id.find(shot.id)
assert.deepEqual([health(c),strikes()],[4,[' wall']],'nothing behind the wall, and the wall itself in the strikes')
// That row says which swing and where: on the wall's face, straight ahead, over A's feet.
{ const {swing:seq,place:order,x,y,z}=[...db.strike.iter()].find(r=>r.outcome==='wall')
  assert.deepEqual([seq,order,x],[swingRow().seq,0,1]); assert(Math.abs(z-0.5)<1e-9&&Math.abs(y-(shot.y-0.99))<1e-9,z+' '+y) }
assert(shot.stopped>0n && shot.stopped<50_000n,'stopped short, on the wall: '+shot.stopped)
assert(shot.until>0n && shot.until<50_000n && shot.stopped<=shot.until,'bounded at the wall from the start: '+shot.until)
assert.deepEqual([shot.stuck,swingRow().reason],[false,'wall'])
// Facing away from the wall it flies to its full reach.
place(c,1,-1)
shot=swing({ax:0,az:-1_000_000}); for (let i=0; i<4; i++) tick()
shot=db.projectile.id.find(shot.id)
assert.deepEqual([health(c),shot.stopped,swingRow().reason],[3,100_000n,'end'],'clear the other way')
// Contact uses where targets are as it flies, not at release: C steps in
// behind the wall after the release, before the first tick, and still isn't met.
heal(); place(c,5,5)
shot=swing(); place(c,1,1.6); for (let i=0; i<4; i++) tick()
shot=db.projectile.id.find(shot.id)
assert.deepEqual([health(c),strikes(),swingRow().reason],[4,[' wall'],'wall'],'stepping in behind the wall after the release is still safe')
db.chunk.key.update({...db.chunk.key.find(key),payload:plain})

// Without the wall: B steps into the path after the release, before the
// first tick, and is met; stepping out of it the same way is a miss.
heal(); place(b,5,5); place(c,5,6)
shot=swing(); place(b,1,1); for (let i=0; i<4; i++) tick()
assert.deepEqual([health(b),strikes()],[3,[B+' hit']],'a target that steps in after the release is met where it is as the crescent flies')
heal(); place(b,1,1)
shot=swing(); place(b,5,5); for (let i=0; i<4; i++) tick()
shot=db.projectile.id.find(shot.id)
assert.deepEqual([health(b),strikes(),shot.stopped,swingRow().reason],[4,[],100_000n,'end'],'and one that steps out before it arrives is missed')

// Impact, the cause, the weapon and where it came from reach the reaction
// roll: a mace (Impact 1) against B.
heal(); wield('mace'); place(b,1,1); place(c,5,5)
rules.seen.length=0
swing(); for (let i=0; i<4; i++) tick()
assert.deepEqual(rules.seen.map(h=>[h.cause,h.weapon,h.impact,h.damage]),[['swing',swingRow().weapon,1,1]],'one roll, with the mace\'s Impact')

// A swinger who leaves takes their crescent with them: nothing lands after.
heal(); place(b,1,1.8)
swing()
api.leave(a)
for (let i=0; i<4; i++) tick()
assert.equal(health(b),4,'nothing lands once the swinger has left')
for (let i=0; i<8; i++) tick()
assert.deepEqual([crescents().length,db.crescent.count()],[0,0],'and it is cleared away')

console.log('PASS crescent: one crescent per swing, a projectile the room sees, no instant hit; near met on the first tick, far later, none beyond reach; Pierce 0/1/3 stop on the 1st/2nd/at reach; bounded at its reach or a wall for clients; a wall stops it and hides what is behind; contact where targets are as it flies (stepping in after release is met, stepping out is missed, behind the wall still safe); each target once per crescent; Impact, cause and weapon on the reaction roll; leaving takes it away; spent crescents cleared and the clock stops')
