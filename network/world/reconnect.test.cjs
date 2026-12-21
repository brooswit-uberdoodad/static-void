// A player's own connections, using the module's real reducers with in-memory
// tables: a closed tab whose disconnect never arrived, a reopened tab, "Play in
// this tab" over a live one, and an old connection's late disconnect.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/reconnect.test.cjs
// The in-memory tables have no transactions: a refused join here keeps what it
// did before throwing, where SpacetimeDB rolls it back. The cases below only
// rely on what a refusal leaves when it throws before writing anything.
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname
const out=fs.mkdtempSync(path.join(os.tmpdir(),'reconnect-'))
require('./stage.cjs').stage(out,{rules:path.join(world,'fixtures/duel-rules.ts')})
const program=ts.createProgram([out+'/src/survey.ts',out+'/src/walk.ts',out+'/src/items.ts',out+'/src/rules.ts'],{strict:true,skipLibCheck:true,
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()

const {api,client,db}=require('./test-module.cjs')(out)
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
let clock=1_000_000n
// A new connection (a tab) of the named player, at the current time.
const tab=name=>{const p=client(id(name)); p.timestamp.microsSinceUnixEpoch=clock; return p}
const at=(p,micros)=>{p.timestamp.microsSinceUnixEpoch=micros}
const later=(micros,...tabs)=>{clock+=micros; for(const p of tabs) at(p,clock)}
const me=p=>db.player.identity.find(p.sender)
const lease=p=>db.explorer.identity.find(p.sender)
const join=(p,intent)=>api.joinRoom(p,{roomId:'alpha',intent})
const act=(p,choice)=>api.actionIntent(p,{sequence:me(p).actionSeq+1,choice})
const step=p=>{later(200_000n,p); api.moveIntent(p,{dx:0,dy:1})}
const bound=(p)=>lease(p)?.connection===p.connectionId

// 1. A closed tab whose disconnect arrived: the reopened tab resumes in place.
const a1=tab('A')
join(a1,'host')
act(a1,1)
step(a1); step(a1)
const placeA={...me(a1)}
api.leave(a1)
assert.equal(lease(a1),undefined)
later(1_000_000n)
const a2=tab('A')
join(a2,'resume')
assert.deepEqual(me(a2),placeA,'a reopened tab resumes where the closed one stood')
assert(bound(a2))

// 2. A closed tab whose disconnect never arrived. While it might still be
// live, a second tab is told so; once it has been silent for 90 s it is let go
// as if it had disconnected, and the player resumes with their state.
step(a2)
const placeA2={...me(a2)}
later(60_000_000n)
const a3=tab('A')
assert.throws(()=>join(a3,'resume'),/Already active/)
assert(bound(a2),'a refused tab changes nothing')
later(31_000_000n,a3)
join(a3,'resume')
assert.deepEqual(me(a3),placeA2,'the player comes back on their cell with their loadout')
assert(bound(a3))
// The silent tab's disconnect arrives late: it must not remove the new tab.
api.leave(a2)
assert(bound(a3),'a late disconnect from the old connection leaves the new one')
assert.deepEqual(me(a3),placeA2)
assert.throws(()=>api.heartbeat(a2,{}),/Replaced/)
assert.throws(()=>api.moveIntent(a2,{dx:0,dy:1}))

// 3. Heartbeats keep a live tab live: ten minutes on, a second tab is still refused.
for(let i=0;i<20;i++){later(30_000_000n,a3); api.heartbeat(a3,{})}
const a4=tab('A')
assert.throws(()=>join(a4,'resume'),/Already active/)
assert.throws(()=>join(a4,'host'),/Already active/,'Host does not wedge a live tab')

// 4. "Play in this tab" over a live tab replaces only that player's connection.
const b1=tab('B')
join(b1,'join')
step(b1)
const rowsB={player:{...me(b1)},lease:{...lease(b1)},motion:{...db.motion.identity.find(b1.sender)}}
const placeA3={...me(a3)}
later(1_000_000n,a4)
api.playHere(a4,{roomId:'alpha'})
assert(bound(a4),'this tab now plays the player')
assert.deepEqual(me(a4),placeA3,'where they stood, with their state')
assert.deepEqual({player:me(b1),lease:lease(b1),motion:db.motion.identity.find(b1.sender)},rowsB,'the other player is untouched')
assert.throws(()=>api.heartbeat(a3,{}),/Replaced/,'the old tab learns it was replaced')
assert.throws(()=>api.moveIntent(a3,{dx:0,dy:1}),'the old tab can no longer move the player')
api.leave(a3)
assert(bound(a4),'the replaced tab closing later leaves the new one')
api.heartbeat(a4,{})
api.heartbeat(b1,{})
const here={...me(a4)}
api.playHere(a4,{roomId:'alpha'})
assert(bound(a4)&&me(a4).z===here.z,'asking again from the bound tab changes nothing')

// 5. An active room is kept: with someone else in it, a silent own tab is
// let go and the player joins again beside them; the other player is untouched.
later(91_000_000n,a4,b1)
api.heartbeat(b1,{})
const keptB={player:{...me(b1)},lease:{...lease(b1)}}
const a5=tab('A')
join(a5,'join')
assert(bound(a5))
assert.deepEqual([me(a5).x,me(a5).z,me(a5).loadout],[0,0,1],'Join keeps their state and starts at the origin')
assert.deepEqual({player:me(b1),lease:lease(b1)},keptB,'the other player is untouched')
api.leave(a4)
assert(bound(a5))

// 6. Host starts a fresh session when the room is empty apart from the
// player's own silent tab: a new creature and no saved places.
api.leave(b1)
later(91_000_000n,a5)
const creature={...db.entity.roomId.find('alpha')}
const a6=tab('A')
join(a6,'host')
assert(bound(a6))
assert.deepEqual([me(a6).x,me(a6).z],[0,0],'a fresh host starts at the origin')
assert.equal(db.entity.roomId.find('alpha').revision,creature.revision+1,'with a fresh creature')
assert.equal([...db.lastTile.iter()].filter(r=>r.roomId==='alpha').length,0,'and no saved places')
api.leave(a5)
assert(bound(a6),'the old tab closing later leaves the new host')

// 7. A join row from before this change has no heartbeat: it reads as silent.
db.presence.identity.delete(ids.A)
const a7=tab('A')
join(a7,'resume')
assert(bound(a7))
api.leave(a6)
assert(bound(a7))

// 8. Host still refuses a room with another player in it, silent own tab or
// not (last: these tables don't roll back the refused join).
const b2=tab('B')
join(b2,'join')
later(91_000_000n,b2)
api.heartbeat(b2,{})
const a8=tab('A')
assert.throws(()=>join(a8,'host'),/Unavailable/)
assert(bound(b2)&&me(b2).health>0,'the other player stays in the room')
api.leave(b2)
assert.equal(lease(b2),undefined)
console.log('PASS reopened tab resumes, silent tab let go after 90 s, late disconnect keeps the new tab, Play in this tab replaces only that player, active room kept, Host fresh when empty')
