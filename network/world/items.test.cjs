// Items and weapon kits on the world server, with the module's real reducers
// and views over in-memory tables. Builds its own module copy with
// fixtures/item-rules.ts as the game's rules and type-checks the whole module
// with them, as the real build does; needs no server build.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/items.test.cjs
// The duplication test: whatever players do (pick up, drop, move, race for the
// same item, leave and return), every item stays exactly one row in exactly
// one place, and no row is ever added except the room's own ground items.
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'items-'))
require('./stage.cjs').stage(out,{rules:path.join(world,'fixtures/item-rules.ts')})
const format=errors=>ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'})
const program=ts.createProgram(['survey','walk','items','rules'].map(f=>out+'/src/'+f+'.ts'),{strict:true,skipLibCheck:true,
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,format(errors))
program.emit()
// The whole module must compile with these rules, as the real build does.
const sdk=process.env.STATIC_VOID_SDK_ROOT||(process.env.NODE_PATH||'').split(path.delimiter)[0]
assert.ok(sdk&&fs.existsSync(path.join(sdk,'spacetimedb')),'set STATIC_VOID_SDK_ROOT or NODE_PATH to the locked dependencies')
fs.symlinkSync(sdk,out+'/node_modules','dir')
const moduleCheck=ts.createProgram([out+'/src/index.ts'],{strict:true,skipLibCheck:true,noEmit:true,isolatedModules:true,
  target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  lib:['lib.es2021.d.ts','lib.dom.d.ts']})
const moduleErrors=ts.getPreEmitDiagnostics(moduleCheck)
assert.equal(moduleErrors.length,0,format(moduleErrors))

const {api,client,db,items:logic,rules}=require('./test-module.cjs')(out)
// Identities compare with isEqual and print as hex, as SpacetimeDB's do.
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B'))
const hex=p=>p.sender.toHexString()
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const me=p=>db.player.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
const act=(p,choice)=>api.actionIntent(p,{sequence:me(p).actionSeq+1,choice})
const all=()=>[...db.item.iter()]
const mine=p=>all().filter(i=>i.owner===hex(p))
const ground=()=>all().filter(i=>i.owner==='')
const find=(def,where)=>where.find(i=>i.def===def)
const stance=p=>db.stance.identity.find(p.sender)
const seen=p=>new Set(api.itemsInMyRoom(p).map(i=>i.id))
let clock=0n
const tick=(...ps)=>{clock+=100000n; for (const p of ps) at(p,clock)}
// Walk a player, a cell at a time, to a cell on the open ground.
const go=require('./fixtures/go.cjs')
const goTo=(p,x,z)=>go({api,me,tick},p,x,z)

// Every item is one row in one consistent place, and every carried layout is legal.
const spawned=new Set()
function intact(label) {
  for (const i of all()) {
    assert.ok(spawned.has(i.id),label+': no item is ever created by play')
    if (i.owner==='') assert.ok(i.slot===''&&i.scope===i.roomId,label+': a ground item is in its room')
    else if (i.slot.startsWith('pack:')) assert.equal(i.scope,'pack:'+i.owner,label+': a backpack is private')
    else assert.ok(i.scope===i.roomId||i.scope==='away:'+i.owner,label+': worn items show in the room or are away')
  }
  for (const owner of new Set(all().map(i=>i.owner).filter(Boolean)))
    assert.ok(logic.validLayout(rules.items,all().filter(i=>i.owner===owner),rules.equipmentSlots,rules.backpackSize),
      label+': a legal layout for '+owner)
}

// Hosting places the room's ground items: only known items on open ground.
api.joinRoom(a,{roomId:'alpha',intent:'host'})
for (const i of all()) spawned.add(i.id)
assert.equal(all().length,8,'eight known items placed, the unknown one skipped')
assert.ok(ground().every(i=>i.roomId==='alpha'))
api.joinRoom(b,{roomId:'alpha',intent:'join'})
assert.deepEqual(stance(a),{identity:ids.A,roomId:'alpha',activeKit:0,drawn:true,gripMask:0,twoHanded:false,handsFree:true,blocking:false})
assert.equal(api.itemsInMyRoom(b).length,8,'everyone in the room sees the ground items')
intact('host')

// Reach: the far sword is out of reach. The near one goes to the first backpack place.
const far=all().find(i=>i.def==='sword'&&i.z===4), sword=all().find(i=>i.def==='sword'&&i.z===1)
api.pickUp(a,{itemId:far.id})
assert.equal(db.item.id.find(far.id).owner,'','too far to reach')
api.pickUp(a,{itemId:sword.id})
assert.deepEqual({...db.item.id.find(sword.id)},{...sword,owner:hex(a),slot:'pack:0',scope:'pack:'+hex(a)})
assert.equal(seen(b).has(sword.id),false,'a backpack is private')
assert.deepEqual(api.myBackpack(a).map(i=>i.id),[sword.id])
assert.deepEqual(api.myBackpack(b),[])
// B reaches for the same sword after A has it: nothing changes.
api.pickUp(b,{itemId:sword.id})
assert.equal(db.item.id.find(sword.id).owner,hex(a))
intact('pickup')
goTo(b,-2,0)

// Active kit requires no extra draw; legacy holstering cannot free the hands.
api.moveItem(a,{itemId:sword.id,to:'kit0.mainHand'})
assert.equal(db.item.id.find(sword.id).slot,'kit0.mainHand')
assert.ok(seen(b).has(sword.id),'the room sees what A wears')
assert.equal(stance(a).handsFree,false,'active weapons occupy the hands')
api.setDrawn(a,{drawn:false})
assert.deepEqual([stance(a).drawn,stance(a).handsFree],[true,false],'legacy holster inert')
api.setKit(a,{kit:1})
assert.equal(stance(a).handsFree,true,'empty selected kit leaves hands free')
goTo(a,slime().x-1,0)
const start=slime().health
act(a,0)
assert.equal(slime().health,start,'empty kit does not use inactive sword')
api.setKit(a,{kit:0})
act(a,0)
assert.equal(me(a).loadout,0)
assert.equal(slime().health,start-1,'active sword hits without drawing')
intact('wield')

// Grip rules. Walk over to each item and pick it up.
const pick=(p,def)=>{const it=find(def,ground().filter(i=>i.z<4)); goTo(p,it.x,it.z); api.pickUp(p,{itemId:it.id}); return it.id}
const move=(p,itemId,to)=>{api.moveItem(p,{itemId,to}); return db.item.id.find(itemId).slot}
// A refused move leaves the item where it was.
const stays=(p,itemId,to,why)=>{const before=db.item.id.find(itemId).slot; assert.equal(move(p,itemId,to),before,why)}
const shield=pick(a,'shield')
assert.equal(move(a,shield,'kit0.offHand'),'kit0.offHand','sword and shield')
api.setGrip(a,{twoHanded:true})
assert.equal(stance(a).twoHanded,false,'no two-handed grip beside a shield')
assert.equal(move(a,shield,'pack:1'),'pack:1')
api.setGrip(a,{twoHanded:true})
assert.deepEqual([stance(a).gripMask,stance(a).twoHanded],[1,true],'the versatile sword takes two hands when the off hand is free')
assert.equal(move(a,shield,'kit0.offHand'),'kit0.offHand','a shield goes back on')
assert.equal(stance(a).twoHanded,false,'and the grip drops to one hand while it is there')
const axe=pick(a,'axe')
stays(a,axe,'kit0.offHand','an axe is no off-hand item')
assert.equal(move(a,axe,'kit1.mainHand'),'kit1.mainHand','a two-handed axe in kit 1')
const knife=pick(a,'knife')
stays(a,knife,'kit1.offHand','nothing beside a two-handed axe')
stays(a,knife,'head','a knife is no helmet')
const packed=()=>mine(a).filter(i=>i.slot.startsWith('pack:')).length
const bow=pick(a,'bow'), quiver=pick(a,'quiver')
assert.equal(packed(),3,'knife, bow and quiver in the backpack')
stays(a,quiver,'kit0.offHand','a quiver is not held')
assert.equal(move(a,quiver,'ammo'),'ammo','a quiver goes in the ammo slot')
const boots=pick(a,'boots')
stays(a,boots,'head','boots are no helmet')
assert.equal(move(a,boots,'feet'),'feet')
// Full backpack: four things in it, and the next pick-up leaves the item on the ground.
const into=itemId=>{const to=logic.freePack(mine(a),rules.backpackSize); assert.equal(move(a,itemId,to),to)}
into(shield); into(boots)
assert.equal(packed(),4)
const spare=find('sword',ground())
goTo(a,spare.x,spare.z)
api.pickUp(a,{itemId:spare.id})
assert.equal(db.item.id.find(spare.id).owner,'','a full backpack takes nothing more')
// Two knives or two swords pair; a knife beside the sword is a dual pair too.
assert.equal(move(a,shield,'kit0.offHand'),'kit0.offHand')
assert.equal(move(a,boots,'feet'),'feet')
const knifeWas=db.item.id.find(knife).slot
assert.equal(move(a,knife,'kit0.offHand'),'kit0.offHand','a knife beside the dual sword swaps in for the shield')
assert.equal(db.item.id.find(shield).slot,knifeWas,'the shield took the knife\'s place')
intact('grips')

// Kits: armed kit swaps retain equipped hands.
api.setDrawn(a,{drawn:false})
api.setKit(a,{kit:1})
assert.deepEqual([stance(a).activeKit,stance(a).drawn,stance(a).handsFree,stance(a).twoHanded],[1,true,false,true])
api.setDrawn(a,{drawn:true})
assert.equal(stance(a).handsFree,false)
api.setKit(a,{kit:0})
assert.deepEqual([stance(a).activeKit,stance(a).drawn,stance(a).handsFree],[0,true,false])
api.setKit(a,{kit:2})
assert.equal(stance(a).activeKit,0,'there are two kits')
// Bow in kit 1 swaps out the axe; a bow takes two hands.
const bowWas=db.item.id.find(bow).slot
assert.equal(move(a,bow,'kit1.mainHand'),'kit1.mainHand')
assert.equal(db.item.id.find(axe).slot,bowWas,'the axe went where the bow was')
intact('kits')

// Drop the sword where A stands; B picks the same sword up. No copy anywhere.
const where={...db.motion.identity.find(a.sender)}
api.dropItem(a,{itemId:sword.id})
const dropped=db.item.id.find(sword.id)
assert.deepEqual([dropped.owner,dropped.slot,dropped.scope,dropped.x,dropped.z],['','','alpha',where.x,where.z])
assert.equal(stance(a).handsFree,false,'drawn with the knife still in the off hand')
api.pickUp(b,{itemId:sword.id})
assert.equal(db.item.id.find(sword.id).owner,'','B is too far away at first')
goTo(b,Math.round(where.x)-1,Math.round(where.z))
api.pickUp(b,{itemId:sword.id})
assert.equal(db.item.id.find(sword.id).owner,hex(b))
assert.equal(mine(a).some(i=>i.id===sword.id),false)
assert.equal(all().filter(i=>i.def==='sword').length,2,'still exactly two swords in the room: B\'s and the far one')
api.moveItem(b,{itemId:sword.id,to:'kit0.mainHand'})
api.setDrawn(b,{drawn:true})
assert.equal(stance(b).handsFree,false)
intact('handover')

// Mid-mantle (motion grip 1 to 4) or climbing the hands stay on the wall: nothing that
// would take them goes through, and a spent mantle
// (grip 5) or the ground lets the hands go again.
const grip=(p,g)=>db.motion.identity.update({...db.motion.identity.find(p.sender),grip:g})
const handsOf=p=>[stance(p).activeKit,stance(p).drawn,stance(p).handsFree]
const swordAt=()=>db.item.id.find(sword.id).slot
api.setDrawn(b,{drawn:false})
assert.deepEqual(handsOf(b),[0,true,false],'legacy holster cannot free occupied hands')
api.setKit(b,{kit:1})
assert.deepEqual(handsOf(b),[1,true,true],'empty selected kit leaves hands free')
grip(b,1)
api.setDrawn(b,{drawn:true})
assert.deepEqual(handsOf(b),[1,true,true],'old draw inert')
api.setKit(b,{kit:0})
assert.deepEqual(handsOf(b),[1,true,true],'no switching to armed kit mid-mantle')
grip(b,5)
api.setKit(b,{kit:0})
assert.deepEqual(handsOf(b),[0,true,false],'spent mantle allows armed kit')
api.setKit(b,{kit:1})
grip(b,3)
api.setKit(b,{kit:0})
assert.deepEqual(handsOf(b),[1,true,true],'no switching to a loaded drawn kit mid-mantle')
api.moveItem(b,{itemId:sword.id,to:'kit1.mainHand'})
assert.equal(swordAt(),'kit0.mainHand','no arming the drawn kit mid-mantle')
assert.equal(stance(b).handsFree,true)
// Climbing a tagged face (grip 6 to 9) holds on the same way.
grip(b,7)
api.setKit(b,{kit:0})
assert.deepEqual(handsOf(b),[1,true,true],'no switching to a loaded drawn kit while climbing')
// Hanging from a ledge (grip 10 to 13) too.
grip(b,11)
api.setKit(b,{kit:0})
assert.deepEqual(handsOf(b),[1,true,true],'no switching to a loaded drawn kit while hanging')
api.moveItem(b,{itemId:sword.id,to:'kit1.mainHand'})
assert.equal(swordAt(),'kit0.mainHand','no arming the drawn kit while hanging')
grip(b,0)
api.setKit(b,{kit:0})
assert.deepEqual(handsOf(b),[0,true,false],'standing again, the switch goes through')
intact('mantle')

// Away and back: worn items leave the room view with the player and return with them.
const worn=mine(a).filter(i=>!i.slot.startsWith('pack:')).map(i=>i.id)
api.leave(a)
for (const itemId of worn) {
  assert.equal(seen(b).has(itemId),false,'away items are hidden')
  assert.equal(db.item.id.find(itemId).scope,'away:'+hex(a))
}
assert.equal(api.stanceInMyRoom(b).some(s=>s.identity===ids.A),false)
intact('away')
db.stance.identity.update({...stance(a),drawn:false,handsFree:true}) // historical saved holster
const a2=client(id('A'))
api.joinRoom(a2,{roomId:'alpha',intent:'resume'})
for (const itemId of worn) assert.ok(seen(b).has(itemId),'worn items are back')
assert.equal(stance(a2).roomId,'alpha')
assert.deepEqual([stance(a2).activeKit,stance(a2).drawn],[0,true],'the stance came back too')
intact('return')

// Races: random requests by both players. Nothing is copied or lost, and layouts stay legal.
let seed=7
const rand=n=>{seed=(seed*1103515245+12345)%2147483648; return seed%n}
const players=[a2,b]
const slots=['pack:0','pack:1','pack:2','pack:3','pack:9','head','feet','ammo','kit0.mainHand','kit0.offHand','kit1.mainHand','kit1.offHand','nowhere']
const count=all().length
for (let i=0; i<2000; i++) {
  const p=players[rand(2)], list=all(), it=list[rand(list.length)]
  switch (rand(5)) {
    case 0: api.pickUp(p,{itemId:it.id}); break
    case 1: api.dropItem(p,{itemId:it.id}); break
    case 2: api.moveItem(p,{itemId:it.id,to:slots[rand(slots.length)]}); break
    case 3: api.setKit(p,{kit:rand(3)}); api.setDrawn(p,{drawn:!!rand(2)}); api.setGrip(p,{twoHanded:!!rand(2)}); break
    case 4: tick(p); try { api.moveIntent(p,{dx:rand(3)-1,dy:0}) } catch {} break // refused steps throw
  }
  assert.equal(all().length,count)
  intact('race '+i)
  for (const q of players) {
    const s=stance(q), held=logic.hands(rules.items,mine(q),s)
    assert.deepEqual([s.handsFree,s.twoHanded],[held.handsFree,held.twoHanded],'the stance row matches the items')
  }
}

// A new world: the ground's items belong to the old one, carried items stay.
const carried=all().filter(i=>i.owner!=='').map(i=>i.id).sort()
act(a2,100)
assert.deepEqual(all().filter(i=>i.owner!=='').map(i=>i.id).sort(),carried,'carried items stay')
const fresh=ground()
assert.equal(fresh.length,8,'the new world has its own ground items')
assert.ok(fresh.every(i=>i.id>Math.max(...[...spawned].map(Number))),'new rows, not the old ones moved')
for (const i of fresh) spawned.add(i.id)
intact('next world')

// Pierce and Cleave are kept for the game's combat rules: checked, and read off
// the drawn main-hand weapon only.
{
  const axe=[{id:1n,def:'axe',slot:logic.kitSlot(0,'mainHand')}]
  const drawn=logic.hands(rules.items,axe,{activeKit:0,drawn:true,gripMask:0})
  assert.deepEqual([drawn.pierce,drawn.cleave],[3,2],'drawn axe stats')
  const holstered=logic.hands(rules.items,axe,{activeKit:0,drawn:false,gripMask:0})
  assert.deepEqual([holstered.pierce,holstered.cleave,holstered.handsFree],[0,0,false],'forced disarm disables stats but does not free occupied hands')
  const knife=logic.hands(rules.items,[{id:2n,def:'knife',slot:logic.kitSlot(0,'mainHand')}],{activeKit:0,drawn:true,gripMask:0})
  assert.deepEqual([knife.pierce,knife.cleave],[0,0],'knife stats default to 0')
  for (const bad of [{pierce:-1},{pierce:1.5},{cleave:17}])
    assert.throws(()=>logic.checkDefs({x:{hand:'two',...bad}},rules.equipmentSlots,4),/whole number/)
}

// A weapon's swing timing: wind-up, cut and recovery, checked against their
// ranges; only a main-hand weapon swings, and weapons swinging under one name
// share one timing, since clients look the timing up by that name.
{
  const ok={windupMicros:200_000n,activeMicros:90_000n,recoveryMicros:300_000n}
  logic.checkDefs({x:{hand:'one',equipment:'sword',swing:ok}},rules.equipmentSlots,4)
  for (const [bad,why] of [[{...ok,windupMicros:-1n},/windupMicros/],[{...ok,windupMicros:2_000_001n},/windupMicros/],
    [{...ok,activeMicros:0n},/activeMicros/],[{...ok,activeMicros:1_500_000n},/activeMicros/],
    [{...ok,recoveryMicros:10_000_001n},/recoveryMicros/],[{...ok,windupMicros:200},/windupMicros/],[null,/must be/]])
    assert.throws(()=>logic.checkDefs({x:{hand:'one',swing:bad}},rules.equipmentSlots,4),why)
  assert.throws(()=>logic.checkDefs({x:{hand:'off',swing:ok}},rules.equipmentSlots,4),/main hand/)
  assert.throws(()=>logic.checkDefs({x:{swing:ok}},rules.equipmentSlots,4),/main hand/)
  assert.throws(()=>logic.checkDefs({a:{hand:'one',equipment:'sword',swing:ok},b:{hand:'one',equipment:'sword'}},rules.equipmentSlots,4),/same swing timing/)
  assert.throws(()=>logic.checkDefs({a:{hand:'one',equipment:'sword',swing:ok},
    b:{hand:'versatile',equipment:'axe',twoHandedEquipment:'sword',swing:{...ok,activeMicros:100_000n}}},rules.equipmentSlots,4),/same swing timing/)
  logic.checkDefs({a:{hand:'one',equipment:'sword',swing:ok},b:{hand:'one',equipment:'sword',swing:{...ok}}},rules.equipmentSlots,4)
  const blade=[{id:1n,def:'blade',slot:logic.kitSlot(0,'mainHand')}]
  const bladeDefs={...rules.items,blade:{hand:'one',equipment:'sword',swing:ok}}
  assert.deepEqual(logic.hands(bladeDefs,blade,{activeKit:0,drawn:true,gripMask:0}).swing,ok,'drawn weapon swing timing')
  assert.equal(logic.hands(bladeDefs,blade,{activeKit:0,drawn:false,gripMask:0}).swing,undefined,'holstered: no swing timing')
}

console.log('PASS items: ground items, reach, private backpack, equip, active and inactive kit use, sword+shield, ' +
  'versatile grip, two-handed limits, quiver and boots slots, two kits, drop and pick up by another player, ' +
  'away and back, 2000 racing requests with no copies, new world, pierce and cleave data, swing timing data')
