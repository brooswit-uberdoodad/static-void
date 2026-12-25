// Rival camps on the world server (camps.ts and index.ts campTurn), with the
// module's real reducers and views, in-memory tables and two camps, ember and
// tide, on flat ground. Two regressions:
//   1. The two camps fight: each sends out fighters and one archer who go
//      after each other, with real swings (crescents) and real arrows, and
//      nobody goes after or hurts the player between them.
//   2. A player who lands the killing blow, by sword or by arrow, turns that
//      camp and only that camp on themselves and on nobody else; members it
//      sends out later join in; and however long a room runs, a camp never
//      keeps more living members than its cap, nor sends anyone while nobody
//      living is there to see.
// Before them, the parts that need no tables: pack checks, waves, pathing.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/camps.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'camps-'))
// block-rules.ts without the slime, and a bow long enough to shoot across a camp.
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};","    if (!ground) return {x, z:origin.z, health:7};")
fs.writeFileSync(path.join(out,'camp-rules.ts'),fixture+'\nexport const sweep = {cooldownMicros:600_000n};\n')
const ember={name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0},{x:1,z:0},{x:0,z:1}],
  wave:[{creature:'ember-fighter',equipment:'sword',count:2,health:3,pace:0.6},
        {creature:'ember-archer',equipment:'bow',count:1,health:2,pace:0.5,rest:0.5}],first:1,every:10,cap:5}
const tide={...ember,name:'tide',structure:'tide-camp',enemies:undefined,
  wave:ember.wave.map(u=>({...u,creature:u.creature.replace('ember','tide')}))}
const pack={format:1,seeds:[7,11,13],terrain:{amplitude:0,scale:24},spawn:{clear:4},structures:[
  {id:10,name:'ember-camp',root:true,radius:3,landmark:{min:9,max:12},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:3,landmark:{min:9,max:12},flatten:true}],camps:[ember,tide]}
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'camp-rules.ts'),world:path.join(out,'World.json')})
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

// ---- The parts without tables ----
const {checkCamps,rivals,nextWave,nearest,stepToward,stepRound,openNear}=require(out+'/check/camps.js')
const byName=new Map(pack.structures.map(s=>[s.name,s]))
checkCamps(pack.camps,byName)
const bad=(change,why)=>assert.throws(()=>checkCamps([{...ember,...change},tide],byName),why)
bad({structure:'nowhere'},/missing structure/); bad({structure:'tide-camp'},/shares its structure/)
bad({enemies:['moon']},/unknown enemy/); bad({cap:33},/cap must be/); bad({wave:[{...ember.wave[0],pace:2}]},/pace must be/); bad({every:0},/every must be/)
bad({muster:[{x:9,z:0}]},/outside its structure/); bad({name:'tide'},/unique/)
assert.ok(rivals(pack.camps,'ember','tide')&&rivals(pack.camps,'tide','ember'),'either side naming the other makes both fight')
assert.ok(!rivals(pack.camps,'ember','ember'))
const kinds=living=>nextWave(ember,living).map(u=>u.creature)
assert.deepEqual(kinds(0),['ember-fighter','ember-archer','ember-fighter'],'a full wave: two fighters, one archer')
assert.deepEqual(kinds(3),['ember-fighter','ember-archer'],'a part wave keeps its archer')
assert.deepEqual([kinds(4).length,kinds(5).length,kinds(9).length],[1,0,0],'nobody over the cap')
assert.equal(nearest({x:0,z:0},[{key:'b',x:3,z:0},{key:'a',x:0,z:3},{key:'c',x:9,z:0}]).key,'a')
const wall=(x,z)=>!(x===2&&z>-3&&z<3)
let at={x:0,z:0}, steps=0
while (Math.abs(at.x-4)+Math.abs(at.z)>1) {
  const to=stepToward(at,{x:4,z:0},wall)
  assert.ok(to&&wall(to.x,to.z)&&Math.abs(to.x-at.x)+Math.abs(to.z-at.z)===1,'one cardinal step over open cells'); at=to
  assert.ok(++steps<=9,'the shortest way round the wall')
}
assert.equal(stepToward({x:0,z:0},{x:9,z:0},(x,z)=>x===0&&z===0),undefined,'shut in: no step')
assert.deepEqual(openNear({x:0,z:0},(x,z)=>z===2),{x:0,z:2})
// Round what is shunned where there is a way, over it where there is none, and as ever with nothing of it ahead.
const trip=(open,shun)=>{ const way=[]; let at={x:0,z:0}; while (Math.abs(at.x-6)+Math.abs(at.z)>1) { at=stepRound(at,{x:6,z:0},open,shun); assert.ok(at&&way.length<20,'it gets there'); way.push(at) } return way }
const pit=(x,z)=>Math.abs(x-3)<2&&Math.abs(z)<2, over=way=>way.filter(p=>pit(p.x,p.z)).length
const about=trip(()=>true,pit); assert.deepEqual([over(about),about.length],[0,9],'round it, and no further than that takes')
const lane=trip((x,z)=>z===0,pit); assert.deepEqual([over(lane),lane.length],[3,5],'a lane with no way round')
assert.deepEqual(trip(()=>true,(x,z)=>z>5),trip(()=>true,()=>false),'nothing just ahead')
assert.equal(over(trip((x,z)=>Math.abs(z)<=1||z===12,pit)),3,'the long way isn\'t worth it')

