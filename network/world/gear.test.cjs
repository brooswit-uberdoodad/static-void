// Gear on characters who aren't players (items.ts, camps.ts gear and scavenge,
// index.ts issue, spill, take and prizesFor), with the module's real reducers
// and views, in-memory tables and two camps on flat ground. A camp's fighters
// carry real item rows; when one dies all of it lies on the ground, the same
// rows; a player or another NPC takes one of them, whoever asks first; and an
// NPC only goes for what is strictly better for the way it fights, that it can
// walk to, with nobody near to fight.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/gear.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const sdk=process.env.STATIC_VOID_SDK_ROOT||(process.env.NODE_PATH||'').split(path.delimiter)[0]
assert.ok(sdk&&fs.existsSync(path.join(sdk,'spacetimedb')),'set STATIC_VOID_SDK_ROOT or NODE_PATH to the locked dependencies')
// block-rules.ts without the slime or the shields' surprises, with armour, a
// second bow and what each weapon is worth to an AI.
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};","    if (!ground) return {x, z:origin.z, health:7};")
edit("block?:boolean, pierce?:number, cleave?:number}>","block?:boolean, pierce?:number, cleave?:number, worth?:number}>")
edit("mace: {hand:'one',","mace: {worth:2, hand:'one',"); edit("  sword: {hand:'one',","  sword: {worth:2, hand:'one',")
edit("handaxe: {hand:'one',","handaxe: {worth:4, hand:'one',"); edit("battleaxe: {hand:'two',","battleaxe: {worth:6, hand:'two',")
edit("  bow: {hand:'two', equipment:'bow'},",`  bow: {worth:1, hand:'two', equipment:'bow'},
  longbow: {worth:3, hand:'two', equipment:'bow', pierce:1},
  helmet: {slots:['head']}, boots: {slots:['feet']}, crown: {slots:['head'], worth:5},`)
const kit=(def,rest={})=>({'kit0.mainHand':def,feet:'boots',...rest})
const ember={name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0},{x:1,z:0},{x:0,z:1}],
  wave:[{creature:'ember-fighter',equipment:'sword',count:2,health:3,pace:1,rest:0.5,scavenge:10,gear:[kit('sword'),kit('handaxe',{head:'helmet'})]},
        {creature:'ember-archer',equipment:'bow',count:1,health:2,pace:1,rest:0.5,scavenge:10,gear:[kit('bow')]}],first:1,every:10,cap:5}
const tide={...ember,name:'tide',structure:'tide-camp',enemies:undefined,
  wave:ember.wave.map((u,i)=>({...u,creature:u.creature.replace('ember','tide'),...(i?{}:{gear:[kit('sword',{head:'helmet'})]})}))}
const pack={format:1,seeds:[7,11,13],terrain:{amplitude:0,scale:24},spawn:{clear:4},structures:[
  {id:10,name:'ember-camp',root:true,radius:3,landmark:{min:9,max:12},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:3,landmark:{min:9,max:12},flatten:true}],camps:[ember,tide]}
function load(camps,check) {
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'gear-'))
  fs.writeFileSync(path.join(out,'gear-rules.ts'),fixture+'\nexport const sweep = {cooldownMicros:600_000n};\n')
  fs.writeFileSync(path.join(out,'World.json'),JSON.stringify({...pack,camps}))
  require('./stage.cjs').stage(out,{rules:path.join(out,'gear-rules.ts'),world:path.join(out,'World.json')})
  const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','rules'].map(f=>out+'/src/'+f+'.ts'),
    {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
  if (check) {
    const errors=ts.getPreEmitDiagnostics(program)
    assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
  }
  program.emit()
  fs.symlinkSync(sdk,out+'/node_modules','dir')
  return {out,...require('./test-module.cjs')(out)}
}
const {out,api,client,timer,db,survey,items,rules,rolls}=load([ember,tide],true), {inside}=api

