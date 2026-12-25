// What everybody is told of a blow as it is let go (index.ts blow): which hand,
// foot or shield, and what came of it, on the module's real reducers and views
// with in-memory tables, for a player and an NPC alike.
//   1. One hand's weapon, two in turn, and fists: each blow once, whose hand it
//      was, then once what it met first: a hit, a kill, a shield, a wall, nobody.
//   2. A kick and a shield bash, landed or not; and a kick that a ward takes whole.
//   3. What is refused, or dropped while it winds up, is not told; one already
//      let go ends as what it was, whatever is in hand by then.
//   4. A blow that ends after the next has begun still says how.
//   5. Whoever leaves takes theirs along.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/blows.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const N=1_000_000
const world=__dirname, all=fs.mkdtempSync(path.join(os.tmpdir(),'blows-'))
const source=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const slime="    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};"
assert.ok(source.includes(slime))
// A sword and a knife for either hand, a long sword that meets two, and fists.
const timing=(windup,active,recovery)=>`swing:{windupMicros:${windup}_000n, activeMicros:${active}_000n, recoveryMicros:${recovery}_000n}`
const armed=source.replace("sword: {hand:'one', equipment:'sword'}",`sword: {hand:'one', dual:true, equipment:'sword', ${timing(200,150,350)}},\n  knife: {hand:'one', dual:true, equipment:'knife', ${timing(100,50,50)}},\n  pike2: {hand:'two', equipment:'pike2', pierce:1, reach:3, ${timing(200,150,350)}}`)
  .replace("  mace: {hand:'one', equipment:'sword', impact:1},\n",'').replace('cleave?:number}>','cleave?:number, reach?:number, swing?:object}>')
assert.ok(/pike2/.test(armed)&&!/mace/.test(armed)&&/swing\?/.test(armed))

// Two players and a fighter of each of two camps, in one room.
const room=(()=>{
  const out=path.join(all,'room'); fs.mkdirSync(out)
  fs.writeFileSync(path.join(out,'rules.ts'),armed.replace(slime,slime.replace('if (','if (!ground || x > 2 && '))+
    `\nexport const kitsOnly = true;\nexport const fists = {equipment:'fists', reach:1.5, ${timing(150,100,250)}};\nexport const bash = {shield:{foes:true,reach:2.5},kick:{damage:1}};\n`)
  const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
  const wave=[{creature:'fighter',equipment:'sword',count:1,health:20}]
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
    swing:(ax=0,az=N)=>api.windUp(p,{sequence:me(p).actionSeq+1,ax,az,strafe:0}),
    kick:(ax=0,az=N)=>api.bashIntent(p,{sequence:me(p).actionSeq+1,ax,az}),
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
    swing(ax=0,az=N) { perform(now(),characterOf(now(),this.key),{act:'swing',ax,az,press:true}) },
    kick(ax=0,az=N) { perform(now(),characterOf(now(),this.key),{act:'bash',ax,az}) },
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
  const windOnly=()=>{ clock+=walk.TICK_MICROS; for (const p of [a,b]) p.timestamp.microsSinceUnixEpoch=clock; const row=db.attackClock.roomId.find('alpha'); if (row) api.attackTurn(now(),{clock:row}) }
  // Everything both players are told of anybody's blows, one line for each new
  // one and one for how it ended, as it comes. A row is never taken back.
  const told={}, heard=[]
  function hear() {
    const [mine,other]=[a,b].map(p=>[...api.blowsInMyRoom(p)].map(r=>({...r})))
    assert.deepEqual(mine,other,'both players are told the same')
    for (const r of mine.sort((x,y)=>x.seq-y.seq)) {
      const was=told[r.id]
      assert.deepEqual([r.id,r.key,r.roomId],[r.key+'/'+r.seq%2,r.target+':'+r.who,'alpha'])
      if (was?.seq===r.seq) assert.deepEqual({...r,outcome:''},{...was,outcome:''},'nothing but how it ended changes')
      else heard.push([r.key,r.seq,r.part,r.weapon,'swing '+r.swing].join(' '))
      if (r.outcome!==(was?.seq===r.seq?was.outcome:'')) { assert.ok(!was?.outcome||was.seq!==r.seq,'it ends once'); heard.push([r.key,r.seq,r.outcome].join(' ')) }
      told[r.id]=r
    }
  }
  // Everybody apart, whole and at peace; then these two so.
  let first=0, whose
  function stand(by,at,foe,where) {
    for (let i=0; i<8; i++) tick()
    for (const [n,c] of Object.entries(who)) { put(c,{...away[n],health:20}); db.attack.key.delete(c.key); db.hitState.key.delete(c.key); db.hitForce?.key.delete(c.key) }
    rolls.length=0; put(by,at); put(foe,where); hear(); heard.length=0
    first=Math.max(0,...[0,1].map(n=>db.blow.id.find(by.key+'/'+n)?.seq??0)); whose=by
  }
  // What was told of this one's blows since, numbered from 1, with what it does
  // now and after so many ticks.
  function tells(act,ticks=0) {
    act?.(); hear()
    for (let i=0; i<ticks; i++) { tick(); hear() }
    const mine=heard.filter(l=>l.startsWith(whose.key+' ')).map(l=>l.slice(whose.key.length+1).replace(/^\d+/,n=>n-first)); heard.length=0
    return mine
  }
  return {...who,tells,windOnly,a,b,api,db,walk,lib,survey,tick,stand,put,hitOf,now,characterOf,attackOn,targetOf,sceneOf,time:()=>clock}
})()