// ---- A room ----
const {api,client,timer,db,survey,walk}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), b=client(id('B'))
let clock=0n
const later=micros=>{ clock+=micros; for (const p of [a,b]) p.timestamp.microsSinceUnixEpoch=clock }
const me=p=>db.player.identity.find(p.sender), hex=p=>p.sender.toHexString(), keyOf=p=>'player:'+hex(p)
const units=camp=>[...db.campUnit.iter()].filter(u=>!camp||u.camp===camp)
const living=camp=>units(camp).map(u=>db.npc.key.find(u.key)).filter(n=>n?.health)
const campOf=key=>key.startsWith('npc:')?db.campUnit.key.find(key.slice(4))?.camp:undefined
// Run the room's clocks 50 ms at a time: camps every 100 ms, attacks, shots.
// look() sees every tick; with camps false the camps' own clock stands still.
let ticks=0
function run(seconds,look=()=>{},camps=true) {
  for (let i=0; i<seconds*20; i++) {
    later(50_000n)
    const camp=db.campClock.roomId.find('alpha'); if (camps && camp && ++ticks%2===0) api.campTurn(timer(clock),{clock:camp})
    const attack=db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock),{clock:attack})
    const shot=db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock),{clock:shot})
    look()
  }
}

api.joinRoom(a,{roomId:'alpha',intent:'host'})
const sites=survey.campSites(survey.seedFor('alpha',0))
assert.deepEqual(sites.map(s=>s.camp.name),['ember','tide'])
assert.throws(()=>api.campTurn({...a},{clock:db.campClock.roomId.find('alpha')}),/server timer only/)

// ---- 1. The two camps fight each other, and leave the player alone ----
run(0.9)
assert.equal(living().length,0,'nobody before the first wave is due')
const fought={swings:new Set(),arrows:new Set(),hurt:new Set(),moved:new Set(),crescentHits:0}
const healthOf=new Map(), stoodAt=new Map()
let firstWave
run(40,()=>{
  if (!firstWave && living().length) firstWave=living().map(n=>n.creature).sort()
  for (const u of units()) {
    const n=db.npc.key.find(u.key)
    // Everyone's foe is a living member of the other camp, never the player.
    assert.ok(u.foe===''||u.foe.startsWith('npc:'),u.key+' is after '+u.foe)
    if (campOf(u.foe)) assert.notEqual(campOf(u.foe),u.camp,'never its own camp')
    if (healthOf.has(n.key) && n.health<healthOf.get(n.key)) fought.hurt.add(u.camp)
    // It walks as a player does: between cell centres, never faster than its
    // pace allows, unless a hit just knocked it back.
    const body=db.npcBody.key.find(u.key), was=stoodAt.get(n.key)
    assert.deepEqual([n.x,n.z],[walk.cellOf(body.x),walk.cellOf(body.z)],'its cell is where its body is')
    if (was && (was.x!==body.x || was.z!==body.z) && !db.hitState.key.find('npc:'+n.key)) {
      fought.moved.add(u.camp)
      assert.ok(Math.hypot(body.x-was.x,body.z-was.z)<=2*0.6*walk.STEP+1/64,'at its own pace')   // positions are kept in 256ths
    }
    healthOf.set(n.key,n.health); stoodAt.set(n.key,{x:body.x,z:body.z})
    assert.equal(n.stance,'neutral')
  }
  for (const shot of db.shotBy.iter()) (db.projectile.id.find(shot.id).kind==='crescent'?fought.swings:fought.arrows).add(shot.faction)
  for (const s of db.strike.iter()) {
    assert.ok(s.by.startsWith('npc:')&&s.target.startsWith('npc:'),'only NPCs meet: '+s.by+' '+s.target); fought.crescentHits++
    if (campOf(s.by)&&campOf(s.target)) assert.notEqual(campOf(s.by),campOf(s.target),'no friendly fire')
  }
  for (const camp of ['ember','tide']) assert.ok(living(camp).length<=ember.cap,'under the cap')
  assert.equal(me(a).health,20,'the player is left alone')
})
assert.deepEqual(firstWave,['ember-archer','ember-fighter','ember-fighter','tide-archer','tide-fighter','tide-fighter'])
for (const [what,camps] of Object.entries(fought)) if (camps instanceof Set)
  assert.deepEqual([...camps].sort(),['ember','tide'],what+' on both sides')