// ---- The parts without tables ----
const {checkCamps,reachOf,wayTo}=require(out+'/check/camps.js'), {makeRoom,upgrade,checkDefs}=items
const byName=new Map(pack.structures.map(s=>[s.name,s]))
const refused=(change,why)=>assert.throws(()=>checkCamps([{...ember,wave:[{...ember.wave[0],...change}]},tide],byName),why)
refused({scavenge:17},/scavenge must be/); refused({scavenge:-1},/scavenge must be/)
refused({gear:[]},/gear must be/); refused({gear:[{}]},/gear must be/); refused({gear:[{feet:3}]},/gear must be/)
const defs=rules.items, armour=['head','chest','hands','feet','ammo'], of=(id,def,slot)=>({id,def,slot})
assert.throws(()=>checkDefs({x:{hand:'one',equipment:'x',worth:1.5}},armour,8),/worth/)
const swordAndBoard=[of(1n,'sword','kit0.mainHand'),of(2n,'shield','kit0.offHand')]
assert.deepEqual(makeRoom(defs,swordAndBoard,'handaxe','kit0.mainHand',armour,8).map(i=>i.id),[1n],'a one-handed weapon leaves the shield')
assert.deepEqual(makeRoom(defs,swordAndBoard,'battleaxe','kit0.mainHand',armour,8).map(i=>i.id),[1n,2n],'a two-handed one pushes out both')
assert.equal(makeRoom(defs,swordAndBoard,'handaxe','head',armour,8),undefined); assert.equal(makeRoom(defs,[],'helmet','kit0.mainHand',armour,8),undefined)
const best=(carried,def)=>upgrade(defs,carried,def,0,armour,8)
assert.deepEqual(best(swordAndBoard,'handaxe'),{to:'kit0.mainHand',gain:2})
assert.equal(best(swordAndBoard,'mace'),undefined,'as good is not better'); assert.equal(best([],'shield'),undefined,'nothing says a shield is worth anything')
assert.deepEqual(best([of(3n,'helmet','head')],'crown'),{to:'head',gain:5}); assert.equal(best([of(3n,'crown','head')],'crown'),undefined)
const wall=(x,z)=>!(x===2&&z>-3&&z<3)&&Math.abs(x)<9&&Math.abs(z)<9
let at={x:0,z:0}, steps=0
while (at.x!==4||at.z!==0) { at=wayTo(reachOf(at,wall,20),[{x:4,z:0}]); assert.ok(at&&wall(at.x,at.z)); steps++ }
assert.equal(steps,10,'the shortest way round a wall')
assert.equal(wayTo(reachOf({x:0,z:0},wall,9),[{x:4,z:0}]),undefined,'and none within fewer steps')
assert.equal(wayTo(reachOf({x:0,z:0},(x,z)=>x<2,20),[{x:4,z:0}]),undefined,'none at all: it never settles for nearer')
// A game's gear is checked against its items when the module loads.
const misfit=(gear,why)=>assert.throws(()=>load([{...ember,wave:[{...ember.wave[0],gear:[gear]}]},tide]),why)
misfit(kit('nosuch'),/doesn't fit/); misfit(kit('battleaxe',{'kit0.offHand':'shield'}),/doesn't fit/)
misfit({feet:'boots'},/nothing to fight with/); misfit(kit('sword',{head:'boots'}),/doesn't fit/)

// ---- A room ----
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B'))
let clock=0n
const later=micros=>{ clock+=micros; for (const p of [a,b]) p.timestamp.microsSinceUnixEpoch=clock }
const me=p=>db.player.identity.find(p.sender), hex=p=>p.sender.toHexString()
const units=camp=>[...db.campUnit.iter()].filter(u=>!camp||u.camp===camp)
const living=camp=>units(camp).map(u=>db.npc.key.find(u.key)).filter(n=>n?.health)
const gearOf=n=>Object.fromEntries([...db.item.iter()].filter(i=>i.owner==='npc:'+n.key).map(i=>[i.slot,i]))
const held=n=>gearOf(n)['kit0.mainHand']?.def
const ground=()=>[...db.item.iter()].filter(i=>i.owner==='').sort((p,q)=>Number(p.id-q.id))
const item=id=>db.item.id.find(id)
let ticks=0
function run(seconds,look=()=>{},camps=true) {
  for (let i=0; i<seconds*20; i++) {
    later(50_000n)
    const camp=db.campClock.roomId.find('alpha'); if (camps && camp && ++ticks%2===0) api.campTurn(timer(clock),{clock:camp})
    const attack=db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock),{clock:attack})
    const shot=db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock),{clock:shot})
    // One item, one place, whatever happens: a slot for everyone who has it.
    const places=[...db.item.iter()].filter(i=>i.owner).map(i=>i.owner+' '+i.slot)
    assert.equal(new Set(places).size,places.length,'two items in one slot')
    for (const m of db.issued.iter()) assert.ok(item(m.id),'a mark without its item')
    look()
  }
}
const put=(p,x,z)=>{
  db.player.identity.update({...me(p),x,z}); db.lastTile.identity.delete(p.sender)
  const m=db.motion.identity.find(p.sender); if (m) db.motion.identity.update({...m,x,z})
}
const place=(n,x,z)=>{
  db.npc.key.update({...db.npc.key.find(n.key),x,z}); db.npcBody.key.update({...db.npcBody.key.find(n.key),x,z})
  db.campUnit.key.update({...db.campUnit.key.find(n.key),wx:x,wz:z,thinkAt:0n,loot:0n,lootAt:0n})
}
const lie=(def,x,z)=>db.item.insert({id:0n,roomId:'alpha',def,owner:'',slot:'',scope:'alpha',x,z}).id
const due=(name,at)=>db.camp.key.update({...[...db.camp.iter()].find(c=>c.name===name),nextAt:at})
const never=()=>clock+3_600_000_000n
const peace=()=>{ for (const g of [...db.grudge.iter()]) db.grudge.key.delete(g.key) }
// Empty the field, then send out one wave and keep only those asked for.
function field(...wanted) {
  for (const name of ['ember','tide']) { for (const n of living(name)) db.npc.key.update({...n,health:0}); due(name,never()) }
  peace(); run(0.2); for (const i of ground()) { db.item.id.delete(i.id); db.issued.id.delete(i.id) }
  for (const name of new Set(wanted.map(w=>w.split('-')[0]))) due(name,clock)
  run(0.1); for (const name of ['ember','tide']) due(name,never())
  const kept=wanted.map(w=>{ const n=living().find(n=>n.creature===w&&!wanted.taken?.has(n.key)); (wanted.taken??=new Set()).add(n.key); return n })
  for (const n of living()) if (!wanted.taken.has(n.key)) db.npc.key.update({...n,health:0})
  run(0.1); assert.equal(units().length,wanted.length); return kept
}
const npcTakes=(n,itemId,to)=>inside.perform({...timer(clock)},inside.characterOf({...timer(clock)},'npc:'+n.key),{act:'take',item:itemId,to})
const swing=(p,x,z)=>{ api.windUp(p,{sequence:me(p).actionSeq+1,ax:x*1_000_000,az:z*1_000_000,strafe:0}); api.cancelAttack(p) }