const {A,B,E,T,a,b,api,db,walk,survey,tick,tells,stand,put,now}=room
const own=l=>l.map(s=>s.replace(/ swing \d+$/,''))
const PAIRS=[['player at player',A,B],['player at NPC',A,T],['NPC at player',E,B],['NPC at NPC',E,T]]
const near=[{x:0,z:0},{x:0,z:1}], guard=(p,on,az=N)=>api.setGuard(p,{blocking:on,ax:0,az:on?az:0})

// ---- 1. Hands ----
for (const [who,by,foe] of PAIRS) {
  const blows=(main,off,where,act,ticks)=>{ by.hold(main,off); stand(by,near[0],foe,where); return own(tells(act,ticks)) }
  const thrice=()=>{ const l=[]; for (let i=0; i<3; i++) l.push(...tells(()=>by.swing(),16)); return l }
  assert.deepEqual(blows('sword','',near[1],()=>by.swing(),3),[],who+': winding up is no blow yet')
  assert.deepEqual(own(tells(null,12)),['1 main sword','1 hit'],who)
  for (const [main,off,first,second] of [['sword','','main sword','main sword'],['sword','knife','main sword','off knife'],['knife','sword','main knife','off sword'],['knife','knife','main knife','off knife'],['','','main fists','off fists']]) {
    by.hold(main,off); stand(by,near[0],foe,{x:0,z:1}); db.swing.identity.delete(a.sender); if (by===E) db.npcBody.key.update({...E.body(),side:''})
    const l=thrice(), ends=own(l)
    assert.deepEqual(ends,[1,2,3].flatMap(n=>[n+' '+(n%2?first:second),n+' hit']),who+': '+[main,off]+' in turn')
    const swings=l.filter(s=>/swing/.test(s)).map(s=>+s.split(' swing ')[1]); assert.ok(swings[0]>0&&swings[1]===swings[0]+1&&swings[2]===swings[0]+2,'each with the number of its swing, '+swings)
    // Nobody there: the same blows, and each says it met nobody.
    stand(by,near[0],foe,{x:0,z:5}); db.swing.identity.delete(a.sender); if (by===E) db.npcBody.key.update({...E.body(),side:''})
    assert.deepEqual(own(thrice()),[1,2,3].flatMap(n=>[n+' '+(n%2?first:second),n+' miss']),who+': '+[main,off]+' at nobody')
  }
  by.hold('sword'); stand(by,near[0],foe,near[1]); put(foe,{...near[1],health:1})
  assert.deepEqual(own(tells(()=>by.swing(),12)),['1 main sword','1 kill'],who+': its last health')
}
// Fast and alternating, pressed as fast as anybody can: no blow is lost or told twice.
for (const [by,foe] of [[A,B],[E,T]]) {
  by.hold('knife','knife'); stand(by,near[0],foe,near[1]); db.swing.identity.delete(a.sender); if (by===E) db.npcBody.key.update({...E.body(),side:''})
  const l=[]; for (let i=0; i<60; i++) { put(foe,{...near[1],health:20}); l.push(...own(tells(()=>by.swing(),1))) }
  assert.ok(l.length>=20,'many of them, '+l.length); assert.deepEqual(l,l.map((_,i)=>{ const n=(i>>1)+1; return i%2?n+' hit':n+(n%2?' main':' off')+' knife' }))
}
// Blocked by a raised shield, whichever hand it was.
B.hold('sword','shield')
for (const by of [A,E]) {
  by.hold('',''); stand(by,near[0],B,near[1]); guard(b,true,-N)
  db.swing.identity.delete(a.sender); if (by===E) db.npcBody.key.update({...E.body(),side:''})
  assert.deepEqual(own([...tells(()=>by.swing(),12),...tells(()=>by.swing(),12)]),['1 main fists','1 blocked','2 off fists','2 blocked'],by.key)
  assert.equal(B.health(),20); guard(b,false)
}
// Through two: what it met first counts, once.
for (const by of [A,E]) {
  by.hold('pike2'); const first=B, second=T
  stand(by,near[0],first,near[1]); put(second,{x:0,z:2}); guard(b,true,-N)
  const l=own(tells(()=>by.swing(),12)); guard(b,false); assert.equal(l.length,2); assert.equal(l[1],'1 blocked')
  assert.ok([...db.strike.iter()].filter(s=>s.by===(by===A?a.sender.toHexString():E.key)).length>=1)
}
// Against a wall.
{ const key='alpha:0:0', open=db.chunk.key.find(key).payload, walled=JSON.parse(open)
  for (const x of [0,1,2]) walled.tiles.push({id:20,x,z:1,turns:0})
  db.chunk.key.update({...db.chunk.key.find(key),payload:JSON.stringify(walled)})
  for (const by of [A,E]) { by.hold('sword'); stand(by,{x:1,z:0},B,{x:1,z:2}); assert.deepEqual(own(tells(()=>by.swing(),12)),['1 main sword','1 wall'],by.key) }
  db.chunk.key.update({...db.chunk.key.find(key),payload:open}) }