assert.ok(fought.crescentHits>0,'a swing landed through its crescent')
assert.ok([...db.camp.iter()].every(c=>c.sent>3),'members fell and later waves replaced them')
{ // Nobody goes after somebody they can't see (index.ts sightIn).
  const tide=()=>units().filter(u=>u.camp==='tide'&&!db.hitState.key.find('npc:'+u.key)&&db.attack.key.find('npc:'+u.key)?.phase!=='release').map(u=>u.foe)
  for (let i=0; i<60 && !(living('ember').length>1 && tide().filter(Boolean).length>1); i++) run(0.5)
  const all=living('ember').map(n=>'npc:'+n.key); for (const key of all) db.veil.insert({key,roomId:'alpha',until:clock+10_000_000n})
  run(0.1); const left=new Set([...db.veil.iter()].map(v=>v.key)); assert.ok(left.size); assert.ok(tide().length)
  for (const foe of tide()) assert.ok(!left.has(foe),'after '+foe)
  if (left.size===all.length) assert.deepEqual([...new Set(tide())],[''])
  for (const v of [...db.veil.iter()]) db.veil.key.delete(v.key); run(0.1); assert.ok(tide().some(Boolean),'and again once they can')
}
const sides=api.npcMotionInMyRoom(a)
assert.deepEqual(sides.map(s=>s.key).sort(),units().map(u=>u.key).sort())
for (const s of sides) assert.deepEqual(Object.keys(s).sort(),['faction','foe','fx','fz','key','roomId','x','y','z'],'the view shows no clock or weapon')
{ // How they move besides: only who is off the ground, crouched or holding on, and only in this room.
  const [jumper,sneak,climber,walker]=units().map(u=>db.npcBody.key.find(u.key)), was=[...db.npcBody.iter()]
  for (const b of was) db.npcBody.key.update({...b,vy:0,crouch:false,grip:0})
  assert.deepEqual(api.npcMovesInMyRoom(a),[],'whoever just walks has no row')
  const now=[[jumper,{vy:6.5,crouch:false,grip:0}],[sneak,{vy:0,crouch:true,grip:0}],[climber,{vy:0,crouch:false,grip:7}]]
  for (const [b,how] of now) db.npcBody.key.update({...b,...how})
  const shown=()=>api.npcMovesInMyRoom(a).sort((p,q)=>p.key<q.key?-1:1)
  assert.deepEqual(shown(),now.map(([b,how])=>({key:b.key,...how})).sort((p,q)=>p.key<q.key?-1:1))
  assert.equal(api.npcMotionInMyRoom(a).length,sides.length,'and everybody is still where they are')
  db.npcBody.key.update({...walker,vy:-3,crouch:false,grip:0,roomId:'elsewhere'}); assert.equal(shown().length,3)
  assert.deepEqual(api.npcMovesInMyRoom({...a,sender:'nobody'}),[],'nor for whoever is in no room')
  for (const b of was) db.npcBody.key.update(b)
}
assert.equal(db.grudge.count(),0,'nobody holds anything against a bystander')

// ---- 2. Retaliation: only the camp, only the killer, later members too ----
api.joinRoom(b,{roomId:'alpha',intent:'join'})
const itemAt=(def,x,z)=>[...db.item.iter()].find(i=>i.def===def&&i.x===x&&i.z===z&&!i.owner)
// Peace for the setup: the camps' clock stands still while the players arm.
const put=(p,x,z)=>{
  db.player.identity.update({...me(p),x,z}); db.lastTile.identity.delete(p.sender)
  const m=db.motion.identity.find(p.sender); if (m) db.motion.identity.update({...m,x,z})
}
function wield(p,def,x,z) {
  put(p,x,z); const it=itemAt(def,x,z); assert.ok(it,def)
  api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:'kit0.mainHand'}); api.setDrawn(p,{drawn:true})
}
const due=(name,at)=>db.camp.key.update({...[...db.camp.iter()].find(c=>c.name===name),nextAt:at})
const quiet=name=>{ for (const n of living(name)) db.npc.key.update({...n,health:0}); due(name,clock+3_600_000_000n) }
quiet('ember'); quiet('tide'); run(1)
assert.equal(units().length,0,'the fallen are cleared away')
wield(a,'sword',0,2); wield(b,'bow',1,3)
due('ember',clock); due('tide',clock)
run(0.2); assert.equal(living().length,6,'a fresh wave each')
// Stand a member of each camp by the player, far from where the others are.
const place=(n,x,z)=>{
  db.npc.key.update({...db.npc.key.find(n.key),x,z}); db.npcBody.key.update({...db.npcBody.key.find(n.key),x,z})
  db.campUnit.key.update({...db.campUnit.key.find(n.key),wx:x,wz:z})
}
put(a,0,0); put(b,3,-1)
const [victim]=living('ember').filter(n=>n.creature==='ember-fighter'), [bystander]=living('tide').filter(n=>n.creature==='tide-fighter')
place(victim,0,1); place(bystander,1,0)
const swing=()=>{ api.windUp(a,{sequence:me(a).actionSeq+1,ax:0,az:1_000_000,strafe:0}); api.cancelAttack(a); run(1,()=>{},false) }
swing(); swing()
assert.equal(db.npc.key.find(victim.key).health,1); assert.equal(db.grudge.count(),0,'a wound alone turns nobody')
swing()
assert.equal(db.npc.key.find(victim.key).health,0)
const grudges=()=>[...db.grudge.iter()].map(g=>g.faction+'>'+g.who).sort()
assert.deepEqual(grudges(),['ember>'+keyOf(a)],'only the camp whose member fell, only the player who landed the blow')

