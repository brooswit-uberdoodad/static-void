// Weapons only from kits (rules.kitsOnly) on the world server, with the
// module's real reducers over in-memory tables. Builds its own module copy
// with fixtures/kit-rules.ts as the game's rules and type-checks the whole
// module with them, as the real build does; needs no server build.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/kits.test.cjs
// The regression: a player who picked an old loadout weapon (a manual
// equipment row) leaves and resumes inside the ten minutes the room keeps
// them. In a kits-only game that row attacks and shoots with nothing, and its
// empty hands mantle; a real drawn kit attacks, shoots and keeps the hands
// off the ledge. Loadout games keep working (items, shooting, combat tests).
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'kits-'))
require('./stage.cjs').stage(out,{rules:path.join(world,'fixtures/kit-rules.ts')})
const format=errors=>ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'})
const program=ts.createProgram(['survey','walk','items','arrow','rules'].map(f=>out+'/src/'+f+'.ts'),{strict:true,skipLibCheck:true,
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

const {api,client,db,rules,walk}=require('./test-module.cjs')(out)
assert.equal(rules.kitsOnly,true)
// Whether the hands were free on the walker's last stepIntent tick: the
// reducer hands it to walk.move, so watch that call.
let handsSeen
const move=walk.move
walk.move=(...args)=>{handsSeen=args[6]; return move(...args)}

const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const me=p=>db.player.identity.find(p.sender)
const slime=()=>db.entity.roomId.find('alpha')
const stance=p=>db.stance.identity.find(p.sender)
const shots=()=>[...db.projectile.iter()].filter(s=>s.roomId==='alpha')
let clock=0n
const tick=p=>{clock+=1_000_000n; p.timestamp.microsSinceUnixEpoch=clock}
const act=(p,choice)=>{tick(p); api.actionIntent(p,{sequence:me(p).actionSeq+1,choice})}
const shoot=p=>{tick(p); api.shootIntent(p,{sequence:me(p).actionSeq+1,ax:1000,ay:0,az:0})}
let sequence=0
const step=(p,act)=>{tick(p); api.stepIntent(p,{sequence:++sequence,mx:0,mz:0,act})}
function goTo(p,x,z) {
  while (me(p).x!==x||me(p).z!==z) {
    tick(p)
    const dx=Math.sign(x-me(p).x)
    api.moveIntent(p,dx?{dx,dy:0}:{dx:0,dy:Math.sign(z-me(p).z)})
  }
}
const nextToSlime=p=>goTo(p,slime().x-1,0)
// A three-cube wall east of the walker, by a jump toward it with Space held on:
// free hands catch its top and hang there, however long that press lasts, and
// climb onto it on a fresh press; busy ones do neither.
const three=(x,z)=>x>=-6&&x<=12&&z>=-6&&z<=6?{base:0,spans:x>=2?[{lo:0,hi:3}]:[]}:undefined
const climb=hands=>{
  let w={x:1.5-walk.RADIUS,z:0,y:0,vy:0,crouch:false,grip:0}
  const press=()=>{
    w=move(w,1000,0,walk.JUMP|walk.HOLD,()=>false,three,hands)
    for (let i=0; i<40; i++) w=move(w,1000,0,walk.HOLD,()=>false,three,hands)
    return {y:w.y,hanging:walk.hanging(w.grip??0)}
  }
  const held=press()
  // Let go for a tick, then press again.
  w=move(w,1000,0,0,()=>false,three,hands)
  return {held,fresh:press()}
}
const free=climb(true)
assert.equal(free.held.hanging,true,'a held press settles into the hang')
assert(free.held.y>0&&free.held.y<3,'below the top: '+free.held.y)
assert.deepEqual(free.fresh,{y:3,hanging:false},'and a fresh one climbs onto the wall')
assert.deepEqual(climb(false),{held:{y:0,hanging:false},fresh:{y:0,hanging:false}},'busy hands stay on the ground')

// A new player: loadout and equipment picks do nothing in a kits-only game.
const a=client(id('A'))
api.joinRoom(a,{roomId:'alpha',intent:'host'})
act(a,1)
assert.deepEqual([me(a).loadout,me(a).manualEquipment,me(a).equipment],[0,false,''],'no loadout pick')

// The legacy row: a player who picked the old loadout and a bow, as rooms from
// before kitsOnly kept them. They leave; the room remembers them for a resume.
nextToSlime(a)
db.player.identity.update({...me(a),loadout:1,manualEquipment:true,equipment:'bow'})
api.leave(a)
assert.equal(db.lastTile.identity.find(ids.A).manualEquipment,true,'the room kept the old choice')
const a2=client(id('A'))
api.joinRoom(a2,{roomId:'alpha',intent:'resume'})
assert.deepEqual([me(a2).loadout,me(a2).manualEquipment],[1,true],'the old choice came back')
assert.equal(me(a2).equipment,'','but the room sees no equipment')
assert.equal(stance(a2).handsFree,true,'and the hands are empty')

// Even with the old equipment string still on the row, empty hands neither
// attack nor shoot.
nextToSlime(a2)
db.player.identity.update({...me(a2),equipment:'bow'})
const health=slime().health
act(a2,0)
assert.equal(slime().health,health,'no attack from the old loadout')
shoot(a2)
assert.equal(shots().length,0,'no arrow from the old bow')
act(a2,4)
assert.equal(me(a2).equipment,'bow','no equipment pick either')
// Loadout games still use it: the same row, without kitsOnly, attacks and shoots.
rules.kitsOnly=false
act(a2,0)
assert.equal(slime().health,health-1,'a loadout game attacks with the loadout')
shoot(a2)
assert.equal(shots().length,1,'and shoots the loadout bow')
rules.kitsOnly=true
for (const s of shots()) db.projectile.delete(s)
const before=slime().health
// The empty hands go to the walk as free, so the mantle goes up.
step(a2,0)
assert.equal(handsSeen,true,'empty hands are free for the mantle')

// A real kit: pick up the sword, put it in kit 0, draw it. It attacks, and
// the hands are busy for the mantle.
const sword=[...db.item.iter()].find(i=>i.def==='sword'&&i.z===1)
goTo(a2,sword.x,sword.z)
api.pickUp(a2,{itemId:sword.id})
api.moveItem(a2,{itemId:sword.id,to:'kit0.mainHand'})
api.setDrawn(a2,{drawn:true})
assert.equal(stance(a2).handsFree,false)
nextToSlime(a2)
act(a2,0)
assert.equal(slime().health,before-1,'the drawn sword attacks')
step(a2,0)
assert.equal(handsSeen,false,'a drawn sword keeps the hands off the ledge')
// The bow in kit 1, drawn: it shoots.
const bow=[...db.item.iter()].find(i=>i.def==='bow')
goTo(a2,bow.x,bow.z)
api.pickUp(a2,{itemId:bow.id})
api.moveItem(a2,{itemId:bow.id,to:'kit1.mainHand'})
api.setKit(a2,{kit:1})
assert.deepEqual([stance(a2).activeKit,stance(a2).drawn,stance(a2).handsFree],[1,true,false])
shoot(a2)
assert.equal(shots().length,1,'the drawn bow shoots')
// Holstered, nothing fights and the hands are free again.
api.setDrawn(a2,{drawn:false})
assert.equal(stance(a2).handsFree,false)
api.moveItem(a2,{itemId:bow.id,to:"pack:0"})
nextToSlime(a2)
const after=slime().health
act(a2,0)
assert.equal(slime().health,after,'an empty kit does not attack')
step(a2,0)
assert.equal(handsSeen,true,'empty selected kit, the hands are free')

console.log('PASS kits: kits-only ignores loadout picks, a legacy manual-equipment resume shows no equipment, ' +
  'attacks and shoots with nothing and mantles with free hands, loadout games still use it, ' +
  'a drawn kit sword attacks and blocks the mantle, a drawn kit bow shoots, empty kit does neither')