// ---- 2. Foot and shield ----
B.hold()
// A ward by them, from whatever they used, that takes this much more.
const ward=(foe,takes)=>{
  const at=foe.body(), {id}=db.projectile.insert({id:0n,roomId:'alpha',owner:a.sender,kind:'halo',x:at.x,y:.5,z:at.z,vx:0,vy:0,vz:0,gravity:0,stopped:0n,stuck:true,hits:0,until:0n})
  db.flight.insert({id,launchedAt:room.time(),flown:0n,end:BigInt(60*N),pierce:0,damage:0,struck:'',impact:0})
  db.shotBy.insert({id,who:foe.key,faction:'',sparing:false}); db.ward.insert({id,kind:'halo',radius:2,takes,lasts:0n,up:true})
  return ()=>{ const left=db.ward.id.find(id)?.takes; for (const t of ['ward','shotBy','flight','projectile']) db[t].id.delete(id); return left }
}
for (const [who,by,foe] of PAIRS) {
  by.hold('sword'); stand(by,near[0],foe,near[1])
  const over=ward(foe,5); assert.deepEqual(tells(()=>by.kick()),['1 kick kick swing 0','1 blocked'],who+', at one with a ward')
  assert.equal(over(),4,'it took the whole of it'); assert.equal(foe.health(),20)
}
for (const [who,by,foe] of PAIRS) {
  by.hold('sword'); stand(by,...[near[0],foe,near[1]])
  assert.deepEqual(tells(()=>by.kick()),['1 kick kick swing 0','1 hit'],who)
  assert.deepEqual(tells(()=>by.kick(),4),[],'refused while it recovers')
  stand(by,near[0],foe,{x:0,z:-1}); assert.deepEqual(tells(()=>by.kick(),20),['1 kick kick swing 0','1 miss'],who+', at nobody')
  // A swing after it takes its own number, and the hand it would have been.
  assert.deepEqual(own(tells(()=>by.swing(0,-N),12)),['2 main sword','2 hit'])
}
A.hold('sword','shield')
for (const [where,end] of [[near[1],'hit'],[{x:0,z:-1},'miss']]) {
  stand(A,near[0],T,where); guard(a,true); assert.deepEqual(tells(()=>A.kick()),['1 shield shield swing 0','1 '+end]); guard(a,false) }