// With tide out of the way, every ember member goes after A and nobody after B.
quiet('tide')
put(b,-3,-3); run(0.1)   // a look round, so nobody is still after the fallen
const before=new Set(units('ember').map(u=>u.key)), hunters=new Set(), seenAfter=new Set()
let hits=0, health=me(a).health
const watch=()=>{
  for (const u of units('ember')) { assert.ok(['',keyOf(a)].includes(u.foe),'after '+u.foe); if (u.foe) hunters.add(u.key); if (!before.has(u.key)) seenAfter.add(u.key) }
  const p=me(a); if (p.health<health) hits++
  if (p.health<20) db.player.identity.update({...p,health:20})   // keep A up: this is about who, not how much
  health=me(a).health
  assert.equal(me(b).health,20,'B did nothing to them')
}
run(25,watch)
assert.ok(hits>0,'ember hurts A')
assert.ok([...before].filter(k=>k!==victim.key).every(k=>hunters.has(k)),'the members already out hunt A')
assert.ok(seenAfter.size>0 && [...seenAfter].every(k=>hunters.has(k)),'and so do the ones sent out later')

// By projectile: B's arrow finishes a tide archer; tide turns on B alone.
quiet('ember')
due('tide',clock); run(0.4)
const [archer]=living('tide').filter(n=>n.creature==='tide-archer')
put(a,-6,-6); put(b,0,0); place(archer,0,5); db.npc.key.update({...db.npc.key.find(archer.key),health:1})
// Level ground: from its eye at 1.6 to a chest 5 cells north.
api.shootIntent(b,{sequence:me(b).actionSeq+1,ax:0,ay:-119,az:993})
assert.ok([...db.projectile.iter()].some(s=>s.owner===b.sender),'B shot')
run(1,()=>{},false)
assert.equal(db.npc.key.find(archer.key).health,0,'the arrow landed')
assert.deepEqual(grudges(),['ember>'+keyOf(a),'tide>'+keyOf(b)])
run(3)
assert.ok(units('tide').length&&units('tide').every(u=>u.foe===keyOf(b)),'tide is after B, not A')

// ---- The cap, and rooms with nobody to see ----
quiet('tide'); run(0.4)
db.grudge.key.delete('alpha/ember/'+keyOf(a))
due('ember',clock)
let most=0
run(65,()=>{ most=Math.max(most,living('ember').length); assert.ok(units('ember').length<=ember.cap) })
assert.equal(most,ember.cap,'six waves with no losses fill the camp to its cap and no further')
assert.ok(living('ember').some(n=>n.creature==='ember-archer'))
assert.ok(units('ember').every(u=>u.foe===''),'with no foe they stand down')
const total=[...db.camp.iter()].reduce((n,c)=>n+c.sent,0)
// Everyone down: the clock stops, and with it the waves.
for (const p of [a,b]) db.player.identity.update({...me(p),health:0})
for (const n of living()) db.npc.key.update({...n,health:0})
run(60)
assert.equal([...db.camp.iter()].reduce((n,c)=>n+c.sent,0),total,'no waves for a room with nobody up')
// Hosting afresh starts the camps over, grudges and all.
for (const p of [a,b]) api.leave(p)
assert.equal(units().length+[...db.npc.iter()].length+db.campClock.count(),0,'everyone gone, and the clock with them')
const c=client(id('C')); c.timestamp.microsSinceUnixEpoch=clock
api.joinRoom(c,{roomId:'alpha',intent:'host'})
assert.equal(units().length+db.grudge.count()+db.shotBy.count()+db.npcBody.count()+db.allegiance.count(),0,'a fresh room has no camp members or grudges')
console.log('PASS rival camps: they fight each other and leave bystanders alone; a killing blow by sword or arrow turns that camp on that player, later waves included; waves stop at the cap and in empty rooms')
