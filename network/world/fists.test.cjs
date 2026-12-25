// What a character swings, hand by hand (index.ts attackHand), on the module's
// real reducers and views with in-memory tables: a press of the attack with
// nothing in hand throws a punch, if the game has fists (rules.ts fists), and a
// weapon in each hand has them take turns, each with its own wind-up, cut,
// recovery, reach and numbers.
//   1. What rules may say of fists and of a weapon's reach.
//   2. Punches, by a player and by a camp's NPC, at either: the same tick by
//      tick, left and right in turn, and what everybody in the room sees of it.
//   3. Who has no fist to throw: whoever holds anything, hangs or climbs; and a
//      hand that takes hold of something, or of a weapon, drops its punch.
//   4. A pair of weapons, by either: hand after hand, a buffered press too.
//   5. An NPC's AI: it hits whoever its next hand reaches, and with nothing in
//      hand it still fights.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/fists.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'fists-'))
// block-rules.ts without the slime, weapons only from kits, a sword and a knife
// for either hand with timing and reach of their own, and fists.
const FISTS=[150,100,250], KNIFE=[100,50,150], SWORD=[200,150,350]
const timing=([windup,active,recovery])=>`swing:{windupMicros:${windup}_000n, activeMicros:${active}_000n, recoveryMicros:${recovery}_000n}`
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};","    if (!ground) return {x, z:origin.z, health:7};")
edit("cleave?:number}>","cleave?:number, reach?:number, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>")
edit("  mace: {hand:'one', equipment:'sword', impact:1},\n","  knife: {hand:'one', dual:true, equipment:'knife', reach:1.2, "+timing(KNIFE)+"},\n")
edit("sword: {hand:'one', equipment:'sword'}","sword: {hand:'one', dual:true, equipment:'sword', pierce:1, reach:2.5, "+timing(SWORD)+"}")
edit("{item:'bow', x:1, z:3}]","{item:'bow', x:1, z:3}, {item:'knife', x:2, z:2}, {item:'knife', x:2, z:3}]")
fs.writeFileSync(path.join(out,'rules.ts'),fixture+`\nexport const kitsOnly = true;\nexport const fists = {equipment:'fists', reach:1.5, ${timing(FISTS)}};\n`)
// The tower fixture's world with two camps in it, too far off to matter here.
const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
for (const set of Object.values(pack.tilesets)) set.legend['#'].id=604   // walls with a face to climb
const wave=[{creature:'fighter',equipment:'sword',count:1,health:20}]
pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave,first:1,every:3600,cap:1},
  {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave,first:1,every:3600,cap:1}]
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),
  catalog:path.join(world,'fixtures/tower-tiles.json')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()

const {api,client,timer,db,survey,walk,rolls}=require('./test-module.cjs')(out)
const {perform,characterOf}=api.inside
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B'))
let clock=0n
const later=micros=>{ clock+=micros; for (const p of [a,b]) p.timestamp.microsSinceUnixEpoch=clock }
const me=p=>db.player.identity.find(p.sender)
// The room's attack and shot clocks, one 50 ms tick; the camps' only for the wave.
function tick(camps=false) {
  later(walk.TICK_MICROS)
  const run=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
  if (camps) run('campClock',api.campTurn)
  run('attackClock',api.attackTurn); run('shotClock',api.shotTurn)
}
api.joinRoom(a,{roomId:'alpha',intent:'host'}); api.joinRoom(b,{roomId:'alpha',intent:'join'})
for (let i=0; i<24; i++) tick(true)
const [ember,tide]=['ember','tide'].map(camp=>[...db.campUnit.iter()].find(u=>u.camp===camp)?.key)
assert.ok(ember&&tide,'each camp sent its fighter')

