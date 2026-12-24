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
const {forceOf,shows,cellsOf,harmOf,escalate,ratio,checkOdds,roll,checkDurations,defaultDurations,active,apply,atLeast,stateOf,
  putsDown,checkFall,fallDamage,checkBash,defaultBash,bashKind,inFront,wayOff}=lib

// A force's own numbers: how it shows and how far it throws, with no end to it.
assert.deepEqual([0,1,2,3,4,5,6].map(f=>[shows(f),cellsOf(f)]),
  [['normal',0],['flinch',0],['stagger',1],['knockdown',2],['knockdown',3],['knockdown',4],['knockdown',5]])
assert.deepEqual([shows(40),cellsOf(40)],['knockdown',39])
// What it rolled, and a tier for each point of Impact.
assert.deepEqual(['none','flinch','stagger','knockdown'].map(r=>[0,1,2,3].map(i=>forceOf(r,i))),
  [[0,1,2,3],[1,2,3,4],[2,3,4,5],[3,4,5,6]])
assert.deepEqual([forceOf('flinch',-2),forceOf('flinch',NaN)],[1,1])
// What is left of a throw as harm, halves up.
assert.deepEqual([0,.25,.49,.5,1,1.4,1.5,3,-1].map(harmOf),[0,0,0,1,1,1,2,3,0])

// A running reaction against a fresh hit, every cell. Up to a knockdown it is the
// table John set out: a flinch on a flinch staggers, a stagger or a knockdown on it
// downs, a flinch on a stagger does nothing.
assert.deepEqual([0,1,2,3,4].map(was=>[0,1,2,3,4,5].map(fresh=>escalate(was,fresh))),[
  [0,1,2,3,4,5],
  [1,2,3,4,5,6],
  [2,2,3,4,5,6],
  [3,3,3,4,5,6],
  [4,4,4,4,5,6]])
for (let was=0;was<9;was++) for (let fresh=0;fresh<9;fresh++) {
  assert.ok(escalate(was,fresh)>=Math.max(was,fresh),was+' + '+fresh+' never less than either')
  assert.ok(fresh===0||escalate(was,fresh)>=escalate(was,fresh-1),'nor for a harder hit')
}
assert.equal(stateOf('stagger'),'stagger'); assert.equal(stateOf('toString'),'normal'); assert.equal(stateOf(''),'normal')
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
  const order={flinch:1,stagger:2,knockdown:3}
  assert.ok(roll(odds,r)==='none'||order[roll(more,r)]>=order[roll(odds,r)],String(r)) }

// Durations: defaults, overrides, bad ones throw.
assert.deepEqual(checkDurations(undefined),defaultDurations)
assert.equal(checkDurations({flinch:1n}).flinch,1n)
for (const bad of [{flinch:0n},{stagger:-1n},{knockdown:20_000_000n},{flinch:5}]) assert.throws(()=>checkDurations(bad))

// Windows: a harder reaction starts a new one, one that isn't keeps its own;
// after the window the normal row applies.
const d={flinch:10n,stagger:20n,knockdown:40n}
let s=apply(undefined,100n,1,d)
assert.deepEqual(s,{force:1,state:'flinch',until:110n,changed:true})
assert.equal(active(s,109n),'flinch'); assert.equal(active(s,110n),'normal')
s=apply(s,105n,1,d); assert.deepEqual(s,{force:2,state:'stagger',until:125n,changed:true})
assert.deepEqual(apply(s,110n,1,d),{force:2,state:'stagger',until:125n,changed:false})
s=apply(s,110n,3,d); assert.deepEqual(s,{force:4,state:'knockdown',until:150n,changed:true})
assert.deepEqual(apply(s,140n,3,d),{force:4,state:'knockdown',until:150n,changed:false},'less than what put it down')
assert.deepEqual(apply(s,140n,4,d),{force:5,state:'knockdown',until:180n,changed:true},'as hard again, and down for longer')
assert.deepEqual(apply(s,150n,1,d),{force:1,state:'flinch',until:160n,changed:true},'after the window: the normal row')
assert.deepEqual(apply(s,150n,0,d),{force:0,state:'normal',until:0n,changed:false})
// A row with no force of its own has what its state says.
assert.deepEqual(apply({state:'stagger',until:200n},150n,2,d),{force:3,state:'knockdown',until:190n,changed:true})
// What comes at a force of its own adds nothing to what already ran.
assert.deepEqual(atLeast(undefined,100n,3,d),{force:3,state:'knockdown',until:140n,changed:true})
assert.deepEqual(atLeast({state:'flinch',until:200n},100n,2,d),{force:2,state:'stagger',until:120n,changed:true})
assert.deepEqual(atLeast({state:'knockdown',until:200n},100n,3,d),{force:3,state:'knockdown',until:200n,changed:false})

