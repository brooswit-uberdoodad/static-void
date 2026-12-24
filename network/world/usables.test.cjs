// Usable items (usables.ts, effects.ts, uses.ts), using the module's real
// reducers, clocks and views with in-memory tables and fixtures/block-rules.ts,
// with one of each kind (fixtures/usables.json):
//   1. a potion, a scroll's bolt, a thrown knife and a trap from the quick slots, a
//      player's and an NPC's by the same path, seen by a second client;
//   2. the free off hand is how a character holds things now: a drawn two-hander or
//      shield refuses, the same put away doesn't, and a refusal costs nothing;
//   3. a use is of the one item it began with: moved, swapped (for another of the
//      same kind too), dropped or gone meanwhile, it is broken, costs nothing, and
//      what is in the slot by then is neither used nor shown;
//   4. charges come back by the server's clock, whatever is done with the item:
//      dropped, picked up, moved, another of its kind, leaving, coming back, and the
//      module published anew over what it saved;
//   5. artifacts act by themselves with both hands full, once, and not at once anew;
//   6. nobody punches or kicks in the middle of a use, or while putting something away
//      or bringing it out: a player and an NPC alike, and either goes ahead after it;
//   7. what helps reaches another player who isn't a foe, and an ally, but no foe and no
//      NPC that is neither, whoever uses it; a charge is spent either way;
//   8. an NPC's AI uses what it was sent out with, and doesn't leave it behind;
//   9. what a game may not have is refused, and a game without any is as before.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/usables.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname, out=fs.mkdtempSync(path.join(os.tmpdir(),'usables-'))
const list=JSON.parse(fs.readFileSync(path.join(world,'fixtures/usables.json'),'utf8')).items
const helps={charges:4,every:10,cast:0.4,recover:0.3}
list.push({id:'kind_dart',kind:'scroll',...helps,ai:'friend',form:{kind:'bolt',who:'friends',speed:20,range:12},does:[{do:'mend',n:2},{do:'has',is:'steadfast',seconds:4}]},
  {id:'gathering',kind:'scroll',...helps,form:{kind:'nova',who:'friends',radius:3},does:[{do:'mend',n:1}]},
  {id:'kind_flask',kind:'throwable',...helps,form:{kind:'lob',who:'friends',speed:12,range:12,gravity:12},does:[{do:'burst',radius:2,then:[{do:'mend',n:1}]}]},
  {id:'kind_rune',kind:'device',...helps,form:{kind:'trap',who:'friends',arm:0.5,seconds:60,reach:1},does:[{do:'mend',n:1}]})
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("['head', 'chest', 'hands', 'feet', 'ammo']","['head', 'chest', 'hands', 'feet', 'amulet', 'ringLeft', 'ringRight', 'ammo']")
edit("  bow: {hand:'two', equipment:'bow'},","  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'bow', magic:true},\n  glaive: {hand:'two', equipment:'bow', drawMicros:200_000n, stowMicros:600_000n},")
edit("pierce?:number, cleave?:number}>","pierce?:number, cleave?:number, magic?:boolean, drawMicros?:bigint, stowMicros?:bigint}>")
// Two of each on the ground, for two players.
const lying=[...list,{id:'pike'},{id:'staff'},{id:'glaive'}].flatMap((e,i)=>[0,1].map(n=>({item:e.id,x:1,z:5+n})))
edit("{item:'bow', x:1, z:3}]","{item:'bow', x:1, z:3}, "+JSON.stringify(lying).slice(1))
edit('export const kitsOnly = true;','export const kitsOnly = true;\nexport const sprint = {speed:6, recoveryMicros:350_000n};')
fixture+=`\nexport const fists = {equipment:'fists', swing:{windupMicros:150_000n, activeMicros:100_000n, recoveryMicros:250_000n}};\nexport const bash = {kick:{reach:2.5}};\n`
fs.writeFileSync(path.join(out,'rules.ts'),fixture)
// Two camps far off, foes of each other, with a fighter each: one has a potion and a dart to use.
const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
const wave=(creature,gear)=>[{creature,equipment:'sword',gear:[gear],count:1,health:20,skills:{sprint:1}}]
pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
const armed={'kit0.mainHand':'sword','quick:0':'healing_draught','quick:1':'ember_dart'}
pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave:wave('runner',armed),first:1,every:3600,cap:1},
  {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave:wave('plodder',{'kit0.mainHand':'pike'}),first:1,every:3600,cap:1}]
pack.usables=list
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),catalog:path.join(world,'fixtures/tower-tiles.json')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','bodies','rules','usables','effects'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
const {missing,checkUsables,withUsables,chargesLeft,spent}=require(out+'/check/usables.js')
const {TICK_MICROS,cellOf,SPRINT}=require(out+'/check/walk.js')
const load=require('./test-module.cjs')
let {api,client,timer,db,rules,survey,rolls}=load(out)
const notes=[], S=1_000_000n