// Four characters by one handle each: who they are, how they are told what to
// do, and where their body, clocks and health are read.
// Put down somewhere else, a player finds the chunks around them loaded.
const load=p=>{
  const seed=survey.seedFor('alpha',0)
  for (const c of survey.windowFor(db.explorer.identity.find(p.sender))) if (!db.chunk.key.find(c.key))
    db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',seed,c.cx,c.cz))})
}
const stance=p=>db.stance.identity.find(p.sender)
const player=p=>{
  const key='player:'+p.sender.toHexString()
  let steps=db.motion.identity.find(p.sender).sequence
  return {key, body:()=>db.motion.identity.find(p.sender), health:()=>me(p).health,
    clocks:()=>db.explorer.identity.find(p.sender),
    cell:()=>me(p),
    walk:(mx,mz,bits)=>bits===undefined ? api.walkIntent(p,{sequence:++steps,mx,mz}) : api.stepIntent(p,{sequence:++steps,mx,mz,act:bits}),
    swing:(ax,az)=>api.windUp(p,{sequence:me(p).actionSeq+1,ax,az,strafe:0}),
    shoot:(ax,ay,az)=>api.shootIntent(p,{sequence:me(p).actionSeq+1,ax,ay,az}),
    set({health=me(p).health,...at}) {
      const cell={x:walk.cellOf(at.x),z:walk.cellOf(at.z)}
      db.player.identity.update({...me(p),...cell,health})
      db.explorer.identity.update({...db.explorer.identity.find(p.sender),...cell,readyAt:0n,downUntil:0n})
      db.motion.identity.update({...db.motion.identity.find(p.sender),y:0,vy:0,crouch:false,grip:0,...at})
      db.swing.identity.delete(p.sender); load(p)
    },
    hold(main,off,drawn=true) {
      const owner=p.sender.toHexString(), back={...this.body()}
      for (const i of [...db.item.iter()]) if (i.owner===owner) api.dropItem(p,{itemId:i.id})
      for (const [def,hand] of [[main,'mainHand'],[off,'offHand']]) if (def) {
        const it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it,'a '+def+' on the ground')
        this.set({x:it.x,z:it.z}); api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:'kit0.'+hand})
        assert.equal(db.item.id.find(it.id).slot,'kit0.'+hand)
      }
      api.setKit(p,{kit:drawn?0:1}); api.setDrawn(p,{drawn:true})
      this.set({x:back.x,z:back.z,y:back.y})
    }}
}
const npc=row=>{
  const key='npc:'+row
  // Its AI's way in: perform() on the server, with no connection behind it.
  const act=intent=>perform(timerNow(), characterOf(timerNow(),key), intent)
  return {key, body:()=>db.npcBody.key.find(row), health:()=>db.npc.key.find(row).health,
    clocks:()=>db.npcBody.key.find(row), cell:()=>db.npc.key.find(row),
    walk:(mx,mz,bits)=>act({act:'walk',mx,mz,bits}), swing:(ax,az)=>act({act:'swing',ax,az,press:true}),
    shoot:(ax,ay,az)=>act({act:'shoot',ax,ay,az}),
    set({health=db.npc.key.find(row).health,...at}) {
      db.npc.key.update({...db.npc.key.find(row),x:walk.cellOf(at.x),z:walk.cellOf(at.z),health})
      db.npcBody.key.update({...db.npcBody.key.find(row),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,side:'',...at})
    },
    // As the world gives a camp's fighter its gear (index.ts issue).
    hold(main,off) {
      for (const i of [...db.item.iter()]) if (i.owner===key) db.item.id.delete(i.id)
      for (const [def,hand] of [[main,'mainHand'],[off,'offHand']]) if (def)
        db.item.insert({id:0n,roomId:'alpha',def,owner:key,slot:'kit0.'+hand,scope:key,x:0,z:0})
      db.npcBody.key.update({...db.npcBody.key.find(row),equipment:main?'item:'+main:''})
    }}
}
const timerNow=()=>timer(clock)
const A=player(a), B=player(b), E=npc(ember), T=npc(tide)
const bodyOf=c=>{ const {x,z,y,vy,crouch,grip}=c.body(); return {x,z,y,vy,crouch,grip} }

const {hands,checkDefs,checkFists}=require(out+'/check/items.js')

// ---- 1. Rules ----
const sword={hand:'one',dual:true,equipment:'sword'}, fists={equipment:'fists',swing:{windupMicros:100_000n,activeMicros:50_000n,recoveryMicros:100_000n}}
for (const reach of [0,0.4,9,NaN,'2']) {
  assert.throws(()=>checkDefs({sword:{...sword,reach}},[],8),/reach/); assert.throws(()=>checkFists({...fists,reach},{}),/reach/)
}
assert.throws(()=>checkDefs({sword:{...sword,reach:1},mace:{...sword,reach:2}},[],8),/swing timing and reach/)
for (const bad of [{equipment:''},{equipment:'sword'},{swing:undefined},{pierce:-1}]) assert.throws(()=>checkFists({...fists,...bad},{sword}),/fists/)
assert.equal(checkFists(fists,{sword}).equipment,'fists')
{ const it=(def,hand)=>({id:0n,def,slot:'kit0.'+hand}), defs={sword,knife:{...sword,equipment:'knife'},shield:{hand:'off',block:true}}
  const held=(drawn,...items)=>hands(defs,items,{activeKit:0,drawn,gripMask:0}).strikes.map(s=>[s.equipment,s.off])
  assert.deepEqual(held(true,it('sword','mainHand'),it('knife','offHand')),[['sword',false],['knife',true]])
  assert.deepEqual(held(true,it('sword','mainHand'),it('shield','offHand')),[['sword',false]])
  assert.deepEqual([held(true,it('knife','offHand')),held(false,it('sword','mainHand')),held(true)],[[['knife',true]],[],[]]) }

