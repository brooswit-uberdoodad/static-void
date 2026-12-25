// Kicks (index.ts bash, impact.ts), on the module's real reducers and views with
// in-memory tables: one action every character has, a player by the Bash
// control and an NPC by its AI.
//   1. When the off hand is free, and what the data may say of a kick skill.
//   2. A kick by a player and by a camp's NPC, at either: the same force, throw and
//      recovery, both players told the same; Impact and no harm by default,
//      and a point more for each point of the skill (0 unless the game says so).
//   3. Whom and when it doesn't: a friend, somebody behind, out of reach, a storey
//      up or behind a wall; in the air, hanging or recovering.
//   4. A shield raised is a bash, for the creature alone unless the game says it is
//      for foes: then it meets, and misses, whom a kick would, a player or an
//      NPC, by its own force. One lowered doesn't stop a kick.
//   5. An NPC's AI kicks with a skill for it and a free off hand, then fights on.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/kick.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname, all=fs.mkdtempSync(path.join(os.tmpdir(),'kick-'))
const source=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const slime="    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};"
assert.ok(source.includes(slime))

// A room with two players and a fighter of each of two camps, where everybody's
// kick skill is `kick` (undefined: the game says nothing of it).
// moves: the game's bash numbers.
function room(name,kick,moves=kick===undefined?'':'kick:{reach:2.5}') {
  const out=path.join(all,name); fs.mkdirSync(out)
  const skills=kick===undefined?{}:{skills:{kick}}
  fs.writeFileSync(path.join(out,'rules.ts'),source.replace(slime,slime.replace('if (','if (!ground || x > 2 && '))+
    `\nexport const kitsOnly = true;\nexport const fists = {equipment:'fists', swing:{windupMicros:150_000n, activeMicros:100_000n, recoveryMicros:250_000n}};\n`+
    (kick===undefined?'':`export const skills = {kick:${kick}};\n`)+(moves&&`export const bash = {${moves}};\n`))
  const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
  const wave=[{creature:'fighter',equipment:'sword',count:1,health:20,...skills}]
  pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
    {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
  pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave,first:1,every:3600,cap:1},
    {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave,first:1,every:3600,cap:1}]
  fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
  require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),catalog:path.join(world,'fixtures/tower-tiles.json')})
  const program=ts.createProgram(['survey','walk','items','skills'].map(f=>out+'/src/'+f+'.ts'),
    {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
  const errors=ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
  program.emit()
  const lib=f=>require(out+'/check/'+f+'.js'), survey=lib('survey'), walk=lib('walk')
  const {api,client,timer,db,rolls}=require('./test-module.cjs')(out)
  const {perform,characterOf,attackOn,targetOf,sceneOf}=api.inside
  const id=name=>({name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}})
  const a=client(id('A')), b=client(id('B'))
  let clock=0n
  const now=()=>timer(clock), me=p=>db.player.identity.find(p.sender)
  function tick(camps=false) {
    clock+=walk.TICK_MICROS
    for (const p of [a,b]) p.timestamp.microsSinceUnixEpoch=clock
    const run=(table,reducer)=>{ const row=db[table].roomId.find('alpha'); if (row) reducer(now(),{clock:row}) }
    if (camps) run('campClock',api.campTurn)
    run('attackClock',api.attackTurn); run('shotClock',api.shotTurn)
  }
  api.joinRoom(a,{roomId:'alpha',intent:'host'}); api.joinRoom(b,{roomId:'alpha',intent:'join'})
  for (let i=0; i<24; i++) tick(true)
  const [ember,tide]=['ember','tide'].map(camp=>[...db.campUnit.iter()].find(u=>u.camp===camp)?.key)
  assert.ok(ember&&tide,'each camp sent its fighter')
  const put=(c,at)=>c.set({y:0,vy:0,grip:0,crouch:false,...at})
  const player=(p,key='player:'+p.sender.toHexString())=>({key,p,health:()=>me(p).health,readyAt:()=>db.explorer.identity.find(p.sender).readyAt,
    body:()=>db.motion.identity.find(p.sender),
    kick:(ax,az)=>api.bashIntent(p,{sequence:me(p).actionSeq+1,ax,az}),
    set({health=me(p).health,...at}) {
      const cell={x:walk.cellOf(at.x),z:walk.cellOf(at.z)}
      db.player.identity.update({...me(p),...cell,health})
      db.explorer.identity.update({...db.explorer.identity.find(p.sender),...cell,readyAt:0n,downUntil:0n})
      db.motion.identity.update({...db.motion.identity.find(p.sender),...at})
      for (const c of survey.windowFor(db.explorer.identity.find(p.sender))) if (!db.chunk.key.find(c.key))
        db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',survey.seedFor('alpha',0),c.cx,c.cz))})
    },
    hold(main,off) {
      const owner=p.sender.toHexString()
      for (const i of [...db.item.iter()]) if (i.owner===owner) db.item.id.delete(i.id)
      for (const [def,hand] of [[main,'mainHand'],[off,'offHand']]) if (def) db.item.insert({id:0n,roomId:'alpha',def,owner,slot:'kit0.'+hand,scope:owner,x:0,z:0})
      for (const drawn of [false,true]) if (!drawn||main||off) api.setDrawn(p,{drawn})
    }})
  const npc=row=>({key:'npc:'+row,health:()=>db.npc.key.find(row).health,readyAt:()=>db.npcBody.key.find(row).readyAt,body:()=>db.npcBody.key.find(row),
    kick(ax,az) { perform(now(),characterOf(now(),this.key),{act:'bash',ax,az}) },
    set({health=db.npc.key.find(row).health,...at}) {
      db.npc.key.update({...db.npc.key.find(row),x:walk.cellOf(at.x),z:walk.cellOf(at.z),health})
      db.npcBody.key.update({...db.npcBody.key.find(row),readyAt:0n,downUntil:0n,...at})
    },
    hold(main,off) {
      for (const i of [...db.item.iter()]) if (i.owner===this.key) db.item.id.delete(i.id)
      for (const [def,hand] of [[main,'mainHand'],[off,'offHand']]) if (def) db.item.insert({id:0n,roomId:'alpha',def,owner:this.key,slot:'kit0.'+hand,scope:this.key,x:0,z:0})
      db.npcBody.key.update({...db.npcBody.key.find(row),equipment:main?'item:'+main:''})
    }})
  const who={A:player(a),B:player(b),E:npc(ember),T:npc(tide)}, away={A:{x:-6,z:-6},B:{x:6,z:-6},E:{x:-6,z:6},T:{x:6,z:6}}
  for (const [c,faction] of [[who.A,'ember'],[who.B,'tide']]) { db.allegiance.key.delete(c.key); db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const hitOf=c=>db.hitState.key.find(c.key)
  // Everybody apart, whole and at peace; then these two so.
  function stand(by,at,foe,where) {
    for (let i=0; i<8; i++) tick()
    for (const [n,c] of Object.entries(who)) { put(c,{...away[n],health:20}); db.attack.key.delete(c.key); db.hitState.key.delete(c.key); db.hitForce?.key.delete(c.key) }
    rolls.length=0; put(by,at); put(foe,where)
  }
  return {...who,a,b,api,db,walk,lib,survey,tick,stand,put,hitOf,now,characterOf,attackOn,targetOf,sceneOf,time:()=>clock}
}
const N=1_000_000

// ---- 1. Rules ----
const plain=room('plain'), able=room('able',1), shoving=room('shoving',undefined,'shield:{foes:true,reach:2.5}')
{ const {hands}=plain.lib('items'), {skillsOf,UNSKILLED}=plain.lib('skills')
  const defs={sword:{hand:'one',dual:true,equipment:'sword'},axe:{hand:'versatile',equipment:'axe',twoHandedEquipment:'axe2'},bow:{hand:'two',equipment:'bow'},shield:{hand:'off',block:true}}
  const free=(main,off,{drawn=true,gripMask=0}={})=>hands(defs,[[main,'mainHand'],[off,'offHand']].filter(([def])=>def).map(([def,hand])=>({id:0n,def,slot:'kit0.'+hand})),{activeKit:0,drawn,gripMask}).offhandFree
  assert.deepEqual([free(),free('sword'),free('axe'),free('bow','',{drawn:false}),free('sword','shield',{drawn:false})],[true,true,true,false,false])
  assert.deepEqual([free('sword','shield'),free('','shield'),free('sword','sword'),free('bow'),free('axe','',{gripMask:1})],[false,false,false,false,false])
  assert.equal(UNSKILLED.kick,0); assert.equal(skillsOf('x',{kick:3}).kick,3)
  for (const bad of [-1,.5,17,NaN]) assert.throws(()=>skillsOf('x',{kick:bad}),/kick/) }

// ---- 2. The same kick ----
function kicked(r,by,foe) {
  r.stand(by,{x:0,z:0},foe,{x:0,z:1}); by.kick(0,N)
  const seen=[r.a,r.b].map(p=>r.api.hitStatesInMyRoom(p).find(h=>h.key===foe.key)??[...r.api.hitStatesInMyRoom(p)].find(h=>h.who===foe.key.replace(/^(npc|player):/,'')))
  assert.ok(seen[0]); assert.deepEqual(seen[0],seen[1],'both players are told the same')
  assert.equal(seen[0].by,by.key.replace('player:',''),'and whose it was')
  const at=foe.body()
  return {state:seen[0].state,cause:seen[0].cause,back:at.z-1,side:at.x,harm:20-foe.health(),recovers:Number(by.readyAt()-r.time())/1000}
}
for (const [r,want] of [[plain,{state:'stagger',back:1}],[able,{state:'knockdown',back:2}]]) {
  const {A,B,E,T}=r
  for (const c of [A,B,E,T]) c.hold()
  for (const [who,by,foe] of [['player at player',A,B],['player at NPC',A,T],['NPC at player',E,B],['NPC at NPC',E,T]])
    assert.deepEqual(kicked(r,by,foe),{...want,cause:'kick',side:0,harm:0,recovers:700},who)
}

// ---- 3. Whom and when it doesn't ----
{ const {A,B,E,T,stand,put,hitOf,walk,tick}=plain
  const misses=(why,by,at,foe,where,ax=0,az=N)=>{ stand(by,at,foe,where); by.kick(ax,az); assert.equal(hitOf(foe),undefined,why+', '+by.key) }
  for (const [by,foe,friend] of [[A,T,E],[E,B,A]]) {
    misses('a friend',by,{x:0,z:0},friend,{x:0,z:1})
    misses('behind',by,{x:0,z:0},foe,{x:0,z:-1})
    misses('two cells off',by,{x:0,z:0},foe,{x:0,z:2})
    misses('a storey up',by,{x:0,z:0},foe,{x:0,z:1,y:walk.LEVEL??2.4})
    misses('off the ground',by,{x:0,z:0,y:.5,vy:3},foe,{x:0,z:1})
    misses('hanging',by,{x:0,z:0,grip:walk.HANG},foe,{x:0,z:1})
    // A friend nearer by is no cover, and the nearest foe takes it.
    stand(by,{x:0,z:0},foe,{x:0,z:1.4}); put(friend,{x:.3,z:.8}); by.kick(0,N); assert.equal(hitOf(foe)?.cause,'kick'); assert.equal(hitOf(friend),undefined)
    // It recovers from one, landed or not, before the next, or a swing.
    stand(by,{x:0,z:0},foe,{x:0,z:-1}); by.kick(0,N); const until=by.readyAt(); by.kick(0,-N)
    assert.deepEqual([hitOf(foe),by.readyAt()],[undefined,until],'not while it recovers')
    for (let i=0; i<14; i++) tick()
    by.kick(0,-N); assert.equal(hitOf(foe)?.cause,'kick')
  } }
// Nor through a wall, by a leg long enough to try: a post between them.
{ const {A,E,B,T,stand,hitOf,db,survey}=able, key='alpha:0:0', chunk=db.chunk.key.find(key), plain=chunk.payload
  const walled=JSON.parse(plain); walled.tiles.push({id:20,x:1,z:1,turns:0})
  for (const [by,foe] of [[A,T],[E,B]]) for (const wall of [true,false]) {
    db.chunk.key.update({...db.chunk.key.find(key),payload:wall?JSON.stringify(walled):plain})
    assert.equal(survey.solidCells(db.chunk.key.find(key).payload).has('1,1'),wall)
    stand(by,{x:1,z:0},foe,{x:1,z:2}); by.kick(0,N)
    assert.equal(hitOf(foe)?.cause,wall?undefined:'kick',(wall?'through a wall, ':'as far as the game says, ')+by.key)
  } }

// ---- 4. The shield, and an off hand with something in it ----
{ const {A,B,T,stand,hitOf,api,a,db}=able
  for (const [main,off] of [['sword','shield'],['sword','sword'],['bow']]) {
    A.hold(main,off); stand(A,{x:0,z:0},T,{x:0,z:1}); A.kick(0,N); assert.equal(hitOf(T)?.cause,'kick','the Bash control kicks as it did, with '+[main,off]) }
  A.hold('sword','shield'); stand(A,{x:0,z:0},T,{x:0,z:1})
  api.setGuard(a,{blocking:true,ax:0,az:N}); assert.ok(db.stance.identity.find(a.sender).blocking)
  A.kick(0,N); assert.equal(hitOf(T),undefined,'a shield bash is for the creature'); assert.equal(Number(A.readyAt()-able.time()),600_000)
  api.setGuard(a,{blocking:false,ax:0,az:0}); A.hold() }

// The same with a game whose shield bash is for foes, at a player and at an NPC.
{ const {A,B,E,T,a,b,stand,put,hitOf,api,db,walk,tick,survey,time}=shoving
  const guard=(p,on)=>{ api.setGuard(p,{blocking:on,ax:0,az:on?N:0}); assert.equal(!!db.stance.identity.find(p.sender).blocking,on) }
  A.hold('sword','shield')
  const bashes=(foe,where={x:0,z:1},at={x:0,z:0},ax=0,az=N)=>{ guard(a,false); stand(A,at,foe,where); guard(a,true); A.kick(ax,az) }
  for (const foe of [B,T]) {
    // Impact 1 and the shield's own 1: a stagger, thrown a cell back, no harm.
    bashes(foe)
    const hit=hitOf(foe); assert.ok(hit,'the bash meets '+foe.key)
    assert.deepEqual([hit.cause,hit.state,hit.by,foe.health(),foe.body().z],['bash','stagger','c0ffeeA',20,2],foe.key)
    assert.deepEqual([Number(A.readyAt()-time()),db.stance.identity.find(a.sender).blocking],[600_000,true],'its own recovery, the shield still up')
    assert.deepEqual(api.hitStatesInMyRoom(a).find(h=>h.cause==='bash'),api.hitStatesInMyRoom(b).find(h=>h.cause==='bash'),'both players are told the same')
    for (const [why,where] of [['behind',{x:0,z:-1}],['out of reach',{x:0,z:3}],['a storey up',{x:0,z:1,y:walk.LEVEL??2.4}]]) {
      bashes(foe,where); assert.equal(hitOf(foe),undefined,why+', '+foe.key) }
    // A friend nearer by is neither hit nor cover.
    guard(a,false); stand(A,{x:0,z:0},foe,{x:0,z:1.4}); put(E,{x:.3,z:.8}); guard(a,true); A.kick(0,N)
    assert.deepEqual([hitOf(foe)?.cause,hitOf(E)],['bash',undefined])
    // Not through a wall, by the same shield that reaches as far without it.
    const key='alpha:0:0', open=db.chunk.key.find(key).payload, walled=JSON.parse(open); walled.tiles.push({id:20,x:1,z:1,turns:0})
    for (const wall of [true,false]) {
      db.chunk.key.update({...db.chunk.key.find(key),payload:wall?JSON.stringify(walled):open})
      assert.equal(survey.solidCells(db.chunk.key.find(key).payload).has('1,1'),wall)
      bashes(foe,{x:1,z:2},{x:1,z:0}); assert.equal(hitOf(foe)?.cause,wall?undefined:'bash',(wall?'through a wall, ':'as far as the game says, ')+foe.key) }
  }
  bashes(E); assert.equal(hitOf(E),undefined,'a friend')
  // A raised shield keeps swings off, never a bash.
  B.hold('sword','shield'); guard(a,false); stand(A,{x:0,z:0},B,{x:0,z:1}); guard(a,true); api.setGuard(b,{blocking:true,ax:0,az:-N}); A.kick(0,N); assert.equal(hitOf(B)?.cause,'bash')
  guard(a,false); A.kick(0,N); for (let i=0; i<14; i++) tick()
  // Nobody but a player raises a shield so far, so an NPC with one kicks.
  E.hold('sword','shield'); stand(E,{x:0,z:0},T,{x:0,z:1}); E.kick(0,N); assert.equal(hitOf(T)?.cause,'kick') }

// ---- 5. What an NPC makes of it ----
{ const wants=(r,main,off,foe=r.T)=>{
    r.E.hold(main,off); r.stand(r.E,{x:0,z:0},foe,{x:0,z:1}); const ctx=r.now(), {world}=r.sceneOf(ctx,'alpha')
    return ()=>r.attackOn(r.now(),r.characterOf(r.now(),r.E.key),r.targetOf(world,r.characterOf(r.now(),foe.key)),{x:0,z:1},world)?.act }
  assert.deepEqual([wants(plain)(),wants(plain,'sword')()],['swing','swing'],'no skill, no kick of its own')
  assert.deepEqual([wants(able)(),wants(able,'sword')(),wants(able,'sword','shield')(),wants(able,'sword','sword')()],['bash','bash','swing','swing'],'only with a free off hand')
  const act=wants(able,'sword'); able.E.kick(0,N); able.put(able.T,{x:0,z:1})
  assert.equal(act(),'swing','then it swings')
  // On the camps' own clock.
  const {E,T,stand,tick,hitOf,db}=able
  E.hold(); T.hold('sword','shield'); stand(E,{x:0,z:0},T,{x:0,z:1,health:500})
  const did=new Set()
  for (let i=0; i<160; i++) { tick(true); const hit=hitOf(T); if (hit) did.add(hit.cause); if (db.attack.key.find(E.key)?.phase==='strike') did.add('punch') }
  assert.ok(did.has('kick')&&did.has('punch'),'it kicks and punches: '+[...did]) }
console.log('PASS kick: one kick for players and NPCs, a cell back and no harm, further by the kick skill; not at friends, behind, out of reach, a storey up, through a wall, in the air, hanging or recovering; a raised shield still bashes, the creature alone or, where the game says so, whom a kick would, never a friend or through a wall; an NPC with the skill and a free off hand kicks, then fights on')