// ---- The server ----
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const hex=name=>id(name).toHexString()
let tabs={A:client(id('A')),B:client(id('B'))}
let clock=1_000_000n
const stamp=()=>{ for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch=clock }
stamp()
function tick(camps=false) {
  clock+=TICK_MICROS; stamp()
  const go=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
  if (camps) go('campClock',api.campTurn)
  go('attackClock',api.attackTurn); go('shotClock',api.shotTurn); go('gearClock',api.gearTurn)
  if (clock%100_000n<TICK_MICROS) for (const c of [...db.effectClock.iter()]) api.effectTurn(timer(clock),{clock:c})
}
const wait=(micros,camps)=>{ for (let t=0n; t<micros; t+=TICK_MICROS) tick(camps) }
// A long while, without playing every tick of it.
const later=micros=>{ clock+=micros; stamp(); tick() }
api.joinRoom(tabs.A,{roomId:'alpha',intent:'host'}); api.joinRoom(tabs.B,{roomId:'alpha',intent:'join'})
for (let i=0; i<24; i++) tick(true)
const loadLand=who=>{ const seed=survey.seedFor('alpha',0)
  for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
    db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',seed,c.cx,c.cz))}) }
const EAST={ax:1000,ay:0,az:0}, WEST={ax:-1000,ay:0,az:0}
const rest=c=>{ for (const t of ['attack','hitState','hitForce','sprint','casting']) db[t].key.delete(c.key) }
const itemAt=(owner,slot)=>[...db.item.iter()].find(i=>i.owner===owner&&i.slot===slot)
const player=name=>{
  const who=id(name), key='player:'+hex(name), me=()=>db.player.identity.find(who)
  const c={key,who,owner:hex(name),get p(){return tabs[name]},me,body:()=>db.motion.identity.find(who),health:()=>me().health,
    use:(slot,aim=EAST,item=itemAt(hex(name),'quick:'+slot)?.id??0n)=>{ api.useIntent(tabs[name],{sequence:me().actionSeq+1,slot,item,...aim}); const r=api.myUse(tabs[name])[0]; assert.equal(r.sequence,me().actionSeq); assert.equal(r.now,clock); return r.answer },
    set(at,health=20) {
      const cell={x:cellOf(at.x),z:cellOf(at.z)}
      db.player.identity.update({...me(),...cell,health})
      db.explorer.identity.update({...db.explorer.identity.find(who),...cell,readyAt:0n,downUntil:0n})
      db.motion.identity.update({...c.body(),y:0,vy:0,crouch:false,grip:0,...at}); rest(c); loadLand(who)
    },
    take(def,slot) {
      const back={x:c.body().x,z:c.body().z}, health=c.health(), it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it,def)
      c.set({x:it.x,z:it.z}); api.pickUp(tabs[name],{itemId:it.id}); assert.equal(db.item.id.find(it.id).owner,c.owner,def+' picked up')
      if (slot) c.move(it.id,slot)
      c.set(back,health); return it.id
    },
    move(item,slot) { api.moveItem(tabs[name],{itemId:item,to:slot}); assert.equal(db.item.id.find(item).slot,slot) },
    readyAt:()=>db.explorer.identity.find(who).readyAt,
    charges(item) { const e=list.find(e=>e.id===db.item.id.find(item).def), r=api.myCharges(tabs[name]).find(r=>r.id===item)
      return r?chargesLeft({max:r.max,every:r.every},r.full,clock):e.charges??1 }}
  return c
}
const npc=camp=>{
  const row=[...db.campUnit.iter()].find(u=>u.camp===camp).key, key='npc:'+row
  const c={key,row,owner:key,body:()=>db.npcBody.key.find(row),health:()=>db.npc.key.find(row).health,
    use:(slot,aim=EAST)=>api.inside.perform(timer(clock),api.inside.characterOf(timer(clock),key),{act:'use',slot,...aim}),
    set(at,health=20) {
      db.npc.key.update({...db.npc.key.find(row),x:cellOf(at.x),z:cellOf(at.z),health})
      db.npcBody.key.update({...c.body(),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,...at}); rest(c)
    },
    readyAt:()=>c.body().readyAt,
    // As if it were handed that: an NPC's items are rows like anybody's.
    move(item,slot) { const it=db.item.id.find(item); api.inside.putItem(timer(clock),{...it,owner:key,slot,scope:'alpha'}) },
    charges(item) { const e=list.find(e=>e.id===db.item.id.find(item).def), full=db.usableCharge.id.find('item:'+item)?.full??0n
      return chargesLeft({max:e.charges,every:BigInt(e.every*1e6)},full,clock) }}
  return c
}
const A=player('A'), B=player('B'), E=npc('ember'), T=npc('tide')
const spare=def=>db.item.insert({...[...db.item.iter()][0],id:0n,def,owner:'',slot:'',scope:'alpha'}).id
// What the other client sees of somebody.
// What the second client sees of a use: never which item, or from which slot. That is the server's (and their own view's).
const seen=c=>{ const u=api.usesInMyRoom(tabs.B).find(u=>u.who===c.key&&u.phase!=='trigger'); if (!u) return u
  assert.deepEqual([u.item,u.slot],[0n,''],'what others carry is their own business'); const row=db.used.id.find(c.key)
  if (c.who===id('A')) { const own=api.usesInMyRoom(tabs.A).find(u=>u.who===c.key&&u.phase!=='trigger'); assert.deepEqual([own.item,own.slot,own.seq],[row.item,row.slot,u.seq]) }
  return {...u,item:row.item} }