// What a fall takes: nothing up to safe, the most from full on, never less for
// falling faster; bad numbers throw.
const fall=checkFall({},20)
assert.deepEqual(fall,{safe:10,full:20,damage:3,curve:1})
assert.deepEqual([0,-7.5,5.5,10,11.5,12,14.5,15.5,18.5,20,30].map(v=>fallDamage(fall,v)),[0,0,0,0,0,1,1,2,3,3,3])
// FALLS_OUT, if given, receives them for StaticVoidFallRule (tools/world/MovementEventsCheck.cs).
const falls=[]
for (const f of [{},{safe:0,damage:100},{safe:5,full:12,damage:40,curve:2},{curve:0.5,damage:9},{damage:0},{full:12.5,damage:7,curve:4},{safe:2.5,damage:1}]) {
  const rule=checkFall(f,20)
  let last=0
  for (let v=0;v<=20;v+=0.125) {
    const d=fallDamage(rule,v)
    assert.ok(Number.isInteger(d)&&d>=last&&d<=rule.damage&&(v>rule.safe||d===0)&&(v<rule.full||d===rule.damage),JSON.stringify([f,v,d])); last=d
    falls.push([rule.safe,rule.full,rule.damage,rule.curve,v,d].join(' '))
  }
}
if (process.argv[2]) require('node:fs').writeFileSync(process.argv[2],falls.join('\n')+'\n')
assert.ok(fallDamage(checkFall({damage:100,curve:2},20),15)<fallDamage(checkFall({damage:100},20),15),'a curve over 1 is gentle at first')
for (const bad of [{safe:-1},{safe:20},{safe:NaN},{full:10},{full:21},{full:NaN},{damage:-1},{damage:1.5},{damage:70000},{curve:0},{curve:5},{curve:NaN}])
  assert.throws(()=>checkFall(bad,20),/fall\./,JSON.stringify(bad))

// Bash numbers: defaults, a game's changes, bad ones throw.
assert.deepEqual(checkBash(undefined),defaultBash)
assert.equal(defaultBash.shield.impact,1); assert.equal(defaultBash.kick.impact,2)
assert.equal(checkBash({kick:{damage:1}}).kick.damage,1)
assert.deepEqual([defaultBash.shield.foes,defaultBash.kick.foes,checkBash({shield:{foes:true}}).shield.foes],[false,true,true])
assert.equal(checkBash({kick:{damage:1}}).kick.impact,2)
for (const bad of [{kick:{impact:1.5}},{shield:{impact:17}},{kick:{reach:0}},{shield:{arc:181}},{kick:{cooldownMicros:-1n}},{kick:{cooldownMicros:5}},{shield:{foes:1}}])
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

// The way it throws: along the larger axis, away from the hit.
assert.deepEqual(wayOff(0,0,2,0),{x:1,z:0})
assert.deepEqual(wayOff(5,5,5,3),{x:0,z:-1})
assert.deepEqual(wayOff(0,0,1,1),{x:1,z:0},'x on a tie')
assert.deepEqual(wayOff(2,2,2,2),{x:0,z:0},'nowhere from its own spot')

console.log('PASS impact.ts: forces and how far they throw, what is left as harm, the escalation table (30 cells, never down), health share, odds, rolls, windows, fall numbers, bash numbers and kinds, reach, the way it throws')
