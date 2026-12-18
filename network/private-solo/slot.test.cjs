'use strict'
// Compile slot.ts alone to a temporary CommonJS output directory, then:
// node network/private-solo/slot.test.cjs /absolute/path/to/slot.js
const test = require('node:test')
const assert = require('node:assert/strict')
const {planSlot} = require(process.argv[2])

const ctx = {
  boundOwner:'a'.repeat(64), verifiedOwner:'a'.repeat(64), moduleSha256:'b'.repeat(64),
  roomId:'solo', seed:17, connection:'one', freshProvision:false,
  turnMicros:1_000_000n, now:5_000_000n,
  validEncounter:({player,entity}) => player.x < 10 && entity.x < 10 &&
    (player.loadout === 0 ? player.equipment === '' : player.equipment === 'heavy')
}
const initial = {
  player:{x:2,y:2,health:3,loadout:0,equipment:'',manualEquipment:false,actionSeq:0},
  entity:{x:3,y:2,health:3,revision:1}, counterPending:false
}
const create = {kind:'create', initial}
const fresh = {...ctx,freshProvision:true}
const active = planSlot(undefined,fresh,create).slot
const live = {
  player:{x:4,y:3,health:2,loadout:1,equipment:'heavy',manualEquipment:true,actionSeq:9},
  entity:{x:4,y:4,health:1,revision:7}, counterPending:true, readyAt:ctx.now+350_000n
}
const suspend = {kind:'suspend',generation:1n,live}
const paused = planSlot(active,ctx,suspend).slot
const reopen = {...ctx,connection:'two',now:ctx.now+86_400_000_000n}
const resume = {kind:'resume',generation:2n}

function reject(slot, context, request) {
  const before = structuredClone([slot,request])
  assert.equal(planSlot(slot,context,request),undefined)
  assert.deepEqual([slot,request],before)
}

test('only trusted fresh provisioning can create; no replacement or first-connection claim', () => {
  assert.equal(active.generation,1n)
  reject(undefined,ctx,create)
  reject(active,fresh,create)
  reject(paused,fresh,create)
  reject(undefined,reopen,resume)
  reject(paused,{...reopen,validEncounter:undefined},resume)
  reject(paused,{...reopen,connection:''},resume)
  for (const verifiedOwner of [undefined,'','c'.repeat(64)]) {
    reject(undefined,{...fresh,verifiedOwner},create)
    reject(active,{...ctx,verifiedOwner},suspend)
    reject(paused,{...reopen,verifiedOwner},resume)
  }
  reject(undefined,{...fresh,verifiedOwner:'bad',boundOwner:'bad'},create)
  reject(active,{...ctx,connection:'other'},suspend)
  const other = 'd'.repeat(64)
  reject(paused,{...reopen,boundOwner:other,verifiedOwner:other},resume)
})

test('pause snapshots real rows by value; restart after a day preserves remaining recovery', () => {
  const rows = structuredClone(live)
  const stop = planSlot(active,ctx,{...suspend,live:rows})
  assert.deepEqual([stop.clock,stop.armedAt,stop.live],[null,null,null])
  assert.equal(stop.slot.recovery,350_000n)
  assert.ok(!('connection' in stop.slot))
  rows.player.health = rows.entity.health = 0
  assert.deepEqual(stop.slot,paused)
  const start = planSlot(stop.slot,reopen,resume)
  assert.deepEqual(start.live,{...live,readyAt:reopen.now+350_000n})
  assert.equal(start.slot.connection,'two')
  assert.equal(start.clock,ctx.turnMicros)
  assert.equal(start.armedAt,reopen.now)
  start.live.player.x++
  start.live.entity.revision++
  assert.deepEqual(stop.slot,paused)
})

test('transaction abort preserves slot; retry consumes exactly once; stale generations rejected', () => {
  let stored = structuredClone(paused), starts = 0
  function attempt(commit) {
    const plan = planSlot(stored,reopen,resume)
    if (!plan || !commit) return
    stored = plan.slot
    if (plan.clock) starts++
  }
  attempt(false)
  assert.deepEqual(stored,paused)
  assert.equal(starts,0)
  attempt(true)
  attempt(true)
  assert.equal(starts,1)
  reject(stored,reopen,{...resume,generation:3n})
  reject(stored,reopen,suspend)
  reject(paused,ctx,suspend)
  const again = planSlot(stored,reopen,{...suspend,generation:3n,live:{...live,readyAt:reopen.now}}).slot
  reject(again,reopen,resume)
  assert.equal(again.generation,4n)
})

test('incompatibility, bad rows and invalid tile fail closed without relocation', () => {
  for (const changes of [
    {version:2}, {moduleSha256:'c'.repeat(64)}, {roomId:'other'}, {seed:18},
    {generation:1n}, {recovery:-1n}, {recovery:2n**64n-1n}, {saved:undefined},
    {saved:{...live,entity:undefined}}, {saved:{...live,entity:{...live.entity,health:0}}}
  ]) reject({...paused,...changes},reopen,resume)
  for (const changes of [{x:10},{y:4},{equipment:''},{actionSeq:-1},{manualEquipment:null}]) {
    const saved = {...paused.saved,player:{...live.player,...changes}}
    reject({...paused,saved},reopen,resume)
  }
  reject(active,ctx,{...suspend,live:{...live,readyAt:-1n}})
})

test('defeated entity stays defeated; no new clock, counter or negative recovery', () => {
  const finished = {...live,entity:{...live.entity,health:0},counterPending:false,readyAt:0n}
  const stop = planSlot(active,ctx,{...suspend,live:finished})
  const start = planSlot(stop.slot,reopen,resume)
  assert.deepEqual(start.live,{...finished,readyAt:reopen.now})
  assert.equal(start.armedAt,null)
  assert.equal(start.clock,null)
})