const conditions=c=>api.conditionsInMyRoom(tabs.B).filter(r=>r.who===c.key).map(r=>r.is).sort()
const start={x:-4,z:2}, shots=()=>[...db.projectile.iter()].filter(s=>!s.stopped)
const clear=()=>{ for (const s of [...db.projectile.iter()]) { db.projectile.id.delete(s.id); db.flight.id.delete(s.id); db.spark.id.delete(s.id) } }
db.entity.roomId.update({...db.entity.roomId.find('alpha'),health:0})
B.set({x:-9,z:9}); T.set({x:9,z:-9}); E.set({x:-9,z:-9}); A.set(start)

// 1. One of each kind.
const potion=A.take('healing_draught','quick:0'), dart=A.take('ember_dart','quick:1'), knife=A.take('throwing_knife','quick:2'), rune=A.take('ember_rune','quick:3')
{
  assert.equal(A.use(0),'','it goes ahead even at full health: that is for whoever drinks it to know'); wait(S); later(60n*S)
  A.set(start,10); assert.equal(A.charges(potion),4)
  const at=clock; assert.equal(A.use(0),''); const cast=seen(A)
  assert.deepEqual([cast.item,cast.def,cast.motion,cast.phase,cast.castMicros,cast.recoverMicros],[potion,'healing_draught','drink','cast',800_000n,300_000n])
  assert.deepEqual([A.health(),A.charges(potion)],[10,4],'nothing yet'); assert.equal(A.use(1),'busy')
  assert.equal(api.attacksInMyRoom(tabs.B).filter(a=>a.key===A.key).length,0,'nobody is shown a swing')
  wait(800_000n-TICK_MICROS); assert.equal(A.health(),10); tick()
  assert.deepEqual([A.health(),A.charges(potion),seen(A).phase,seen(A).seq],[12,3,'use',cast.seq]); assert.equal(A.readyAt(),at+1_100_000n)
  assert.equal(api.myCharges(tabs.B).length,0,'nobody else is told how many are left')
  A.set(start); T.set({x:start.x+4,z:start.z}); wait(100_000n)
  assert.equal(A.use(1),''); wait(400_000n); assert.deepEqual([shots().length,shots()[0]?.kind],[1,'arcane'])
  assert.deepEqual([A.charges(dart),T.health()],[3,20]); wait(400_000n)
  assert.deepEqual([T.health(),conditions(T),shots().length],[19,['burning'],0],'hit, and it burns'); wait(5n*S); assert.ok(T.health()<19); assert.deepEqual(conditions(T),[])
  A.set(start); T.set({x:start.x+4,z:start.z}); assert.equal(A.use(2),''); wait(S); assert.equal(T.health(),19,'the knife')
  assert.equal(A.charges(knife),2); T.set({x:9,z:-9})
  A.set(start); assert.equal(A.use(3),''); wait(600_000n); const [trap]=api.trapsInMyRoom(tabs.A); assert.deepEqual([trap.def,trap.who,A.charges(rune)],['ember_rune',A.key,0])
  T.set(start); wait(S); assert.equal(T.health(),20,'not before it is ready'); wait(600_000n); assert.equal(T.health(),19); assert.equal(api.trapsInMyRoom(tabs.A).length,0)
  assert.equal(A.health(),20,'its own does nothing to who laid it')
  // The same by an NPC, by the same path.
  const [own,its]=['quick:0','quick:1'].map(s=>itemAt(E.key,s).id)
  E.set({x:-8,z:2},10); T.set({x:9,z:-9}); assert.equal(E.use(0),''); assert.deepEqual([seen(E).item,seen(E).phase],[own,'cast']); wait(800_000n); assert.deepEqual([E.health(),E.charges(own)],[12,3])
  E.set({x:-8,z:2}); T.set({x:-4,z:2}); A.set({x:-4,z:9}); assert.equal(E.use(1),''); wait(S); assert.deepEqual([T.health(),E.charges(its)],[19,3])
  wait(5n*S); clear(); notes.push('a potion, a bolt, a knife and a trap, by a player and an NPC')
}

