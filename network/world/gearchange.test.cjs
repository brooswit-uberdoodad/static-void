// Selecting kits and moving gear take time and are told to the
// room (items.ts handling and moved, index.ts handled, gearTurn and the view
// gear_in_my_room), with the module's real reducers and views, in-memory tables
// and two camps on flat ground. Each held item has its own draw and stow time.
// Until a change is over nobody attacks, shoots, bashes or blocks with
// anything, and no hand is free for a ledge; pressing again never makes it
// shorter; a press meanwhile starts as it ends. Players and camp members go
// through the same steps, every client sees the same row with one number for
// each change, and a game without times keeps today's instant hands.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/gearchange.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const sdk=process.env.STATIC_VOID_SDK_ROOT||(process.env.NODE_PATH||'').split(path.delimiter)[0]
assert.ok(sdk&&fs.existsSync(path.join(sdk,'spacetimedb')),'set STATIC_VOID_SDK_ROOT or NODE_PATH to the locked dependencies')
// block-rules.ts without the slime, with swing timing and a draw and stow time
// for each weapon but the mace, which has neither.
const MS=1000n, TIMES={sword:[300n,200n],handaxe:[250n,150n],battleaxe:[600n,400n],bow:[500n,350n],shield:[350n,250n]}
const SWING={windup:200n*MS,active:100n*MS,recovery:400n*MS}
function rulesFor(timed) {
  let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
  const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
  edit("    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};","    if (!ground) return {x, z:origin.z, health:7};")
  edit("block?:boolean, pierce?:number, cleave?:number}>",`block?:boolean, pierce?:number, cleave?:number, worth?:number,
    drawMicros?:bigint, stowMicros?:bigint, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>`)
  const swing=`swing:{windupMicros:${SWING.windup}n, activeMicros:${SWING.active}n, recoveryMicros:${SWING.recovery}n}, `
  edit("  mace: {","  boots: {slots:['feet']},\n  mace: {"+swing); edit("  sword: {","  sword: {"+swing)
  if (timed) for (const [name,[draw,stow]] of Object.entries(TIMES)) edit(`  ${name}: {`,`  ${name}: {drawMicros:${draw*MS}n, stowMicros:${stow*MS}n, `)
  return fixture+'\nexport const sweep = {cooldownMicros:600_000n};\n'
}
const kit=(def,rest={})=>({'kit0.mainHand':def,feet:'boots',...rest})
const camp=(name,enemies)=>({name,structure:name+'-camp',enemies,muster:[{x:0,z:0},{x:1,z:0},{x:0,z:1}],
  wave:[{creature:name+'-fighter',equipment:'sword',count:2,health:9,pace:1,rest:0.5,gear:[kit('sword')]}],first:1,every:3000,cap:5})
const pack={format:1,seeds:[7,11,13],terrain:{amplitude:0,scale:24},spawn:{clear:4},structures:[
  {id:10,name:'ember-camp',root:true,radius:3,landmark:{min:9,max:12},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:3,landmark:{min:9,max:12},flatten:true}],camps:[camp('ember',['tide']),camp('tide')]}
