// Players, a creature and combat on the world server, using the module's real
// reducers and views with in-memory tables. Builds its own module copy with
// fixtures/duel-rules.ts as the game's rules, and type-checks the whole module
// with them as the real build does; needs no server build.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/combat.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'combat-'))
fs.mkdirSync(out+'/src')
for (const f of ['index','survey','structures','terrain','dungeon','layouts']) fs.copyFileSync(path.join(world,f+'.ts'),path.join(out,'src',f+'.ts'))
fs.copyFileSync(path.join(world,'fixtures/duel-rules.ts'),out+'/src/rules.ts')
const tiles=fs.readFileSync(path.join(world,'../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/Tiles.json'))
const hash=require('node:crypto').createHash('sha256').update(tiles).digest('hex')
fs.writeFileSync(out+'/src/catalog.ts','export const hash='+JSON.stringify(hash)+';\nexport const catalog='+JSON.stringify(JSON.parse(tiles))+';\n')
const program=ts.createProgram([out+'/src/survey.ts',out+'/src/rules.ts'],{strict:true,skipLibCheck:true,
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
// The whole module must also compile with these rules, as the real build does
// (tsconfig.json's options, the SDK's types), so a game may leave out optional hooks.
const sdk=process.env.STATIC_VOID_SDK_ROOT||(process.env.NODE_PATH||'').split(path.delimiter)[0]
assert.ok(sdk&&fs.existsSync(path.join(sdk,'spacetimedb')),'set STATIC_VOID_SDK_ROOT or NODE_PATH to the locked dependencies')
fs.symlinkSync(sdk,out+'/node_modules','dir')
const moduleCheck=ts.createProgram([out+'/src/index.ts'],{strict:true,skipLibCheck:true,noEmit:true,isolatedModules:true,
  target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  lib:['lib.es2021.d.ts','lib.dom.d.ts']})
const moduleErrors=ts.getPreEmitDiagnostics(moduleCheck)
assert.equal(moduleErrors.length,0,ts.formatDiagnostics(moduleErrors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))

const {api,client,timer,db}=require('./test-module.cjs')(out)
// Identities compare with isEqual, as SpacetimeDB's do.
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this}}
const a=client(id('A')), b=client(id('B')), c=client(id('C'))
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const me=p=>db.player.identity.find(p.sender)
const slime=room=>db.entity.roomId.find(room)
const act=(p,choice)=>api.actionIntent(p,{sequence:me(p).actionSeq+1,choice})
const turn=micros=>api.entityTurn(timer(micros),{clock:db.entityClock.roomId.find('alpha')})

api.joinRoom(a,{roomId:'alpha',intent:'host'})
const spawned=slime('alpha')
assert.ok(spawned && spawned.health===2 && spawned.z===0 && spawned.x>=2,'creature placed east of the start')
assert.deepEqual({...me(a),identity:'A'},{identity:'A',roomId:'alpha',x:0,z:0,health:2,loadout:0,equipment:'',actionSeq:0,manualEquipment:false})
assert.ok(db.entityClock.roomId.find('alpha'),'a live creature with a live player runs a clock')
api.joinRoom(b,{roomId:'alpha',intent:'join'})
api.joinRoom(c,{roomId:'beta',intent:'host'})
assert.equal(api.playersInMyRoom(a).length,2)
assert.deepEqual(api.playersInMyRoom(c).map(p=>p.identity),[ids.C])
assert.deepEqual(api.entityInMyRoom(a),[slime('alpha')])
assert.deepEqual(api.entityInMyRoom(c),[slime('beta')])
assert.equal(api.playersInMyRoom(a).some(p=>'connection' in p || 'joinId' in p || 'readyAt' in p),false)

// Pick a loadout, then walk up to the creature. Its cell is never enterable.
act(a,1)
assert.equal(me(a).loadout,1); assert.equal(me(a).equipment,'sword')
let clock=0n
for (let x=1; x<spawned.x; x++) { at(a,clock+=100000n); api.moveIntent(a,{dx:1,dy:0}) }
assert.equal(me(a).x,spawned.x-1)
assert.equal(db.explorer.identity.find(a.sender).x,me(a).x,'explorer and player rows agree')
at(a,clock+=100000n)
assert.throws(()=>api.moveIntent(a,{dx:1,dy:0}),/Blocked cell/)

// Hit it: a reaction arms, the next turn counters, recovery spends time.
act(a,0)
assert.equal(slime('alpha').health,1)
assert.equal(slime('alpha').revision,spawned.revision+1)
assert.ok(db.reaction.roomId.find('alpha'))
const seq=me(a).actionSeq
act(a,0) // still recovering: the sequence advances, the creature doesn't
assert.equal(slime('alpha').health,1); assert.equal(me(a).actionSeq,seq+1)
turn(clock+1n)
assert.equal(me(a).health,1); assert.equal(db.reaction.roomId.find('alpha'),undefined)
act(a,4); assert.equal(me(a).equipment,'bow'); assert.equal(me(a).manualEquipment,true)
at(a,clock+=1_000_000n)
act(a,0)
assert.equal(slime('alpha').health,0)
assert.equal(db.entityClock.roomId.find('alpha'),undefined,'a defeated creature stops its clock')

// Choices need a live creature. A new one replaces the defeated one, and
// equipment picked by choice sticks.
const idle=me(a).actionSeq
act(a,4); assert.equal(me(a).actionSeq,idle)
act(a,11)
assert.equal(slime('alpha').health,2); assert.ok(db.entityClock.roomId.find('alpha'))
assert.equal(me(a).equipment,'bow')

