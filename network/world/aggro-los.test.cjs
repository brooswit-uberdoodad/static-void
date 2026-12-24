// Actual server camp/creature acquisition across blocked and open geometry; faction and player hostility stay intact.
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'aggro-los-'))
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


run(1.1);
const e=units('ember')[0], t=units('tide')[0]
assert(e&&t)
for(const u of units()) if(u.key!==e.key&&u.key!==t.key)db.npc.key.update({...db.npc.key.find(u.key),health:0})
const npc=(u,x,z,health=30)=>{
  db.npc.key.update({...db.npc.key.find(u.key),x,z,health})
  db.npcBody.key.update({...db.npcBody.key.find(u.key),x,z,y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n})
  db.campUnit.key.update({...db.campUnit.key.find(u.key),foe:'',wx:x,wz:z,thinkAt:0n})
}
const player=(x,z)=>{
  db.player.identity.update({...me(a),x,z})
  db.motion.identity.update({...db.motion.identity.find(a.sender),x,z,y:0,vy:0,crouch:false,grip:0})
}
npc(e,0,0); npc(t,0,2); player(6,6)
const chunk=db.chunk.key.find('alpha:0:0'), plain=chunk.payload
const walled=JSON.parse(plain); walled.tiles.push({id:20,x:0,z:1,turns:0})
const wall=block=>db.chunk.key.update({...db.chunk.key.find(chunk.key),payload:block?JSON.stringify(walled):plain})
const ctx=()=>timer(clock), actor=u=>api.inside.characterOf(ctx(),'npc:'+u.key), get=u=>db.campUnit.key.find(u.key)
const think=u=>{ const r=ctx(), c=actor(u), scene=api.inside.sceneOf(r,'alpha',true); return api.inside.think(r,c,get(u),scene) }
const sees=(u,who)=>{const r=ctx(), w=api.inside.sceneOf(r,'alpha',true).world;return api.inside.canSee(w,actor(u),api.inside.targetOf(w,who))}
wall(true); assert.equal(sees(e,actor(t)),false,'solid wall blocks target')
assert.deepEqual(think(e),[]); assert.equal(get(e).foe,'','no acquisition through wall')
wall(false); assert.equal(sees(e,actor(t)),true); think(e); assert.equal(get(e).foe,'npc:'+t.key,'same hostile faction acquired in open')
wall(true); const old={...get(e)}; think(e); const now=get(e); assert(now.foe===''||now.foe===old.foe); if(now.foe)assert.deepEqual([now.wx,now.wz],[old.wx,old.wz],'only previous committed step, no hidden-position retarget')
npc(t,0,2,0); npc(e,0,0);player(0,2)
const who=keyOf(a), actorPlayer=()=>api.inside.characterOf(ctx(),who)
wall(false); think(e);assert.equal(get(e).foe,'','neutral player never acquired')
db.grudge.insert({key:'alpha/ember/'+who,roomId:'alpha',faction:'ember',who})
wall(true); assert.equal(sees(e,actorPlayer()),false);think(e); assert.equal(get(e).foe,'','hostile player behind wall not acquired')
assert(db.grudge.key.find('alpha/ember/'+who),'hostility record unchanged')
wall(false);think(e); assert.equal(get(e).foe,who,'same player acquired when visible')
db.grudge.key.delete('alpha/ember/'+who);npc(e,0,0)
player(6,6)
db.entity.insert({roomId:'alpha',x:0,z:2,health:30,revision:1})
const creature='creature:alpha'
db.allegiance.insert({key:creature,roomId:'alpha',faction:'tide'})
wall(true); think(e);assert.equal(get(e).foe,'','hostile creature behind wall not acquired')
wall(false);think(e);assert.equal(get(e).foe,creature,'same creature acquired when visible')
const {seesTarget}=require(out+'/check/arrow.js')
const eye={x:0,y:1.5,z:0}, target={key:'target',x:0,y:0,z:2,radius:.4,height:2}
assert(seesTarget(eye,target,()=>false))
assert(!seesTarget(eye,target,(x,y,z)=>z>=.5&&z<=1.5&&y>=0&&y<=3))
assert(seesTarget(eye,target,(x,y,z)=>z>=.5&&z<=1.5&&y<1),'head visible over low wall')
assert(!seesTarget(eye,{...target,y:3,z:0},(x,y,z)=>y>=2&&y<2.125),'thin floor blocks sight vertically')
console.log('PASS real solid geometry: NPC / hostile player / hostile creature blocked by wall and acquired in open; reprisal state unchanged; low cover and thin floors')
fs.rmSync(out,{recursive:true,force:true})