api.joinRoom(a,{roomId:'alpha',intent:'host'}); api.joinRoom(b,{roomId:'alpha',intent:'join'})
// Both armed; then they stand far apart, out of everyone's way.
for (const [p,def] of [[a,'handaxe'],[b,'sword']]) {
  put(p,0,0); const it=lie(def,0,0); api.pickUp(p,{itemId:it}); assert.equal(item(it).owner,hex(p))
  api.moveItem(p,{itemId:it,to:'kit0.mainHand'}); api.setDrawn(p,{drawn:true})
}
put(a,-6,-6); put(b,-6,-4)
run(0.5)   // the camps set themselves up

// ---- 1. Sent out with real items ----
const everyone=field('ember-fighter','ember-fighter','ember-archer','tide-fighter','tide-fighter','tide-archer')
for (const n of everyone) {
  const g=gearOf(n), fighter=n.creature.endsWith('fighter')
  assert.equal(g.feet.def,'boots'); assert.equal(g['kit0.mainHand'].def,!fighter?'bow':n.creature==='ember-fighter'?'handaxe':'sword')
  assert.equal(g.head?.def,fighter?'helmet':undefined)
  for (const i of Object.values(g)) assert.ok(db.issued.id.find(i.id)&&i.scope==='alpha','the whole room sees what it wears and holds')
}
const seen=p=>api.itemsInMyRoom(p).map(i=>JSON.stringify(i,(_,v)=>typeof v==='bigint'?String(v):v)).sort()
assert.deepEqual(seen(a),seen(b),'everyone sees the same items')
assert.equal(seen(a).filter(s=>s.includes('"owner":"npc:')).length,16)
// A set for each member, by the roll: ember's other one is the sword.
rolls.push(0.1,0.1)
assert.deepEqual(field('ember-fighter').map(n=>[held(n),gearOf(n).head]),[['sword',undefined]]); rolls.length=0