// 2. A free off hand, and what else refuses.
{
  later(100n*S); T.set({x:9,z:-9}); A.set(start,10)
  const pike=A.take('pike','kit0.mainHand'), shield=A.take('shield','kit1.offHand')
  const no=(c,slot,why,item)=>{ const before=[c.charges(item),c.readyAt(),seen(c)?.seq,[...db.usableCharge.iter()].length]
    assert.equal(c.use(slot),why); assert.deepEqual([c.charges(item),c.readyAt(),seen(c)?.seq,[...db.usableCharge.iter()].length],before,'refused, nothing is spent or shown'); assert.equal(db.casting.key.find(c.key),undefined) }
  assert.equal(api.inside.offhandFreeOf(tabs.A,api.inside.characterOf(tabs.A,A.key)),true,'on the back it takes no hand')
  assert.equal(A.use(0),''); wait(800_000n); assert.equal(A.health(),12); wait(300_000n)
  api.setDrawn(tabs.A,{drawn:true}); no(A,0,'hands',potion); assert.equal(api.inside.offhandFreeOf(tabs.A,api.inside.characterOf(tabs.A,A.key)),false)
  api.setKit(tabs.A,{kit:1}); no(A,0,'hands',potion); api.dropItem(tabs.A,{itemId:shield}); wait(S); assert.equal(A.use(0),'','drawn, with an empty off hand'); wait(S)
  // Drawn while it is being used: broken, and nothing is spent.
  api.setDrawn(tabs.A,{drawn:false}); wait(S); A.set(start,10); const left=A.charges(potion)
  api.setKit(tabs.A,{kit:0}); api.setDrawn(tabs.A,{drawn:false}); wait(S); assert.equal(A.use(0),''); wait(200_000n); api.setDrawn(tabs.A,{drawn:true})
  assert.deepEqual([seen(A).phase,A.charges(potion),A.health()],['broken',left,10]); wait(2n*S); assert.deepEqual([A.health(),A.charges(potion)],[10,left])
  api.setDrawn(tabs.A,{drawn:false}); wait(S)
  // One that takes a while to put away leaves no hand for anything until it is; brought out, it breaks what goes on.
  api.dropItem(tabs.A,{itemId:pike}); wait(S); const glaive=A.take('glaive','kit0.mainHand'); wait(S)
  api.setDrawn(tabs.A,{drawn:true}); wait(S); api.setDrawn(tabs.A,{drawn:false}); wait(300_000n); no(A,0,'busy',potion)
  wait(400_000n); const had=A.charges(potion); assert.equal(A.use(0),''); wait(200_000n); api.setDrawn(tabs.A,{drawn:true}); assert.deepEqual([seen(A).phase,A.charges(potion),A.health()],['broken',had,10])
  wait(S); api.setDrawn(tabs.A,{drawn:false}); wait(S); api.dropItem(tabs.A,{itemId:glaive}); wait(S)
  // An NPC holds its two-hander drawn, always.
  const its=spare('healing_draught'); T.move(its,'quick:0'); T.set({x:9,z:-9},10); no(T,0,'hands',its)
  // Nothing there, asleep on its feet, silenced, without a charge.
  assert.equal(A.use(7),'slot'); no(E,3,'slot',itemAt(E.key,'quick:0').id)
  A.set(start,10); db.condition.insert({id:A.key+' silenced',key:A.key,is:'silenced',by:'',until:clock+S,left:0,nextAt:0n,resting:false}); no(A,0,'silenced',potion); db.condition.id.delete(A.key+' silenced')
  later(100n*S); for (let i=0; i<4; i++) { A.set(start,10); assert.equal(A.use(0),''); wait(1_200_000n) } no(A,0,'empty',potion)
  // A hit that staggers breaks it.
  A.set(start); assert.equal(A.use(1),''); const darts=A.charges(dart); rolls.push(.3)
  api.inside.hitCharacter(timer(clock),api.inside.characterOf(timer(clock),A.key),1,api.inside.sceneOf(timer(clock),'alpha').land,{who:T.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2}})
  assert.equal(seen(A).phase,'broken'); wait(4n*S); assert.deepEqual([shots().length,A.charges(dart)],[0,darts])
  clear(); notes.push('a free off hand as things are held, and what refuses costs nothing')
}