// ---- Trials ----
const all={A,B,E,T}, away={A:{x:-6,z:-6},B:{x:6,z:-6},E:{x:-6,z:6},T:{x:6,z:6}}
for (const [c,faction] of [[A,'ember'],[B,'tide']]) { db.allegiance.key.delete(c.key); db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
function rest() {
  for (let i=0; i<120; i++) tick()
  for (const [name,c] of Object.entries(all)) { c.set({...away[name],health:20}); db.attack.key.delete(c.key); db.hitState.key.delete(c.key) }
  for (const s of [...db.strike.iter()]) db.strike.id.delete(s.id)
  rolls.length=0
}
const attackOf=c=>db.attack.key.find(c.key), ms=t=>Number(t)/1000
// Presses at these ticks at somebody so far north, and each cut: when it lands,
// whose hand and what with, how long the room saw it wound up, and what it took.
function fight(by,target,gap,presses,ticks=70) {
  rest(); by.set({x:0,z:0}); target.set({x:0,z:gap})
  const start=clock, cuts=[], seen=[], cutBy=()=>by===A?db.swing.identity.find(a.sender).side:by.body().side
  let health=20, wound, latest=0n
  for (let i=0; i<ticks; i++) {
    if (presses.includes(i)) by.swing(0,1_000_000)
    // Both players' own views, not the tables: they see one and the same.
    const [mine,other]=[a,b].map(p=>api.attacksInMyRoom(p).find(r=>r.key===by.key))
    assert.deepEqual(mine,other,'both clients see the same attack')
    seen.push(mine&&{phase:mine.phase,weapon:mine.weapon,side:mine.side,arc:mine.arc,windup:mine.windup,delay:mine.delay})
    for (const c of db.crescent.iter()) if (c.id>latest) {
      latest=c.id; cuts.push({at:ms(clock-start),weapon:c.weapon,side:cutBy(),windup:ms(wound.windup)})
      assert.deepEqual([wound.weapon,wound.side],[c.weapon,cutBy()],'it cuts as it was wound up')
      if (by===A) assert.deepEqual([a,b].map(p=>api.swingsInMyRoom(p).find(r=>r.identity===a.sender)).map(r=>[r.weapon,r.side]),[[c.weapon,cutBy()],[c.weapon,cutBy()]],'and both see that')
    }
    if (mine?.phase==='release') wound=mine
    if (target.health()<health) { cuts.at(-1).hurt=(cuts.at(-1).hurt??0)+health-target.health(); health=target.health() }
    tick()
  }
  return {cuts,seen}
}
const PAIRS=[['player at player',()=>[A,B]],['player at NPC',()=>[A,T]],['NPC at player',()=>[E,B]],['NPC at NPC',()=>[E,T]]]
function alike(what,gap,presses,ticks) {
  const runs=PAIRS.map(([who,of])=>[who,fight(...of(),gap,presses,ticks)])
  for (const [who,run] of runs.slice(1)) assert.deepEqual(run,runs[0][1],what+': '+who+' as '+runs[0][0])
  return runs[0][1].cuts
}
const cut=(at,weapon,side,windup,hurt)=>({at,weapon,side,windup,...hurt&&{hurt}})

// ---- 2. Punches ----
const timings=p=>Object.fromEntries(api.meleeTimingsView(p).map(r=>[r.weapon,[r.windup,r.active,r.recovery].map(ms)]))
for (const p of [a,b]) assert.deepEqual([timings(p).fists,timings(p).knife,timings(p).sword],[FISTS,KNIFE,SWORD],'every client is told how long a punch is')
for (const c of [A,E,B,T]) c.hold()
// One press, one punch; one more in its recovery waits it out; and one a good while after.
const jabs=[cut(150,'fists','rl',150,1),cut(650,'fists','lr',150,1),cut(2150,'fists','rl',150,1)]
assert.deepEqual(alike('punches',1,[0,4,40]),jabs)
assert.deepEqual(alike('punches at two cells',2,[0,4,40]),jabs.map(({hurt,...c})=>c),'an arm is only so long')
// An empty active kit leaves hands free for punching; the weapon in the inactive kit stays where it is.
A.hold('sword',undefined,false); assert.ok(stance(a).handsFree)
assert.deepEqual(fight(A,B,1,[0,4,40]).cuts,jabs); assert.deepEqual([stance(a).activeKit,stance(a).handsFree],[1,true])

// ---- 3. No fist to throw ----
const press=(c,why)=>{ db.attack.key.delete(c.key); c.set({x:0,z:0}); c.swing(0,1_000_000); return attackOf(c)?.weapon }
for (const [main,off,weapon] of [[undefined,'shield',undefined],['sword','shield','sword'],[undefined,'knife','knife']])
  for (const c of [A,E]) { rest(); c.hold(main,off); assert.equal(press(c),weapon,c.key+' with '+[main,off]) }
for (const c of [A,E]) { rest(); c.hold('bow'); assert.notEqual(press(c),'fists',c.key+' with a bow') }
A.hold(); E.hold()
for (const c of [A,E]) {
  const {HANG}=walk
  rest(); c.set({x:0,z:0,grip:HANG}); c.swing(0,1_000_000)
  assert.equal(attackOf(c),undefined,'both hands on a ledge')
  // Winding up, and then the hands are on something.
  c.set({x:0,z:0,grip:0}); c.swing(0,1_000_000); assert.equal(attackOf(c).phase,'release')
  c.set({x:0,z:0,grip:HANG}); for (let i=0; i<6; i++) tick()
  assert.notEqual(attackOf(c)?.phase,'strike','the punch is dropped')
}
rest(); A.hold('sword',undefined,false); A.set({x:0,z:0}); B.set({x:0,z:1}); A.swing(0,1_000_000)
assert.equal(attackOf(A).weapon,'fists'); api.setKit(a,{kit:0})
for (let i=0; i<8; i++) tick()
assert.deepEqual([attackOf(A)?.phase==='strike',B.health()],[false,20],'a sword drawn meanwhile drops it')
A.swing(0,1_000_000); assert.equal(attackOf(A).weapon,'sword')

// ---- 4. A weapon in each hand ----
A.hold('sword','knife'); E.hold('sword','knife')
// The sword: 200 to wind up, then 150 and 350. The knife: 100, then 50 and 150.
const both=[cut(200,'sword','rl',200,1),cut(800,'knife','lr',100,1),cut(1200,'sword','rl',200,1),cut(2100,'knife','lr',100,1)]
assert.deepEqual(alike('sword and knife',1,[0,2,17,40]),both,'they take turns, a buffered press with the next hand')
assert.deepEqual(alike('sword and knife at two cells',2,[0,2,17,40]),both.map(({hurt,...c})=>c.weapon==='sword'?{...c,hurt}:c),'and only the sword is that long')
A.hold('knife','sword'); E.hold('knife','sword')
assert.deepEqual(alike('knife and sword',1,[0,2]).map(c=>[c.weapon,c.side,c.at]),[['knife','rl',100],['sword','lr',500]],'the main hand first')
// Two alike, told apart by their side.
A.hold('knife','knife'); E.hold('knife','knife')
assert.deepEqual(alike('two knives',1,[0,2,7]).map(c=>[c.weapon,c.side]),[['knife','rl'],['knife','lr'],['knife','rl']])

// ---- 5. What an NPC makes of it ----
{ const {attackOn,targetOf}=api.inside, ctx=timerNow(), {world}=api.inside.sceneOf(ctx,'alpha')
  E.hold('sword','knife'); rest(); E.set({x:0,z:0}); T.set({x:0,z:2})
  const at=()=>attackOn(timerNow(),characterOf(timerNow(),E.key),targetOf(world,characterOf(timerNow(),T.key)),{x:0,z:1},world)
  assert.equal(at()?.act,'swing','the sword gets there'); E.swing(0,1_000_000); for (let i=0; i<16; i++) tick()
  T.set({x:0,z:2,health:20})
  assert.equal(at(),undefined,'its knife doesn\'t, so it doesn\'t'); T.set({x:0,z:1}); assert.equal(at()?.act,'swing') }
// The camps' own clock, not the test, tells them what to do.
{ E.hold(); T.hold(); rest(); E.set({x:0,z:0}); T.set({x:0,z:1,health:500})
  const weapons=new Set(), sides=new Set()
  for (let i=0; i<100; i++) { tick(true); const at=attackOf(E); if (at) { weapons.add(at.weapon); sides.add(at.side) } }
  assert.deepEqual([[...weapons],sides.size],[['fists'],2],'an unarmed fighter puts up its fists')
  assert.ok(T.health()<500) }
console.log('PASS fists: punches, left and right in turn, alike for a player and an NPC and as both clients see them; none from hands that are full or on a ledge; a sword and a knife take turns, each with its own wind-up, recovery and reach; an unarmed fighter fights')