// ---- 2. It dies: all of it lies there, once, the same items ----
const [victim]=field('tide-fighter')
place(victim,3,3); put(a,3,2); put(b,2,3)
db.npc.key.update({...db.npc.key.find(victim.key),health:1})
const worn=Object.values(gearOf(victim)).map(i=>i.id).sort()
assert.equal(ground().length,0)
swing(a,0,1); swing(b,1,0)   // both land the last blow in the same moment
let fell=0, was=1
run(1,()=>{ const h=db.npc.key.find(victim.key)?.health ?? 0; if (was&&!h) fell++; was=h },false)
assert.equal(fell,1); assert.equal(db.npc.key.find(victim.key).health,0)
const spoils=ground()
assert.deepEqual(spoils.map(i=>i.id).sort(),worn,'the very items it had, no more and no fewer')
assert.deepEqual(gearOf(victim),{}); assert.equal(db.npcBody.key.find(victim.key).equipment,'','nothing left in its hand')
for (const i of spoils) { assert.ok(Math.hypot(i.x-3,i.z-3)<=0.5&&i.scope==='alpha'&&i.slot===''); assert.ok(db.issued.id.find(i.id).at>0n) }
assert.equal(new Set(spoils.map(i=>i.x+','+i.z)).size,3,'side by side')
swing(a,0,1); run(1,()=>{},false); assert.equal(ground().length,3,'hitting the fallen drops nothing more')
run(0.5); assert.equal(db.npc.key.find(victim.key),undefined); assert.deepEqual(ground(),spoils,'the body goes, the gear stays')
assert.deepEqual(seen(a),seen(b))

// ---- 3. One winner, whoever asks first ----
const count=db.item.count(), [first,second,third]=spoils.map(i=>i.id)
api.pickUp(a,{itemId:first}); api.pickUp(b,{itemId:first})
assert.equal(item(first).owner,hex(a)); api.pickUp(a,{itemId:first}); assert.equal(item(first).owner,hex(a))
assert.equal(db.issued.id.find(first),undefined,'a player\'s now, never cleared away')
const blade=lie('mace',3,3), [racer]=field('tide-fighter')
const prize=lie('handaxe',3,3), other=lie('handaxe',3,3)
place(racer,4,3)
npcTakes(racer,prize,'kit0.mainHand'); api.pickUp(b,{itemId:prize})
assert.equal(item(prize).owner,'npc:'+racer.key,'the NPC asked first')
api.pickUp(b,{itemId:other}); npcTakes(racer,other,'kit0.mainHand')
assert.equal(item(other).owner,hex(b),'the player did')
assert.equal(held(racer),'handaxe')
// The rules of reach and room are the same for both.
const far=lie('battleaxe',6,3); npcTakes(racer,far,'kit0.mainHand'); assert.equal(item(far).owner,'','out of reach')
const wrong=lie('helmet',3,3); npcTakes(racer,wrong,'kit0.mainHand'); assert.equal(item(wrong).owner,'','a helmet is no weapon')
db.npc.key.update({...db.npc.key.find(racer.key),health:0}); npcTakes(racer,wrong); assert.equal(item(wrong).owner,'','the dead take nothing')

// ---- 4. The whole loop: a fighter falls, another takes the better weapon,
// fights with it, and what it had can still be picked up ----
let [loser,finder]=field('ember-fighter','tide-fighter')
place(loser,3,3); place(finder,8,8); put(a,3,2); put(b,-6,-4)
db.npc.key.update({...db.npc.key.find(loser.key),health:1})
swing(a,0,1); run(0.6,()=>{},false); assert.equal(db.npc.key.find(loser.key).health,0)
put(a,-6,-6); peace()
const axe=ground().find(i=>i.def==='handaxe').id, old=gearOf(finder)['kit0.mainHand'].id, all=db.item.count()
let went=false
run(8,()=>{ const u=db.campUnit.key.find(finder.key); if (u.loot===axe) went=true })
assert.ok(went,'it went for the axe'); assert.equal(item(axe).owner,'npc:'+finder.key); assert.equal(item(axe).slot,'kit0.mainHand')
assert.equal(db.item.count(),all,'nothing made, nothing lost')
assert.equal(item(old).owner,'','its sword lies where it took the axe')
const body=db.npcBody.key.find(finder.key); assert.ok(Math.hypot(item(old).x-body.x,item(old).z-body.z)<1.5)
assert.ok(Math.hypot(body.x-8,body.z-8)>3,'it walked there'); assert.equal(gearOf(finder).head.def,'helmet','the rest stays on')
assert.deepEqual(seen(a),seen(b))
// It uses it: its next blow is the axe's.
const cell=Math.round; put(a,cell(body.x)+1,cell(body.z))
db.grudge.insert({key:'alpha/tide/player:'+hex(a),roomId:'alpha',faction:'tide',who:'player:'+hex(a)})
let cut
run(4,()=>{ for (const c of db.crescent.iter()) if (db.shotBy.id.find(c.id)?.who==='npc:'+finder.key) cut=[c.weapon,db.flight.id.find(c.id)?.pierce] })
assert.deepEqual(cut,['handaxe',1],'the axe\'s pierce, not the sword\'s'); assert.ok(me(a).health<20)
peace()
put(b,cell(item(old).x),cell(item(old).z)); api.pickUp(b,{itemId:old}); assert.equal(item(old).owner,hex(b),'and a player picks up the old sword')
put(b,-6,-4); put(a,-6,-6)