// 3. The very item it began with.
{
  later(100n*S); const other=A.take('healing_draught'); assert.notEqual(other,potion)
  const began=()=>{ later(60n*S); A.set(start,10); A.move(potion,'quick:0'); wait(TICK_MICROS); assert.equal(A.use(0),''); wait(200_000n); assert.deepEqual([seen(A).phase,seen(A).item],['cast',potion]) }
  const broken=why=>{ const {seq}=seen(A), rows=[...db.usableCharge.iter()].filter(r=>r.full>clock).length
    assert.deepEqual([seen(A).phase,seen(A).item],['broken',potion],why); assert.ok(A.readyAt()>clock,'it still has to recover'); wait(2n*S)
    assert.deepEqual([A.health(),seen(A).phase,seen(A).item,seen(A).seq,rows],[10,'broken',potion,seq,0],why+': nothing drunk, spent or shown in its place') }
  // Swapped after the press and before the server had it: what was asked for isn't there.
  later(60n*S); A.set(start,10); A.move(other,'quick:0'); { const n=seen(A)?.seq, rows=db.usableCharge.count()
    assert.equal(A.use(0,EAST,potion),'changed'); wait(2n*S); assert.deepEqual([A.health(),seen(A)?.seq,db.usableCharge.count(),A.charges(other),A.charges(potion)],[10,n,rows,4,4],'neither is used') }
  began(); A.move(other,'quick:0'); assert.notEqual(db.item.id.find(potion).slot,'quick:0'); broken('swapped for another of the same kind')
  assert.deepEqual([A.charges(other),A.charges(potion)],[4,4])
  assert.equal(A.use(0),''); wait(S); assert.deepEqual([A.health(),A.charges(other)],[12,3],'that one is used when asked for')
  began(); A.move(dart,'quick:0'); broken('swapped for something else'); A.move(dart,'quick:1')
  began(); api.dropItem(tabs.A,{itemId:potion}); assert.equal(db.item.id.find(potion).owner,''); broken('dropped')
  A.set({x:db.item.id.find(potion).x,z:db.item.id.find(potion).z}); api.pickUp(tabs.A,{itemId:potion}); assert.equal(db.item.id.find(potion).owner,A.owner)
  if (db.item.id.find(other).slot==='quick:0') A.move(potion,'quick:0')
  began(); const free=[...Array(8).keys()].map(i=>'pack:'+i).find(s=>!itemAt(A.owner,s)); A.move(potion,free); broken('put in the pack')
  // There and back within the cast is broken all the same.
  began(); A.move(potion,free); A.move(potion,'quick:0'); broken('taken out and put back')
  // Turning what is in another slot about leaves it be.
  began(); A.move(knife,free); A.move(knife,'quick:2'); wait(S); assert.equal(A.health(),12)
  // An NPC's, for another of the same kind too.
  const mine=itemAt(E.key,'quick:0').id, twin=spare('healing_draught')
  E.set({x:-8,z:2},10); const had=E.charges(mine); assert.equal(E.use(0),''); wait(200_000n)
  E.move(mine,'pack:0'); E.move(twin,'quick:0'); assert.deepEqual([seen(E).phase,seen(E).item],['broken',mine]); wait(2n*S)
  assert.deepEqual([E.health(),E.charges(mine),E.charges(twin),seen(E).item],[10,had,had,mine]); assert.equal(E.use(0),''); wait(S); assert.deepEqual([E.health(),seen(E).item],[12,twin])
  // Whatever takes the row away without a word: it is looked at once more as the cast ends.
  began(); db.item.id.update({...db.item.id.find(potion),slot:free}); wait(S); assert.deepEqual([A.health(),seen(A).phase],[10,'broken']); db.item.id.update({...db.item.id.find(potion),slot:'quick:0'})
  notes.push('a use is of the one item it began with')
}

// 4. Charges come back by the clock and by nothing else.
{
  later(100n*S); A.set(start,10); const spendAll=()=>{ for (let i=0; i<4; i++) { assert.equal(A.use(0),''); wait(1_200_000n) } }
  spendAll(); const [{full}]=api.myCharges(tabs.A).filter(r=>r.id===potion); assert.equal(A.charges(potion),0)
  const same=()=>{ assert.equal(api.myCharges(tabs.A).find(r=>r.id===potion).full,full); assert.equal(A.charges(potion),0); assert.equal(A.use(0),'empty') }
  same(); api.dropItem(tabs.A,{itemId:potion}); A.set({x:db.item.id.find(potion).x,z:db.item.id.find(potion).z},10); api.pickUp(tabs.A,{itemId:potion}); if (db.item.id.find(potion).slot!=='quick:0') A.move(potion,'quick:0'); wait(TICK_MICROS); same()
  // Another of its kind doesn't get round that, and in somebody else's hands neither is this one full.
  const other=[...db.item.iter()].find(i=>i.def==='healing_draught'&&i.owner===A.owner&&i.id!==potion); if (other) { A.move(other.id,'quick:0'); assert.equal(A.use(0),'empty'); A.move(potion,'quick:0') }
  // Away and back.
  api.leave(tabs.A); api.joinRoom(tabs.A,{roomId:'alpha',intent:'join'}); assert.equal(api.myUse(tabs.A).length,1); assert.equal(itemAt(A.owner,'quick:0').id,potion); A.set(start,10); same()
  // Published anew: only the tables stay.
  ;({api,client,timer,db,rules,survey,rolls}=load(out,db)); const old=tabs; tabs={A:client(id('A')),B:client(id('B'))}; stamp()
  for (const n of ['A','B']) api.leave(old[n]),api.joinRoom(tabs[n],{roomId:'alpha',intent:'join'})
  A.set(start,10); B.set({x:-9,z:9}); same()
  // One at a time, on the server's clock.
  clock=full-30n*S; stamp(); assert.equal(A.charges(potion),1); A.set(start,10); assert.equal(A.use(0),''); wait(S); assert.equal(A.charges(potion),0); assert.equal(api.myCharges(tabs.A).find(r=>r.id===potion).full,full+10n*S)
  later(60n*S); assert.equal(A.charges(potion),4); assert.ok(!api.myCharges(tabs.A).some(r=>r.id===potion&&r.full>clock))
  notes.push('charges are saved, and only time brings them back')
}