// ---- 3. Refused, dropped, or already gone ----
for (const [by,foe] of [[A,T],[E,B]]) {
  by.hold('sword'); const none=(why,act,ticks=8)=>assert.deepEqual(tells(act,ticks),[],why+', '+by.key)
  stand(by,{...near[0],grip:walk.HANG},foe,near[1]); none('hanging',()=>by.kick())
  stand(by,{...near[0],y:.5,vy:3},foe,near[1]); none('in the air',()=>by.kick(),0)
  stand(by,near[0],foe,near[1]); put(by,{...near[0],health:0}); none('down',()=>{ by.swing(); by.kick() })
  // Another weapon in hand while it winds up: that attack never lands.
  stand(by,near[0],foe,near[1]); by.swing(); tick(); by.hold('knife'); none('the swing is dropped')
  // And once it is let go, it stays what it was.
  by.hold('sword'); stand(by,near[0],foe,{x:0,z:5}); const l=[]; by.swing()
  for (let i=0; i<10&&!l.length; i++) l.push(...own(tells(null,1)))
  assert.deepEqual(l,['1 main sword']); by.hold('knife'); assert.deepEqual(own(tells(null,8)),['1 miss'],'the sword that was swung')
}

// ---- 4. One that ends late ----
for (const by of [A,E]) {
  by.hold('sword'); stand(by,near[0],B,near[1]); const l=[]; by.swing()
  for (let i=0; i<10&&!l.length; i++) { room.windOnly(); l.push(...own(tells())) }
  assert.deepEqual(l,['1 main sword'],'its crescent still flies')
  if (by===A) db.explorer.identity.update({...db.explorer.identity.find(a.sender),readyAt:0n}); else db.npcBody.key.update({...E.body(),readyAt:0n})
  assert.deepEqual(own(tells(()=>by.kick())),['2 kick kick','2 hit']); put(B,near[1])
  assert.deepEqual(own(tells(null,8)),['1 hit'],'and says what it met all the same')
}

// ---- 5. Gone ----
const left=key=>[...db.blow.iter()].filter(r=>r.key===key).length
assert.ok(left(A.key)&&left(E.key)); assert.ok([...api.blowsInMyRoom(b)].some(r=>r.key===A.key))
api.leave(a); assert.equal(left(A.key),0); assert.ok(![...api.blowsInMyRoom(b)].some(r=>r.key===A.key))
assert.deepEqual([...api.blowsInMyRoom(a)],[],'out of the room, nothing is told')
api.joinRoom(a,{roomId:'alpha',intent:'join'}); assert.equal(left(A.key),0,'and coming back brings none of it')
console.log('PASS blows: every punch, cut, kick and bash told once with the hand, foot or shield it was and once with what came of it, hit, kill, blocked, wall or miss, alike for a player and an NPC and to both players; nothing for one refused or dropped; swaps and quick alternating blows keep each one\'s own; gone with whoever leaves')
