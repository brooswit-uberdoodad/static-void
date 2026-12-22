// impact.ts on its own: the reaction transition table, rolls, the health
// share, recovery windows, the Bash numbers and its reach.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/impact.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const ts=require('typescript')

const lib={}
new Function('require','exports',ts.transpileModule(fs.readFileSync(path.join(__dirname,'impact.ts'),'utf8'),
  {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{throw Error('imports '+id)},lib)
const {transition,transitions,ratio,checkOdds,roll,checkDurations,defaultDurations,active,apply,stateOf,
  knocksBack,putsDown,checkFall,fallDamage,checkBash,defaultBash,bashKind,inFront,awayStep}=lib

// The table, every cell, as John set it out.
const want={
  normal:   {none:'normal',    flinch:'flinch',    stagger:'stagger',   knockdown:'knockdown'},
  flinch:   {none:'flinch',    flinch:'stagger',   stagger:'knockdown', knockdown:'knockdown'},
  stagger:  {none:'stagger',   flinch:'stagger',   stagger:'knockdown', knockdown:'knockdown'},
  knockdown:{none:'knockdown', flinch:'knockdown', stagger:'knockdown', knockdown:'knockdown'},
}
assert.deepEqual(transitions,want)
const order={normal:0,flinch:1,stagger:2,knockdown:3}
for (const from of Object.keys(want)) for (const r of Object.keys(want.normal)) {
  const to=transition(from,r)
  assert.ok(order[to]>=order[from],from+' + '+r+' never downgrades')
  if (r==='none') assert.equal(to,from,'no reaction changes nothing')
}
assert.equal(stateOf('stagger'),'stagger'); assert.equal(stateOf('toString'),'normal'); assert.equal(stateOf(''),'normal')
assert.ok(knocksBack('stagger')&&!knocksBack('flinch')&&!knocksBack('knockdown'))
assert.ok(putsDown('knockdown')&&!putsDown('stagger'))

// Damage over current health, not maximum.
assert.equal(ratio(3,6),0.5); assert.equal(ratio(3,3),1); assert.equal(ratio(9,3),1)
assert.equal(ratio(0,5),0); assert.equal(ratio(2,0),0); assert.equal(ratio(NaN,4),0)

// Odds are checked; a bad set means no reaction.
assert.deepEqual(checkOdds({flinch:.5}),{flinch:.5,stagger:0,knockdown:0})
for (const bad of [{flinch:-.1},{stagger:1.2},{flinch:.6,stagger:.5},{knockdown:NaN}]) assert.equal(checkOdds(bad),undefined)
assert.equal(checkOdds(undefined),undefined)

// The strongest reaction takes the lowest numbers.
const odds=checkOdds({flinch:.3,stagger:.2,knockdown:.1})
assert.deepEqual([0,.05,.12,.28,.32,.58,.62,.99].map(r=>roll(odds,r)),
  ['knockdown','knockdown','stagger','stagger','flinch','flinch','none','none'])
assert.equal(roll(undefined,0),'none'); assert.equal(roll(odds,1),'none'); assert.equal(roll(odds,-1),'none')
// Raising a chance never makes a given number roll something weaker.
const more=checkOdds({flinch:.3,stagger:.2,knockdown:.2})
for (let i=0; i<100; i++) { const r=i/100+.005
  assert.ok(roll(odds,r)==='none'||order[roll(more,r)]>=order[roll(odds,r)],String(r)) }

// Durations: defaults, overrides, bad ones throw.
assert.deepEqual(checkDurations(undefined),defaultDurations)
assert.equal(checkDurations({flinch:1n}).flinch,1n)
for (const bad of [{flinch:0n},{stagger:-1n},{knockdown:20_000_000n},{flinch:5}]) assert.throws(()=>checkDurations(bad))

// Windows: a change starts a new one; an unchanged state keeps its own (what
// a repeated knockdown does is not decided, so it doesn't refresh); after the
// window the normal row applies.
const d={flinch:10n,stagger:20n,knockdown:40n}
let s=apply(undefined,100n,'flinch',d)
assert.deepEqual(s,{state:'flinch',until:110n,changed:true})
assert.equal(active(s,109n),'flinch'); assert.equal(active(s,110n),'normal')
s=apply(s,105n,'flinch',d); assert.deepEqual(s,{state:'stagger',until:125n,changed:true})
assert.deepEqual(apply(s,110n,'flinch',d),{state:'stagger',until:125n,changed:false})
s=apply(s,110n,'knockdown',d); assert.deepEqual(s,{state:'knockdown',until:150n,changed:true})
assert.deepEqual(apply(s,140n,'knockdown',d),{state:'knockdown',until:150n,changed:false})
assert.deepEqual(apply(s,150n,'flinch',d),{state:'flinch',until:160n,changed:true},'after the window: the normal row')
assert.deepEqual(apply(s,150n,'none',d),{state:'normal',until:0n,changed:false})

// What a fall takes: nothing up to safe, the most from full on, never less for
// falling faster; bad numbers throw.
const fall=checkFall({},20)
assert.deepEqual(fall,{safe:10,full:20,damage:3,curve:1})
assert.deepEqual([0,-7.5,5.5,10,11.5,12,14.5,15.5,18.5,20,30].map(v=>fallDamage(fall,v)),[0,0,0,0,0,1,1,2,3,3,3])
for (const f of [{},{safe:0,damage:100},{safe:5,full:12,damage:40,curve:2},{curve:0.5,damage:9},{damage:0}]) {
  const rule=checkFall(f,20)
  let last=0
  for (let v=0;v<=20;v+=0.125) {
    const d=fallDamage(rule,v)
    assert.ok(Number.isInteger(d)&&d>=last&&d<=rule.damage&&(v>rule.safe||d===0)&&(v<rule.full||d===rule.damage),JSON.stringify([f,v,d])); last=d
  }
}
assert.ok(fallDamage(checkFall({damage:100,curve:2},20),15)<fallDamage(checkFall({damage:100},20),15),'a curve over 1 is gentle at first')
for (const bad of [{safe:-1},{safe:20},{safe:NaN},{full:10},{full:21},{full:NaN},{damage:-1},{damage:1.5},{damage:70000},{curve:0},{curve:5},{curve:NaN}])
  assert.throws(()=>checkFall(bad,20),/fall\./,JSON.stringify(bad))

// Bash numbers: defaults, a game's changes, bad ones throw.
assert.deepEqual(checkBash(undefined),defaultBash)
assert.equal(defaultBash.shield.impact,1); assert.equal(defaultBash.kick.impact,2); assert.equal(defaultBash.kick.shove,1)
assert.equal(checkBash({kick:{damage:1}}).kick.damage,1)
assert.equal(checkBash({kick:{damage:1}}).kick.impact,2)
for (const bad of [{kick:{impact:1.5}},{shield:{impact:17}},{kick:{shove:4}},{kick:{reach:0}},{shield:{arc:181}},{kick:{cooldownMicros:-1n}},{kick:{cooldownMicros:5}}])
  assert.throws(()=>checkBash(bad),JSON.stringify(bad,(k,v)=>typeof v==='bigint'?String(v):v))
assert.equal(bashKind(true,true),'shield'); assert.equal(bashKind(true,false),'shield')
assert.equal(bashKind(false,true),'kick'); assert.equal(bashKind(false,false),undefined)

// Reach: in front within the arc and range only.
assert.ok(inFront(0,0,1,0,1,0,1.5,45))
assert.ok(!inFront(0,0,1,0,-1,0,1.5,45),'behind')
assert.ok(!inFront(0,0,1,0,2,0,1.5,45),'too far')
assert.ok(inFront(0,0,1,0,1,1,1.5,45),'45 degrees off is the edge')
assert.ok(!inFront(0,0,1,0,1,1,1.5,40))
assert.ok(inFront(0,0,0,0,0,-1,1.5,10),'no aim: anything in reach')
assert.ok(inFront(0,0,1,0,0,0,1.5,45),'right on top counts')

// Knockback: one cell along the larger axis, away from the hit.
assert.deepEqual(awayStep(0,0,2,0),{x:3,z:0})
assert.deepEqual(awayStep(5,5,5,3),{x:5,z:2})
assert.deepEqual(awayStep(0,0,1,1),{x:2,z:1},'x on a tie')

console.log('PASS impact.ts: transition table (16 cells, never down), health share, odds, rolls, windows (no refresh on repeat), fall numbers, bash numbers and kinds, reach, knockback step')
