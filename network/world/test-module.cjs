// Run the module's actual callbacks with fresh in-memory tables, not a server.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

// Some tests name their players with plain strings: their own hex.
if (!String.prototype.toHexString)
  Object.defineProperty(String.prototype,'toHexString',{value(){return String(this)}})

// tables: another build's, to go on with what it saved, as a publish does.
// The database it runs in is its own, until a test puts it in another: runIn(hex).
module.exports = function testModule(out, tables) {
  // autoInc: an inserted key of 0n takes the next number, as SpacetimeDB does.
  const rows = (name, autoInc) => {
    const data = new Map()
    let next = 0n
    return {iter:()=>data.values(), [name]:{
      find:key=>data.get(key), delete:key=>data.delete(key),
      update:r=>{assert(data.has(r[name])); data.set(r[name],r)}
    }, insert:r=>{
      if (autoInc && r[name]===0n) r={...r,[name]:++next}
      // Rows a test puts back from what was saved: the count goes on after them, as a published module's does.
      else if (autoInc && r[name]>next) next=r[name]
      assert(!data.has(r[name])); data.set(r[name],r); return r},
      delete:r=>data.delete(r[name]), count:()=>data.size}
  }
  const db = {explorer:rows('identity'),chunk:rows('key'),player:rows('identity'),lastTile:rows('identity'),
    entity:rows('roomId'),entityClock:rows('roomId'),entityBody:rows('roomId'),reaction:rows('roomId'),room:rows('roomId'),roomSeed:rows('roomId'),roomNatural:rows('roomId'),
    motion:rows('identity'),pace:rows('identity'),item:rows('id',true),issued:rows('id'),stance:rows('identity'),npc:rows('key'),
    projectile:rows('id',true),flight:rows('id'),shotClock:rows('roomId'),hitState:rows('key'),hitForce:rows('key'),swing:rows('identity'),
    presence:rows('identity'),block:rows('identity'),guard:rows('identity'),strike:rows('id'),
    attack:rows('key'),attackClock:rows('roomId'),blow:rows('id'),gear:rows('key'),gearClock:rows('roomId'),crescent:rows('id'),
    npcBody:rows('key'),allegiance:rows('key'),grudge:rows('key'),shotBy:rows('id'),balm:rows('id'),blast:rows('id'),left:rows('id'),ward:rows('id'),veil:rows('key'),omen:rows('id'),
    camp:rows('key'),campUnit:rows('key'),campClock:rows('roomId'),
    vista:rows('identity'),farLand:rows('key'),farClock:rows('roomId'),farNext:rows('roomId'),farWork:rows('key'),
    town:rows('key'),townWork:rows('key'),townPlan:rows('key'),townSite:rows('key'),townBlocks:rows('key'),townScuff:rows('key'),felling:rows('key'),
    training:rows('key'),folk:rows('key'),route:rows('key'),playtestClock:rows('roomId'),sprint:rows('key'),wallrun:rows('key'),walljump:rows('key'),wallride:rows('key'),feather:rows('key'),rush:rows('key'),anger:rows('key'),
    townStock:rows('key'),growth:rows('key'),burden:rows('key'),stack:rows('id'),dealing:rows('key'),craft:rows('key'),facility:rows('key'),career:rows('key'),home:rows('key'),homeOwner:rows('key'),homeGround:rows('key'),paidFor:rows('key'),workStock:rows('key'),townNeed:rows('key'),townSpare:rows('key'),hiring:rows('key'),station:rows('key'),minding:rows('key'),watched:rows('key'),townFall:rows('key'),reputation:rows('key'),townDent:rows('key'),toppled:rows('key'),outpost:rows('key'),lot:rows('key'),posted:rows('key'),ridable:rows('key'),riding:rows('key'),aiming:rows('key'),loading:rows('key'),momentum:rows('key'),
    casting:rows('key'),used:rows('id'),spark:rows('id'),trap:rows('id',true),field:rows('id',true),volley:rows('id'),course:rows('id'),barrage:rows('id',true),conjured:rows('id',true),likeness:rows('key'),lured:rows('key'),called:rows('key'),calledPast:rows('key'),calledShot:rows('id'),thrownItem:rows('id'),condition:rows('id'),usableCharge:rows('id'),wornSince:rows('item'),wornWays:rows('key'),stood:rows('key'),runUp:rows('key'),heading:rows('id'),lastUse:rows('identity'),effectClock:rows('scheduledId',true),waiting:rows('id',true),coat:rows('item'),coatedShot:rows('id'),trail:rows('key'),sparkUser:rows('id'),...tables}
  const last = (...args)=>args.at(-1)
  const column = new Proxy({}, {get:()=>()=>column})
  const server = {
    table:()=>({}), SenderError:Error, t:new Proxy({}, {get:()=>()=>column}),
    ScheduleAt:{interval:micros=>({interval:micros})},
    schema:()=>({reducer:last,view:last,clientDisconnected:last})
  }
  // ctx.from.TABLE.where(row=>row.COLUMN.eq(value)).build() over the in-memory rows.
  const equal = (a,b)=>a===b || (a?.isEqual?.(b) ?? false)
  // .rightSemijoin(ctx.from.OTHER, (a, b)=>a.COLUMN.eq(b.COLUMN)) before build(): the other's rows that go with one of these.
  const from = new Proxy({}, {get:(_,name)=>({of:name, where:pick=>{
    const build=()=>[...db[name].iter()].filter(r=>pick(new Proxy({}, {get:(_,column)=>({eq:value=>equal(r[column],value)})})))
    return {build, rightSemijoin:(other,on)=>({build:()=>{ const left=build()
      const row=r=>new Proxy({}, {get:(_,column)=>({value:r[column], eq:o=>equal(r[column],o.value)})})
      return [...db[other.of].iter()].filter(r=>left.some(l=>on(row(l),row(r)))) }})}
  }})})
  const api = {}
  const source = fs.readFileSync(path.join(out,'src/index.ts'),'utf8')
  const js = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText
  const survey=require(path.join(out,'check/survey.js'))
  // A build from before continuous walking has no walk.js (the refusal test
  // runs the current adapter against that previous module too).
  const walkJs=path.join(out,'check/walk.js')
  const walk=fs.existsSync(walkJs)?require(walkJs):undefined
  // Likewise a build from before items has no items.ts; a test that compiles
  // only some sources gets it transpiled below.
  const itemsJs=path.join(out,'check/items.js')
  let items=fs.existsSync(itemsJs)?require(itemsJs):undefined
  // And one from before arrows has no arrow.ts. A test that compiles only
  // some sources gets arrow.ts transpiled here.
  const arrowJs=path.join(out,'check/arrow.js'), arrowTs=path.join(out,'src/arrow.ts')
  let arrow=fs.existsSync(arrowJs)?require(arrowJs):undefined
  if(!arrow&&walk&&fs.existsSync(arrowTs)){
    arrow={}
    new Function('require','exports',ts.transpileModule(fs.readFileSync(arrowTs,'utf8'),
      {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{
      assert.equal(id,'./walk'); return walk},arrow)
  }
  // impact.ts imports nothing, so a test that compiles only some sources gets it
  // transpiled here. A build from before hit reactions has none.
  const impactTs=path.join(out,'src/impact.ts')
  let impact
  if(fs.existsSync(impactTs)){
    impact={}
    new Function('require','exports',ts.transpileModule(fs.readFileSync(impactTs,'utf8'),
      {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{
      throw Error('impact.ts imports '+id)},impact)
  }
  // sweep.ts imports nothing either.
  const sweepTs=path.join(out,'src/sweep.ts')
  let sweep
  if(fs.existsSync(sweepTs)){
    sweep={}
    new Function('require','exports',ts.transpileModule(fs.readFileSync(sweepTs,'utf8'),
      {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{
      throw Error('sweep.ts imports '+id)},sweep)
  }
  // projectile.ts imports nothing either. A build from before the shared
  // projectile lifecycle has none.
  const projectileTs=path.join(out,'src/projectile.ts')
  let projectile
  if(fs.existsSync(projectileTs)){
    projectile={}
    new Function('require','exports',ts.transpileModule(fs.readFileSync(projectileTs,'utf8'),
      {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{
      throw Error('projectile.ts imports '+id)},projectile)
  }
  // character.ts imports nothing either. A build from before characters has none.
  const characterTs=path.join(out,'src/character.ts')
  let character
  if(fs.existsSync(characterTs)){
    character={}
    new Function('require','exports',ts.transpileModule(fs.readFileSync(characterTs,'utf8'),
      {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(id=>{
      throw Error('character.ts imports '+id)},character)
  }
  // ctx.random: the next queued number, or 0.99 (no reaction under any odds
  // that leave room for none) once the queue is empty. Tests push their rolls.
  const rolls=[]
  const random=()=>rolls.length?rolls.shift():0.99
  const rules={}
  const rulesJs=ts.transpileModule(fs.readFileSync(path.join(out,'src/rules.ts'),'utf8'),
    {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText
  new Function('require','exports',rulesJs)(id=>{throw Error('rules.ts imports '+id)},rules)
  // What the module doesn't export, because only reducers and views may be:
  // the character path itself, for the tests that give an NPC an intent.
  const inside=/\bfunction perform\(/.test(js)?'\nexports.inside={perform,characterOf,sceneOf,...typeof arrowWorld==="function"?{arrowWorld}:{},...typeof hitCharacter==="function"?{hitCharacter}:{},...typeof getOff==="function"?{getOff}:{},...typeof delay==="function"?{delay}:{},...typeof attackOn==="function"?{attackOn,targetOf}:{},...typeof people==="object"?{people,dropNpc}:{},...typeof npcActiveKit==="function"?{npcActiveKit,handsFreeOf,canFreeNpcHands}:{},...typeof offhandFreeOf==="function"?{offhandFreeOf,putItem,unmake,use,sightIn,feudIn,canSee,think}:{}}':''
  // The rest as the test compiled them, or, those it didn't, transpiled here.
  const loaded=new Map()
  const load=id=>{
    const file=id.slice(2)
    if(file==='walk'&&walk)return walk
    if(file==='catalog'||file==='survey'||fs.existsSync(path.join(out,'check',file+'.js')))return require(path.join(out,'check',file+'.js'))
    if(!loaded.has(file)){
      const exports={}
      loaded.set(file,exports)
      new Function('require','exports',ts.transpileModule(fs.readFileSync(path.join(out,'src',file+'.ts'),'utf8'),
        {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText)(load,exports)
    }
    return loaded.get(file)
  }
  if(!items&&fs.existsSync(path.join(out,'src/items.ts')))items=load('./items')
  new Function('require','exports',js+inside)(id=>{
    if(id==='spacetimedb/server')return server
    if(id==='./game')return {gameRules:rules}
    if(id==='./rules')return rules // a build from before game.ts
    if(id==='./walk'&&walk)return walk
    if(id==='./spawns')return require(path.join(out,'check/spawns.js'))
    if(id==='./character')return character
    if(id==='./horizon')return require(path.join(out,'check/horizon.js'))
    if(id==='./camps')return require(path.join(out,'check/camps.js'))
    if(id==='./items'&&items)return items
    if(id==='./arrow'&&arrow)return arrow
    if(id==='./impact'&&impact)return impact
    if(id==='./sweep'&&sweep)return sweep
    if(id==='./projectile'&&projectile)return projectile
    if(id==='./skills'||id==='./stalls'||id==='./trade'||id==='./stacks'||id==='./market'||id==='./ledger'||id==='./townsfolk'||id==='./towns'||id==='./repute'||id==='./masonry'||id==='./bodies'||id==='./manners'||id==='./leaps'||id==='./nav'||id==='./country'||id==='./ridables'||id==='./knockback'||id==='./places'||id==='./holdings'||id==='./usables'||id==='./effects'||id==='./uses'||id==='./flights'||id==='./conjured'||id==='./likeness'||id==='./called')return load(id)
    assert.equal(id,'./survey')
    return survey
  },api)
  let connections=0, joins=0, database='c200'+'0'.repeat(60)
  const databaseIdentity={isEqual:id=>id===databaseIdentity,toHexString:()=>database}
  function newUuidV4(){
    const id='00000000-0000-4000-8000-'+(++joins).toString(16).padStart(12,'0')
    return {toString:()=>id}
  }
  function client(sender){
    const hex=(++connections).toString(16).padStart(32,'0')
    const connectionId=Object.freeze({isEqual:id=>id===connectionId,toHexString:()=>hex})
    return {db,from,sender,databaseIdentity,connectionId,newUuidV4,random,timestamp:{microsSinceUnixEpoch:1n}}
  }
  // The module's own scheduled calls: no connection, sent by the database.
  const timer=micros=>({db,from,random,sender:databaseIdentity,databaseIdentity,connectionId:null,
    timestamp:{microsSinceUnixEpoch:micros}})
  return {api, paintOverlay:(...args)=>load('./townsfolk').overlayOf(...args), holdings:fs.existsSync(path.join(out,'src/holdings.ts'))?load('./holdings'):undefined, client, timer, runIn:hex=>{database=hex}, db, survey, rules, walk, items, arrow, impact, sweep, projectile, rolls}
}