// 5. Artifacts.
{
  const hit=(n,cause='swing')=>api.inside.hitCharacter(timer(clock),api.inside.characterOf(timer(clock),A.key),n,api.inside.sceneOf(timer(clock),'alpha').land,{who:T.key,impact:0,cause,weapon:'pike',from:{x:0,z:2}})
  const pike=A.take('pike','kit0.mainHand'); api.setKit(tabs.A,{kit:0}); api.setDrawn(tabs.A,{drawn:true})
  const feather=A.take('phoenix_feather','amulet'), second=A.take('phoenix_feather'), ring=A.take('thorn_ring','ringLeft')
  // Worn just now, it does nothing yet.
  A.set(start,20); T.set({x:start.x+1,z:start.z}); hit(1); assert.equal(T.health(),20); later(11n*S)
  A.set(start,20); T.set({x:start.x+1,z:start.z}); hit(1); assert.deepEqual([A.health(),T.health()],[19,19],'both hands full, it strikes back'); assert.equal(db.used.id.find(api.usesInMyRoom(tabs.B).find(u=>u.phase==='trigger').who+'!').item,ring)
  wait(TICK_MICROS); hit(1); assert.equal(T.health(),19,'it rests')
  A.set(start,1); hit(5); assert.equal(A.health(),2,'up again'); assert.equal(db.hitState.key.find(A.key).state,'knockdown'); assert.equal(db.explorer.identity.find(A.who).downUntil>clock,true)
  assert.equal(db.used.id.find(api.usesInMyRoom(tabs.B).find(u=>u.phase==='trigger').who+'!').item,feather)
  // Not a second time: not worn anew, not another one, not after coming back.
  A.move(second,'amulet'); later(20n*S); A.set(start,1); hit(5); assert.equal(A.health(),0,'another of its kind has rested as little')
  assert.ok(api.myCharges(tabs.A).some(r=>r.id===second)||[...db.usableCharge.iter()].some(r=>r.id===A.key+' shares:falling')||[...db.usableCharge.iter()].some(r=>r.id.startsWith(A.owner)))
  notes.push('artifacts act with both hands full, once')
}