// ---- 5. No swapping for the same, or for what isn't its kind ----
const [still,bowman]=field('tide-fighter','tide-archer')
place(still,5,5); place(bowman,7,5)
lie('mace',6,6); lie('sword',4,5); lie('helmet',5,6); lie('shield',5,4)
const before=JSON.stringify([gearOf(still),gearOf(bowman)],(_,v)=>typeof v==='bigint'?String(v):v)
const where=()=>[still,bowman].map(n=>{ const m=db.npcBody.key.find(n.key); return m.x+','+m.z }).join(' ')
const stood=where()
run(6,()=>assert.equal(where(),stood,'equal gear moves nobody'))
assert.equal(JSON.stringify([gearOf(still),gearOf(bowman)],(_,v)=>typeof v==='bigint'?String(v):v),before)
const great=lie('longbow',5,6)      // better than the sword, but not for a swordsman
const heavy=lie('battleaxe',8,5)    // and the axe not for an archer
run(4)
assert.equal(item(great).owner,'npc:'+bowman.key); assert.equal(item(heavy).owner,'npc:'+still.key)
assert.equal(ground().filter(i=>i.def==='bow').length,1)
const after=ground().map(i=>i.id); run(5); assert.deepEqual(ground().map(i=>i.id),after,'and there it ends')

// Two of one camp and one axe: one gets it, the other doesn't follow it about.
const [one,two]=field('tide-fighter','tide-fighter')
place(one,2,8); place(two,8,8); const single=lie('handaxe',4,8)
run(6,()=>assert.ok(units().filter(u=>u.loot===single).length<=1,'one goes'))
assert.equal(item(single).owner,'npc:'+one.key); assert.equal(held(two),'sword')

// ---- 6. Taken or out of reach: it lets go ----
const [late]=field('tide-fighter')
place(late,8,8); const gone=lie('handaxe',0,8)
run(0.4); assert.equal(db.campUnit.key.find(late.key).loot,gone)
put(b,0,7); api.pickUp(b,{itemId:gone}); assert.equal(item(gone).owner,hex(b)); put(b,-6,-4)
run(1); const halted=db.npcBody.key.find(late.key).x
run(2); assert.equal(db.npcBody.key.find(late.key).x,halted,'somebody has it: it stops'); assert.equal(db.campUnit.key.find(late.key).loot,0n)
const [shut]=field('tide-fighter')
place(shut,8,8); const walled=lie('handaxe',4,8), chunks=[...db.chunk.iter()].map(c=>({...c}))
// Stone all round it, two cells out: near, in plain sight from above, no way in.
const stone=put=>{ for (const row of chunks) {
  const c=JSON.parse(row.payload), size=survey.size
  for (let x=2;x<=6;x++) for (let z=6;z<=10;z++) if (put && Math.max(Math.abs(x-4),Math.abs(z-8))===2 && Math.floor(x/size)===c.cx && Math.floor(z/size)===c.cz)
    c.tiles.push({id:20,x,z,turns:0})
  db.chunk.key.update(put ? {...row,payload:JSON.stringify(c)} : row)
} }
stone(true)
run(5,()=>assert.equal(db.npcBody.key.find(shut.key).x,8,'it doesn\'t so much as set out'))
assert.equal(item(walled).owner,'')
// Nor does anyone take it through the stone.
const inner=lie('handaxe',4,10.6); put(b,4,9); db.motion.identity.update({...db.motion.identity.find(b.sender),z:9.2})
api.pickUp(b,{itemId:inner}); assert.equal(item(inner).owner,'','not through a wall')
stone(false)
api.pickUp(b,{itemId:inner}); assert.equal(item(inner).owner,hex(b),'with no wall, from the same spot'); put(b,-6,-4)
run(5); assert.equal(item(walled).owner,'npc:'+shut.key,'with the stone gone it looks again and gets it')