function load(timed,check) {
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'gearchange-'))
  fs.writeFileSync(path.join(out,'gear-rules.ts'),rulesFor(timed))
  fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
  require('./stage.cjs').stage(out,{rules:path.join(out,'gear-rules.ts'),world:path.join(out,'World.json')})
  const format=e=>ts.formatDiagnostics(e,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'})
  const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','rules'].map(f=>out+'/src/'+f+'.ts'),
    {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
  program.emit()
  fs.symlinkSync(sdk,out+'/node_modules','dir')
  if (check) {
    const whole=ts.createProgram([out+'/src/index.ts'],{strict:true,skipLibCheck:true,noEmit:true,isolatedModules:true,
      target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,lib:['lib.es2021.d.ts','lib.dom.d.ts']})
    for (const p of [program,whole]) { const errors=ts.getPreEmitDiagnostics(p); assert.equal(errors.length,0,format(errors)) }
  }
  return require('./test-module.cjs')(out)
}

// A room with two players, far from the camps, each with the same things.
function room(m) {
  const {api,client,timer,db}=m
  const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
  const r={...m,clock:1_000_000n,people:[]}
  r.join=(name,intent)=>{
    const p=client(id(name)); r.people.push(p); p.timestamp.microsSinceUnixEpoch=r.clock
    api.joinRoom(p,{roomId:'alpha',intent}); return p
  }
  r.hex=p=>p.sender.toHexString(); r.key=p=>'player:'+r.hex(p)
  r.me=p=>db.player.identity.find(p.sender); r.stance=p=>db.stance.identity.find(p.sender)
  r.tick=()=>{
    for (const [clock,turn] of [['attackClock','attackTurn'],['shotClock','shotTurn'],['gearClock','gearTurn']]) {
      const row=db[clock].roomId.find('alpha'); if (row) api[turn](timer(r.clock),{clock:row})
    }
  }
  r.run=ms=>{ for (let t=0; t<ms; t+=50) { r.clock+=50_000n; for (const p of r.people) p.timestamp.microsSinceUnixEpoch=r.clock; r.tick() } }
  r.put=(p,x,z)=>{
    db.player.identity.update({...r.me(p),x,z}); db.lastTile.identity.delete(p.sender)
    const at=db.motion.identity.find(p.sender); if (at) db.motion.identity.update({...at,x,z})
  }
  r.lie=(def,x,z)=>db.item.insert({id:0n,roomId:'alpha',def,owner:'',slot:'',scope:'alpha',x,z}).id
  r.give=(p,def,to)=>{
    const {x,z}=r.me(p), it=r.lie(def,x,z)
    api.pickUp(p,{itemId:it}); assert.equal(db.item.id.find(it).owner,r.hex(p)); if (to) r.move(p,it,to); return it
  }
  r.move=(p,itemId,to)=>{ api.moveItem(p,{itemId,to}); assert.equal(db.item.id.find(itemId).slot,to) }
  r.seen=p=>api.gearInMyRoom(p).map(({roomId:_r,...g})=>g).sort((f,g)=>f.key<g.key?-1:1)
  r.told=(p,key)=>{ const g=r.seen(p).find(g=>g.key===key); return g&&[g.kind,g.item,g.other,Number(g.takes)/1000] }
  r.seq=key=>db.gear.key.find(key)?.seq??0
  r.press=(p,x=0,z=1)=>api.windUp(p,{sequence:r.me(p).actionSeq+1,ax:x*1_000_000,az:z*1_000_000,strafe:0})
  r.swings=p=>db.swing.identity.find(p.sender)?.seq??0
  r.shoot=p=>api.shootIntent(p,{sequence:r.me(p).actionSeq+1,ax:0,ay:0,az:1000})
  // Whether the hands were free on the walker's last step: the reducer hands it to walk.move.
  r.free=p=>{
    let seen; const real=m.walk.move; m.walk.move=(...args)=>{ seen=args[6]; return real(...args) }
    try { r.clock+=50_000n; for (const q of r.people) q.timestamp.microsSinceUnixEpoch=r.clock
      api.stepIntent(p,{sequence:(db.motion.identity.find(p.sender)?.sequence??0)+1,mx:0,mz:0,act:0}) } finally { m.walk.move=real }
    return seen
  }
  return r
}

const m=load(true,true), r=room(m), {api,db,items,rules}=r, {inside}=api

// ---- The parts without tables ----
const {handling,moved,checkDefs}=items, defs=rules.items, armour=rules.equipmentSlots, of=(id,def)=>({id,def,slot:'x'})
const takes=(was,now,letGo)=>Number(handling(defs,was,now,letGo).takes)/1000
assert.equal(takes([],[of(1n,'sword')]),300); assert.equal(takes([of(1n,'sword')],[]),200)
assert.equal(takes([of(1n,'sword')],[of(2n,'battleaxe')]),800,'away, then out')
assert.equal(takes([of(1n,'sword'),of(3n,'shield')],[]),250,'both hands at once: the longer one')
assert.equal(takes([of(1n,'sword')],[of(1n,'sword'),of(3n,'shield')]),350,'what stays in hand costs nothing')
assert.equal(takes([of(1n,'sword')],[],()=>true),0,'letting go takes no time'); assert.equal(takes([],[of(4n,'mace')]),0,'no time of its own, none taken')
assert.deepEqual([moved('','pack:0'),moved('','kit0.mainHand'),moved('pack:1','feet'),moved('feet','pack:1'),moved('feet',''),moved('pack:0','pack:1'),moved('kit0.mainHand','kit1.mainHand')],
  ['move','equip','equip','unequip','unequip','move','move'])
const refused=(def,why)=>assert.throws(()=>checkDefs({x:def},armour,8),why)
refused({slots:['feet'],drawMicros:1n},/needs an item that is held/); refused({hand:'one',equipment:'x',stowMicros:3_000_001n},/0 to 3 s/)
refused({hand:'one',equipment:'x',drawMicros:-1n},/0 to 3 s/); refused({hand:'one',equipment:'x',drawMicros:5},/0 to 3 s/)

// ---- Input and time, weapon by weapon ----
const a=r.join('A','host'), b=r.join('B','join')
r.put(a,1,1); r.put(b,3,3)
const A=r.key(a), sword=r.give(a,'sword'); api.setKit(a,{kit:1})
assert.deepEqual(r.told(b,A),['move','sword','',0],'picked up into the backpack')
r.move(a,sword,'kit0.mainHand'); assert.deepEqual(r.told(b,A),['equip','sword','',0],'into an inactive kit: its active kit is empty')
assert.equal(r.free(a),true)
const others={}
others.battleaxe=r.give(a,'battleaxe'); others.bow=r.give(a,'bow')
r.run(100); assert.equal(db.gearClock.roomId.find('alpha'),undefined,'no clock with no hands busy')

let n=r.seq(A), at=r.clock
const busy=(ms,what)=>{
  assert.deepEqual([r.stance(a).handsFree,r.free(a)],[false,false],what+': no hand for a ledge'); at-=0n
  while (r.clock-at<BigInt(ms)*MS) { assert.ok(db.gear.key.find(A).until>r.clock,what); r.run(50) }
  assert.equal(db.gear.key.find(A).until,0n,what+' is over at '+ms+' ms')
}
api.setKit(a,{kit:0}); assert.deepEqual([r.told(b,A),r.seq(A)],[['draw','sword','',300],n+1])
busy(300,'drawing a sword'); assert.equal(r.stance(a).handsFree,false,'and then the sword is in them')
r.move(a,others.battleaxe,'kit1.mainHand'); at=r.clock; api.setKit(a,{kit:1}); assert.deepEqual(r.told(b,A),['swap','battleaxe','sword',800]); busy(800,'sword to battle axe')
at=r.clock; r.move(a,others.bow,'kit1.mainHand'); assert.deepEqual(r.told(b,A),['equip','bow','battleaxe',900]); busy(900,'battle axe to bow')
r.move(a,sword,'pack:7'); at=r.clock; n=r.seq(A); api.setKit(a,{kit:0}); assert.deepEqual(r.told(b,A),['stow','bow','',350]); busy(350,'selecting an empty kit')
assert.deepEqual([r.stance(a).handsFree,r.free(a),r.seq(A)],[true,true,n+1],'hands free at last, one number for each change')
r.run(50); assert.equal(db.gearClock.roomId.find('alpha'),undefined,'the clock stops')
api.setKit(a,{kit:0}); api.setKit(a,{kit:0})
assert.deepEqual([r.seq(A),r.free(a)],[n+1,true],'same empty kit again: nothing to hear, no time')
assert.ok(!('until' in r.seen(b)[0])&&!('hidden' in r.seen(b)[0]),'the room does not see the server\'s clock')

r.move(a,others.battleaxe,'kit1.mainHand'); assert.deepEqual(r.told(b,A),['equip','battleaxe','bow',0],'into an inactive kit: no time')

// ---- No attack starts meanwhile: it starts as the hands are done ----
const drawnAt=r.clock; r.move(a,sword,'kit0.mainHand'); r.press(a); r.press(a)
let swung=r.swings(a)
while (r.swings(a)===swung) { r.run(50); assert.ok(r.clock-drawnAt<=500_000n) }
assert.equal(r.clock-drawnAt,300n*MS+SWING.windup,'the press waits out the draw, then its own wind-up')
r.run(1500); swung=r.swings(a)
// Out of a recovery it is no quicker, and what was winding up is off.
r.move(a,others.battleaxe,'pack:7'); r.press(a); r.run(100); api.setKit(a,{kit:1}); r.run(200); assert.equal(r.swings(a),swung,'selecting an empty kit drops the wind-up')
// Spamming never helps: back and forth, each change has its own time from the press on.
api.setKit(a,{kit:0}); r.run(50); api.setKit(a,{kit:1}); r.run(50); api.setKit(a,{kit:0})
const last=r.clock; r.press(a)
while (r.swings(a)===swung) r.run(50)
assert.equal(r.clock-last,500n*MS,'the last draw counts in full')
r.run(1500)
// A slow swap can't be cut short by a quicker change, nor by letting go of what is in hand.
r.move(a,others.battleaxe,'kit1.mainHand'); api.setKit(a,{kit:1}); let free=db.gear.key.find(A).until
assert.equal(free,r.clock+800n*MS); r.run(50); api.dropItem(a,{itemId:others.battleaxe})
assert.deepEqual(r.told(b,A),['unequip','battleaxe','',0]); assert.equal(db.gear.key.find(A).until,free,'still busy')
assert.equal(r.free(a),false,'no ledge with it yet'); r.run(800); assert.equal(r.free(a),true)
// Letting go with nothing else going on is at once.
api.pickUp(a,{itemId:others.battleaxe}); r.move(a,others.battleaxe,'kit1.mainHand'); assert.deepEqual(r.told(b,A),['equip','battleaxe','',600],'into a drawn kit: it comes to hand')
r.run(600); api.dropItem(a,{itemId:others.battleaxe}); assert.deepEqual([r.told(b,A),r.stance(a).handsFree],[['unequip','battleaxe','',0],true])
// A bow doesn't shoot before it is out.
r.move(a,others.bow,'kit1.mainHand'); assert.deepEqual(r.told(b,A),['equip','bow','',500]); const shots=()=>[...db.projectile.iter()].filter(s=>s.kind==='arrow'||s.kind==='shot'||s.kind==='').length
let fired=shots(); r.shoot(a); r.run(450); assert.equal(shots(),fired,'not while it is being drawn')
r.run(100); r.shoot(a); assert.equal([...db.projectile.iter()].length>fired,true,'and then it does')
r.run(3000)
// Nor does a shield come up, or bash.
const shield=r.give(a,'shield'); api.setKit(a,{kit:0}); r.run(1500)
const raise=()=>{ api.setGuard(a,{blocking:true,ax:0,az:1_000_000}); return r.stance(a).blocking }
r.move(a,shield,'kit0.offHand'); assert.deepEqual(r.told(b,A),['equip','shield','',350])
assert.equal(raise(),false,'not in hand yet'); r.run(350); assert.equal(raise(),true)
r.move(a,others.bow,'pack:7'); api.setKit(a,{kit:1}); assert.equal(r.stance(a).blocking,false); assert.deepEqual(r.told(b,A),['stow','sword','',250],'both go: the longer time')
r.run(500); api.setKit(a,{kit:0}); r.run(400); r.move(a,others.bow,'kit1.mainHand')

// ---- Worn things and the backpack ----
r.give(a,'boots','feet'); assert.deepEqual(r.told(b,A),['equip','boots','',0])
const boots=[...db.item.iter()].find(i=>i.def==='boots'&&i.owner===r.hex(a)); r.move(a,boots.id,'pack:5')
assert.deepEqual(r.told(b,A),['unequip','boots','',0]); n=r.seq(A)
r.move(a,boots.id,'pack:6'); assert.deepEqual(r.told(a,A),['move','boots','',0])
assert.deepEqual([r.told(b,A),r.seq(A)],[['move','','',0],n+1],'what is in a backpack is nobody else\'s to know')
api.moveItem(a,{itemId:boots.id,to:'head'}); assert.equal(r.seq(A),n+1,'a move that is refused says nothing')
r.press(a); r.run(50); assert.ok(db.attack.key.find(A).phase==='release'); r.move(a,boots.id,'feet')
assert.equal(db.attack.key.find(A).phase,'release','and putting on boots stops no swing'); r.run(1500)

// ---- Every client sees the same, once ----
const c=r.join('C','join'); r.put(c,3,1)
assert.deepEqual(r.seen(c),r.seen(b),'whoever joins later gets the same rows')
api.setKit(a,{kit:1}); assert.deepEqual(r.seen(b),r.seen(c)); assert.deepEqual(r.told(a,A),r.told(b,A),'its owner hears of it the way everyone does: no guess of its own')
const once=r.seen(b); r.run(2000); assert.deepEqual(r.seen(b),once,'the end of it changes no row')
// Leaving and coming back doesn't free the hands.
api.setKit(a,{kit:0}); free=db.gear.key.find(A).until; assert.ok(free>r.clock); r.run(50)
api.leave(a); assert.equal(r.seen(b).some(g=>g.key===A)&&!db.gear.key.find(A),false); r.run(50)
r.people.splice(0,1); const a2=r.join('A','resume'); assert.equal(r.free(a2),false,'as busy as before'); r.press(a2); swung=r.swings(a2)
r.run(Number((free-r.clock)/MS)-50); assert.equal(r.swings(a2),swung); r.run(1000)
api.leave(a2); assert.equal(db.gear.key.find(A),undefined,'and nothing stays of who left with idle hands')

// ---- Those who aren't players ----
const turn=ms=>{ for (let t=0; t<ms; t+=50) { r.run(50); if (t%100===0) { const k=db.campClock.roomId.find('alpha'); if (k) api.campTurn(r.timer(r.clock),{clock:k}) } } }
turn(3000)
const npc=[...db.campUnit.iter()].map(u=>db.npc.key.find(u.key)).find(x=>x?.health&&x.creature==='ember-fighter')
assert.ok(npc,'a camp member'); const N='npc:'+npc.key, one=()=>inside.characterOf(r.timer(r.clock),N)
assert.equal(db.gear.key.find(N),undefined,'what it was sent out with makes no sound')
const axe=r.lie('battleaxe',npc.x,npc.z)
const perform=act=>inside.perform(r.timer(r.clock),one(),act)
perform({act:'take',item:axe,to:'kit0.mainHand'})
assert.equal(db.item.id.find(axe).owner,N)
assert.deepEqual(r.told(b,N),['equip','battleaxe','sword',600],'the same change by the same rules; it lets go of the sword'); assert.deepEqual(r.seen(b),r.seen(c))
assert.equal(one().readyAt,r.clock+600n*MS,'its next attack waits like a player\'s')
r.run(550); assert.ok(db.gear.key.find(N).until); r.run(50); assert.equal(db.gear.key.find(N).until,0n)
db.npc.key.update({...db.npc.key.find(npc.key),health:0}); turn(1500)
assert.equal(db.gear.key.find(N),undefined,'and its row goes with it')

// ---- A game without times: as before ----
const p=room(load(false)), d=p.join('A','host'), e=p.join('B','join'), D=p.key(d)
p.put(d,1,1); p.put(e,3,3); p.api.setKit(d,{kit:1}); p.give(d,'sword','kit0.mainHand')
p.api.setKit(d,{kit:0}); assert.deepEqual(p.told(e,D),['draw','sword','',0]); const start=p.clock; p.press(d)
while (!p.swings(d)) p.run(50)
assert.equal(p.clock-start,SWING.windup,'a press right after the draw winds up at once')
p.run(1500); p.api.setKit(d,{kit:1}); assert.equal(p.stance(d).handsFree,true,'and hands are free at once')
assert.equal(p.db.gearClock.roomId.find('alpha'),undefined)
console.log('PASS gear changes: each weapon\'s own time, no attack, shield or ledge meanwhile, one row for each change that every client sees, camp members alike')