// The creature walks toward a player who isn't adjacent, never onto anyone.
at(a,clock+=100000n); api.moveIntent(a,{dx:-1,dy:0})
at(a,clock+=100000n); api.moveIntent(a,{dx:-1,dy:0})
const before=slime('alpha')
turn(clock+=1_000_000n)
assert.equal(Math.abs(slime('alpha').x-before.x)+Math.abs(slime('alpha').z-before.z),1)
assert.equal(api.playersInMyRoom(a).some(p=>p.x===slime('alpha').x&&p.z===slime('alpha').z),false)

// Downed players can't move; recovery stands them up on a free cell near the start.
db.player.identity.update({...me(a),health:0})
at(a,clock+=100000n)
assert.throws(()=>api.moveIntent(a,{dx:-1,dy:0}),/Downed/)
act(a,10)
assert.equal(me(a).health,2)
assert.deepEqual([me(a).x,me(a).z],[db.explorer.identity.find(a.sender).x,db.explorer.identity.find(a.sender).z])
assert.equal(api.playersInMyRoom(a).filter(p=>p.x===me(a).x&&p.z===me(a).z).length,1,'recovery avoids occupied cells')

// Leaving removes the player row; the last one out stops the clock.
api.leave(b); assert.equal(me(b),undefined)
const leftA={...me(a)}, readyA=db.explorer.identity.find(a.sender).readyAt
api.leave(a)
assert.equal(db.entityClock.roomId.find('alpha'),undefined)
assert.equal(api.playersInMyRoom(c).length,1)

// Resume: a returning player starts where they left off, with their state.
const again=(name,micros)=>{const p=client(id(name)); at(p,micros); return p}
assert.throws(()=>api.joinRoom(again('D',2n),{roomId:'alpha',intent:'resume'}),/Unavailable/)
assert.throws(()=>api.joinRoom(again('A',clock),{roomId:'beta',intent:'resume'}),/Unavailable/)
const a2=again('A',clock+1n)
api.joinRoom(a2,{roomId:'alpha',intent:'resume'})
assert.deepEqual(me(a2),leftA)
assert.equal(db.explorer.identity.find(a2.sender).readyAt,readyA)
assert.deepEqual([db.explorer.identity.find(a2.sender).x,db.explorer.identity.find(a2.sender).z],[leftA.x,leftA.z])
assert.equal(db.lastTile.identity.find(ids.A),undefined,'a resume uses up the saved place')
assert.ok(db.entityClock.roomId.find('alpha'),'a resumed player restarts the live creature')
assert.throws(()=>api.joinRoom(again('A',clock+2n),{roomId:'alpha',intent:'resume'}),/Already active/)

// Someone now stands on the saved cell: take the nearest free one.
const savedB=db.lastTile.identity.find(ids.B)
db.player.identity.update({...me(a2),x:savedB.x,z:savedB.z})
const b2=again('B',2n)
api.joinRoom(b2,{roomId:'alpha',intent:'resume'})
assert.equal(Math.abs(me(b2).x-savedB.x)+Math.abs(me(b2).z-savedB.z),1)
assert.deepEqual([db.explorer.identity.find(b2.sender).x,db.explorer.identity.find(b2.sender).z],[me(b2).x,me(b2).z])
db.player.identity.update({...me(a2),x:leftA.x,z:leftA.z})

// Joining again keeps state too, but starts at the origin.
act(b2,1); assert.equal(me(b2).loadout,1)
at(b2,3n); api.leave(b2)
const b3=again('B',4n)
api.joinRoom(b3,{roomId:'alpha',intent:'join'})
assert.deepEqual([me(b3).x,me(b3).z,me(b3).loadout,me(b3).equipment],[0,0,1,'sword'])

// Automatic gear is worked out again on resume, for where everyone stands now.
// Stand in for gear that B's rules picked while the creature was beside them.
at(b3,5n); api.leave(b3)
assert.equal(db.lastTile.identity.find(ids.B).manualEquipment,false)
db.lastTile.identity.update({...db.lastTile.identity.find(ids.B),equipment:'drawn sword'})
const b4=again('B',6n)
api.joinRoom(b4,{roomId:'alpha',intent:'resume'})
assert.deepEqual([me(b4).loadout,me(b4).equipment,me(b4).manualEquipment],[1,'sword',false])
assert.deepEqual([me(a2).equipment,me(a2).manualEquipment],['bow',true],'gear picked by choice stays as it was')

// A saved place lasts ten minutes.
at(b4,7n); api.leave(b4)
assert.throws(()=>api.joinRoom(again('B',7n+600_000_000n),{roomId:'alpha',intent:'resume'}),/Unavailable/)

// At most 64 saved places: the one closest to expiring makes room.
assert.equal(db.lastTile.count(),1)
for (let i=0; i<63; i++) db.lastTile.insert({...leftA,identity:id('X'+i),until:1_000_000_000n+BigInt(i)})
const oldest=[...db.lastTile.iter()].reduce((x,y)=>x.until<=y.until?x:y).identity
at(a2,clock+=1n); api.leave(a2)
assert.equal(db.lastTile.count(),64)
assert.equal(db.lastTile.identity.find(oldest),undefined)
assert.ok(db.lastTile.identity.find(ids.A))

// A new host starts the room over and forgets everyone's saved place.
api.joinRoom(again('E',clock+1n),{roomId:'alpha',intent:'host'})
assert.equal([...db.lastTile.iter()].some(r=>r.roomId==='alpha'),false)
assert.throws(()=>api.joinRoom(again('A',clock+2n),{roomId:'alpha',intent:'resume'}),/Unavailable/)
console.log('PASS loadout, approach, hit, counter, recovery time, defeat, next creature, chase, downed and recover, leave, resume')