// Better things it can't get to never hide a lesser one it can: four in the
// stone, the best there is, and a plain upgrade on the open side.
const [patient]=field('tide-fighter')
place(patient,8,8); const buried=[3.8,3.9,4.1,4.2].map(x=>lie('battleaxe',x,8)), handy=lie('handaxe',8,5)
stone(true); run(5)
assert.equal(item(handy).owner,'npc:'+patient.key,'it takes what it can get'); assert.ok(buried.every(i=>item(i).owner===''))
const settled=()=>{ const m=db.npcBody.key.find(patient.key); return m.x+','+m.z }
run(1); const rest=settled(); run(3,()=>assert.equal(settled(),rest,'and doesn\'t fret about the rest'))
stone(false); run(6)
assert.ok(buried.some(i=>item(i).owner==='npc:'+patient.key),'once a way opens it finds it'); assert.equal(item(handy).owner,'','and leaves the lesser one')

// ---- 7. A fight comes first ----
const [brave,threat]=field('tide-fighter','ember-fighter')
place(brave,5,5); place(threat,5,9)
const lure=lie('battleaxe',2,5)
run(1.2,()=>{ if (living().length===2) assert.equal(db.campUnit.key.find(brave.key).loot,0n,'not with a foe near') })
assert.equal(item(lure).owner,'')

// ---- 8. Left behind: spoils are cleared away, a player's things never ----
const [keeper]=field('tide-fighter')
const mine=lie('handaxe',5,5); place(keeper,5,5); npcTakes(keeper,mine,'kit0.mainHand'); assert.equal(held(keeper),'handaxe')
db.issued.id.delete(mine)   // as it is once a player has had it
const its=Object.values(gearOf(keeper)).map(i=>i.id).filter(i=>i!==mine)
db.npc.key.update({...db.npc.key.find(keeper.key),health:0}); run(0.2)   // gone without a death blow, as when its chunk unloads
assert.equal(item(mine).owner,''); for (const i of its) assert.equal(item(i),undefined)
field()
const kept=lie('sword',1,1)
for (let i=0;i<18;i++) {
  due('tide',clock); run(0.1); due('tide',never())
  for (const m of living()) {
    peace(); db.player.identity.update({...me(a),health:20}); db.hitState.key.delete('player:'+hex(a))
    db.npc.key.update({...db.npc.key.find(m.key),health:1}); place(m,3,3); put(a,3,2); swing(a,0,1); run(0.7,()=>{},false)
    assert.equal(db.npc.key.find(m.key)?.health ?? 0,0)
  }
  run(0.2)
  assert.ok([...db.issued.iter()].filter(m=>m.at>0n).length<=40,'only so many spoils')
}
assert.equal([...db.issued.iter()].length,40); assert.equal(ground().length,41); assert.ok(item(kept),'what no NPC brought stays')
// With the ground that full, whoever takes the oldest thing on it gets it: what
// they held is laid down after, and clears away another.
const oldest=()=>{
  const {id}=[...db.issued.iter()].filter(m=>m.at>0n).sort((p,q)=>Number(p.at-q.at)||Number(p.id-q.id))[0]
  db.item.id.update({...item(id),def:'handaxe',x:3,z:3}); return id
}
due('tide',clock); run(0.1); due('tide',never())
const swapper=living().find(n=>held(n)==='mace'||held(n)==='sword'), top=oldest()
place(swapper,3,4); npcTakes(swapper,top,'kit0.mainHand')
assert.equal(item(top)?.owner,'npc:'+swapper.key); assert.equal(held(swapper),'handaxe')
assert.equal([...db.issued.iter()].filter(m=>m.at>0n).length,40,'one up, one down')
const next=oldest(); peace(); put(a,3,2); api.pickUp(a,{itemId:next}); assert.equal(item(next)?.owner,hex(a),'a player too')
assert.ok(item(kept))
for (const p of [a,b]) api.leave(p)
const c=client(id('C')); c.timestamp.microsSinceUnixEpoch=clock
api.joinRoom(c,{roomId:'alpha',intent:'host'})
assert.equal(db.issued.count(),0); assert.ok([...db.item.iter()].every(i=>!i.owner.startsWith('npc:')))
console.log('PASS gear: camp fighters carry real items; the fallen drop those once, the same rows; one winner between players and NPCs; an NPC walks to a real upgrade, fights with it and leaves the old one; equal, wrong, taken and walled-in gear left alone; a fight first; spoils capped, players\' things kept')
