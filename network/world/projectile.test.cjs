// The shared projectile lifecycle (projectile.ts): on its own, then arrows and
// melee crescents flying side by side in one room on the world server.
// On its own: a tick that doesn't move the clock does nothing; contacts come
// in the shape's order, each target once (never one already met, never twice
// in one leg); Pierce N stops on the (N+1)th counted contact, at that
// contact's time; a contact the game passes through counts for nothing, is
// marked and is never asked about again; otherwise the shape's own stop
// stands, and nothing after it counts; a shot is spent at its end even when
// its shape reports no stop; a stop is never at 0; stopped shots expire after a short while,
// stuck ones later.
// In one room (fixtures/block-rules.ts: a bow and swords, the slime): an
// arrow and a crescent in flight at once each land on the slime exactly once,
// each stopping as its own kind does; a player who joins mid-flight sees both;
// a swinger who leaves takes their crescent while the arrow flying beside it
// still lands; every row is cleared away and the clock stops; and a piercing
// shot saved in flight, having met the slime, doesn't meet it again.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/projectile.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const lib={}
new Function('require','exports',ts.transpileModule(fs.readFileSync(path.join(world,'projectile.ts'),'utf8'),
  {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{throw Error('imports '+id)},lib)
const {advance,expired,PASSED,STUCK_MICROS,SPENT_MICROS}=lib

// ------------------------------------------------------------ on its own
const progress=(o={})=>({launchedAt:1_000n,flown:0n,end:200_000n,pierce:0,struck:'',...o})
const asked=[]
const counts=(c,place)=>{ asked.push(c.key+'@'+place); return 'counted' }
const legOf=(contacts,stop)=>w=>({contacts,stop})
const windows=[]
const watch=shape=>w=>{ windows.push({from:w.from,to:w.to,end:w.end,skip:[...w.skip].sort()}); return shape(w) }

// The clock hasn't moved it: nothing to do.
assert.equal(advance(progress({flown:50_000n}),51_000n,legOf([]),counts),undefined,'no time passed')
// It flies from where the last tick left it to now, never past its end.
windows.length=0
let out=advance(progress({flown:50_000n,pierce:2,struck:'a ~f'}),101_000n,watch(legOf([])),counts)
assert.deepEqual(windows,[{from:50_000n,to:100_000n,end:200_000n,skip:['a','f']}],'the window, skipping what it met or passed')
assert.deepEqual(out,{flown:100_000n,struck:'a ~f',hits:1,stopped:0n,stop:undefined},'still flying, one counted hit')
windows.length=0
advance(progress(),5_000_000n,watch(legOf([])),counts)
assert.equal(windows[0].to,200_000n,'never past its end')

// Each target once: one already met, and one listed twice in a leg.
asked.length=0
out=advance(progress({pierce:5,struck:'a'}),51_000n,legOf([{key:'a',t:.01},{key:'b',t:.02},{key:'b',t:.03},{key:'c',t:.04}]),counts)
assert.deepEqual(asked,['b@1','c@2'],'asked once each, in order, with their places')
assert.deepEqual([out.struck,out.hits,out.stopped],['a b c',3,0n])

// One it is stopped by ends it there, whatever Pierce it has left.
out=advance(progress({pierce:5}),101_000n,legOf([{key:'a',t:.01},{key:'b',t:.02},{key:'c',t:.03}]),c=>c.key==='b'?'stopped':'counted')
assert.deepEqual([out.struck,out.hits,out.stopped,out.stop.stuck],['a b',2,20_000n,false],'stopped by it')

// Pierce 1: the second counted contact stops it, at that contact's time.
asked.length=0
out=advance(progress({pierce:1}),101_000n,legOf([{key:'a',t:.01},{key:'b',t:.0375},{key:'c',t:.04}],{at:90_000n,reason:'wall',stuck:true}),counts)
assert.deepEqual(asked,['a@0','b@1'],'nothing past the last it can hit')
assert.deepEqual(out,{flown:37_500n,struck:'a b',hits:2,stopped:37_500n,stop:{at:37_500n,reason:'pierce',stuck:false}},'Pierce stops it first')

// A contact the game passes through takes none of the Pierce and is never
// asked about again.
asked.length=0
const passFriend=(c,place)=>{ asked.push(c.key+'@'+place); return c.key==='friend'?'passed':'counted' }
out=advance(progress(),51_000n,legOf([{key:'friend',t:.01},{key:'a',t:.02}]),passFriend)
assert.deepEqual(asked,['friend@0','a@0'])
assert.deepEqual([out.struck,out.hits,out.stop.reason],[PASSED+'friend a',1,'pierce'])
asked.length=0
out=advance(progress({flown:50_000n,pierce:3,struck:PASSED+'friend'}),101_000n,legOf([{key:'friend',t:.06}]),passFriend)
assert.deepEqual([asked,out.struck,out.hits],[[],PASSED+'friend',0],'never asked again')

// The shape's own stop stands when Pierce isn't used up; never at 0.
out=advance(progress({pierce:2}),101_000n,legOf([{key:'a',t:.01}],{at:80_000n,reason:'wall',stuck:true}),counts)
assert.deepEqual([out.stopped,out.flown,out.stop],[80_000n,80_000n,{at:80_000n,reason:'wall',stuck:true}],'its own stop')
out=advance(progress(),2_000n,legOf([],{at:0n,reason:'wall',stuck:true}),counts)
assert.equal(out.stopped,1n,'a stop is never at 0, which reads as flying')
out=advance(progress(),2_000n,legOf([{key:'a',t:0}]),counts)
assert.equal(out.stopped,1n,'nor a Pierce stop at once')

// Nothing past the shape's own stop counts, whatever order the shape lists
// it in; one at that very moment still does.
asked.length=0
out=advance(progress({pierce:2}),101_000n,legOf([{key:'a',t:.04},{key:'b',t:.05}],{at:40_000n,reason:'wall',stuck:true}),counts)
assert.deepEqual(asked,['a@0'],'the contact at the wall counts, the one behind it does not')
assert.deepEqual(out,{flown:40_000n,struck:'a',hits:1,stopped:40_000n,stop:{at:40_000n,reason:'wall',stuck:true}},'stopped at the wall')
asked.length=0
out=advance(progress(),101_000n,legOf([{key:'b',t:.05}],{at:40_000n,reason:'wall',stuck:true}),counts)
assert.deepEqual([asked,out.hits,out.stop.reason,out.stopped],[[],0,'wall',40_000n],'no Pierce stop behind a wall')
out=advance(progress(),101_000n,legOf([{key:'a',t:.04}],{at:40_000n,reason:'wall',stuck:true}),counts)
assert.deepEqual([out.hits,out.stop.reason,out.stopped],[1,'pierce',40_000n],'a tie still goes to the contact')

// A shape that reports no stop is still spent at its end, and not before.
out=advance(progress({flown:150_000n}),5_000_000n,legOf([]),counts)
assert.deepEqual(out,{flown:200_000n,struck:'',hits:0,stopped:200_000n,stop:{at:200_000n,reason:'spent',stuck:false}},'spent at its end')
out=advance(progress({flown:150_000n}),180_000n,legOf([]),counts)
assert.equal(out.stopped,0n,'still flying before its end')

// Expiry: spent after a short while, stuck later, flying never.
assert.equal(expired(1_000n,0n,false,10_000_000n),false,'still flying')
assert.equal(expired(1_000n,40_000n,false,1_000n+40_000n+SPENT_MICROS-1n),false)
assert.equal(expired(1_000n,40_000n,false,1_000n+40_000n+SPENT_MICROS),true,'spent')
assert.equal(expired(1_000n,40_000n,true,1_000n+40_000n+SPENT_MICROS),false)
assert.equal(expired(1_000n,40_000n,true,1_000n+40_000n+STUCK_MICROS),true,'stuck stays longer')

// ------------------------------------------------------------ in one room
const out2=fs.mkdtempSync(path.join(os.tmpdir(),'projectile-'))
require('./stage.cjs').stage(out2,{rules:path.join(world,'fixtures/block-rules.ts')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','projectile','rules'].map(f=>out2+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out2+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out2,getNewLine:()=>'\n'}))
program.emit()
const sdk=process.env.STATIC_VOID_SDK_ROOT||(process.env.NODE_PATH||'').split(path.delimiter)[0]
assert.ok(sdk&&fs.existsSync(path.join(sdk,'spacetimedb')),'set STATIC_VOID_SDK_ROOT or NODE_PATH to the locked dependencies')
fs.symlinkSync(sdk,out2+'/node_modules','dir')
const moduleCheck=ts.createProgram([out2+'/src/index.ts'],{strict:true,skipLibCheck:true,noEmit:true,isolatedModules:true,
  target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  lib:['lib.es2021.d.ts','lib.dom.d.ts']})
const moduleErrors=ts.getPreEmitDiagnostics(moduleCheck)
assert.equal(moduleErrors.length,0,ts.formatDiagnostics(moduleErrors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out2,getNewLine:()=>'\n'}))

const {api,client,timer,db,survey}=require('./test-module.cjs')(out2)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const a=client(id('A')), c=client(id('C')), d=client(id('D'))
let clock=0n
const later=(micros=1_000_000n)=>{clock+=micros; for (const p of [a,c,d]) p.timestamp.microsSinceUnixEpoch=clock}
const me=p=>db.player.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
const go=require('./fixtures/go.cjs')
const goTo=(p,x,z)=>go({api,me,tick:()=>later(100_000n)},p,x,z)
const itemAt=(def,x,z)=>[...db.item.iter()].find(i=>i.def===def&&i.x===x&&i.z===z&&!i.owner)
function wield(p,def,x,z) {
  const it=itemAt(def,x,z); assert.ok(it,def+' at '+x+','+z)
  goTo(p,x,z); api.pickUp(p,{itemId:it.id}); api.moveItem(p,{itemId:it.id,to:'kit0.mainHand'})
  assert.equal(db.item.id.find(it.id).slot,'kit0.mainHand',def+' in hand')
}
const place=(p,x,z)=>{ const m=db.motion.identity.find(p.sender); db.motion.identity.update({...m,x,z}) }
const shots=()=>[...db.projectile.iter()].sort((x,y)=>x.id<y.id?-1:1)
const live=()=>shots().filter(s=>!s.stopped)
const tick=()=>{
  clock+=50_000n
  const row=db.shotClock.roomId.find('alpha')
  if (row) api.shotTurn(timer(clock),{clock:row})
}
const height=(x,z)=>{
  const row=db.chunk.key.find('alpha:'+Math.floor(x/survey.size)+':'+Math.floor(z/survey.size))
  return survey.heightAt(survey.surfaceOf(row.payload),x,z)
}
// C, at the start, aims at the slime's middle.
const shoot=()=>{
  const eye=height(0,0)+1.5, sx=slime().x, sy=height(sx,0)+0.9, l=Math.hypot(sx,sy-eye)
  api.shootIntent(c,{sequence:me(c).actionSeq+1,ax:Math.round(sx/l*1000),ay:Math.round((sy-eye)/l*1000),az:0})
}
// A, a cell south of the slime, swings north at it.
const swing=()=>api.swingIntent(a,{sequence:me(a).actionSeq+1,ax:0,az:1_000_000,strafe:0})

api.joinRoom(a,{roomId:'alpha',intent:'host'})
api.joinRoom(c,{roomId:'alpha',intent:'join'})
assert.deepEqual([slime().x,slime().z,slime().health],[2,0,7],'the slime starts east of the start')
goTo(a,-2,0)
wield(c,'bow',1,3); api.setDrawn(c,{drawn:true}); goTo(c,0,0)
wield(a,'sword',0,2); api.setDrawn(a,{drawn:true}); place(a,2,-1)

// An arrow and a crescent released together, both at the slime.
later(); shoot(); swing()
let [arrow,crescent]=shots()
assert.deepEqual(shots().map(s=>s.kind),[arrow.kind,'crescent'],'two shots in flight in one room')
assert.notEqual(arrow.kind,'crescent')
assert.deepEqual([arrow.until,crescent.until],[0n,100_000n],'each with its own bound')
assert.deepEqual([db.flight.count(),db.crescent.count()],[2,1],'one flight row each, a crescent row for the crescent only')
// First tick: the crescent's front (0.75 out) reaches the slime's circle
// (0.6); the arrow is still on its way.
tick()
assert.equal(slime().health,6,'the crescent lands first')
assert.deepEqual(live().map(s=>s.kind),[arrow.kind],'the crescent stopped on its only target, the arrow flies on')
crescent=db.projectile.id.find(crescent.id)
assert.deepEqual([crescent.hits,crescent.stopped,crescent.stuck],[1,40_000n,false],'stopped at the slime, Pierce 0')
assert.deepEqual([db.swing.identity.find(a.sender).reason,db.swing.identity.find(a.sender).hits],['pierce',1])
// A player who joins mid-flight sees both shots, stopped and flying.
api.joinRoom(d,{roomId:'alpha',intent:'join'})
assert.deepEqual(api.projectilesInMyRoom(d).map(s=>[s.kind,s.stopped>0n]),[[arrow.kind,false],['crescent',true]],'a late joiner sees both')
for (let i=0; i<3 && live().length; i++) tick()
arrow=db.projectile.id.find(arrow.id)
assert.equal(slime().health,5,'then the arrow, once')
assert.deepEqual([arrow.hits,arrow.stuck,arrow.stopped>0n],[1,false,true],'the arrow stopped in the slime')
assert.deepEqual([db.flight.id.find(arrow.id).struck,db.flight.id.find(crescent.id).struck],['creature','creature'])
// Overlapping the slime for more ticks lands nothing more, and both are
// cleared away 300 ms after they stopped, the clock with them.
for (let i=0; i<10; i++) tick()
assert.equal(slime().health,5,'each shot met the slime once')
assert.deepEqual([shots().length,db.flight.count(),db.crescent.count()],[0,0,0],'all cleared away')
assert.equal(db.shotClock.roomId.find('alpha'),undefined,'the clock stops')

// Again, but A leaves before the first tick: the crescent goes with them
// and lands nothing; C's arrow flying beside it still lands.
later(2_000_000n); shoot(); swing()
;[arrow,crescent]=shots()
assert.deepEqual(shots().map(s=>s.kind),[arrow.kind,'crescent'])
api.leave(a)
const lookup=db.player.identity.find
db.player.identity.find=key=>lookup(key)??null
tick()
db.player.identity.find=lookup
crescent=db.projectile.id.find(crescent.id)
assert.deepEqual([crescent.hits,crescent.stopped>0n],[0,true],'the crescent stopped without its swinger')
assert.equal(slime().health,5,'and landed nothing')
for (let i=0; i<3 && live().length; i++) tick()
assert.equal(slime().health,4,'the arrow still lands')
for (let i=0; i<10; i++) tick()
assert.deepEqual([shots().length,db.flight.count(),db.crescent.count(),db.shotClock.count()],[0,0,0,0],'all cleared away again')

// Saves and rolling updates: a piercing shot already in flight, with the slime
// among whom it met as flight rows have always named it ('creature', or
// '~creature' passed through), is picked up inside the slime. It isn't asked
// about again, nor counted, and the shot flies on; one that hasn't met it hits.
api.joinRoom(a,{roomId:'alpha',intent:'resume'})
place(a,2,-1)
for (const kind of [arrow.kind,'crescent']) for (const struck of ['creature','~creature','']) {
  later(2_000_000n)
  db.entity.roomId.update({...slime(),health:7})
  if (kind==='crescent') swing(); else shoot()
  const shot=shots().at(-1); assert.equal(shot.kind,kind)
  // The arrow set down in the slime, so the next tick starts inside it.
  const at=kind==='crescent' ? {} : {x:slime().x-0.2,y:height(slime().x,0)+0.9,vy:0}
  const hits=struck==='creature' ? 1 : 0
  db.projectile.id.update({...shot,...at,hits})
  db.flight.id.update({...db.flight.id.find(shot.id),pierce:3,struck})
  tick()
  const flight=db.flight.id.find(shot.id), now=db.projectile.id.find(shot.id), what=kind+' with "'+struck+'"'
  assert.deepEqual([slime().health<7,now.hits,flight.struck],[!struck,struck ? hits : 1,struck||'creature'],what)
  for (let i=0; i<10; i++) tick()
  assert.equal(slime().health<7,!struck,what+', to its end')
  for (let i=0; i<40; i++) tick()
  assert.equal(shots().length,0,'cleared away')
}

console.log('PASS projectile: one lifecycle (window, order, each target once, Pierce stops on its last, pass-through marked, the shape\'s own stop, never at 0, expiry); an arrow and a crescent in one room each land once and stop as their kind does, a late joiner sees both, a leaving swinger takes only their crescent, all cleared and the clock stops')