// 6. Fists and feet wait for a use, and for hands that are busy with what they hold.
{
  later(100n*S); api.setDrawn(tabs.A,{drawn:false}); wait(S); B.set({x:-9,z:9}); E.set({x:-9,z:-9}); const at={x:start.x+1.5,z:start.z}, mid=()=>api.inside.sceneOf(timer(clock),'alpha')
  const kicked=()=>db.hitState.key.find(T.key)?.cause==='kick', cuts=c=>db.attack.key.find(c.key)
  const does={
    A:{kick:()=>api.bashIntent(tabs.A,{sequence:A.me().actionSeq+1,ax:1000,az:0}),punch:()=>api.windUp(tabs.A,{sequence:A.me().actionSeq+1,ax:1000,az:0,strafe:0})},
    E:Object.fromEntries([['kick',{act:'bash'}],['punch',{act:'swing',press:true}]].map(([k,i])=>[k,()=>api.inside.perform(timer(clock),api.inside.characterOf(timer(clock),E.key),{...i,ax:1000,az:0},mid())]))}
  const sword=itemAt(E.key,'kit0.mainHand'), {equipment}=E.body(); db.item.id.delete(sword.id); db.npcBody.key.update({...E.body(),equipment:''}); wait(S)
  if (itemAt(A.owner,'quick:0')?.def!=='healing_draught') A.move([...db.item.iter()].find(i=>i.owner===A.owner&&i.def==='healing_draught').id,'quick:0')
  for (const [name,c] of [['A',A],['E',E]]) {
    const idle=name==='A'?E:A, {kick,punch}=does[name]
    const set=()=>{ later(60n*S); wait(S); idle.set({x:-9,z:-9}); T.set(at); c.set(start,10) }
    set(); assert.equal(c.use(0),''); wait(200_000n); const row=JSON.stringify(cuts(c),(_,v)=>String(v))
    kick(); punch(); assert.equal(kicked(),false,name+': no kick in the middle of it'); assert.equal(JSON.stringify(cuts(c),(_,v)=>String(v)),row,'nor a punch, now or put by for later')
    wait(S); assert.deepEqual([seen(c).phase,c.health(),T.health()],['use',12,20],'and it is not broken by asking')
    kick(); assert.equal(kicked(),true,name+': a kick after it'); set(); punch(); assert.deepEqual([cuts(c).weapon,cuts(c).side],['fists','rl']); wait(S); assert.equal(T.health(),19)
    set(); punch(); assert.equal(cuts(c).side,'lr'); wait(600_000n); assert.equal(c.use(0),''); wait(1_200_000n); T.set(at); punch(); assert.equal(cuts(c).side,'rl','a use between two punches takes neither turn')
  }
  // What takes a while to put away: neither a hand nor a foot until it is.
  later(60n*S); E.set({x:-9,z:-9}); const glaive=A.take('glaive','kit0.mainHand'); wait(S); api.setDrawn(tabs.A,{drawn:true}); wait(S); T.set(at); A.set(start)
  api.setDrawn(tabs.A,{drawn:false}); wait(300_000n)
  does.A.kick(); does.A.punch(); assert.equal(kicked(),false,'still putting it away'); assert.notEqual(cuts(A)?.phase,'release')
  wait(400_000n); does.A.punch(); assert.equal(cuts(A).weapon,'fists'); T.set(at); A.set(start); does.A.kick(); assert.equal(kicked(),true,'away, it is no hindrance')
  api.dropItem(tabs.A,{itemId:glaive}); db.item.insert(sword); db.npcBody.key.update({...E.body(),equipment}); notes.push('no punch or kick in the middle of a use or a change of gear')
}

// 7. Whom it helps. Two players without a faction are no foes of each other; one of the tide, at
// war with the ember, is a foe of a player of the ember's.
{
  later(100n*S); clear(); for (const s of ['quick:0','quick:1','quick:2','quick:3']) { const it=itemAt(A.owner,s); if (it) api.dropItem(tabs.A,{itemId:it.id}) }
  api.setDrawn(tabs.A,{drawn:false}); wait(S); T.set({x:9,z:-9}); E.set({x:-9,z:-9}); B.set({x:-9,z:9})
  const has=['kind_dart','gathering','kind_flask','kind_rune'].map((def,i)=>A.take(def,'quick:'+i)), side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  /** A uses each at somebody hurt four cells east, or two for the nova, and what health that leaves them with; every use costs a charge. */
  const by=(c,...sides)=>{ side(A,sides[0]??''); if (c===B) side(B,sides[1]??''); return has.map((item,slot)=>{
    later(60n*S); A.set(start,10); c.set({x:start.x+(slot===1?2:4),z:start.z},10); db.condition.id.delete(c.key+' steadfast'); wait(TICK_MICROS)
    assert.equal(A.use(slot),''); wait(500_000n); assert.equal(A.charges(item),3,'spent as it goes off, whoever is there')
    if (slot===3) { A.set({x:-8,z:8},20); wait(S); c.set(start,10) }
    wait(1_500_000n); if (!slot) assert.deepEqual(conditions(c),c.health()>10?['steadfast']:[],'and the rest of it with it')
    if (slot===1) assert.equal(A.health(),11,'the user of a nova too'); if (slot===3) for (const t of [...db.trap.iter()]) db.trap.id.delete(t.id)
    clear(); return c.health() }) }
  assert.deepEqual(by(B),[12,11,11,11],'another player, without a faction')
  assert.deepEqual(by(B,'ember'),[12,11,11,11],'one of a faction helps one of none'); assert.deepEqual(by(B,'ember','ember'),[12,11,11,11],'an ally')
  assert.deepEqual(by(B,'ember','tide'),[10,10,10,10],'a foe has nothing of it, player or not'); assert.deepEqual(by(T,'ember'),[10,10,10,10],'nor a fighter of theirs')
  assert.deepEqual(by(T),[10,10,10,10],'nor an NPC that is nobody\'s friend'); assert.deepEqual(by(E,'ember'),[12,11,11,11],'but one of your own does')
  T.set({x:9,z:-9}); E.set({x:-9,z:-9})
  // Past a foe in the way, to the one behind them.
  side(A,'ember'); later(60n*S); A.set(start); T.set({x:start.x+2,z:start.z},10); side(B,''); B.set({x:start.x+4,z:start.z},10); assert.equal(A.use(0),''); wait(2n*S); assert.deepEqual([T.health(),B.health()],[10,12]); T.set({x:9,z:-9})
  // Nobody at all there: it costs a charge like a knife that misses.
  later(60n*S); A.set(start); B.set({x:-9,z:9}); assert.equal(A.use(0),''); wait(2n*S); assert.deepEqual([A.charges(has[0]),shots().length],[3,0])
  // An NPC's is no other: a player it has no quarrel with, and not one at war with it. Its AI goes to nobody but its own.
  const its=spare('kind_dart'); E.move(its,'quick:2')
  for (const [faction,health] of [['',12],['tide',10]]) { later(60n*S); A.set({x:-9,z:9}); side(B,faction); E.set(start); B.set({x:start.x+4,z:start.z},10); assert.equal(E.use(2),''); wait(2n*S); assert.deepEqual([B.health(),E.charges(its)],[health,3]) }
  side(A,''); side(B,''); later(60n*S); E.set(start); B.set({x:start.x+4,z:start.z},10); const wish=()=>{ for (let i=0; i<40; i++) tick(true); return E.charges(its) }; assert.equal(wish(),4,'it sets out to help its own only')
  side(B,'ember'); E.set(start); B.set({x:start.x+4,z:start.z},10); assert.equal(wish(),3)
  // What hurts is as before: a bolt for foes goes past a player there is no quarrel with.
  side(A,''); side(B,''); E.set({x:-9,z:-9}); api.dropItem(tabs.A,{itemId:has[0]}); wait(S); const dart=A.take('ember_dart','quick:0'); later(60n*S); A.set(start); B.set({x:start.x+4,z:start.z}); assert.equal(A.use(0),''); wait(2n*S); assert.deepEqual([B.health(),A.charges(dart),conditions(B)],[20,3,[]])
  db.item.id.delete(its); clear(); notes.push('what helps reaches players who are no foes')
}

// 8. An NPC's AI, and what it leaves.
{
  later(100n*S); B.set({x:-9,z:9}); T.set({x:9,z:-9}); E.set({x:-8,z:2},6); const mine=itemAt(E.key,'quick:0').id, had=E.charges(mine)
  for (let i=0; i<40&&E.health()<8; i++) tick(true)
  assert.ok(E.health()>=8,'hurt, it drinks'); assert.ok(E.charges(mine)<had)
  const its=[...db.item.iter()].filter(i=>i.owner===E.key&&list.some(e=>e.id===i.def)&&db.issued.id.find(i.id)).map(i=>i.id); assert.ok(its.length)
  api.inside.hitCharacter(timer(clock),api.inside.characterOf(timer(clock),E.key),99,api.inside.sceneOf(timer(clock),'alpha').land,{who:B.key,impact:0,cause:'swing',weapon:'sword',from:{x:0,z:2}})
  for (const i of its) assert.equal(db.item.id.find(i),undefined,'what it was sent out with to use is not to be had by felling it')
  notes.push('an NPC drinks when hurt, and leaves none of that')
}

// 9. What a game may not have.
{
  const armour=rules.equipmentSlots, one=id=>JSON.parse(JSON.stringify(list.find(e=>e.id===id))), bad=(id,change,why)=>{ const e=one(id); change(e); assert.throws(()=>checkUsables([e],armour),why) }
  assert.equal(checkUsables(list,armour).size,list.length); assert.equal(checkUsables([],armour).size,0)
  bad('healing_draught',e=>{e.charges=0},/charges/); bad('healing_draught',e=>{e.does[0].n=9},/mend\.n/); bad('ember_dart',e=>{delete e.form.speed},/./); bad('ember_dart',e=>{e.form.kind='blink'},/blink/)
  bad('phoenix_feather',e=>{e.slots=['nose']},/./); bad('ember_dart',e=>{e.does.push({do:'raise'})},/raise/); assert.deepEqual(missing(one('ember_dart')),[])
  for (const p of [{do:'harm',n:1},{do:'push',n:1},{do:'has',is:'burning',seconds:2}]) { bad('kind_dart',e=>{e.does.push(p)},/not for friends/); bad('kind_flask',e=>{e.does[0].then.push(p)},/not for friends/) }
  assert.throws(()=>checkUsables([list[0],list[0]],armour),/twice/)
  // What it costs in a shop is the item's own price (trade.ts), as with any other.
  { const id='healing_draught', made=price=>withUsables({[id]:{worth:2}},checkUsables([{...one(id),...price}],armour))[id]
    assert.deepEqual(made({price:36}),{worth:2,price:36,quick:true}); assert.deepEqual(made({}),{worth:2,quick:true}) }
  assert.equal(chargesLeft({max:4,every:10n},0n,5n),4); assert.equal(spent({max:4,every:10n},0n,5n),15n); assert.equal(chargesLeft({max:4,every:10n},15n,5n),3)
  notes.push('numbers and words a game may not have')
}
fs.rmSync(out,{recursive:true,force:true})
console.log('usables: '+notes.join('; '))
