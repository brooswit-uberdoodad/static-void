// Usable items (usables.ts, effects.ts, uses.ts), using the module's real
// reducers, clocks and views with in-memory tables and fixtures/block-rules.ts,
// with one of each kind (fixtures/usables.json):
//   1. a potion, a scroll's bolt, a thrown knife and a trap from the quick slots, a
//      player's and an NPC's by the same path, seen by a second client;
//   2. the free off hand is how a character holds things now: an active two-hander or
//      shield refuses, the same put away doesn't, and a refusal costs nothing;
//   3. a use is of the one item it began with: moved, swapped (for another of the
//      same kind too), dropped or gone meanwhile, it is broken, costs nothing, and
//      what is in the slot by then is neither used nor shown;
//      (3b) nobody else is told the name of what goes between the backpack and a quick slot;
//   4. charges come back by the server's clock, whatever is done with the item:
//      dropped, picked up, moved, another of its kind, leaving, coming back, and the
//      module published anew over what it saved;
//   5. artifacts act by themselves with both hands full, once, and not at once anew;
//   6. nobody punches or kicks in the middle of a use, or while putting something away
//      or bringing it out: a player and an NPC alike, and either goes ahead after it;
//   7. what helps reaches another player who isn't a foe, and an ally, but no foe and no
//      NPC that is neither, whoever uses it; a charge is spent either way;
//   8. zones, halos, veils, far eyes and traps that stay do what they do for as long as
//      they last, a slowed character walks at half speed, player and NPC alike, and what
//      an artifact gives for as long as it is worn goes with it;
//      (8c, 8d) what comes later, takes, gives, pulls or throws up, an oil on a blade or a
//      bow for its next hits, that very one's whatever is in hand once a hit lands, and what
//      each condition does, to a player and an NPC alike;
//      (8f) what an artifact answers: a hit of its own, a block, a throw, a drink, a landing and so
//      on, once each and never what an artifact did; one that takes a hit or a landing whole, one
//      that leaves somebody up for a while yet, and charges that are back sooner, for both;
//      (8e) a fan of bolts, a ring that goes off, a line to cross and an aura that goes along,
//      and the conditions that turn a shot, spare from harm or make a blow do more, for both;
//      (8g) the conditions that change how somebody moves, or hold them where they are, and an
//      artifact that gives one, which its wearer's own client alone is told, for both;
//      (8h) what puts somebody elsewhere at once, only where there is room and a floor and, on their
//      own account, where they see it: steps, scatters, changed places, fetches and returns; and
//      leaps, own and given; for both, and at no cost with no way to go;
//      (8j) ties: what they do over and over to the one tied, how they break, and hits that a friend takes half of, for both;
//   9. an NPC's AI uses what it was sent out with, and doesn't leave it behind; it walks
//      round a foe's trap that it sees, and its rings, strips and zones, but not with a foe near;
//  10. what a game may not have is refused, and a game without any is as before.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/usables.test.cjs
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const ts=require('typescript')

const world=__dirname, out=fs.mkdtempSync(path.join(os.tmpdir(),'usables-'))
const list=JSON.parse(fs.readFileSync(path.join(world,'fixtures/usables.json'),'utf8')).items
const helps={charges:4,every:10,cast:0.4,recover:0.3}
list.push({id:'kind_dart',kind:'scroll',...helps,ai:'friend',form:{kind:'bolt',who:'friends',speed:20,range:12},does:[{do:'mend',n:2},{do:'has',is:'steadfast',seconds:4}]},
  {id:'gathering',kind:'scroll',...helps,form:{kind:'nova',who:'friends',radius:3},does:[{do:'mend',n:1}]},
  {id:'kind_flask',kind:'throwable',...helps,form:{kind:'lob',who:'friends',speed:12,range:12,gravity:12},does:[{do:'burst',radius:2,then:[{do:'mend',n:1}]}]},
  {id:'kind_rune',kind:'device',...helps,form:{kind:'trap',who:'friends',arm:0.5,seconds:60,reach:1},does:[{do:'mend',n:1}]},
  // What lies there, hides, shows, or asks how somebody is.
  {id:'pitch_jar',kind:'throwable',...helps,cast:0.2,form:{kind:'lob',who:'foes',speed:12,range:12,gravity:12},does:[{do:'zone',radius:2,seconds:4,every:1,then:[{do:'harm',n:1},{do:'has',is:'slowed',seconds:2}]}]},
  {id:'hush_sigil',kind:'scroll',...helps,form:{kind:'self'},does:[{do:'halo',radius:2,seconds:10,takes:3}]},
  {id:'gloam_draught',kind:'potion',...helps,form:{kind:'self'},does:[{do:'veil',seconds:5}]},
  {id:'far_eye',kind:'scroll',...helps,form:{kind:'self'},does:[{do:'reveal',radius:6,seconds:8}]},
  {id:'tangle_net',kind:'device',...helps,form:{kind:'trap',who:'foes',arm:0.5,seconds:30,reach:1,keeps:true},does:[{do:'has',is:'slowed',seconds:4}]},
  {id:'ash_end',kind:'scroll',...helps,form:{kind:'bolt',who:'foes',speed:20,range:12},does:[{do:'harm',n:1},{do:'when',if:'burning',ends:true,then:[{do:'harm',n:2}]}]},
  {id:'root_band',kind:'artifact',slots:['ringLeft','ringRight'],if:'hurt',while:[{do:'has',is:'steadfast'},{do:'has',is:'forceful'}]},
  {id:'cinder_ring',kind:'artifact',slots:['ringLeft','ringRight'],on:'struck',cooldown:5,if:{other:'burning'},does:[{do:'other',then:[{do:'harm',n:1}]}]})
// One part inside another: whom the inner one is for is what the outer one was, unless it says.
const low={do:'when',if:{healthAtMost:10}}, round=(then,who)=>({do:'burst',radius:2,...who&&{who},then:[then]}), mend=n=>({do:'mend',n}), harm={do:'harm',n:1}
const nested=[
  {id:'in_dart',kind:'scroll',...helps,form:{kind:'bolt',who:'friends',speed:20,range:12},does:[{...low,then:[round(mend(2))]},{do:'has',is:'steadfast',seconds:4}]},
  {id:'in_dew',kind:'scroll',...helps,form:{kind:'bolt',who:'friends',speed:20,range:12},does:[{...low,then:[{do:'zone',radius:2,seconds:3,every:1,then:[mend(1)]}]}]},
  {id:'in_flask',kind:'throwable',...helps,form:{kind:'lob',who:'friends',speed:12,range:12,gravity:12},does:[round({...low,then:[round(mend(2))]})]},
  {id:'in_call',kind:'scroll',...helps,form:{kind:'nova',who:'friends',radius:6},does:[{...low,then:[round(mend(2))]}]},
  {id:'in_rune',kind:'device',...helps,form:{kind:'trap',who:'friends',arm:0.5,seconds:60,reach:1},does:[{...low,then:[round(mend(2))]}]},
  {id:'turn_dart',kind:'scroll',...helps,form:{kind:'bolt',who:'friends',speed:20,range:12},does:[{...low,then:[round(harm,'foes'),round(mend(1))]}]},
  {id:'spite_dart',kind:'scroll',...helps,form:{kind:'bolt',who:'foes',speed:20,range:12},does:[{...low,then:[round(harm),round(mend(1),'friends')]}]},
  {id:'spite_dew',kind:'scroll',...helps,form:{kind:'bolt',who:'foes',speed:20,range:12},does:[{...low,then:[{do:'zone',radius:2,seconds:3,every:1,who:'friends',then:[mend(1)]}]}]},
  {id:'spite_ring',kind:'artifact',slots:['ringLeft','ringRight'],on:'struck',cooldown:5,does:[{do:'other',then:[round(harm),round(mend(1),'friends')]}]}]
list.push(...nested)
// What the later words do, for a foe unless it says (8c, 8d).
const cast={kind:'scroll',...helps,form:{kind:'bolt',who:'foes',speed:20,range:12}}, words=[
  {id:'hand_spark',kind:'scroll',...helps,form:{kind:'touch',who:'foes',reach:2},does:[{do:'harm',n:2}]},
  {id:'hand_balm',kind:'scroll',...helps,form:{kind:'touch',who:'friends',reach:2},does:[{do:'mend',n:3}]},
  {id:'flame_fan',kind:'scroll',...helps,form:{kind:'cone',who:'foes',reach:5,arc:60},does:[{do:'harm',n:1}]},
  {id:'tar_oil',kind:'potion',...helps,form:{kind:'coat',who:'foes',hits:2},does:[{do:'has',is:'slowed',seconds:2}]},
  {id:'leech_flask',kind:'throwable',...helps,form:{kind:'lob',who:'foes',speed:12,range:12,gravity:12},does:[{do:'burst',radius:2,then:[{do:'harm',n:1},{do:'user',then:[{do:'mend',n:2}]}]}]},
  {id:'leech_dart',...cast,does:[{do:'harm',n:1},{do:'user',then:[{do:'mend',n:2}]}]},
  {id:'slow_dart',...cast,does:[{do:'after',seconds:1,then:[{do:'harm',n:2}]}]},
  {id:'death_mark',...cast,does:[{do:'fell',seconds:20,then:[{do:'burst',radius:2,then:[{do:'harm',n:1}]},{do:'user',then:[{do:'mend',n:3}]}]}]},
  {id:'thief_dart',...cast,does:[{do:'steal'}]},{id:'gift_dart',...cast,does:[{do:'hand'}]},{id:'plague_dart',...cast,does:[{do:'spread',radius:3}]},
  {id:'hook_dart',...cast,does:[{do:'pull',n:3}]},{id:'toss_dart',...cast,does:[{do:'lift',n:8}]}]
list.push(...words)
// Fans, rings, strips and auras (8e).
const spray={kind:'fan',who:'foes',speed:20,range:12,count:3,arc:10}, fields=[
  {id:'fork_spray',kind:'scroll',...helps,form:{...spray,once:true},does:[{do:'harm',n:1}]},
  {id:'fork_flood',kind:'scroll',...helps,form:spray,does:[{do:'harm',n:1}]},
  {id:'wide_fan',kind:'scroll',...helps,form:{...spray,arc:50},does:[{do:'harm',n:1}]},
  {id:'sink_ring',kind:'scroll',...helps,form:{kind:'spot',who:'foes',range:8,radius:2,delay:1},does:[{do:'harm',n:2},{do:'user',then:[{do:'mend',n:2}]}]},
  {id:'kind_ring',kind:'scroll',...helps,form:{kind:'spot',who:'friends',range:8,radius:2,delay:1},does:[{do:'mend',n:2}]},
  {id:'chalk_line',kind:'device',...helps,form:{kind:'line',who:'foes',range:4,length:4,seconds:20},does:[{do:'harm',n:1}]},
  {id:'warm_aura',kind:'potion',...helps,form:{kind:'aura',who:'friends',radius:3,seconds:5,every:1},does:[{do:'mend',n:1}]},
  {id:'cold_aura',kind:'scroll',...helps,form:{kind:'aura',who:'foes',radius:3,seconds:5,every:1},does:[{do:'harm',n:1}]},
  {id:'off_dart',...cast,does:[{do:'has',is:'disarmed',seconds:2}]},
  {id:'sly_dart',...cast,does:[{do:'when',if:'unaware',then:[{do:'harm',n:3}]}]},
  {id:'long_dart',...cast,form:{...cast.form,range:16},does:[{do:'harm',n:1},{do:'when',if:'far',then:[{do:'harm',n:2}]}]}]
// Hits nobody twice, whatever its bolts do round there.
const boom=(then,radius=3)=>({do:'burst',radius,then}), harm1={do:'harm',n:1}, forks=[['fork_blast',[harm1,boom([harm1])]],['fork_boom',[boom([harm1])]],['fork_chain',[boom([harm1,boom([harm1])])]],
  ['fork_when',[harm1,{do:'when',if:{healthAtMost:20},then:[boom([harm1,boom([harm1])])]}]],['fork_both',[boom([harm1]),boom([{do:'has',is:'dulled',seconds:9}])]],['fork_plague',[{do:'has',is:'dulled',seconds:9},{do:'spread',radius:3}]]]
fields.push(...forks.map(([id,does])=>({id,kind:'scroll',...helps,form:{...spray,once:true},does})),{id:'flood_blast',kind:'scroll',...helps,form:spray,does:[harm1,boom([harm1])]})
list.push(...fields)
// What artifacts answer (8f): each that has something happen shows it by a condition.
const ring={kind:'artifact',slots:['ringLeft','ringRight']}, glad=[{do:'has',is:'forceful',seconds:2}], answers=[
  ...['struck','hit','shotHit','thrownHit','felled','blocked','low','afflicted','gaveHealth','drank','usedScroll','landing','bashed'].map(on=>({id:'on_'+on.toLowerCase(),...ring,on,cooldown:5,does:glad})),
  {id:'edge_ring',...ring,on:'struck',cause:'strike',cooldown:5,does:glad},{id:'dart_ring',...ring,on:'struck',cause:'shot',cooldown:5,does:glad},
  {id:'glass_ring',...ring,on:'struck',cooldown:30,does:[{do:'absorb'},...glad]},{id:'feather_ring',...ring,on:'landing',cooldown:30,does:[{do:'absorb'}]},
  {id:'candle_ring',...ring,on:'falling',cooldown:600,shares:'falling',does:[{do:'linger',seconds:4}]},
  {id:'return_ring',...ring,on:'thrownHit',cooldown:1,does:[{do:'refund',what:'this',seconds:2}]},{id:'wind_ring',...ring,on:'low',cooldown:90,does:[{do:'refund',what:'quick',charges:1}]},
  {id:'belt_ring',...ring,while:[{do:'recharge',what:'potion',by:0.2},{do:'has',is:'surefooted'}]},
  {id:'arc_ring',...ring,on:'hit',cooldown:5,does:[{do:'burst',radius:3,who:'foes',most:1,then:[{do:'harm',n:1}]}]},
  {id:'cup_ring',...ring,on:'drank',cooldown:5,does:[{do:'burst',radius:3,who:'others',most:1,then:[{do:'mend',n:1}]}]},
  {id:'ember_ring',...ring,on:'usedScroll',cooldown:5,does:[{do:'has',is:'primed',seconds:20}]}]
list.push(...answers)
// How somebody moves, from what they wear (8g).
const worn=[{id:'drift_ring',...ring,while:[{do:'has',is:'feathered'}]},{id:'turn_ring',...ring,while:[{do:'has',is:'nimble'}]},{id:'sore_ring',...ring,if:'hurt',while:[{do:'has',is:'swift'}]},
  // What its wearer's own movement sets off, or what asks how they stand.
  {id:'on_juked',...ring,on:'juked',cooldown:5,does:glad},{id:'air_ring',...ring,on:'airJump',cooldown:12,does:[{do:'lift',n:7.5}]},{id:'still_ring',...ring,on:'still',seconds:3,cooldown:5,does:glad},{id:'horn_ring',...ring,on:'hit',if:'sprinted',cooldown:5,does:glad},
  {id:'duel_ring',...ring,if:'duel',while:[{do:'has',is:'hasty'}]},{id:'guard_ring',...ring,if:'blocking',while:[{do:'has',is:'steadfast'}]},{id:'reach_ring',...ring,while:[{do:'reach',by:1}]},{id:'hush_ring',...ring,while:[{do:'has',is:'hushed'}]},{id:'long_ring',...ring,while:[{do:'reach',by:.105}]},{id:'oath_ring',...ring,on:'friendFalling',radius:4,cooldown:300,does:[{do:'takeFor'}]}]
list.push(...worn)
let fixture=fs.readFileSync(path.join(world,'fixtures/block-rules.ts'),'utf8')
const edit=(from,to)=>{ assert.ok(fixture.includes(from),from); fixture=fixture.replace(from,to) }
edit("['head', 'chest', 'hands', 'feet', 'ammo']","['head', 'chest', 'hands', 'feet', 'amulet', 'ringLeft', 'ringRight', 'ammo']")
edit("  bow: {hand:'two', equipment:'bow'},","  bow: {hand:'two', equipment:'bow'},\n  staff: {hand:'two', equipment:'bow', magic:true},\n  dirk: {hand:'one', equipment:'dirk', dual:true, swing:{windupMicros:200_000n, activeMicros:100_000n, recoveryMicros:250_000n}},\n  glaive: {hand:'two', equipment:'bow', drawMicros:200_000n, stowMicros:600_000n},")
edit("pierce?:number, cleave?:number}>","pierce?:number, cleave?:number, magic?:boolean, drawMicros?:bigint, stowMicros?:bigint, swing?:{windupMicros:bigint, activeMicros:bigint, recoveryMicros:bigint}}>")
// Two of each on the ground, for two players; what is only for one part of this is laid there then (spare).
// Being somewhere else at once, and leaps.
const onSelf=does=>({kind:'scroll',...helps,form:{kind:'self'},does}), boltTo=(who,does)=>({kind:'scroll',...helps,form:{kind:'bolt',who,speed:20,range:12},does})
const ahead=n=>({do:'user',then:[{do:'blink',n}]})
const places=[{id:'side_step',...onSelf([{do:'blink',n:6}])},{id:'long_step',...onSelf([{do:'blink',n:12}])},{id:'late_step',...onSelf([{do:'after',seconds:1,then:[{do:'blink',n:6}]}])},{id:'home_rum',...onSelf([{do:'anchor',seconds:4}])},{id:'bottled_door',...onSelf([{do:'blink',n:6},{do:'anchor',seconds:2}])},
  {id:'wild_goose',...onSelf([{do:'scatter',n:6}])},{id:'send_off',...boltTo('foes',[{do:'scatter',n:5}])},{id:'loop_dart',...boltTo('foes',[{do:'anchor',seconds:2}])},{id:'trade_dart',...boltTo('foes',[{do:'swap'}])},{id:'mirror_dart',...boltTo('friends',[{do:'swap'}])},
  {id:'summon_dart',...boltTo('foes',[{do:'fetch'}])},{id:'rescue_dart',...boltTo('friends',[{do:'fetch'}])},{id:'dash_scroll',...onSelf([{do:'leap',up:2,out:13}])},{id:'updraft',...onSelf([{do:'leap',up:8,out:0}])},{id:'toss_up',...boltTo('foes',[{do:'leap',up:6,out:5}])},
  {id:'parting_gale',kind:'scroll',...helps,form:{kind:'nova',who:'foes',radius:3},does:[{do:'harm',n:1},{do:'user',then:[{do:'leap',up:4,out:-8}]}]},{id:'scatter_ring',...ring,on:'struck',cooldown:5,does:[{do:'scatter',n:6}]},{id:'flee_step',ai:'hurt',...onSelf([{do:'blink',n:6}])},{id:'close_step',ai:'foe',...onSelf([{do:'blink',n:3}])},
  {id:'swift_sip',...onSelf([{do:'has',is:'swift',seconds:1}])},{id:'slow_way',...boltTo('foes',[ahead(3)]),form:{kind:'bolt',who:'foes',speed:4,range:12}},{id:'late_way',...boltTo('foes',[{do:'user',then:[{do:'after',seconds:1.5,then:[{do:'blink',n:3}]}]}])},
  {id:'last_way',...boltTo('foes',[{do:'fell',seconds:20,then:[ahead(3)]}])},{id:'trap_way',kind:'device',...helps,form:{kind:'trap',who:'foes',arm:0.5,seconds:60,reach:1},does:[ahead(3)]},{id:'spot_way',kind:'scroll',...helps,form:{kind:'spot',who:'foes',range:8,radius:2,delay:2},does:[ahead(3)]},
  {id:'zone_way',...boltTo('foes',[{do:'zone',radius:2,seconds:2.5,every:2,then:[ahead(3)]}])},{id:'oil_way',kind:'potion',...helps,form:{kind:'coat',who:'foes',hits:2},does:[ahead(4)]}]
list.push(...places)
// Shots that turn (8i).
const sends=(kind,who,form,does,more={})=>({kind:'scroll',...helps,form:{kind,who,...form},does,...more}), blast={do:'burst',radius:1.5,then:[harm]}
const flying=[{id:'chain_spark',...sends('chain','foes',{speed:24,range:14,jump:5,count:3},[harm])},{id:'chain_two',...sends('chain','foes',{speed:24,range:14,jump:5,count:2},[harm])},{id:'chain_balm',...sends('chain','friends',{speed:24,range:14,jump:5,count:4},[mend(1)])},
  {id:'seek_star',...sends('seeker','foes',{speed:8,range:20},[harm])},{id:'seek_dart',...sends('seeker','foes',{speed:16,range:20,seeks:90},[harm],{kind:'throwable'})},{id:'seek_kind',...sends('seeker','friends',{speed:8,range:20},[mend(2)])},{id:'seek_ball',...sends('seeker','foes',{speed:5,range:20},[blast])},
  {id:'salvo_three',...sends('volley','foes',{speed:22,range:18,count:3},[harm])},{id:'home_blade',...sends('returning','foes',{speed:18,range:9},[harm],{kind:'throwable'})},{id:'moon_blade',...sends('returning','foes',{speed:14,range:10,through:7,curve:60},[harm],{kind:'throwable'})},{id:'ring_blade',...sends('returning','foes',{speed:18,range:9},[harm])},
  {id:'hop_pot',...sends('lob','foes',{speed:11,range:14,gravity:16,bounces:3,once:true},[blast],{kind:'device'})},{id:'hop_twice',...sends('lob','foes',{speed:11,range:14,gravity:16,bounces:2},[blast],{kind:'device'})},{id:'hop_knife',...sends('lob','foes',{speed:24,range:20,gravity:2,bounces:2},[harm],{kind:'throwable'})},
  {id:'cling_pot',...sends('lob','foes',{speed:14,range:12,gravity:12,sticks:1.5},[{do:'burst',radius:1.5,then:[{do:'harm',n:2}]}],{kind:'throwable'})},{id:'cling_dart',...sends('lob','foes',{speed:14,range:12,gravity:12,sticks:1.5},[{do:'harm',n:2}],{kind:'throwable'})},{id:'cling_both',...sends('lob','foes',{speed:14,range:12,gravity:12,sticks:1.5},[{do:'harm',n:1},{do:'burst',radius:1.5,then:[{do:'harm',n:2}]}],{kind:'throwable'})},
  {id:'cling_balm',...sends('lob','friends',{speed:14,range:12,gravity:12,sticks:1.5},[mend(2)],{kind:'throwable'})},{id:'vine_dart',...sends('bolt','foes',{speed:20,range:14},[{do:'hook'}])}]
list.push(...flying)
// Ties (8j).
const tie=(who,reach,seconds,does,more)=>({kind:'scroll',...helps,form:{kind:'tether',who,reach,seconds,...more},does}), gets=(is,seconds)=>({do:'has',is,seconds}), away=then=>({do:'when',if:'far',then:[then]})
const tethers=[{id:'tie_grip',...tie('foes',9,6,[gets('rooted',1),harm],{every:2}),ai:'foe'},{id:'tie_awe',...tie('foes',9,6,[gets('cowed',.5)])},{id:'tie_breath',...tie('foes',6,20,[gets('silenced',1.5),away({do:'pull',n:3})])},{id:'tie_leash',...tie('foes',7,6,[away({do:'fetch'})])},
  {id:'tie_spark',...tie('foes',9,6,[harm,{do:'user',then:[gets('quick',3)]}])},{id:'tie_late',...tie('foes',9,8,[gets('slowed',1.5),{do:'after',seconds:5,then:[{do:'pull',n:5}]}])},{id:'tie_share',...tie('friends',9,12,[gets('linked',1.5)]),ai:'friend'}]
list.push(...tethers)
const laterOn=[...tethers.map(e=>e.id),...flying.map(e=>e.id),...places.map(e=>e.id),'pitch_jar','hush_sigil','gloam_draught','far_eye','tangle_net','ash_end','root_band','cinder_ring',...nested.map(e=>e.id),...words.map(e=>e.id),...fields.map(e=>e.id),...answers.map(e=>e.id),...worn.map(e=>e.id)]
const lying=[...list.filter(e=>!laterOn.includes(e.id)),{id:'pike'},{id:'staff'},{id:'glaive'}].flatMap((e,i)=>[0,1].map(n=>({item:e.id,x:1,z:5+n})))
edit("{item:'bow', x:1, z:3}]","{item:'bow', x:1, z:3}, "+JSON.stringify(lying).slice(1))
edit('export const kitsOnly = true;','export const kitsOnly = true;\nexport const sprint = {speed:6, recoveryMicros:350_000n};')
fixture+=`\nexport const fists = {equipment:'fists', swing:{windupMicros:150_000n, activeMicros:100_000n, recoveryMicros:250_000n}};\nexport const bash = {kick:{reach:2.5}};\nexport const fall = {safe:12, damage:8};\n`
fs.writeFileSync(path.join(out,'rules.ts'),fixture)
// Two camps far off, foes of each other, with a fighter each: one has a potion and a dart to use.
const pack=JSON.parse(fs.readFileSync(path.join(world,'fixtures/tower-world.json'),'utf8'))
const wave=(creature,gear)=>[{creature,equipment:'sword',gear:[gear],count:1,health:20,skills:{sprint:1}}]
pack.structures.push({id:10,name:'ember-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true},
  {id:11,name:'tide-camp',root:true,radius:2,landmark:{min:9,max:14},flatten:true})
const armed={'kit0.mainHand':'sword','quick:0':'healing_draught','quick:1':'ember_dart'}
pack.camps=[{name:'ember',structure:'ember-camp',enemies:['tide'],muster:[{x:0,z:0}],wave:wave('runner',armed),first:1,every:3600,cap:1},
  {name:'tide',structure:'tide-camp',muster:[{x:0,z:0}],wave:wave('plodder',{'kit0.mainHand':'pike'}),first:1,every:3600,cap:1}]
pack.usables=list
fs.writeFileSync(path.join(out,'World.json'),JSON.stringify(pack))
require('./stage.cjs').stage(out,{rules:path.join(out,'rules.ts'),world:path.join(out,'World.json'),catalog:path.join(world,'fixtures/tower-tiles.json')})
const program=ts.createProgram(['survey','walk','items','arrow','impact','sweep','bodies','rules','usables','effects','flights'].map(f=>out+'/src/'+f+'.ts'),
  {strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:out+'/check'})
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>out,getNewLine:()=>'\n'}))
program.emit()
const {missing,checkUsables,withUsables,chargesLeft,spent}=require(out+'/check/usables.js')
const walk=require(out+'/check/walk.js'), {TICK_MICROS,cellOf,SPRINT,JUMP,HOLD,DUCK,STEP,RADIUS,PACE}=walk
const load=require('./test-module.cjs')
let {api,client,timer,db,rules,survey,rolls}=load(out)
const notes=[], S=1_000_000n

// ---- The server ----
const ids={}, id=name=>ids[name]??={name,isEqual(o){return o===this},toHexString(){return 'c0ffee'+name}}
const hex=name=>id(name).toHexString()
let tabs={A:client(id('A')),B:client(id('B'))}
let clock=1_000_000n
const stamp=()=>{ for (const p of Object.values(tabs)) p.timestamp.microsSinceUnixEpoch=clock }
stamp()
function tick(camps=false) {
  clock+=TICK_MICROS; stamp()
  const go=(name,reducer)=>{ const row=db[name].roomId.find('alpha'); if (row) reducer(timer(clock),{clock:row}) }
  if (camps) go('campClock',api.campTurn)
  go('attackClock',api.attackTurn); go('shotClock',api.shotTurn); go('gearClock',api.gearTurn)
  if (clock%100_000n<TICK_MICROS) for (const c of [...db.effectClock.iter()]) api.effectTurn(timer(clock),{clock:c})
}
const wait=(micros,camps)=>{ for (let t=0n; t<micros; t+=TICK_MICROS) tick(camps) }
// A long while, without playing every tick of it.
const later=micros=>{ clock+=micros; stamp(); tick() }
// Worn since before this server could tell that it was an artifact: noted as it starts, as worn for long enough.
const before=db.item.insert({id:0n,roomId:'beta',def:'drift_ring',owner:'npc:nobody',slot:'ringLeft',scope:'beta',x:0,z:0}).id
api.joinRoom(tabs.A,{roomId:'alpha',intent:'host'}); api.joinRoom(tabs.B,{roomId:'alpha',intent:'join'})
assert.equal(db.wornSince.item.find(before)?.at,0n); api.inside.unmake(timer(clock),before); assert.equal(Number(db.wornSince.count()),0)
for (let i=0; i<24; i++) tick(true)
const loadLand=who=>{ const seed=survey.seedFor('alpha',0)
  for (const c of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key))
    db.chunk.insert({key:c.key,roomId:'alpha',payload:JSON.stringify(survey.materialize('alpha',seed,c.cx,c.cz))}) }
const EAST={ax:1000,ay:0,az:0}, WEST={ax:-1000,ay:0,az:0}
const rest=c=>{ for (const t of ['attack','hitState','hitForce','sprint','casting']) db[t].key.delete(c.key) }
const itemAt=(owner,slot)=>[...db.item.iter()].find(i=>i.owner===owner&&i.slot===slot)
const player=name=>{
  const who=id(name), key='player:'+hex(name), me=()=>db.player.identity.find(who)
  const c={key,who,owner:hex(name),get p(){return tabs[name]},me,body:()=>db.motion.identity.find(who),health:()=>me().health,
    use:(slot,aim=EAST,item=itemAt(hex(name),'quick:'+slot)?.id??0n)=>{ api.useIntent(tabs[name],{sequence:me().actionSeq+1,slot,item,...aim}); const r=api.myUse(tabs[name])[0]; assert.equal(r.sequence,me().actionSeq); assert.equal(r.now,clock); return r.answer },
    set(at,health=20) {
      const cell={x:cellOf(at.x),z:cellOf(at.z)}
      db.player.identity.update({...me(),...cell,health})
      db.explorer.identity.update({...db.explorer.identity.find(who),...cell,readyAt:0n,downUntil:0n})
      db.motion.identity.update({...c.body(),y:0,vy:0,crouch:false,grip:0,...at}); rest(c); loadLand(who)
    },
    take(def,slot) {
      const back={x:c.body().x,z:c.body().z}, health=c.health(), it=[...db.item.iter()].find(i=>i.def===def&&!i.owner); assert.ok(it,def)
      c.set({x:it.x,z:it.z}); api.pickUp(tabs[name],{itemId:it.id}); assert.equal(db.item.id.find(it.id).owner,c.owner,def+' picked up')
      if (slot) c.move(it.id,slot)
      c.set(back,health); return it.id
    },
    move(item,slot) { api.moveItem(tabs[name],{itemId:item,to:slot}); assert.equal(db.item.id.find(item).slot,slot) },
    readyAt:()=>db.explorer.identity.find(who).readyAt,
    charges(item) { const e=list.find(e=>e.id===db.item.id.find(item).def), r=api.myCharges(tabs[name]).find(r=>r.id===item)
      return r?chargesLeft({max:r.max,every:r.every},r.full,clock):e.charges??1 }}
  return c
}
const npc=camp=>{
  const row=[...db.campUnit.iter()].find(u=>u.camp===camp).key, key='npc:'+row
  const c={key,row,owner:key,body:()=>db.npcBody.key.find(row),health:()=>db.npc.key.find(row).health,
    use:(slot,aim=EAST)=>api.inside.perform(timer(clock),api.inside.characterOf(timer(clock),key),{act:'use',slot,...aim}),
    set(at,health=20) {
      db.npc.key.update({...db.npc.key.find(row),x:cellOf(at.x),z:cellOf(at.z),health})
      db.npcBody.key.update({...c.body(),y:0,vy:0,crouch:false,grip:0,readyAt:0n,downUntil:0n,...at}); rest(c)
    },
    readyAt:()=>c.body().readyAt,
    // As if it were handed that: an NPC's items are rows like anybody's.
    move(item,slot) { const it=db.item.id.find(item); api.inside.putItem(timer(clock),{...it,owner:key,slot,scope:'alpha'}) },
    charges(item) { const e=list.find(e=>e.id===db.item.id.find(item).def), full=db.usableCharge.id.find('item:'+item)?.full??0n
      return chargesLeft({max:e.charges,every:BigInt(e.every*1e6)},full,clock) }}
  return c
}
const A=player('A'), B=player('B'), E=npc('ember'), T=npc('tide')
const select=(c,kit)=>api.setKit(c.p,{kit})
const emptyKit=c=>{
  const kit=[1,0].find(k=>!itemAt(c.owner,'kit'+k+'.mainHand')&&!itemAt(c.owner,'kit'+k+'.offHand'))
  assert.notEqual(kit,undefined,'fixture needs a genuinely empty kit')
  select(c,kit); return kit
}
const spare=def=>db.item.insert({...[...db.item.iter()][0],id:0n,def,owner:'',slot:'',scope:'alpha'}).id
// What the other client sees of somebody.
// What the second client sees of a use: never which item, or from which slot. That is the server's (and their own view's).
const seen=c=>{ const u=api.usesInMyRoom(tabs.B).find(u=>u.who===c.key&&u.phase!=='trigger'); if (!u) return u
  assert.deepEqual([u.item,u.slot],[0n,''],'what others carry is their own business'); const row=db.used.id.find(c.key)
  if (c.who===id('A')) { const own=api.usesInMyRoom(tabs.A).find(u=>u.who===c.key&&u.phase!=='trigger'); assert.deepEqual([own.item,own.slot,own.seq],[row.item,row.slot,u.seq]) }
  return {...u,item:row.item} }
const conditions=c=>api.conditionsInMyRoom(tabs.B).filter(r=>r.who===c.key).map(r=>r.is).sort()
const start={x:-4,z:2}, shots=()=>[...db.projectile.iter()].filter(s=>!s.stopped)
const clear=()=>{ for (const s of [...db.projectile.iter()]) { db.projectile.id.delete(s.id); db.flight.id.delete(s.id); db.spark.id.delete(s.id); db.thrownItem.id.delete(s.id) } }
db.entity.roomId.update({...db.entity.roomId.find('alpha'),health:0})
B.set({x:-9,z:9}); T.set({x:9,z:-9}); E.set({x:-9,z:-9}); A.set(start)

// 1. One of each kind.
const potion=A.take('healing_draught','quick:0'), dart=A.take('ember_dart','quick:1'), knife=A.take('throwing_knife','quick:2'), rune=A.take('ember_rune','quick:3')
{
  assert.equal(A.use(0),'','it goes ahead even at full health: that is for whoever drinks it to know'); wait(S); later(60n*S)
  A.set(start,10); assert.equal(A.charges(potion),4)
  const at=clock; assert.equal(A.use(0),''); const cast=seen(A)
  assert.deepEqual([cast.item,cast.def,cast.motion,cast.phase,cast.castMicros,cast.recoverMicros],[potion,'healing_draught','drink','cast',800_000n,300_000n])
  assert.deepEqual([A.health(),A.charges(potion)],[10,4],'nothing yet'); assert.equal(A.use(1),'busy')
  assert.equal(api.attacksInMyRoom(tabs.B).filter(a=>a.key===A.key).length,0,'nobody is shown a swing')
  wait(800_000n-TICK_MICROS); assert.equal(A.health(),10); tick()
  assert.deepEqual([A.health(),A.charges(potion),seen(A).phase,seen(A).seq],[12,3,'use',cast.seq]); assert.equal(A.readyAt(),at+1_100_000n)
  assert.equal(api.myCharges(tabs.B).length,0,'nobody else is told how many are left')
  A.set(start); T.set({x:start.x+4,z:start.z}); wait(100_000n)
  assert.equal(A.use(1),''); wait(400_000n); assert.deepEqual([shots().length,shots()[0]?.kind],[1,'arcane'])
  assert.deepEqual([A.charges(dart),T.health()],[3,20]); wait(400_000n)
  assert.deepEqual([T.health(),conditions(T),shots().length],[19,['burning'],0],'hit, and it burns'); wait(5n*S); assert.ok(T.health()<19); assert.deepEqual(conditions(T),[])
  A.set(start); T.set({x:start.x+4,z:start.z}); assert.equal(A.use(2),''); wait(S); assert.equal(T.health(),19,'the knife')
  assert.equal(A.charges(knife),2); T.set({x:9,z:-9})
  A.set(start); assert.equal(A.use(3),''); wait(600_000n); const [trap]=api.trapsInMyRoom(tabs.A); assert.deepEqual([trap.def,trap.who,A.charges(rune)],['ember_rune',A.key,0])
  T.set(start); wait(S); assert.equal(T.health(),20,'not before it is ready'); wait(600_000n); assert.equal(T.health(),19); assert.equal(api.trapsInMyRoom(tabs.A).length,0)
  assert.equal(A.health(),20,'its own does nothing to who laid it')
  // The same by an NPC, by the same path.
  const [own,its]=['quick:0','quick:1'].map(s=>itemAt(E.key,s).id)
  E.set({x:-8,z:2},10); T.set({x:9,z:-9}); assert.equal(E.use(0),''); assert.deepEqual([seen(E).item,seen(E).phase],[own,'cast']); wait(800_000n); assert.deepEqual([E.health(),E.charges(own)],[12,3])
  E.set({x:-8,z:2}); T.set({x:-4,z:2}); A.set({x:-4,z:9}); assert.equal(E.use(1),''); wait(S); assert.deepEqual([T.health(),E.charges(its)],[19,3])
  wait(5n*S); clear(); notes.push('a potion, a bolt, a knife and a trap, by a player and an NPC')
}

// 2. A free off hand, and what else refuses.
{
  later(100n*S); T.set({x:9,z:-9}); A.set(start,10)
  select(A,1); const pike=A.take('pike','kit0.mainHand'), shield=A.take('shield')
  const no=(c,slot,why,item)=>{ const before=[c.charges(item),c.readyAt(),seen(c)?.seq,[...db.usableCharge.iter()].length]
    assert.equal(c.use(slot),why); assert.deepEqual([c.charges(item),c.readyAt(),seen(c)?.seq,[...db.usableCharge.iter()].length],before,'refused, nothing is spent or shown'); assert.equal(db.casting.key.find(c.key),undefined) }
  assert.equal(api.inside.offhandFreeOf(tabs.A,api.inside.characterOf(tabs.A,A.key)),true,'in the inactive kit it takes no hand')
  assert.equal(A.use(0),''); wait(800_000n); assert.equal(A.health(),12); wait(300_000n)
  select(A,0); no(A,0,'hands',potion); assert.equal(api.inside.offhandFreeOf(tabs.A,api.inside.characterOf(tabs.A,A.key)),false)
  A.move(shield,'kit1.offHand'); select(A,1); no(A,0,'hands',potion); api.dropItem(tabs.A,{itemId:shield}); wait(S); assert.equal(A.use(0),'','drawn, with an empty off hand'); wait(S)
  // Drawn while it is being used: broken, and nothing is spent.
  select(A,1); wait(S); A.set(start,10); const left=A.charges(potion)
  assert.equal(A.use(0),''); wait(200_000n); select(A,0)
  assert.deepEqual([seen(A).phase,A.charges(potion),A.health()],['broken',left,10]); wait(2n*S); assert.deepEqual([A.health(),A.charges(potion)],[10,left])
  select(A,1); wait(S)
  // One that takes a while to put away leaves no hand for anything until it is; brought out, it breaks what goes on.
  api.dropItem(tabs.A,{itemId:pike}); wait(S); const glaive=A.take('glaive','kit0.mainHand'); wait(S)
  select(A,0); wait(S); select(A,1); wait(300_000n); no(A,0,'busy',potion)
  wait(400_000n); const had=A.charges(potion); assert.equal(A.use(0),''); wait(200_000n); select(A,0); assert.deepEqual([seen(A).phase,A.charges(potion),A.health()],['broken',had,10])
  wait(S); select(A,1); wait(S); api.dropItem(tabs.A,{itemId:glaive}); wait(S)
  // An NPC holds its two-hander drawn, always.
  const its=spare('healing_draught'); T.move(its,'quick:0'); T.set({x:9,z:-9},10); no(T,0,'hands',its)
  // Nothing there, asleep on its feet, silenced, without a charge.
  assert.equal(A.use(7),'slot'); no(E,3,'slot',itemAt(E.key,'quick:0').id)
  A.set(start,10); db.condition.insert({id:A.key+' silenced',key:A.key,is:'silenced',by:'',until:clock+S,left:0,nextAt:0n,resting:false}); no(A,0,'silenced',potion); db.condition.id.delete(A.key+' silenced')
  later(100n*S); for (let i=0; i<4; i++) { A.set(start,10); assert.equal(A.use(0),''); wait(1_200_000n) } no(A,0,'empty',potion)
  // A hit that staggers breaks it.
  A.set(start); assert.equal(A.use(1),''); const darts=A.charges(dart); rolls.push(.3)
  api.inside.hitCharacter(timer(clock),api.inside.characterOf(timer(clock),A.key),1,api.inside.sceneOf(timer(clock),'alpha').land,{who:T.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2}})
  assert.equal(seen(A).phase,'broken'); wait(4n*S); assert.deepEqual([shots().length,A.charges(dart)],[0,darts])
  clear(); notes.push('a free off hand as things are held, and what refuses costs nothing')
}

// 3. The very item it began with.
{
  later(100n*S); const other=A.take('healing_draught'); assert.notEqual(other,potion)
  const began=()=>{ later(60n*S); A.set(start,10); A.move(potion,'quick:0'); wait(TICK_MICROS); assert.equal(A.use(0),''); wait(200_000n); assert.deepEqual([seen(A).phase,seen(A).item],['cast',potion]) }
  const broken=why=>{ const {seq}=seen(A), rows=[...db.usableCharge.iter()].filter(r=>r.full>clock).length
    assert.deepEqual([seen(A).phase,seen(A).item],['broken',potion],why); assert.ok(A.readyAt()>clock,'it still has to recover'); wait(2n*S)
    assert.deepEqual([A.health(),seen(A).phase,seen(A).item,seen(A).seq,rows],[10,'broken',potion,seq,0],why+': nothing drunk, spent or shown in its place') }
  // Swapped after the press and before the server had it: what was asked for isn't there.
  later(60n*S); A.set(start,10); A.move(other,'quick:0'); { const n=seen(A)?.seq, rows=db.usableCharge.count()
    assert.equal(A.use(0,EAST,potion),'changed'); wait(2n*S); assert.deepEqual([A.health(),seen(A)?.seq,db.usableCharge.count(),A.charges(other),A.charges(potion)],[10,n,rows,4,4],'neither is used') }
  began(); A.move(other,'quick:0'); assert.notEqual(db.item.id.find(potion).slot,'quick:0'); broken('swapped for another of the same kind')
  assert.deepEqual([A.charges(other),A.charges(potion)],[4,4])
  assert.equal(A.use(0),''); wait(S); assert.deepEqual([A.health(),A.charges(other)],[12,3],'that one is used when asked for')
  began(); A.move(dart,'quick:0'); broken('swapped for something else'); A.move(dart,'quick:1')
  began(); api.dropItem(tabs.A,{itemId:potion}); assert.equal(db.item.id.find(potion).owner,''); broken('dropped')
  A.set({x:db.item.id.find(potion).x,z:db.item.id.find(potion).z}); api.pickUp(tabs.A,{itemId:potion}); assert.equal(db.item.id.find(potion).owner,A.owner)
  if (db.item.id.find(other).slot==='quick:0') A.move(potion,'quick:0')
  began(); const free=[...Array(8).keys()].map(i=>'pack:'+i).find(s=>!itemAt(A.owner,s)); A.move(potion,free); broken('put in the pack')
  // There and back within the cast is broken all the same.
  began(); A.move(potion,free); A.move(potion,'quick:0'); broken('taken out and put back')
  // Turning what is in another slot about leaves it be.
  began(); A.move(knife,free); A.move(knife,'quick:2'); wait(S); assert.equal(A.health(),12)
  // An NPC's, for another of the same kind too.
  const mine=itemAt(E.key,'quick:0').id, twin=spare('healing_draught')
  E.set({x:-8,z:2},10); const had=E.charges(mine); assert.equal(E.use(0),''); wait(200_000n)
  E.move(mine,'pack:0'); E.move(twin,'quick:0'); assert.deepEqual([seen(E).phase,seen(E).item],['broken',mine]); wait(2n*S)
  assert.deepEqual([E.health(),E.charges(mine),E.charges(twin),seen(E).item],[10,had,had,mine]); assert.equal(E.use(0),''); wait(S); assert.deepEqual([E.health(),seen(E).item],[12,twin])
  // Whatever takes the row away without a word: it is looked at once more as the cast ends.
  began(); db.item.id.update({...db.item.id.find(potion),slot:free}); wait(S); assert.deepEqual([A.health(),seen(A).phase],[10,'broken']); db.item.id.update({...db.item.id.find(potion),slot:'quick:0'})
  notes.push('a use is of the one item it began with')
}

// 3b. What goes between the backpack and the quick slots, either way, or is swapped there, is told to nobody else by
// name (gear_in_my_room); what is taken in hand or put away out of it is, to both.
{
  later(60n*S); A.set(start); const told=()=>['A','B'].map(n=>{ const g=api.gearInMyRoom(tabs[n]).find(g=>g.key===A.key); return [g.seq,g.item,g.other] })
  const goes=(what,item,slot,name,other,open)=>{ const n=told()[0][0]; A.move(item,slot); assert.deepEqual(told(),[[n+1,name,other],open?[n+1,name,other]:[n+1,'','']],what) }
  const at=slot=>itemAt(A.owner,slot)?.id, place=()=>[...Array(8)].map((_,i)=>'pack:'+i).find(p=>!at(p)), free=place()
  goes('out of a quick slot',potion,free,'healing_draught',''); goes('into one',potion,'quick:0','healing_draught','')
  goes('from one to the other',potion,'quick:1','healing_draught','ember_dart'); goes('and back',potion,'quick:0','healing_draught','ember_dart')
  A.move(potion,free); A.move(dart,'quick:0'); goes('for what lies there',potion,'quick:0','healing_draught','ember_dart'); goes('back to its own',dart,'quick:1','ember_dart','')
  emptyKit(A); wait(S); const kit='kit'+db.stance.identity.find(A.who).activeKit+'.mainHand', [dirk,glaive]=['dirk','glaive'].map(def=>{ spare(def); return A.take(def) })
  goes('in hand',dirk,kit,'dirk','',true); wait(S); goes('for what is in hand',glaive,kit,'glaive','dirk',true); wait(S)
  goes('put away',glaive,place(),'glaive','',true); wait(S); goes('within the backpack',dirk,place(),'dirk','')
  for (const itemId of [dirk,glaive]) api.dropItem(tabs.A,{itemId}); wait(S)
  assert.deepEqual([at('quick:0'),at('quick:1')],[potion,dart]); notes.push('what is only in the backpack and the quick slots stays unnamed to others')
}

// 4. Charges come back by the clock and by nothing else.
{
  later(100n*S); A.set(start,10); const spendAll=()=>{ for (let i=0; i<4; i++) { assert.equal(A.use(0),''); wait(1_200_000n) } }
  spendAll(); const [{full}]=api.myCharges(tabs.A).filter(r=>r.id===potion); assert.equal(A.charges(potion),0)
  const same=()=>{ assert.equal(api.myCharges(tabs.A).find(r=>r.id===potion).full,full); assert.equal(A.charges(potion),0); assert.equal(A.use(0),'empty') }
  same(); api.dropItem(tabs.A,{itemId:potion}); A.set({x:db.item.id.find(potion).x,z:db.item.id.find(potion).z},10); api.pickUp(tabs.A,{itemId:potion}); if (db.item.id.find(potion).slot!=='quick:0') A.move(potion,'quick:0'); wait(TICK_MICROS); same()
  // Another of its kind doesn't get round that, and in somebody else's hands neither is this one full.
  const other=[...db.item.iter()].find(i=>i.def==='healing_draught'&&i.owner===A.owner&&i.id!==potion); if (other) { A.move(other.id,'quick:0'); assert.equal(A.use(0),'empty'); A.move(potion,'quick:0') }
  // Away and back.
  api.leave(tabs.A); api.joinRoom(tabs.A,{roomId:'alpha',intent:'join'}); assert.equal(api.myUse(tabs.A).length,1); assert.equal(itemAt(A.owner,'quick:0').id,potion); A.set(start,10); same()
  // Published anew: only the tables stay.
  ;({api,client,timer,db,rules,survey,rolls}=load(out,db)); const old=tabs; tabs={A:client(id('A')),B:client(id('B'))}; stamp()
  for (const n of ['A','B']) api.leave(old[n]),api.joinRoom(tabs[n],{roomId:'alpha',intent:'join'})
  A.set(start,10); B.set({x:-9,z:9}); same()
  // One at a time, on the server's clock.
  clock=full-30n*S; stamp(); assert.equal(A.charges(potion),1); A.set(start,10); assert.equal(A.use(0),''); wait(S); assert.equal(A.charges(potion),0); assert.equal(api.myCharges(tabs.A).find(r=>r.id===potion).full,full+10n*S)
  later(60n*S); assert.equal(A.charges(potion),4); assert.ok(!api.myCharges(tabs.A).some(r=>r.id===potion&&r.full>clock))
  notes.push('charges are saved, and only time brings them back')
}

// 5. Artifacts.
{
  const hit=(n,cause='swing')=>api.inside.hitCharacter(timer(clock),api.inside.characterOf(timer(clock),A.key),n,api.inside.sceneOf(timer(clock),'alpha').land,{who:T.key,impact:0,cause,weapon:'pike',from:{x:0,z:2}})
  const pike=A.take('pike','kit0.mainHand'); select(A,0)
  const feather=A.take('phoenix_feather','amulet'), second=A.take('phoenix_feather'), ring=A.take('thorn_ring','ringLeft')
  // Worn just now, it does nothing yet.
  A.set(start,20); T.set({x:start.x+1,z:start.z}); hit(1); assert.equal(T.health(),20); later(11n*S)
  A.set(start,20); T.set({x:start.x+1,z:start.z}); hit(1); assert.deepEqual([A.health(),T.health()],[19,19],'both hands full, it strikes back'); assert.equal(db.used.id.find(api.usesInMyRoom(tabs.B).find(u=>u.phase==='trigger').who+'!').item,ring)
  wait(TICK_MICROS); hit(1); assert.equal(T.health(),19,'it rests')
  A.set(start,1); hit(5); assert.equal(A.health(),2,'up again'); assert.equal(db.hitState.key.find(A.key).state,'knockdown'); assert.equal(db.explorer.identity.find(A.who).downUntil>clock,true)
  assert.equal(db.used.id.find(api.usesInMyRoom(tabs.B).find(u=>u.phase==='trigger').who+'!').item,feather)
  // Not a second time: not worn anew, not another one, not after coming back.
  A.move(second,'amulet'); later(20n*S); A.set(start,1); hit(5); assert.equal(A.health(),0,'another of its kind has rested as little')
  assert.ok(api.myCharges(tabs.A).some(r=>r.id===second)||[...db.usableCharge.iter()].some(r=>r.id===A.key+' shares:falling')||[...db.usableCharge.iter()].some(r=>r.id.startsWith(A.owner)))
  notes.push('artifacts act with both hands full, once')
}

// 6. Fists and feet wait for a use, and for hands that are busy with what they hold.
{
  later(100n*S); emptyKit(A); wait(S); B.set({x:-9,z:9}); E.set({x:-9,z:-9}); const at={x:start.x+1.5,z:start.z}, mid=()=>api.inside.sceneOf(timer(clock),'alpha')
  const kicked=()=>db.hitState.key.find(T.key)?.cause==='kick', cuts=c=>db.attack.key.find(c.key)
  const does={
    A:{kick:()=>api.bashIntent(tabs.A,{sequence:A.me().actionSeq+1,ax:1000,az:0}),punch:()=>api.windUp(tabs.A,{sequence:A.me().actionSeq+1,ax:1000,az:0,strafe:0})},
    E:Object.fromEntries([['kick',{act:'bash'}],['punch',{act:'swing',press:true}]].map(([k,i])=>[k,()=>api.inside.perform(timer(clock),api.inside.characterOf(timer(clock),E.key),{...i,ax:1000,az:0},mid())]))}
  const sword=itemAt(E.key,'kit0.mainHand'), {equipment}=E.body(); db.item.id.delete(sword.id); db.npcBody.key.update({...E.body(),equipment:''}); wait(S)
  if (itemAt(A.owner,'quick:0')?.def!=='healing_draught') A.move([...db.item.iter()].find(i=>i.owner===A.owner&&i.def==='healing_draught').id,'quick:0')
  for (const [name,c] of [['A',A],['E',E]]) {
    const idle=name==='A'?E:A, {kick,punch}=does[name]
    const set=()=>{ later(60n*S); wait(S); idle.set({x:-9,z:-9}); T.set(at); c.set(start,10) }
    set(); assert.equal(c.use(0),''); wait(200_000n); const row=JSON.stringify(cuts(c),(_,v)=>String(v))
    kick(); punch(); assert.equal(kicked(),false,name+': no kick in the middle of it'); assert.equal(JSON.stringify(cuts(c),(_,v)=>String(v)),row,'nor a punch, now or put by for later')
    wait(S); assert.deepEqual([seen(c).phase,c.health(),T.health()],['use',12,20],'and it is not broken by asking')
    kick(); assert.equal(kicked(),true,name+': a kick after it'); set(); punch(); assert.deepEqual([cuts(c).weapon,cuts(c).side],['fists','rl']); wait(S); assert.equal(T.health(),19)
    set(); punch(); assert.equal(cuts(c).side,'lr'); wait(600_000n); assert.equal(c.use(0),''); wait(1_200_000n); T.set(at); punch(); assert.equal(cuts(c).side,'rl','a use between two punches takes neither turn')
  }
  // What takes a while to put away: neither a hand nor a foot until it is.
  later(60n*S); E.set({x:-9,z:-9}); const glaive=A.take('glaive','kit0.mainHand'); wait(S); select(A,0); wait(S); T.set(at); A.set(start)
  emptyKit(A); wait(300_000n)
  does.A.kick(); does.A.punch(); assert.equal(kicked(),false,'still putting it away'); assert.notEqual(cuts(A)?.phase,'release')
  wait(400_000n); does.A.punch(); assert.equal(cuts(A).weapon,'fists'); T.set(at); A.set(start); does.A.kick(); assert.equal(kicked(),true,'away, it is no hindrance')
  api.dropItem(tabs.A,{itemId:glaive}); db.item.insert(sword); db.npcBody.key.update({...E.body(),equipment}); notes.push('no punch or kick in the middle of a use or a change of gear')
}

// 7. Whom it helps. Two players without a faction are no foes of each other; one of the tide, at
// war with the ember, is a foe of a player of the ember's.
{
  later(100n*S); clear(); for (const s of ['quick:0','quick:1','quick:2','quick:3']) { const it=itemAt(A.owner,s); if (it) api.dropItem(tabs.A,{itemId:it.id}) }
  emptyKit(A); wait(S); T.set({x:9,z:-9}); E.set({x:-9,z:-9}); B.set({x:-9,z:9})
  const has=['kind_dart','gathering','kind_flask','kind_rune'].map((def,i)=>A.take(def,'quick:'+i)), side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  /** A uses each at somebody hurt four cells east, or two for the nova, and what health that leaves them with; every use costs a charge. */
  const by=(c,...sides)=>{ side(A,sides[0]??''); if (c===B) side(B,sides[1]??''); return has.map((item,slot)=>{
    later(60n*S); A.set(start,10); c.set({x:start.x+(slot===1?2:4),z:start.z},10); db.condition.id.delete(c.key+' steadfast'); wait(TICK_MICROS)
    assert.equal(A.use(slot),''); wait(500_000n); assert.equal(A.charges(item),3,'spent as it goes off, whoever is there')
    if (slot===3) { A.set({x:-8,z:8},20); wait(S); c.set(start,10) }
    wait(1_500_000n); if (!slot) assert.deepEqual(conditions(c),c.health()>10?['steadfast']:[],'and the rest of it with it')
    if (slot===1) assert.equal(A.health(),11,'the user of a nova too'); if (slot===3) for (const t of [...db.trap.iter()]) db.trap.id.delete(t.id)
    clear(); return c.health() }) }
  assert.deepEqual(by(B),[12,11,11,11],'another player, without a faction')
  assert.deepEqual(by(B,'ember'),[12,11,11,11],'one of a faction helps one of none'); assert.deepEqual(by(B,'ember','ember'),[12,11,11,11],'an ally')
  assert.deepEqual(by(B,'ember','tide'),[10,10,10,10],'a foe has nothing of it, player or not'); assert.deepEqual(by(T,'ember'),[10,10,10,10],'nor a fighter of theirs')
  assert.deepEqual(by(T),[10,10,10,10],'nor an NPC that is nobody\'s friend'); assert.deepEqual(by(E,'ember'),[12,11,11,11],'but one of your own does')
  T.set({x:9,z:-9}); E.set({x:-9,z:-9})
  // Past a foe in the way, to the one behind them.
  side(A,'ember'); later(60n*S); A.set(start); T.set({x:start.x+2,z:start.z},10); side(B,''); B.set({x:start.x+4,z:start.z},10); assert.equal(A.use(0),''); wait(2n*S); assert.deepEqual([T.health(),B.health()],[10,12]); T.set({x:9,z:-9})
  // Nobody at all there: it costs a charge like a knife that misses.
  later(60n*S); A.set(start); B.set({x:-9,z:9}); assert.equal(A.use(0),''); wait(2n*S); assert.deepEqual([A.charges(has[0]),shots().length],[3,0])
  // An NPC's is no other: a player it has no quarrel with, and not one at war with it. Its AI goes to nobody but its own.
  const its=spare('kind_dart'); E.move(its,'quick:2')
  for (const [faction,health] of [['',12],['tide',10]]) { later(60n*S); A.set({x:-9,z:9}); side(B,faction); E.set(start); B.set({x:start.x+4,z:start.z},10); assert.equal(E.use(2),''); wait(2n*S); assert.deepEqual([B.health(),E.charges(its)],[health,3]) }
  side(A,''); side(B,''); later(60n*S); E.set(start); B.set({x:start.x+4,z:start.z},10); const wish=()=>{ for (let i=0; i<40 && E.charges(its)===4; i++) { T.set({x:14,z:-14}); tick(true) } return E.charges(its) } // its foe kept out of a dart's reach: it would fight that first
  assert.equal(wish(),4,'it sets out to help its own only')
  side(B,'ember'); E.set(start); B.set({x:start.x+4,z:start.z},10); assert.equal(wish(),3); T.set({x:9,z:-9})
  // What hurts is as before: a bolt for foes goes past a player there is no quarrel with.
  side(A,''); side(B,''); E.set({x:-9,z:-9}); api.dropItem(tabs.A,{itemId:has[0]}); wait(S); const dart=A.take('ember_dart','quick:0'); later(60n*S); A.set(start); B.set({x:start.x+4,z:start.z}); assert.equal(A.use(0),''); wait(2n*S); assert.deepEqual([B.health(),A.charges(dart),conditions(B)],[20,3,[]])
  db.item.id.delete(its); clear(); notes.push('what helps reaches players who are no foes')
}

// 8. What lies there for a while, who goes slowly, who isn't seen, what is only so of somebody
// (when), and what an artifact gives for as long as it is worn.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  for (const def of laterOn) if (![...nested,...words].some(e=>e.id===def)) spare(def)
  emptyKit(A); wait(S); E.set({x:-9,z:-9}); B.set({x:-9,z:9}); T.set({x:9,z:-9}); A.set(start)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), scene=()=>api.inside.sceneOf(now(),'alpha')
  const steps=(c,n,mx,mz,bits)=>{ const from={...c.body()}; for (let i=0; i<n; i++) { tick(); api.inside.perform(now(),actor(c),{act:'walk',mx,mz,bits},scene()) } return Math.hypot(c.body().x-from.x,c.body().z-from.z) }
  const lies=kind=>[...db.projectile.iter()].filter(s=>!s.stopped&&s.kind===kind), hands=[], arm=(...defs)=>{ for (const i of hands.splice(0)) api.dropItem(tabs.A,{itemId:i}); wait(TICK_MICROS); defs.forEach((d,i)=>hands.push(A.take(d,'quick:'+i))) }
  const hurt=(c,n,by,cause='swing')=>api.inside.hitCharacter(now(),actor(c),n,scene().land,{who:by.key,impact:0,cause,weapon:'pike',from:{x:0,z:2}})
  const ail=(c,is,seconds)=>db.condition.insert({id:c.key+' '+is,key:c.key,is,by:'',until:clock+BigInt(seconds)*S,left:0,nextAt:clock+99n*S,resting:false})

  // A zone: every second for four, whoever is in it by then, foes only; one of a kind from the same hands.
  arm('pitch_jar','hush_sigil','gloam_draught','far_eye')
  T.set({x:start.x+4,z:start.z}); B.set({x:start.x+4,z:start.z+1}); assert.equal(A.use(0),''); wait(S)
  assert.deepEqual([lies('sigil').length,T.health(),conditions(T)],[1,20,[]],'it lies there, and has done nothing yet')
  // Everybody in the room is told how far it reaches, by a number no ring has.
  { const [shot]=lies('sigil'), seen=[tabs.A,tabs.B].map(tab=>api.fieldsInMyRoom(tab)); assert.deepEqual(seen.map(rows=>rows.length),[1,1])
    for (const [z] of seen) assert.deepEqual([z.id,z.kind,z.def,z.who,z.x,z.z,z.radius,z.length,z.at,z.until-clock],[shot.id+(1n<<63n),'zone','pitch_jar',A.key,shot.x,shot.z,2,0,0n,4n*S-(clock-db.flight.id.find(shot.id).launchedAt)]) }
  wait(S); assert.deepEqual([T.health(),B.health(),conditions(T),conditions(B)],[19,20,['slowed'],[]],'a player there is no quarrel with has none of it')
  T.set({x:9,z:-9}); wait(S); E.set({x:start.x+4,z:start.z}); wait(S); assert.deepEqual([T.health(),E.health()],[20,19],'whoever comes meanwhile, and nobody who left')
  assert.equal(A.use(0),''); wait(S); assert.deepEqual([lies('sigil').length,api.fieldsInMyRoom(tabs.B).length],[1,1],'a second one ends the first'); E.set({x:-9,z:-9}); wait(5n*S); assert.deepEqual([lies('sigil').length,Number(db.left.count()),Number(db.spark.count()),api.fieldsInMyRoom(tabs.B).length],[0,0,0,0],'and nothing is left of them')
  // Steady harm: nobody's use is broken by it.
  T.set({x:9,z:-9}); later(60n*S); E.set({x:start.x+4,z:start.z},10); A.set(start); assert.equal(A.use(0),''); wait(1_200_000n)
  { const mine=itemAt(E.key,'quick:0').id, had=E.charges(mine); assert.equal(E.use(0),''); wait(900_000n); assert.deepEqual([E.health(),E.charges(mine)],[11,had-1]) } wait(4n*S); clear()

  // Slowed: half of a walk and no sprint, a player and an NPC by the same path; the one of another isn't.
  E.set({x:-9,z:-9}); T.set({x:9,z:-9})
  for (const c of [A,E]) { const go=bits=>{ c.set({x:-4,z:-4}); if (c===E) A.set({x:-9,z:9}); return steps(c,10,0,1000,bits) }
    const full=go(0), fast=go(SPRINT); assert.ok(fast>full*1.2); ail(c,'slowed',60); const slow=go(0)
    assert.ok(Math.abs(slow-full/2)<.01,'half: '+slow+' of '+full); assert.ok(Math.abs(go(SPRINT)-slow)<.01,'and no sprint'); db.condition.id.delete(c.key+' slowed'); assert.ok(Math.abs(go(0)-full)<.01) }

  // A halo takes what is meant for its user and friends, till it has taken its fill.
  later(60n*S); A.set(start); T.set({x:start.x+1,z:start.z}); E.set({x:-9,z:-9}); B.set({x:start.x,z:start.z+1}); assert.equal(A.use(1),''); wait(500_000n); assert.equal(lies('halo').length,1)
  hurt(A,2,T); hurt(B,1,T); assert.deepEqual([A.health(),B.health()],[20,20],'three taken'); wait(TICK_MICROS); hurt(A,1,T); assert.equal(A.health(),19); wait(100_000n); assert.equal(lies('halo').length,0)

  // Unseen by its foes until it strikes, or until the time is over. Others see it all the while.
  const hidden=(by,c)=>api.inside.sightIn(now(),'alpha',api.inside.feudIn(now(),'alpha')).hidden(actor(by),actor(c)), side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  side(A,'ember'); later(60n*S); A.set(start); assert.equal(hidden(T,A),false); assert.equal(A.use(2),''); wait(S); assert.deepEqual([hidden(T,A),hidden(E,A),hidden(B,A)],[true,false,false])
  wait(4n*S+500_000n); assert.equal(hidden(T,A),false,'over'); assert.equal(Number(db.veil.count()),0)
  later(60n*S); A.set(start); T.set({x:9,z:-9}); assert.equal(A.use(2),''); wait(S); assert.equal(A.use(1),''); wait(S); assert.equal(hidden(T,A),true,'what harms nobody gives nobody away'); assert.equal(A.use(0),''); assert.equal(hidden(T,A),false,'what harms does, as it begins')
  wait(8n*S); clear()
  // The far eye shows its side who is unseen, to the ones about it alone.
  side(A,''); side(B,'tide'); side(A,'ember'); later(60n*S); A.set(start); B.set({x:start.x+3,z:start.z}); db.veil.insert({key:B.key,roomId:'alpha',until:clock+60n*S}); assert.equal(hidden(A,B),true)
  assert.equal(A.use(3),''); wait(S); assert.deepEqual([hidden(A,B),hidden(E,B)],[false,false]); B.set({x:9,z:9}); assert.equal(hidden(A,B),true,'out of it again'); wait(9n*S); assert.equal(lies('eye').length,0); db.veil.key.delete(B.key); side(A,''); side(B,'')

  // A trap that stays: for one after another, anew only once half of what it gives is over.
  arm('tangle_net','ash_end'); later(60n*S); A.set(start); B.set({x:-9,z:9}); assert.equal(A.use(0),''); wait(S); A.set({x:-9,z:9}); T.set(start); wait(200_000n)
  const until=c=>db.condition.id.find(c.key+' slowed')?.until, first=until(T); assert.ok(first); wait(S); assert.equal(until(T),first,'not every time it looks'); wait(S+200_000n); assert.ok(until(T)>first,'but before it is over')
  T.set({x:9,z:-9}); E.set(start); wait(200_000n); assert.ok(until(E)); assert.equal(api.trapsInMyRoom(tabs.A).length,1); later(60n*S); wait(200_000n); assert.equal(api.trapsInMyRoom(tabs.A).length,0,'until its time is over'); E.set({x:-9,z:-9})

  // Only when: more for one that burns, and that puts it out.
  later(60n*S); for (const burning of [false,true]) { A.set(start); T.set({x:start.x+4,z:start.z}); if (burning) ail(T,'burning',60); assert.equal(A.use(1),''); wait(S); assert.deepEqual([T.health(),conditions(T)],[burning?17:19,[]]); wait(TICK_MICROS*8n) }

  // Worn: for as long as it is, once it has been on for long enough, and as long as its test is met. It is no row that ends or can be stripped.
  arm(); const band=A.take('root_band','ringLeft'), cinder=A.take('cinder_ring','ringRight'), has=is=>api.inside.use.has(now(),A.key,is)
  A.set(start,8); assert.equal(has('steadfast'),false); later(11n*S); assert.deepEqual([has('steadfast'),has('forceful'),has('keen')],[true,true,false]); assert.equal(conditions(A).length,0)
  A.set(start,20); assert.equal(has('steadfast'),false,'not while whole'); A.set(start,8); assert.equal(has('steadfast'),true); A.move(band,'pack:0'); assert.equal(has('steadfast'),false)
  // What the other one in it has to be.
  A.set(start); T.set({x:start.x+1,z:start.z}); hurt(A,1,T); assert.equal(T.health(),20,'it isn\'t burning'); assert.equal(A.charges(cinder),1); wait(TICK_MICROS); ail(T,'burning',60); hurt(A,1,T); assert.deepEqual([T.health(),A.charges(cinder)],[19,0])
  db.condition.id.delete(T.key+' burning'); T.set({x:9,z:-9}); clear(); notes.push('zones, halos, veils, far eyes, traps that stay, tests and what is worn')
}

// 8b. Whom an inner part is for. A player of the ember has another player without a faction, one
// of the tide and one of their own side by side: what is for friends stays for friends however deep it is.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  for (const e of nested) spare(e.id)
  emptyKit(A); wait(S); const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  side(A,'ember'); side(B,''); const at={x:start.x+4,z:start.z}
  /** The first of them where it goes, the other two beside, at 10 each; what health they have after it. */
  const by=(def,first)=>{ const it=A.take(def,'quick:0'); later(60n*S); clear(); A.set(start)
    const trap=def==='in_rune', there=trap?start:at, rest=[B,T,E].filter(c=>c!==first), stand=()=>{ first.set(there,10); rest.forEach((c,i)=>c.set({x:there.x,z:there.z+(i?-1.3:1.3)},10)) }
    if (trap) [B,T,E].forEach((c,i)=>c.set({x:-9+3*i,z:-9})); else stand()
    wait(TICK_MICROS); assert.equal(A.use(0),''); if (trap) { wait(600_000n); A.set({x:-9,z:9}); stand() }
    wait(5n*S); assert.equal(A.charges(it),3); const is=[B,T,E].map(c=>c.health()); clear(); api.dropItem(tabs.A,{itemId:it}); return is }
  assert.deepEqual(by('in_dart',B),[12,10,12],'a player there is no quarrel with and an ally, no foe'); assert.deepEqual(by('in_dart',E),[12,10,12])
  assert.deepEqual(by('in_dew',B),[13,10,13],'and the same from a zone it leaves')
  assert.deepEqual(by('in_flask',B),[12,10,12]); assert.deepEqual(by('in_call',B),[12,10,12]); assert.deepEqual(by('in_rune',B),[12,10,12])
  // One of the tide's players is as much a foe as its fighter.
  side(B,'tide'); assert.deepEqual(by('in_dart',E),[10,10,12]); assert.deepEqual(by('in_dew',E),[10,10,13]); side(B,'')
  // For one without a faction: the other player, and no NPC.
  side(A,''); for (const def of ['in_dart','in_dew']) assert.deepEqual(by(def,B),[def==='in_dart'?12:13,10,10]); side(A,'ember')
  // Unless it says: foes round a friend, friends round a foe. What it says goes on inward, and no further than itself.
  assert.deepEqual(by('turn_dart',B),[11,9,11]); assert.deepEqual(by('spite_dart',T),[11,9,11]); assert.deepEqual(by('spite_dew',T),[13,10,13])
  // The other one in an artifact's event has foes round them, unless it says.
  A.take('spite_ring','ringLeft'); later(11n*S); A.set({x:-9,z:9},20); T.set(at,10); B.set({x:at.x,z:at.z+1.3},10); E.set({x:at.x,z:at.z-1.3},10); wait(TICK_MICROS)
  api.inside.hitCharacter(timer(clock),api.inside.characterOf(timer(clock),A.key),1,api.inside.sceneOf(timer(clock),'alpha').land,{who:T.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2}})
  assert.deepEqual([B,T,E].map(c=>c.health()),[11,9,11]); side(A,''); clear(); notes.push('an inner part is for whom the outer one is')
}

// 8c. The rest of what a use does, by a player and an NPC alike, to a foe of both or a friend:
// a touch, a cone and what is on a weapon; what comes back to the user, later, or as somebody falls;
// conditions stolen, handed over and spread; drags and lifts.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  emptyKit(A); wait(S)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), scene=()=>api.inside.sceneOf(now(),'alpha'), side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const far=[{x:-9,z:9},{x:9,z:-9},{x:-9,z:-9},{x:9,z:9}], away=(...kept)=>[A,B,E,T].forEach((c,i)=>{ if (!kept.includes(c)) c.set(far[i]) }), well=()=>{ for (const c of [...db.condition.iter()]) db.condition.id.delete(c.id) }
  const ail=(c,is,seconds,by='')=>db.condition.insert({id:c.key+' '+is,key:c.key,is,by,until:clock+BigInt(Math.round(seconds*1e6)),left:({shelled:2,dulled:1,marked:1})[is]??0,nextAt:clock+99n*S,resting:false})
  const hit=(c,by,n=1,how={})=>api.inside.hitCharacter(now(),actor(c),n,scene().land,{who:by.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2},...how})
  const at=(dx,dz=0)=>({x:start.x+dx,z:start.z+dz}), HERE=start
  side(A,'ember')
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    let mine
    /** It has one of those to use, and everybody is away, well and rested. */
    const give=def=>{ if (mine) { if (c===A) api.dropItem(tabs.A,{itemId:mine}); db.item.id.delete(mine) } later(60n*S); clear(); well(); away(); wait(TICK_MICROS)
      if (c===A) { spare(def); mine=A.take(def,'quick:3') } else { mine=spare(def); E.move(mine,'quick:3') } c.set(HERE); wait(TICK_MICROS); return mine }
    const go=(micros=S,aim=EAST)=>{ assert.equal(c.use(3,aim),'',name); wait(micros) }
    // A touch: the nearest foe in front, within its reach, and nobody else; a friend it would do nothing for is passed by.
    give('hand_spark'); T.set(at(1.5)); go(); assert.deepEqual([T.health(),c.charges(mine)],[18,3],name+' touches')
    wait(S); c.set(HERE); T.set(at(-1.5)); go(); assert.equal(T.health(),20,'not one behind'); wait(S); c.set(HERE); T.set(at(3.5)); go(); assert.deepEqual([T.health(),c.charges(mine)],[20,1],'nor out of reach, and that is a charge')
    give('hand_balm'); B.set(at(1)); friend.set(at(1.6),10); go(); assert.deepEqual([friend.health(),B.health()],[13,20],'the one who needs it'); friend.set(at(1.6),10); wait(S); T.set(at(1),10); c.set(HERE); go(); assert.deepEqual([T.health(),friend.health()],[10,13],'and no foe')
    // A cone: every foe within it.
    give('flame_fan'); side(B,'tide'); T.set(at(3,.8)); B.set(at(4,-.8)); friend.set(at(2.5)); go(); assert.deepEqual([T.health(),B.health(),friend.health(),c.charges(mine)],[19,19,20,3],name+' fans')
    wait(S); c.set(HERE); T.set(at(1,3)); B.set(at(-2)); go(); assert.deepEqual([T.health(),B.health()],[20,20]); side(B,'')
    // Once for the user, however many it meets.
    give('leech_flask'); side(B,'tide'); T.set(at(4)); B.set(at(4,1)); c.set(HERE,10); go(1_500_000n); assert.deepEqual([T.health(),B.health(),c.health()],[19,19,12],'its user has two of it, once')
    side(B,''); clear()
    give('leech_dart'); T.set(at(4)); c.set(HERE,10); go(); assert.deepEqual([T.health(),c.health()],[19,12]); assert.equal(Number(db.sparkUser.count()),0,'nothing is kept of it')
    // Later: and not when its time comes too late.
    give('slow_dart'); T.set(at(4)); go(700_000n); assert.equal(T.health(),20,'not yet'); assert.equal(Number(db.waiting.count()),1); wait(1_500_000n); assert.deepEqual([T.health(),Number(db.waiting.count())],[18,0])
    // Once it falls, whoever fells it; a second mark only makes it last longer.
    give('death_mark'); T.set(at(4)); go(); wait(S); T.set(at(4)); c.set(HERE); go(); assert.equal(Number(db.waiting.count()),1); T.set(at(4),1); side(B,'tide'); B.set(at(4,1)); c.set(HERE,10)
    hit(B,friend); assert.deepEqual([B.health(),Number(db.waiting.count())],[19,1]); B.set(at(4,1)); assert.equal(T.health(),1)
    { const had=[...db.item.iter()].filter(i=>i.owner===T.key); hit(T,friend); assert.equal(T.health(),0); for (const i of had) db.item.id.delete(i.id),db.item.insert(i)
      assert.deepEqual([B.health(),c.health(),Number(db.waiting.count())],[19,13,0],'round where it fell, and for its user'); T.set(at(4)) }
    B.set(at(4)); T.set(far[3]); wait(S); c.set(HERE,10); give('death_mark'); side(B,'tide'); B.set(at(4)); T.set(at(4,1)); go(); B.set(at(4),1); c.set(HERE,10); hit(B,friend); assert.equal(B.health(),0); assert.deepEqual([T.health(),c.health()],[19,13],'a player who falls the same')
    B.set(far[1]); side(B,'')
    give('death_mark'); T.set(at(4)); go(); assert.equal(Number(db.waiting.count()),1); later(21n*S); wait(200_000n); assert.equal(Number(db.waiting.count()),0,'over')
    // Stolen: the good one that lasts longest, as it is. Handed over: every bad one. Spread: to foes round it.
    give('thief_dart'); T.set(at(4)); ail(T,'keen',3); ail(T,'shelled',30); go(); assert.deepEqual([conditions(T),conditions(c)],[['keen'],['shelled']],name+' takes it'); { const r=db.condition.id.find(c.key+' shelled'); assert.equal(r.left,2); assert.ok(r.until>clock+27n*S&&r.until<=clock+30n*S) }
    give('gift_dart'); T.set(at(4)); ail(c,'marked',30); ail(c,'slowed',20); ail(c,'keen',20); go(); assert.deepEqual([conditions(c),conditions(T)],[['keen'],['marked','slowed']],'and gives what it has')
    give('plague_dart'); side(B,'tide'); T.set(at(4)); B.set(at(4,2)); friend.set(at(4,-2)); ail(T,'slowed',20); ail(T,'marked',20); ail(T,'keen',20); go(); assert.deepEqual([conditions(B),conditions(friend)],[['marked','slowed'],[]],'to those of its side alone'); side(B,'')
    // Dragged toward the user, never past them, and not at all when steadfast. Up, and down again.
    give('hook_dart'); T.set(at(5)); go(1_500_000n); assert.ok(Math.abs(T.body().x-at(2).x)<.3,name+' drags it three cells: '+(T.body().x-start.x)); wait(S); c.set(HERE); T.set(at(2)); go(1_500_000n); assert.ok(T.body().x>start.x+.5&&T.body().x<start.x+1.6,'up to them: '+(T.body().x-start.x)); assert.deepEqual([c.health(),T.health()],[20,20],'nobody is hurt by it')
    wait(S); c.set(HERE); T.set(at(5)); ail(T,'steadfast',30); go(1_500_000n); assert.ok(Math.abs(T.body().x-at(5).x)<.1,'steadfast')
    give('toss_dart'); T.set(at(4)); assert.equal(c.use(3),''); let top=0; for (let i=0; i<60; i++) { tick(); if (T===T) api.inside.perform(now(),actor(T),{act:'walk',mx:0,mz:0,bits:0},scene()); top=Math.max(top,T.body().y) } assert.ok(top>.8&&top<3,name+' throws it up: '+top); assert.ok(T.body().y<.01)
    give('hand_spark'); if (c===A) api.dropItem(tabs.A,{itemId:mine}); db.item.id.delete(mine); mine=undefined; away(); wait(S)
  }
  side(A,''); clear(); well(); notes.push('touches, cones, what comes back, later or as one falls, what is stolen, handed over and spread, drags and lifts')
}

// 8d. What is on a weapon, and what the rest of the conditions do, to a player and an NPC alike.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), scene=()=>api.inside.sceneOf(now(),'alpha'), {use}=api.inside
  const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const at=(dx,dz=0)=>({x:start.x+dx,z:start.z+dz}), ail=(c,is,seconds,by='')=>{ if (!Number(db.effectClock.count())) db.effectClock.insert({scheduledId:0n,scheduledAt:0n}); db.condition.insert({id:c.key+' '+is,key:c.key,is,by,until:clock+BigInt(Math.round(seconds*1e6)),left:({shelled:2,dulled:1})[is]??0,nextAt:clock+99n*S,resting:false}) }
  const well=()=>{ for (const c of [...db.condition.iter()]) db.condition.id.delete(c.id) }
  const hit=(c,by,n=1,how={})=>api.inside.hitCharacter(now(),actor(c),n,scene().land,{who:by.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2},...how})
  const act=(c,how)=>c===A?({swing:()=>api.windUp(tabs.A,{sequence:A.me().actionSeq+1,ax:1000,az:0,strafe:0}),shoot:()=>api.shootIntent(tabs.A,{sequence:A.me().actionSeq+1,...EAST})})[how]()
    :api.inside.perform(now(),actor(c),how==='swing'?{act:'swing',press:true,ax:1000,az:0}:{act:'shoot',...EAST},scene())
  side(A,'ember'); const sword=itemAt(E.key,'kit0.mainHand').id, {equipment}=E.body(), blade=A.take('sword','kit0.mainHand')
  for (const [name,c,friend,held] of [['a player',A,E,blade],['an NPC',E,A,sword]]) {
    const oil=spare('tar_oil'); if (c===A) select(A,0)
    const its=c===A?A.take('tar_oil','quick:3'):oil; if (c===E) E.move(oil,'quick:3')
    const set=()=>{ later(60n*S); clear(); well(); friend.set({x:-9,z:9}); B.set({x:9,z:9}); T.set(at(1.5)); c.set(start); wait(TICK_MICROS); c.set(start); T.set(at(1.5)) }, coat=()=>db.coat.item.find(held)?.left
    const swing=()=>{ T.set(at(1.5)); c.set(start); act(c,'swing'); wait(S) }
    // On the very weapon, for its next two hits; one that meets nobody is none of them.
    set(); swing(); assert.deepEqual([T.health()<20,conditions(T)],[true,[]],name+' swings')
    assert.equal(c.use(3),''); wait(2n*S); assert.deepEqual([coat(),c.charges(its)],[2,3],name+' oils it')
    T.set(at(9)); c.set(start); act(c,'swing'); wait(S); assert.equal(coat(),2,'at nobody')
    swing(); assert.deepEqual([conditions(T),coat()],[['slowed'],1]); hit(T,c); assert.equal(coat(),1,'a hit by other means leaves it')
    well(); swing(); assert.deepEqual([conditions(T),coat()],[['slowed'],undefined],'the last of it'); well(); swing(); assert.deepEqual(conditions(T),[])
    // Again before it is gone: as new. And another's hands have no use of it.
    set(); assert.equal(c.use(3),''); wait(2n*S); swing(); assert.equal(coat(),1); c.set(start); assert.equal(c.use(3),''); wait(2n*S); assert.equal(coat(),2)
    // One that takes its user somewhere: the way they looked as they put it on, wherever they have looked since.
    { c.move(its,'pack:7'); const more=['oil_way','side_step'].map((def,i)=>{ const it=spare(def); if (c===A) return A.take(def,'quick:'+(i+2)); E.move(it,'quick:'+(i+2)); return it })
      for (const last of [false,true]) { if (!last) { set(); assert.equal(c.use(2),''); wait(2n*S); assert.equal(coat(),2) } c.set(start); assert.equal(c.use(3,WEST),''); wait(2n*S); assert.ok(c.body().x<start.x-5); swing(); assert.ok(Math.abs(c.body().x-start.x-4)<.02,name+' goes on past them '+c.body().x); assert.equal(Number(db.heading.count()),last?0:1) }
      for (const i of more) { if (c===A) api.dropItem(tabs.A,{itemId:i}); db.item.id.delete(i) } c.move(its,'quick:3') }
    set(); assert.equal(c.use(3),''); wait(2n*S); assert.equal(coat(),2)
    if (c===A) { emptyKit(A); wait(S); assert.equal(coat(),2,'put away it stays'); api.dropItem(tabs.A,{itemId:held}); assert.equal(coat(),undefined,'dropped it is gone')
      later(9n*S); const before=A.charges(its); A.set(start); assert.equal(A.use(3),'weapon'); assert.equal(A.charges(its),before,'and with no weapon there is nothing to put it on') }
    else { db.item.id.delete(held); const row=db.coat.item.find(held); if (row) db.coat.item.delete(held); wait(TICK_MICROS); assert.equal(E.use(3),'weapon') }
    // A bow's shots carry it as well.
    const bow=spare('bow'); db.item.id.update({...db.item.id.find(bow),owner:c.owner,slot:'kit0.mainHand',scope:db.item.id.find(its).scope})
    if (c===A) { select(A,1); wait(S); set(); const charges=c.charges(its); assert.equal(c.use(3),'weapon',"an inactive bow is not the weapon in hand"); assert.equal(c.charges(its),charges); select(A,0); wait(S); A.set(start); assert.equal(c.use(3),'hands'); db.coat.insert({item:bow,key:c.key,def:'tar_oil',left:2}) }
    else { db.npcBody.key.update({...E.body(),equipment:'bow'}); set(); assert.equal(c.use(3),'hands',"drawn, it takes both"); db.coat.insert({item:bow,key:c.key,def:'tar_oil',left:2}) }
    T.set(at(4)); c.set(start); act(c,'shoot'); wait(2n*S); assert.deepEqual([T.health()<20,conditions(T),db.coat.item.find(bow)?.left],[true,['slowed'],1],name+' shoots')
    if (c===A) { api.dropItem(tabs.A,{itemId:bow}); api.dropItem(tabs.A,{itemId:its}); db.item.id.delete(its) } else { db.item.id.delete(its); db.item.insert({...db.item.id.find(bow),id:sword,def:'sword'}); db.npcBody.key.update({...E.body(),equipment}) }
    db.item.id.delete(bow); db.coat.item.delete(bow)
  }
  // It is that very weapon's, the one the shot or the swing left, whatever is in hand by the time that lands.
  {
    const put=(c,def,slot)=>{ const n=spare(def); db.item.id.update({...db.item.id.find(n),owner:c.owner,slot,scope:'alpha'}); return n }
    const oil=(item,c,left=2)=>{ db.coat.item.delete(item); db.coat.insert({item,key:c.key,def:'tar_oil',left}) }, left=item=>db.coat.item.find(item)?.left
    const kit=n=>select(A,n), unhurt=()=>assert.deepEqual([T.health(),conditions(T)],[20,[]],'still on its way')
    const mine=[put(A,'bow','kit0.mainHand'),put(A,'bow','kit1.mainHand')], [first,second]=mine
    const set=()=>{ later(60n*S); clear(); well(); for (const b of mine) db.coat.item.delete(b); E.set({x:-9,z:9}); B.set({x:9,z:9}); T.set(at(4)); kit(0); wait(S); A.set(start); T.set(at(4)) }
    const loose=()=>{ act(A,'shoot'); wait(TICK_MICROS); assert.equal(shots().length,1); unhurt() }, lands=(slowed,what)=>{ wait(S); assert.deepEqual([T.health()<20,conditions(T)],[true,slowed?['slowed']:[]],what) }
    set(); oil(first,A,1); loose(); kit(1); lands(true,'from the first bow, with the clean second one in hand'); assert.equal(left(first),undefined,'and that was its last')
    set(); oil(first,A); loose(); A.move(second,'pack:7'); kit(1); lands(true,'and with the empty kit selected'); assert.equal(left(first),1); A.move(second,'kit1.mainHand')
    set(); oil(second,A); loose(); kit(1); lands(false,'a clean one of the same kind has none of what is on the second'); assert.equal(left(second),2)
    set(); oil(first,A); oil(second,A); loose(); kit(1); lands(true,'both oiled'); assert.deepEqual(mine.map(left),[1,2],'it is the one that shot which has less')
    set(); loose(); oil(first,A); lands(false,'oiled only after it was loosed'); assert.equal(left(first),2)
    // Another's by the time it lands: nothing of theirs is used up, nor does it do anything.
    set(); oil(first,A); loose(); api.dropItem(tabs.A,{itemId:first}); lands(false,'dropped meanwhile'); assert.equal(left(first),undefined)
    db.item.id.update({...db.item.id.find(first),owner:A.owner,slot:'kit0.mainHand',scope:'alpha'}); set(); oil(first,A); loose()
    api.dropItem(tabs.A,{itemId:first}); db.item.id.update({...db.item.id.find(first),owner:B.owner,slot:'kit0.mainHand',scope:'alpha'}); oil(first,B); lands(false,"another's now, who has oiled it"); assert.equal(left(first),2)
    assert.equal(Number(db.coatedShot.count()),0,'and none of it is left lying'); db.coat.item.delete(first); for (const b of mine) db.item.id.delete(b)
    // An NPC's likewise, whose bow is another one of its kind by then.
    const its=db.item.id.find(sword), old=E.body().equipment, bow=its.id
    db.item.id.update({...its,def:'bow'}); db.npcBody.key.update({...E.body(),equipment:'bow'}); later(60n*S); clear(); well(); A.set({x:-9,z:9}); T.set(at(4)); E.set(start); wait(TICK_MICROS); E.set(start); T.set(at(4)); oil(bow,E)
    act(E,'shoot'); wait(TICK_MICROS); unhurt(); db.item.id.update({...db.item.id.find(bow),slot:'pack:5'}); const next=put({owner:its.owner},'bow','kit0.mainHand'); oil(next,E)
    lands(true,'an NPC shoots'); assert.deepEqual([left(bow),left(next)],[1,2]); db.item.id.delete(next); for (const b of [bow,next]) db.coat.item.delete(b)
    db.item.id.update({...its}); db.npcBody.key.update({...E.body(),equipment:old}); well()
    // A weapon in each hand: each cut has what is on its own.
    const pair=[put(A,'dirk','kit0.mainHand'),put(A,'dirk','kit0.offHand')], cut=()=>{ T.set(at(1.5)); A.set(start); act(A,'swing'); wait(S); const c=conditions(T); well(); return [T.health()<20,c.join()] }
    const ready=()=>{ later(60n*S); clear(); well(); E.set({x:-9,z:9}); kit(0); wait(S) }
    ready(); oil(pair[1],A,3); const cuts=[cut(),cut(),cut(),cut()]; assert.deepEqual(cuts.map(c=>c[0]),[true,true,true,true]); assert.deepEqual(cuts.map(c=>c[1]).sort(),['','','slowed','slowed'],'every other one')
    assert.notEqual(cuts[0][1],cuts[1][1]); assert.equal(left(pair[1]),1); oil(pair[0],A,3); cut(); cut(); assert.deepEqual(pair.map(left),[2,undefined],'and each uses up its own')
    // Fists have none of what is on a weapon that is put away.
    emptyKit(A); wait(S); const n=left(pair[0]); T.set(at(1)); A.set(start); act(A,'swing'); wait(S); assert.deepEqual([T.health()<20,conditions(T),left(pair[0])],[true,[],n],'fists')
    // One of the same kind put in its place while it winds up: no strike, of either.
    ready(); const spareOne=put(A,'dirk','pack:3'); T.set(at(1.5)); A.set(start); act(A,'swing'); assert.equal(db.attack.key.find(A.key).phase,'release'); api.moveItem(tabs.A,{itemId:spareOne,to:'kit0.mainHand'})
    assert.equal(db.attack.key.find(A.key).phase,'cancel'); wait(S); assert.equal(T.health(),20,'swapped as it winds up')
    for (const b of [...pair,spareOne]) { db.item.id.delete(b); db.coat.item.delete(b) }
  }
  // Conditions: what each does to whoever has it, whichever kind of character that is.
  const again=A.take('sword','kit0.mainHand'); select(A,0); wait(S)
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    const set=()=>{ later(60n*S); clear(); well(); friend.set({x:-9,z:9}); B.set({x:9,z:9}); T.set({x:9,z:-9}); c.set(start); wait(TICK_MICROS); c.set(start) }
    // Bleeding hurts by the way they walk, not by the clock.
    set(); c.set({x:-4,z:-9}); ail(c,'bleeding',30); wait(3n*S); assert.equal(c.health(),20,name+' stands'); let from=c.body().z, i=0;
    for (; i<400&&c.body().z-from<8.6; i++) { tick(); api.inside.perform(now(),actor(c),{act:'walk',mx:0,mz:1000,bits:0},scene()) } wait(200_000n); assert.deepEqual([c.body().z-from>=8.6,c.health()],[true,19],'eight cells on it has cost one')
    c.set({x:-4,z:-9},19); wait(300_000n); assert.equal(c.health(),19,'put somewhere else is not walked')
    // Nothing takes harm for one who is exposed; the next hit of one who is dulled does none.
    set(); ail(c,'shelled',30); ail(c,'exposed',30); hit(c,T,2); assert.equal(c.health(),18,'exposed'); db.condition.id.delete(c.key+' exposed'); hit(c,T,2); assert.equal(c.health(),18)
    set(); ail(c,'dulled',30); hit(T,c,3); assert.equal(T.health(),20,'dulled'); hit(T,c,3); assert.deepEqual([T.health(),conditions(c)],[17,[]])
    // Clumsy: half as long again to wind up, and to recover.
    const flask=spare('healing_draught'); if (c===A) A.take('healing_draught','quick:2'); else E.move(flask,'quick:2')
    set(); ail(c,'clumsy',30); const began=clock; assert.equal(c.use(2),''); const cast=seen(c); assert.deepEqual([cast.castMicros,cast.recoverMicros],[1_200_000n,450_000n],name+' is clumsy')
    wait(1_000_000n); assert.equal(seen(c).phase,'cast'); wait(200_000n); assert.deepEqual([seen(c).phase,c.readyAt()-began],['use',1_650_000n]); wait(S); const drunk=itemAt(c.owner,'quick:2').id; if (c===A) api.dropItem(tabs.A,{itemId:drunk}); db.item.id.delete(drunk)
    // Its weapons too: what they take, by one rule for every blow (index.ts stretched).
    assert.equal(use.paced(now(),c.key,200_000n),300_000n); well(); assert.equal(use.paced(now(),c.key,200_000n),200_000n)
    // Cowed: neither its swing nor its shot does anything to that one, and does to another.
    const strike=()=>{ T.set(at(1.5)); c.set(start); act(c,'swing'); wait(S); return T.health() }
    set(); ail(c,'cowed',30,T.key); assert.equal(strike(),20,'cowed'); well(); ail(c,'cowed',30,'somebody'); assert.ok(strike()<20)
    // Charged: a hit on it goes on to the nearest friend near it, and to nobody further off or of another side.
    set(); ail(c,'charged',30); c.set(at(4)); friend.set(at(4,2)); T.set(at(5)); B.set(at(4,-1)); hit(c,T,2); assert.deepEqual([c.health(),friend.health(),B.health(),T.health()],[18,19,20,20],'charged'); friend.set(at(4,5)); hit(c,T,2); assert.equal(friend.health(),20); B.set({x:9,z:9})
    // What an AI doesn't notice: the dazed one anybody but close by, and nobody one who is hushed from far off.
    set(); const sees=(who,o,x)=>!use.misses(now(),who,{x:0,z:0},{key:o.key,x,z:0}); assert.ok(sees(c,T,12)); ail(c,'dazed',30); assert.deepEqual([sees(c,T,5),sees(c,T,3)],[false,true],'dazed'); well()
    ail(c,'hushed',30); assert.deepEqual([sees(T,c,8),sees(T,c,6),sees(c,T,12)],[false,true,true],'hushed'); well(); ail(c,'cowed',30,T.key); assert.deepEqual([sees(c,T,2),sees(T,c,2)],[false,true])
  }
  api.dropItem(tabs.A,{itemId:again}); emptyKit(A); side(A,''); well(); clear(); wait(S); notes.push('oils on a blade and a bow, and what each new condition does')
}

// 8e. Fans, rings, strips and auras, and the conditions that guard somebody or help their blows,
// by a player and an NPC alike.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner||i.owner===B.owner)) api.dropItem(tabs[i.owner===A.owner?'A':'B'],{itemId:i.id})
  for (const c of [A,B]) emptyKit(c)
  wait(S)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), scene=()=>api.inside.sceneOf(now(),'alpha'), {use}=api.inside
  const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const at=(dx,dz=0)=>({x:start.x+dx,z:start.z+dz}), HERE=start, far=[{x:-9,z:9},{x:9,z:-9},{x:-9,z:-9},{x:9,z:9}]
  const well=()=>{ for (const c of [...db.condition.iter()]) db.condition.id.delete(c.id) }
  const ail=(c,is,seconds=30,by='')=>{ if (!Number(db.effectClock.count())) db.effectClock.insert({scheduledId:0n,scheduledAt:0n}); db.condition.insert({id:c.key+' '+is,key:c.key,is,by,until:clock+BigInt(Math.round(seconds*1e6)),left:({arrowproof:2,mirrored:1,primed:1})[is]??0,nextAt:0n,resting:false}) }
  const hit=(c,by,n=1,how={})=>api.inside.hitCharacter(now(),actor(c),n,scene().land,{who:by.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2},...how})
  const act=(c,how)=>c.who?({swing:()=>api.windUp(c.p,{sequence:c.me().actionSeq+1,ax:1000,az:0,strafe:0}),shoot:()=>api.shootIntent(c.p,{sequence:c.me().actionSeq+1,...EAST})})[how]()
    :api.inside.perform(now(),actor(c),how==='swing'?{act:'swing',press:true,ax:1000,az:0}:{act:'shoot',...EAST},scene())
  const rings=who=>api.fieldsInMyRoom(who??tabs.B)
  side(A,'ember'); side(B,'tide')
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    let mine
    const settle=()=>{ later(60n*S); clear(); well(); for (const f of [...db.field.iter()]) db.field.id.delete(f.id); [A,B,E,T].forEach((o,i)=>{ if (o!==c) o.set(far[i]) }); wait(TICK_MICROS); c.set(HERE) }
    const drop=()=>{ if (mine) { if (c===A) api.dropItem(tabs.A,{itemId:mine}); db.item.id.delete(mine) } mine=undefined }
    const give=def=>{ drop(); settle(); if (c===A) { spare(def); mine=A.take(def,'quick:3') } else { mine=spare(def); E.move(mine,'quick:3') } c.set(HERE); wait(TICK_MICROS); c.set(HERE) }
    const go=(micros=S,aim=EAST)=>{ assert.equal(c.use(3,aim),'',name); wait(micros) }

    // Three bolts at once, close together: each hits, unless it is one that hits nobody twice.
    give('fork_flood'); T.set(at(2)); go(); assert.deepEqual([T.health(),c.charges(mine)],[17,3],name+' hits with all of them, for one charge')
    give('fork_spray'); T.set(at(2)); go(600_000n); assert.equal(T.health(),19,'once'); wait(S); assert.equal(Number(db.volley.count()),0,'nothing is kept of it')
    c.set(HERE); T.set(at(2)); B.set(at(5,-.44)); go(); assert.deepEqual([T.health(),B.health()],[19,19],'the others go on past it')
    give('wide_fan'); T.set(at(2,-.93)); B.set(at(2,.93)); friend.set(at(4)); go(); assert.deepEqual([T.health(),B.health(),friend.health()],[19,19,20],'from one end of its arc to the other, and no friend')

    // Nor does what goes off round one of them, round another or deeper in, reach somebody again: each has it once,
    // here with a bolt of its own for either of two who stand in the burst of the other.
    for (const [def] of forks) { give(def); T.set(at(3,-.5)); B.set(at(3,.5)); friend.set(at(4,1.5)); go(1_500_000n)
      const has=def==='fork_plague'?[20,20,20]:[19,19,20]; assert.deepEqual([T.health(),B.health(),friend.health(),c.charges(mine)],[...has,3],name+' '+def)
      if (def==='fork_both'||def==='fork_plague') assert.deepEqual([conditions(T),conditions(B),conditions(friend)],[['dulled'],['dulled'],[]],'all of one landing: '+def) }
    assert.equal(Number(db.volley.count()),0,'nothing is kept of it')
    give('flood_blast'); T.set(at(3)); B.set(at(3,1)); go(1_500_000n); assert.ok(T.health()<19&&B.health()<19,'without it, each of them counts')
    // One that is sent back is of the same throw still.
    give('fork_blast'); T.set(at(3)); ail(T,'mirrored'); for (const r of [...db.condition.iter()]) if (r.is==='mirrored') db.condition.id.update({...r,left:3}); go(1_500_000n); assert.deepEqual([c.health(),T.health()],[19,20],name+' has it back once')

    // A ring under the one they aim at. It goes off where it lies, whoever is there by then; it gives its user something once.
    give('sink_ring'); T.set(at(4)); c.set(HERE,10); go(500_000n); { const [r]=rings(); assert.deepEqual([rings().length,r.kind,r.def,r.who,r.radius],[1,'spot','sink_ring',c.key,2]); assert.ok(Math.hypot(r.x-at(4).x,r.z-at(4).z)<.6&&Math.abs(r.y)<.1,'under it: '+JSON.stringify([r.x,r.y,r.z])); assert.ok(r.at>clock&&r.at<=clock+S,'everybody sees when') }
    B.set(at(4,1)); friend.set(at(4,-1)); assert.equal(T.health(),20,'not yet'); wait(S); assert.deepEqual([T.health(),B.health(),friend.health(),c.health(),rings().length],[18,18,20,12,0],name+"'s ring goes off")
    give('sink_ring'); T.set(at(4)); go(500_000n); T.set(at(8)); c.set(HERE,10); wait(S); assert.deepEqual([T.health(),c.health()],[20,10],'one who has left it is out of it')
    if (c===A) { give('sink_ring'); T.set(at(4)); go(500_000n); api.leave(tabs.A); assert.equal(rings().length,0); wait(S); assert.equal(T.health(),20,'one who leaves takes it along'); api.joinRoom(tabs.A,{roomId:'alpha',intent:'join'}); side(A,'ember'); emptyKit(A); wait(S) }
    give('kind_ring'); friend.set(at(4),10); go(1_700_000n); assert.equal(friend.health(),12,'for a friend')

    // A line across the way they look: once for each time somebody comes onto it.
    give('chalk_line'); go(600_000n); const [l]=rings(); assert.deepEqual([l.kind,l.who],['line',c.key]); assert.ok(Math.abs(l.x-at(4).x)<.5&&Math.abs(l.dx)<.01&&Math.abs(Math.abs(l.dz)-1)<.01&&l.length>3.5,'it lies across: '+JSON.stringify([l.x,l.z,l.dx,l.dz,l.length]))
    T.set({x:l.x+2,z:l.z}); wait(300_000n); assert.equal(T.health(),20,'beside it'); T.set({x:l.x,z:l.z+1}); wait(500_000n); assert.equal(T.health(),19,'on it, once'); T.set({x:l.x,z:l.z-1},19); wait(500_000n); assert.equal(T.health(),19,'along it'); T.set({x:l.x-2,z:l.z},19); wait(300_000n); T.set({x:l.x,z:l.z},19); wait(300_000n); assert.equal(T.health(),18,'and back')
    friend.set({x:l.x,z:l.z}); wait(300_000n); assert.equal(friend.health(),20,'no friend'); c.set(HERE); go(600_000n); assert.equal(rings().length,1,'a second one takes the place of the first'); wait(20n*S); assert.equal(rings().length,0,'and it is over')

    // An aura goes where its user goes, starts anew when it is used again, and ends as they fall.
    give('warm_aura'); friend.set(at(2),10); c.set(HERE,10); T.set(at(1),10); go(400_000n); assert.deepEqual([rings().length,rings()[0].kind],[1,'aura']); wait(1_200_000n); assert.deepEqual([friend.health(),c.health(),T.health()],[11,11,10],name+' warms friends, itself among them')
    c.set(at(8),11); friend.set(at(2),11); wait(S); assert.deepEqual([friend.health(),c.health()],[11,12],'and goes on elsewhere'); c.set(HERE,12); go(400_000n); assert.equal(rings().length,1); wait(6n*S); assert.equal(rings().length,0,'until it is over')
    give('cold_aura'); T.set(at(2)); go(1_600_000n); assert.equal(T.health(),19,name+' chills'); c.set(HERE,1)
    { const had=[...db.item.iter()].filter(i=>i.owner===c.key), {equipment}=c.body(), sent=[...db.issued.iter()]; hit(c,T); assert.equal(rings().length,0,'no longer than its user'); if (c===E) { for (const i of had) { db.item.id.delete(i.id); db.item.insert(i) } for (const r of sent) if (!db.issued.id.find(r.id)) db.issued.insert(r); db.npcBody.key.update({...E.body(),equipment}) } }
    if (c===A) for (const i of [...db.item.iter()].filter(i=>i.id===mine)) { db.item.id.delete(i.id); mine=undefined }

    // Two questions: is it after nobody, and is it far from the user?
    give('sly_dart'); const unit=db.campUnit.key.find(T.row); db.campUnit.key.update({...unit,foe:undefined}); T.set(at(3)); go(); assert.equal(T.health(),17,name+' has it unaware'); wait(S); c.set(HERE); db.campUnit.key.update({...unit,foe:c.key}); T.set(at(3)); go(); assert.equal(T.health(),20); db.campUnit.key.update(unit)
    wait(S); c.set(HERE); B.set(at(3)); go(); assert.equal(B.health(),20,'nor is a player ever')
    give('long_dart'); T.set(at(4)); go(); assert.equal(T.health(),19); wait(S); c.set(HERE); T.set(at(10)); go(1_500_000n,{ax:1000,ay:-40,az:0}); assert.equal(T.health(),17,'far off it does more')

    // What its next scroll no longer takes: a wind-up, once.
    give('hand_spark'); T.set(at(1.5)); ail(c,'primed'); assert.equal(c.use(3),''); assert.deepEqual([T.health(),conditions(c)],[18,[]],name+' is primed'); wait(S); c.set(HERE); T.set(at(1.5)); assert.equal(c.use(3),''); assert.equal(T.health(),20,'the next one takes its time'); wait(S); assert.equal(T.health(),18)
    // Hasty: a third less of what it takes to wind up and to recover.
    give('hand_spark'); ail(c,'hasty'); assert.equal(use.paced(now(),c.key,300_000n),200_000n); ail(c,'clumsy'); assert.equal(use.paced(now(),c.key,300_000n),300_000n,'and clumsy makes it even')

    // Nothing bad takes hold of one who is clearheaded; what is there already stays.
    settle(); ail(c,'slowed'); ail(c,'clearheaded'); drop(); B.set(at(4)); spare('gift_dart'); const gift=B.take('gift_dart','quick:3'); ail(B,'marked'); ail(B,'keen'); B.set(at(4)); assert.equal(B.use(3,WEST),''); wait(S); assert.deepEqual([conditions(c),conditions(B)],[['clearheaded','slowed'],['keen','marked']],name+' is clearheaded')
    api.dropItem(tabs.B,{itemId:gift}); db.item.id.delete(gift)

    // A foe's shots: two that stop dead, or one that goes back to who sent it. Arrows and bolts alike, and no other harm.
    spare('leech_dart'); const dart=B.take('leech_dart','quick:3'); const send=()=>{ B.set(at(4)); assert.equal(B.use(3,WEST),''); wait(800_000n) }
    settle(); ail(c,'arrowproof'); B.set(at(4),10); assert.equal(B.use(3,WEST),''); wait(800_000n); assert.deepEqual([c.health(),B.health(),conditions(c)],[20,10,['arrowproof']],name+' is arrowproof'); hit(c,B,1); assert.equal(c.health(),19,'to shots alone'); c.set(HERE); send(); assert.deepEqual([c.health(),conditions(c)],[20,[]],'twice'); later(9n*S); c.set(HERE); send(); assert.equal(c.health(),19)
    settle(); later(30n*S); c.set(HERE,10); ail(c,'mirrored'); send(); assert.deepEqual([c.health(),B.health(),conditions(c)],[12,19,[]],name+' sends it back, as its own')
    api.dropItem(tabs.B,{itemId:dart}); db.item.id.delete(dart)
    { const bow=spare('bow'); db.item.id.update({...db.item.id.find(bow),owner:B.owner,slot:'kit0.mainHand',scope:db.item.id.find([...db.item.iter()].find(i=>i.owner===c.owner)?.id)?.scope??'alpha'}); select(B,0); settle()
      B.set({...at(4)}); const west=()=>{ B.set(at(4)); api.shootIntent(tabs.B,{sequence:B.me().actionSeq+1,...WEST}); wait(1_500_000n) }
      west(); assert.ok(c.health()<20,'an arrow hits'); c.set(HERE); ail(c,'arrowproof'); west(); assert.equal(c.health(),20,'and stops'); well(); ail(c,'mirrored'); west(); assert.equal(c.health(),20); assert.ok(B.health()<20,'and goes back')
      emptyKit(B); api.dropItem(tabs.B,{itemId:bow}); db.item.id.delete(bow) }

    // Its health stops at 1, whatever the harm, for as long as that lasts.
    settle(); c.set(HERE,3); ail(c,'unyielding'); hit(c,B,9); assert.equal(c.health(),1,name+' is unyielding'); hit(c,B,9); assert.equal(c.health(),1); well(); c.set(HERE,20)
    // No landing hurts who is surefooted.
    const plunge=()=>{ const row=c===A?db.motion.identity:db.npcBody.key; row.update({...c.body(),y:9,vy:-1,grip:0,x:HERE.x,z:HERE.z}); for (let i=0; i<120&&(c.body().y>.01||i<3); i++) { tick(); api.inside.perform(now(),actor(c),{act:'walk',mx:0,mz:0,bits:0},scene()) } assert.ok(c.body().y<.01); return c.health() }
    settle(); assert.ok(plunge()<20,name+' falls'); settle(); ail(c,'surefooted'); assert.equal(plunge(),20,'and lands well')

    // Who sees far shows its side whoever hides near it, however far from the others.
    { const hidden=(by,o)=>api.inside.sightIn(now(),'alpha',api.inside.feudIn(now(),'alpha')).hidden(actor(by),actor(o)); settle(); T.set(at(4)); B.set(at(12)); db.veil.key.delete(T.key); db.veil.insert({key:T.key,roomId:'alpha',until:clock+60n*S}); db.veil.insert({key:B.key,roomId:'alpha',until:clock+60n*S})
      assert.deepEqual([hidden(c,T),hidden(friend,T)],[true,true]); ail(c,'farsighted'); assert.deepEqual([hidden(c,T),hidden(friend,T),hidden(c,B)],[false,false,true],name+' sees far, for its side'); db.veil.key.delete(T.key); db.veil.key.delete(B.key) }
  }

  // What helps a blow, and what takes the weapon away: with a sword each.
  const blade=A.take('sword','kit0.mainHand'), sword=itemAt(E.key,'kit0.mainHand')??{id:0n}; assert.ok(sword.id,'it has its sword'); select(A,0); wait(S)
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    const settle=()=>{ later(60n*S); clear(); well(); [A,B,E,T].forEach((o,i)=>{ if (o!==c) o.set(far[i]) }); wait(TICK_MICROS); c.set(HERE) }
    const swing=(...foes)=>{ foes.forEach(([o,p,n])=>o.set(p,n)); c.set({...HERE},c.health()); act(c,'swing'); wait(S) }
    // One more body, and a wider swing.
    settle(); swing([T,at(1.2)],[B,at(1.7)]); assert.deepEqual([T.health()<20,B.health()],[true,20],name+' hits one'); ail(c,'piercing'); swing([T,at(1.2)],[B,at(1.7)]); assert.deepEqual([T.health()<20,B.health()<20],[true,true],'and, piercing, two')
    settle(); const wide=()=>{ swing([T,{x:start.x+1.5*Math.cos(a),z:start.z+1.5*Math.sin(a)}]); return T.health()<20 }; let a=0; const reaches=()=>{ let most=0; for (let d=20; d<=100; d+=10) { a=d*Math.PI/180; later(5n*S); c.set(HERE); if (wide()) most=d } return most }
    const plain=reaches(); ail(c,'sweeping',3000); const more=reaches(); assert.ok(more>plain,name+' sweeps: '+plain+' to '+more)
    // Every second hit gives it one back, of any foe; a miss is no hit.
    settle(); c.set(HERE,10); ail(c,'leeching',300); hit(T,c); assert.equal(c.health(),10); hit(T,c); assert.equal(c.health(),11,name+' leeches'); hit(T,c); assert.equal(c.health(),11); hit(T,c); assert.equal(c.health(),12); hit(T,c,1,{steady:true}); hit(T,c,1,{steady:true}); assert.equal(c.health(),12,'not by what only lasts')
    // Thorns prick who strikes, and not who shoots.
    settle(); ail(c,'thorny'); T.set(at(1.5)); hit(c,T); assert.equal(T.health(),19,name+' is thorny'); hit(c,T,1,{cause:'shot'}); assert.equal(T.health(),19)
    settle(); ail(c,'thorny'); ail(T,'thorny'); T.set(at(1.5)); hit(c,T); assert.deepEqual([c.health(),T.health()],[19,19],'thorns don\'t prick thorns')

    // Disarmed: selected weapons are suppressed, not removed. The off hand of a one-handed sword remains free; recovery is automatic.
    const free=()=>api.inside.offhandFreeOf(now(),actor(c)); settle(); T.set(at(1.5)); swing([T,at(1.5)]); const dealt=20-T.health(); assert.ok(dealt>0)
    settle(); spare('off_dart'); const off=B.take('off_dart','quick:3'); T.set(at(1.5)); B.set(at(4)); c.set(HERE); T.set(far[3]); assert.equal(B.use(3,WEST),''); wait(700_000n); assert.deepEqual(conditions(c),['disarmed'],name+' is disarmed'); assert.equal(free(),true)
    if (c===A) { const stance=db.stance.identity.find(A.who); assert.deepEqual([stance.drawn,stance.activeKit,stance.handsFree],[false,0,false]); assert.equal(itemAt(A.owner,'kit0.mainHand').id,blade) } else { assert.ok(api.npcKitsInMyRoom(tabs.B).some(k=>k.key===E.row&&k.disarmed),'NPC weapon suppressed'); assert.equal(itemAt(E.owner,'kit0.mainHand').id,sword.id) }
    wait(3n*S); assert.deepEqual(conditions(c),[]); if (c===A) { const stance=db.stance.identity.find(A.who); assert.deepEqual([stance.drawn,stance.activeKit,stance.handsFree],[true,0,false],'automatically rearmed in selected kit') } wait(S); later(9n*S); swing([T,at(1.5)]); assert.equal(20-T.health(),dealt,'with its weapon again')
    api.dropItem(tabs.B,{itemId:off}); db.item.id.delete(off)
  }
  for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  emptyKit(A); side(A,''); side(B,''); well(); clear(); wait(S); notes.push('fans, rings, lines and auras, and what guards or helps whoever has it')
}

// 8f. What artifacts answer, by a player and an NPC alike.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner||i.owner===B.owner)) api.dropItem(tabs[i.owner===A.owner?'A':'B'],{itemId:i.id})
  for (const c of [A,B]) emptyKit(c)
  wait(S)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), scene=()=>api.inside.sceneOf(now(),'alpha')
  const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const at=(dx,dz=0)=>({x:start.x+dx,z:start.z+dz}), HERE=start, far=[{x:-9,z:9},{x:9,z:-9},{x:-9,z:-9},{x:9,z:9}]
  const hit=(c,by,n=1,how={})=>api.inside.hitCharacter(now(),actor(c),n,scene().land,{who:by?.key??'',impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2},...how})
  // An NPC that goes down loses what it had, and is to have it again.
  const its=[...db.item.iter()].filter(i=>i.owner===E.key), issued=its.map(i=>db.issued.id.find(i.id)).filter(Boolean), {equipment:held}=E.body()
  side(A,'ember'); side(B,'tide')
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    const had=[], settle=()=>{ later(1000n*S); clear(); for (const r of [...db.condition.iter()]) db.condition.id.delete(r.id); [A,B,E,T].forEach((o,i)=>{ if (o!==c) o.set(far[i]) }); wait(TICK_MICROS); c.set(HERE) }
    const drop=()=>{ for (const i of had.splice(0)) { if (c===A&&db.item.id.find(i)?.owner) api.dropItem(tabs.A,{itemId:i}); db.item.id.delete(i) } }
    const give=(def,slot)=>{ let i=spare(def); if (c===A) i=A.take(def,slot); else E.move(i,slot); had.push(i); return i }
    // Worn, and long enough for it to be ready.
    const wear=(def,use)=>{ drop(); settle(); const it=give(def,'ringLeft'), used=use&&give(use,'quick:3'); settle(); return [it,used] }
    const go=(micros=S,aim=EAST)=>{ assert.equal(c.use(3,aim),'',name); wait(micros) }
    const glowing=()=>conditions(c).includes('forceful'), does=(why,act)=>{ act(); assert.equal(glowing(),true,name+' '+why) }, not=(why,act)=>{ act(); assert.equal(glowing(),false,name+' '+why) }

    // Struck by somebody, and by what; a fall is no blow, nor what only lasts, nor what an artifact did.
    wear('on_struck'); not('isn\'t struck by a fall',()=>hit(c,null,1,{cause:'fall'})); not('nor by itself',()=>hit(c,c)); not('nor by a burn',()=>hit(c,T,1,{steady:true})); not('nor by an artifact',()=>hit(c,T,1,{quiet:true})); does('is struck',()=>hit(c,T))
    wait(3n*S); not('is struck again too soon',()=>hit(c,T)); wait(3n*S); does('is struck again',()=>hit(c,T))
    for (const [id,yes,no] of [['edge_ring',['swing','counter','bash','kick'],['shot','collision']],['dart_ring',['shot'],['swing','kick','collision']]]) { wear(id); for (const cause of no) not(id+' '+cause,()=>hit(c,T,1,{cause})); for (const cause of yes) { settle(); does(id+' '+cause,()=>hit(c,T,1,{cause})) } }
    // Its own hits: of a blade, of its weapon's shot, of what it threw, and one that fells.
    wear('on_hit'); not('hits with a shot',()=>hit(T,c,1,{cause:'shot',weapon:'bow'})); not('hits with a kick',()=>hit(T,c,1,{cause:'kick'})); not('is hit',()=>hit(c,T)); not('hits itself',()=>hit(c,c)); does('hits',()=>hit(T,c)); settle(); does('counters',()=>hit(T,c,1,{cause:'counter'}))
    wear('on_shothit','ember_dart'); not('shoots with a blade',()=>hit(T,c)); T.set(at(4)); go(); assert.ok(T.health()<20); not('has shot a spell',()=>{}); does('has shot it',()=>hit(T,c,1,{cause:'shot',weapon:'bow'}))
    { const [,knife]=wear('on_thrownhit','throwing_knife'); go(2n*S); not('has thrown past',()=>{}); assert.equal(c.charges(knife),2); c.set(HERE); T.set(at(4)); go(); assert.equal(T.health(),19); does('has thrown it',()=>{}) }
    wear('on_felled'); not('has only hurt it',()=>hit(B,c)); B.set(at(4),1); does('fells',()=>hit(B,c)); assert.equal(B.health(),0)
    // A bash or a kick that got there.
    { wear('on_bashed'); const kick=()=>c===A?api.bashIntent(tabs.A,{sequence:A.me().actionSeq+1,ax:1000,az:0}):api.inside.perform(now(),actor(E),{act:'bash',ax:1000,az:0},scene())
      const sword=c===E&&itemAt(E.key,'kit0.mainHand'), {equipment}=E.body(); if (sword) { db.item.id.delete(sword.id); db.npcBody.key.update({...E.body(),equipment:''}); wait(S) }
      not('kicks at nobody',kick); wait(2n*S); c.set(HERE); T.set(at(1.5)); does('kicks',kick); if (sword) { db.item.insert(sword); db.npcBody.key.update({...E.body(),equipment}) } }
    // Down to the last of it, by a blow or by what lasts, and once.
    wear('on_low'); not('is low at 2',()=>hit(c,T,18)); does('is low',()=>hit(c,T)); settle(); does('is low by a burn',()=>hit(c,T,19,{steady:true})); settle(); not('is down',()=>hit(c,T,20)); c.set(HERE)
    // Something bad on it, and nothing good.
    { wear('on_afflicted','flame_fan'); drop(); settle(); give('on_afflicted','ringLeft'); settle(); spare('ember_dart'); const d=B.take('ember_dart','quick:3'); B.set(at(4)); c.set(HERE); assert.equal(B.use(3,WEST),''); wait(S); assert.ok(conditions(c).includes('burning')); does('is afflicted',()=>{}); api.dropItem(tabs.B,{itemId:d}); db.item.id.delete(d) }
    wear('on_afflicted','healing_draught'); go(); not('has only drunk',()=>{})
    // Health it gave somebody else; none to itself, nor to one who is well.
    wear('on_gavehealth','hand_balm'); friend.set(at(1.5)); go(); not('has nothing to give',()=>{}); wait(S); c.set(HERE); friend.set(at(1.5),10); go(); assert.equal(friend.health(),13); does('gave it',()=>{})
    // A potion or a scroll of its own that went off, once it did.
    wear('on_drank','healing_draught'); go(200_000n); not('hasn\'t drunk yet',()=>{}); wait(S); does('has drunk',()=>{}); wear('on_drank','ember_dart'); go(); not('has read, not drunk',()=>{})
    wear('on_usedscroll','ember_dart'); go(600_000n); does('has read',()=>{}); wear('on_usedscroll','healing_draught'); go(); not('has drunk, not read',()=>{})
    // What that gives for the next one isn't for this one.
    wear('ember_ring','ember_dart'); go(); assert.ok(conditions(c).includes('primed'),name+' keeps it for the next')

    // A landing that hurt it, or that something took the whole of.
    const plunge=()=>{ const row=c===A?db.motion.identity:db.npcBody.key; row.update({...c.body(),y:9,vy:-1,grip:0,x:HERE.x,z:HERE.z}); for (let i=0; i<120&&(c.body().y>.01||i<3); i++) { tick(); api.inside.perform(now(),actor(c),{act:'walk',mx:0,mz:0,bits:0},scene()) } assert.ok(c.body().y<.01); return c.health() }
    wear('on_landing'); assert.ok(plunge()<20); does('has landed',()=>{}); wear('feather_ring'); assert.equal(plunge(),20,name+' lands on it'); c.set(HERE); assert.ok(plunge()<20,'once')
    // One hit taken whole: no harm, and nobody is thrown; not a fall, a burn or one's own.
    { wear('glass_ring'); hit(c,null,1,{cause:'fall'}); hit(c,c); hit(c,T,1,{steady:true}); assert.equal(c.health(),17); assert.equal(hit(c,T,9,{impact:9}),'blocked'); assert.equal(c.health(),17); assert.equal(db.hitState.key.find(c.key),undefined); does('took it',()=>{}); hit(c,T,2); assert.equal(c.health(),15,'the next one hurts') }

    // Up for a while yet: nothing hurts or mends it, and then it goes down, by whoever had it down.
    { const brink=()=>{ wear('candle_ring','healing_draught'); c.set(HERE,3); hit(c,T,9); assert.deepEqual([c.health(),conditions(c)],[1,['lingering']],name+' is up yet') }
      brink(); assert.equal(c.use(3),''); wait(S); assert.equal(c.health(),1,'not mended'); hit(c,B,9); hit(c,c,9,{steady:true}); assert.equal(c.health(),1,'nor hurt'); wait(2n*S); assert.equal(c.health(),1)
      wait(1_200_000n); if (c===A) assert.equal(A.health(),0,'and down'); else assert.equal(E.health(),0,'and down'); assert.deepEqual([...db.condition.iter()].filter(r=>r.key===c.key),[])
      if (c===E) { E.set(HERE) } else A.set(HERE)
      brink(); hit(c,T,1,{quiet:true}); hit(friend,c); assert.deepEqual(conditions(c),[],name+' lives: it hurt somebody'); c.set(HERE,c.health()); wait(5n*S); assert.equal(c.health(),1); later(100n*S); hit(c,T,9); assert.equal(c.health(),0,'and it has rested too little for another'); c.set(HERE)
      brink(); hit(T,c,0); hit(T,c,1,{steady:true}); assert.deepEqual(conditions(c),['lingering'],'a blow that does nothing is none') }

    // Charges sooner: of what it threw, of all in its quick slots, and of a kind for as long as it is worn.
    { const [,knife]=wear('return_ring','throwing_knife'), left=()=>Number(db.usableCharge.id.find('item:'+knife)?.full??0n)-Number(clock)
      go(2n*S); const missed=left(); settle(); T.set(at(4)); go(2n*S); assert.equal(T.health(),19); assert.equal(missed-left(),2e6,name+' has it back 2 seconds sooner') }
    // Of the very knife that was thrown, wherever others like it are by then, and only where it was thrown from.
    { const id='throwing_knife', put=(it,owner,slot)=>api.inside.putItem(now(),{...db.item.id.find(it),owner,slot,scope:'alpha'}), full=id=>db.usableCharge.id.find(id)?.full??0n, U=c===A?B:T
      const thrown=(why,back,meanwhile=()=>{})=>{
        const [ring,knife]=wear('return_ring',id), other=give(id,'pack:7'), its='item:'+other, kind=c.owner+' '+id; let theirs
        settle(); T.set(at(5.5)); db.usableCharge.insert({id:its,full:clock+100n*S,owner:''}); go(0n); while (!shots().length) tick()
        assert.equal(Number(db.thrownItem.count()),1); assert.deepEqual([...db.thrownItem.iter()].map(r=>[r.item,r.slot]),[[knife,'quick:3']])
        const was=[full('item:'+knife),full(its),full(kind)], hp=T.health(); assert.ok(was.every(f=>f>clock)); theirs=meanwhile(knife,other); assert.equal(T.health(),hp,'still on its way'); wait(2n*S)
        const what=name+', '+why, less=['item:'+knife,its,kind].map((id,i)=>Number(was[i]-full(id)))
        if (why!=='sent back') assert.equal(T.health(),19,what)
        assert.deepEqual(less,[back?2e6:why==='gone for good'?Number(was[0]):0,0,back?2e6:0],what); assert.equal(full('item:'+ring)>0n,back,what+': the ring rests only for something')
        if (theirs) assert.equal(full(theirs[0]),theirs[1],what+': nor has whoever has it now'); assert.equal(Number(db.thrownItem.count()),0,'nothing is kept of it') }
      const swap=(knife,other)=>{ if (c===A) api.moveItem(tabs.A,{itemId:other,to:'quick:3'}); else { put(knife,c.owner,'pack:7'); put(other,c.owner,'quick:3') }
        assert.deepEqual([knife,other].map(i=>db.item.id.find(i).slot),['pack:7','quick:3']) }
      const drops=knife=>{ if (c===A) api.dropItem(tabs.A,{itemId:knife}); else put(knife,'',''); assert.equal(db.item.id.find(knife).owner,'') }
      thrown('two of a kind',true)
      thrown('dropped',false,drops)
      thrown('dropped, with the other one in its place',false,(knife,other)=>{ drops(knife); c.move(other,'quick:3') })
      thrown('swapped with the other one',false,swap)
      thrown('in another slot',false,knife=>c.move(knife,'quick:2'))
      thrown('there again in time',true,(knife,other)=>{ swap(knife,other); swap(other,knife) })
      thrown('somebody else\'s, who wears one too',false,knife=>{ const theirs=U.owner+' '+id, band=spare('return_ring'); put(band,U.owner,'ringRight'); had.push(band); db.wornSince.item.update({item:band,at:1n}); db.usableCharge.id.delete(theirs); db.usableCharge.insert({id:theirs,full:clock+50n*S,owner:U.owner}); put(knife,U.owner,'quick:3'); return [theirs,clock+50n*S] })
      thrown('gone for good',false,knife=>{ db.item.id.delete(knife); had.splice(had.indexOf(knife),1); api.inside.use.unmade(now(),knife) })
      thrown('sent back',false,()=>{ db.condition.insert({id:T.key+' mirrored',key:T.key,is:'mirrored',by:'',until:clock+30n*S,left:1,nextAt:0n,resting:false}) }); assert.deepEqual([c.health(),T.health()],[19,20],name+' has the knife itself back') }
    { const [,potion]=wear('wind_ring','healing_draught'); c.set(HERE,10); go(1_200_000n); c.set(HERE,10); go(1_200_000n); assert.equal(c.charges(potion),2); hit(c,T,c.health()-1); assert.equal(c.charges(potion),3,name+' has one back') }
    { const wait1=def=>{ const [,p]=wear(def,'healing_draught'); go(); return Number(db.usableCharge.id.find('item:'+p).full-clock) }, plain=wait1('on_hit'), sooner=wait1('belt_ring'), {every}=list.find(e=>e.id==='healing_draught')
      assert.equal(plain-sooner,every*2e5,name+' has a potion back a fifth sooner'); const [,d]=wear('belt_ring','ember_dart'); go(); const w=Number(db.usableCharge.id.find('item:'+d).full-clock); wear('on_hit','ember_dart'); go(); assert.equal(w,Number(db.usableCharge.id.find('item:'+had[1]).full-clock),'and nothing else') }

    // A shield that takes a strike: that is no hit, for either.
    if (c===A) { side(E,'tide'); wear('on_blocked'); give('shield','kit0.offHand'); select(A,0); settle(); E.set(at(1.2)); api.setGuard(tabs.A,{blocking:true,ax:1000000,az:0})
      const strikes=()=>{ api.inside.perform(now(),actor(E),{act:'swing',press:true,ax:-1000,az:0},scene()); wait(S) }
      strikes(); assert.equal(A.health(),20); does('blocks',()=>{}); settle(); E.set(at(1.2)); api.setGuard(tabs.A,{blocking:false,ax:0,az:0}); strikes(); assert.ok(A.health()<20); not('is only hit',()=>{})
      const more=give('on_struck','ringRight'); settle(); A.move(had[0],'pack:7'); E.set(at(1.2)); api.setGuard(tabs.A,{blocking:true,ax:1000000,az:0}); strikes(); assert.equal(A.health(),20); not('isn\'t struck by what it blocks',()=>{}); assert.ok(more)
      db.item.id.delete(more); { const it=give('guard_ring','ringRight'), firm=up=>{ api.setGuard(tabs.A,{blocking:up,ax:up?1000000:0,az:0}); return api.inside.use.has(now(),A.key,'steadfast') }; settle(); assert.deepEqual([firm(false),firm(true),firm(false)],[false,true,false],'only behind its shield'); api.setGuard(tabs.A,{blocking:true,ax:1000000,az:0}); db.item.id.delete(it); assert.equal(api.inside.use.has(now(),A.key,'steadfast'),false); firm(false) }
      emptyKit(A); wait(S); side(E,'ember') }

    // The nearest one only, and only one it would do something for.
    wear('arc_ring'); T.set(at(2)); B.set(at(1)); hit(T,c); assert.deepEqual([T.health(),B.health()],[19,19],name+' has it on the nearest')
    wear('cup_ring','healing_draught'); c.set(HERE,10); friend.set(at(2),10); T.set(at(1),10); go(); assert.deepEqual([c.health(),friend.health(),T.health()],[12,11,10],name+' shares a drink'); wait(6n*S); c.set(HERE,10); friend.set(at(2)); go(); assert.equal(friend.health(),20)
    // What one artifact does sets off no other.
    { wear('arc_ring'); const more=give('on_hit','ringRight'); settle(); T.set(at(2)); hit(T,c,1,{quiet:true}); assert.equal(glowing(),false,name+' has none by another'); assert.equal(T.health(),19); db.item.id.find(more) }
    drop(); settle()
  }
  for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  for (const i of its) { db.item.id.delete(i.id); db.item.insert(i) } for (const i of issued) if (!db.issued.id.find(i.id)) db.issued.insert(i)
  db.npcBody.key.update({...E.body(),equipment:held})
  side(A,''); side(B,''); for (const r of [...db.condition.iter()]) db.condition.id.delete(r.id); clear(); [A,B,E,T].forEach((o,i)=>o.set(far[i])); wait(S); notes.push('what an artifact answers, takes, puts off and has back sooner')
}

// 8g. What changes how somebody moves, a player and an NPC by the same path.
{
  later(100n*S); clear(); emptyKit(A); wait(S)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), scene=()=>api.inside.sceneOf(now(),'alpha')
  const far=[{x:-9,z:9},{x:9,z:-9},{x:-9,z:-9},{x:9,z:9}], open={x:-4,z:-4}, near=(a,b,why)=>assert.ok(Math.abs(a-b)<.011,why+': '+a+' for '+b)
  const {equipment:held}=E.body()
  const hit=(c,by,n=1,how={})=>api.inside.hitCharacter(now(),actor(c),n,scene().land,{who:by.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2},...how})
  api.setBlocking(tabs.A,{blocking:false})
  for (const [name,c] of [['a player',A],['an NPC',E]]) {
    const ail=(is,seconds=60)=>{ if (!Number(db.effectClock.count())) db.effectClock.insert({scheduledId:0n,scheduledAt:0n}); db.condition.insert({id:c.key+' '+is,key:c.key,is,by:'',until:clock+BigInt(seconds)*S,left:0,nextAt:clock+99n*S,resting:false}) }
    const well=()=>{ for (const r of [...db.condition.iter()]) db.condition.id.delete(r.id) }
    const settle=(at=open)=>{ well(); [A,B,E,T].forEach((o,i)=>{ if (o!==c) o.set(far[i]) }); for (const t of ['momentum','sprint','feather','wallrun','walljump','wallride','rush']) db[t]?.key.delete(c.key); c.set(at); if (c===E) db.npcBody.key.update({...E.body(),equipment:''}) }
    const step=(mx,mz,bits=0)=>{ tick(); api.inside.perform(now(),actor(c),{act:'walk',mx,mz,bits},scene()) }
    const go=(n,mx,mz,bits)=>{ const from={...c.body()}; for (let i=0; i<n; i++) step(mx,mz,bits); return Math.hypot(c.body().x-from.x,c.body().z-from.z) }
    // As high as a jump goes, how long it lasts, and the harm of coming down.
    const jump=(bits=0,each=()=>{})=>{ let top=0, ticks=0; step(0,0,JUMP|HOLD); while (c.body().vy&&ticks<400) { top=Math.max(top,c.body().y); ticks++; step(0,0,bits); each() } return [top,ticks] }
    const under=(is,act)=>{ settle(); ail(is); const it=act(); assert.ok(conditions(c).includes(is),name+' '+is); return it }

    settle(); const walk=go(10,0,1000,0); settle(); const low=go(10,0,1000,DUCK); settle(); const fast=go(10,0,1000,SPRINT); settle(); const [height,air]=jump()
    near(walk,10*STEP,'a walk'); near(low,5*STEP,'crouched'); assert.ok(fast>walk*1.2&&height>1.1&&height<1.3)

    // Rooted: no step and no jump, but it ducks, falls where it is, uses and fights.
    under('rooted',()=>{ assert.equal(go(10,0,1000,0)+go(5,1000,0,SPRINT),0,name+' stays'); assert.deepEqual(jump(),[0,0],name+' has no jump'); step(0,0,DUCK); assert.equal(c.body().crouch,true); step(0,0,0)
      const item=c===A?A.take('healing_draught','quick:3'):itemAt(E.key,'quick:0').id, had=c.charges(item); c.set(open,10); assert.equal(c.use(c===A?3:0),''); wait(2n*S); assert.equal(c.health()>10&&c.charges(item)===had-1,true,name+' drinks'); if (c===A) api.dropItem(tabs.A,{itemId:item}) })
    settle(); step(0,1000,JUMP|HOLD|SPRINT); step(0,1000,SPRINT); assert.ok(c.body().vy>0); ail('rooted'); assert.equal(go(20,0,1000,SPRINT),0,'caught in the air it falls where it is'); assert.deepEqual([c.body().y,c.body().vy],[0,0])

    // Asleep: nothing at all, till it is hurt.
    const drink=c===A?A.take('healing_draught','quick:3'):itemAt(E.key,'quick:0').id, knife=spare('throwing_knife')
    under('asleep',()=>{ assert.equal(go(10,0,1000,0),0); assert.deepEqual(jump(),[0,0]); step(0,0,DUCK); assert.equal(c.body().crouch,false); db.item.id.update({...db.item.id.find(knife),x:c.body().x,z:c.body().z}); api.inside.perform(now(),actor(c),{act:'take',item:knife},scene()); assert.equal(db.item.id.find(knife).owner,'','picks nothing up')
      const item=drink, had=c.charges(item); c.set(open,10); assert.notEqual(c.use(c===A?3:0),'',name+' drinks nothing'); wait(S); assert.deepEqual([c.health(),c.charges(item)],[10,had])
      T.set({x:open.x,z:open.z+1}); api.inside.perform(now(),actor(c),{act:'swing',ax:0,az:1000,strafe:0},scene()); assert.equal(db.attack.key.find(c.key)?.phase==='windup',false,name+' swings at nothing'); wait(S); assert.equal(T.health(),20) })
    hit(c,T); assert.equal(conditions(c).includes('asleep'),false,name+' wakes hurt'); db.item.id.delete(knife); if (c===A) api.dropItem(tabs.A,{itemId:drink}); rest(c); assert.ok(go(10,0,-1000,0)>0,'and is up')
    // Put to sleep it falls from a wall or out of the air, where nothing hangs it; a player by their own ticks.
    settle(); step(0,0,JUMP|HOLD); step(0,0,HOLD); assert.ok(c.body().y>0)
    { const oil=c===A?E:A; if (oil===A) A.set({x:open.x+3,z:open.z}); ail('asleep'); if (c===A) go(40,0,0,HOLD); else go(40,0,0,0); assert.deepEqual([c.body().y,c.body().vy],[0,0],name+' lands asleep') }

    // Grounded: it walks and sprints, and stays on the ground.
    under('grounded',()=>{ near(go(10,0,1000,0),walk,'as ever'); assert.deepEqual(jump(),[0,0]) }); under('grounded',()=>near(go(10,0,1000,SPRINT),fast,'sprints as ever')); settle(); ail('grounded'); ail('springy'); assert.deepEqual(jump(),[0,0])

    // Quick: half as fast again, crouched too, and never slower on the run than on foot. Slowed as well it is of that.
    under('quick',()=>near(go(10,0,1000,0),walk*1.5,name+' quick')); under('quick',()=>near(go(10,0,1000,DUCK),low*1.5,'crouched')); under('quick',()=>assert.ok(go(10,0,1000,SPRINT)>=Math.max(fast,walk*1.5)-.011)); under('quick',()=>near(go(10,0,400,0),walk*.6,'part of it'))
    settle(); ail('quick'); ail('slowed'); near(go(10,0,1000,0),walk*.75,'both')
    // Swift: faster on the run alone.
    under('swift',()=>near(go(10,0,1000,0),walk,'no quicker on foot')); assert.ok(under('swift',()=>go(20,0,1000,SPRINT))>(settle(),go(20,0,1000,SPRINT))*1.03,name+' swift')

    // Springy: twice as high, which hurts nobody who comes down on the level.
    { const [top]=under('springy',()=>jump()); assert.ok(Math.abs(top/height-2)<.05,name+' springs: '+[top,height]); assert.equal(c.health(),20) }
    // Feathered: slowly, while jump is held, for as long as that lasts; and a jump that lets go is any other.
    { const [,slow]=under('feathered',()=>jump(HOLD)), [,quick]=under('feathered',()=>jump()); assert.ok(slow>air*1.25,'it is up longer: '+[slow,air]); assert.equal(quick,air); settle(); assert.equal(jump(HOLD)[1],air,'and nobody else is')
      const drop=is=>{ settle({...open,y:7,vy:-1}); if (is) ail(is); go(100,0,0,HOLD); assert.equal(c.body().y,0); return c.health() }; assert.deepEqual([drop()<20,drop('feathered')],[true,20],'nor does it come down as hard') }

    // Ghostly: through people, and not through what is built. Nobody it ends up in is pushed about by it.
    const people=is=>{ settle(); T.set({x:open.x,z:open.z+1}); if (is) ail(is); const by=go(12,0,1000,0); assert.deepEqual([T.body().x,T.body().z],[open.x,open.z+1]); return by }
    assert.ok(people()<.5,'somebody is in the way'); near(people('ghostly'),12*STEP,'but not for it')
    const wall={x:-19+.5-RADIUS,z:-28}, blocked=is=>{ settle(wall); assert.ok(!scene().columns(-19,-28)&&scene().columns(-18,-28)); if (is) ail(is); return go(10,1000,0,0) }
    assert.ok(blocked()<.001&&blocked('ghostly')<.001,'a wall is a wall')

    // Slippery: a second to get going and one to stop, a player's by their own ticks and an NPC's by the camps' clock.
    { settle(); ail('slippery'); const off=go(20,0,1000,0); assert.ok(off>walk*.9&&off<walk*1.2,name+' sets off slowly: '+off); assert.ok(db.momentum.key.find(c.key)?.speed>.95*PACE)
      const from={...c.body()}; if (c===A) go(30,0,0,0); else { assert.ok(db.campClock.roomId.find('alpha')); db.npcBody.key.update({...E.body(),readyAt:clock+2n*S}); wait(S,true); assert.equal(db.attack.key.find(c.key),undefined,'with nothing to strike yet') }
      const on=Math.hypot(c.body().x-from.x,c.body().z-from.z); assert.ok(on>1.7&&on<2.1,name+' slides on: '+on); assert.equal(db.momentum.key.find(c.key),undefined,'and is still')
      settle(); go(20,0,1000,0); if (c===A) assert.equal(go(5,0,0,0),0,'nobody else does'); else { const at=c.body().z; wait(S/2n,true); assert.equal(c.body().z,at,'nobody else does') }
      // An NPC that reels or strikes stays where it is, and has nothing of its slide left for afterwards.
      if (c===E) { const slides=()=>{ settle(); rest(c); ail('slippery'); go(20,0,1000,0); assert.ok(db.momentum.key.find(c.key)?.speed>.95*PACE) }, stays=(why,busy)=>{ const {x,z}=c.body(); let n=0; while (busy()) { wait(TICK_MICROS,true); n++; assert.deepEqual([c.body().x,c.body().z],[x,z],why+' '+n) }
          assert.ok(n>5,why+' for a while: '+n); assert.equal(db.momentum.key.find(c.key),undefined,why+': no speed is kept'); wait(S/2n,true); assert.deepEqual([c.body().x,c.body().z],[x,z],why+', and after it') }
        const reels=()=>{ const r=db.hitState.key.find(c.key); return !!r&&r.until>clock }
        slides(); db.hitState.insert({key:c.key,roomId:'alpha',target:'npc',who:c.row,by:T.key,state:'flinch',cause:'swing',seq:1,duration:S,fromX:open.x,fromZ:open.z+2,until:clock+S})
        stays('flinching',reels)
        // As its own mind has it throw something.
        const strikes=()=>['windup','release'].includes(db.attack.key.find(c.key)?.phase); T.set({x:open.x+3,z:open.z}); slides(); { const {x,z}=c.body(); wait(TICK_MICROS,true); assert.ok(strikes(),'throws'); assert.deepEqual([c.body().x,c.body().z],[x,z]) } stays('striking',strikes); rest(c) } }

    // Slight: low at a walk's own speed, so what comes at a head goes over it; also on the spot, a player by their own ticks and an NPC by the camps' clock.
    { under('slight',()=>{ near(go(10,0,1000,0),walk,name+' as fast'); assert.equal(c.body().crouch,true); near(go(10,0,1000,SPRINT),fast,'sprints'); const [top,ticks]=jump(); assert.deepEqual([top,ticks],[height,air],'jumps') })
      const rest=(is)=>{ if (c===A) step(0,0,0); else wait(S/2n,true); return c.body().crouch }; settle(); if (c===E) db.npcBody.key.update({...E.body(),readyAt:clock+5n*S}); const {x,z}=c.body(); ail('slight'); assert.equal(rest(),true,name+' goes low'); well(); assert.equal(rest(),false,name+' stands up again'); assert.deepEqual([c.body().x,c.body().z],[x,z]) }

    // Wallborne, in a game where nobody wallruns: up along a wall for as long as run is held.
    const up=(...is)=>{ settle(wall); is.forEach(w=>ail(w)); let top=0; step(0,0,JUMP|HOLD); for (let i=0; i<30; i++) { step(0,0,SPRINT); top=Math.max(top,c.body().y) } return [top,c.body().y] }
    const [plain]=up()
    // The camp NPC's kit is still equipped even when this fixture clears its old
    // body equipment name. Remove the actual item from the selected kit to test
    // the wallborne effect without a separate manual holster.
    const held=c===E&&itemAt(E.owner,'kit0.mainHand')
    if (held) { near(up('wallborne')[0],plain,'an armed NPC cannot wallrun'); db.item.id.update({...held,slot:'pack:7'}) }
    const [high]=up('wallborne'); assert.ok(high>plain*1.5,name+' runs up it: '+[plain,high]); assert.deepEqual([...db.wallrun.iter()].length<=1,true); near(up('wallborne','grounded')[0],0,'not grounded')
    if (held) db.item.id.update(held)

    // From a ring: for as long as it is worn. A player's own client is told, and nobody else; an NPC has no client.
    settle(); const told=p=>api.conditionsInMyRoom(p).filter(r=>r.who===c.key).map(r=>[r.is,r.until,r.left]); let on
    const put=def=>{ if (c===A) return A.take(def,'ringLeft'); const i=spare(def); E.move(i,'ringLeft'); return i }, off=()=>{ if (c===A) api.dropItem(tabs.A,{itemId:on}); db.item.id.delete(on) }
    on=put('drift_ring'); later(10n*S); c.set(open); assert.ok(jump(HOLD)[1]>air*1.25,name+' drifts'); assert.deepEqual([told(tabs.A),told(tabs.B)],[c===A?[['feathered',0n,0]]:[],[]]); assert.equal(Number(db.wornWays.count()),c===A?1:0)
    off(); on=put('turn_ring'); later(10n*S); c.set(open); assert.equal(jump(HOLD)[1],air,'off it doesn\'t'); assert.deepEqual(told(tabs.A),c===A?[['nimble',0n,0]]:[])
    off(); step(0,0,0); assert.deepEqual([told(tabs.A),Number(db.wornWays.count())],[[],0]); settle()
    // One that hides them does it for as long as they wear it, whatever anybody else has on. With none of those on anybody, nobody is looked up to find that out.
    { const {use}=api.inside, seen=x=>!use.misses(now(),T.key,{x:0,z:0},{key:c.key,x,z:0}), looks=f=>{ let n=0; const players=db.player.iter, npc=db.npc.key.find; db.player.iter=()=>(n++,players()); db.npc.key.find=k=>(n++,npc(k)); try { f() } finally { db.player.iter=players; db.npc.key.find=npc } return n }
      const other=spare('turn_ring'); db.item.id.update({...db.item.id.find(other),owner:T.owner,slot:'ringRight'}); db.wornSince.insert({item:other,at:0n})
      assert.equal(looks(()=>assert.equal(seen(8),true,name+' is seen')),0,'nobody is looked up for a ring that hides nobody')
      on=put('hush_ring'); assert.equal(seen(8),true,'not worn for long enough yet'); later(10n*S); assert.deepEqual([seen(8),seen(6)],[false,true],name+' is hidden by the ring')
      assert.equal(use.misses(now(),c.key,{x:0,z:0},{key:T.key,x:8,z:0}),false,'and nobody else is'); off(); step(0,0,0); assert.equal(seen(8),true,name+' took it off'); db.item.id.delete(other); db.wornSince.item.delete(other); settle() }

    // What its own movement sets off, a player's and an NPC's alike.
    { const ready=def=>{ off(); settle(); on=put(def); later(100n*S); c.set(open) }, glows=()=>conditions(c).includes('forceful'), run=(n,mx,mz,act=SPRINT)=>go(n,mx,mz,act)
      // Off to the side at a sprint, and neither a bend, nor a turn round, nor on foot.
      ready('on_juked'); for (const [act,mx,mz] of [[SPRINT,700,700],[SPRINT,0,-1000],[0,1000,0]]) { c.set(open); run(8,0,1000,act); run(1,mx,mz,act); assert.equal(glows(),false,name+' no dodge: '+[act,mx,mz]) } c.set(open); run(8,0,1000); run(1,-1000,0); assert.equal(glows(),true,name+' dodges')
      // Once more in the air, where there is nothing to jump off; not from the ground, and not again at once.
      const twice=(again=-1)=>{ c.set(open); step(0,0,JUMP); let top=0; for (let i=0; i<60&&c.body().vy; i++) { step(0,0,i===6||i===again?JUMP:0); top=Math.max(top,c.body().y) } assert.equal(c.body().y,0); return top }
      settle(); const once=twice(); near(once,height,'a press in the air is nothing'); ready('air_ring'); assert.ok(twice(14)>once*1.5,name+' jumps again'); near(twice(),once,'not again so soon'); later(20n*S); assert.ok(twice()>once*1.5)
      // In one place for so long, by the clock: a step, or a blow, and it begins again; and again and again for as long as it stands there.
      ready('still_ring'); step(0,1000,0); wait(2n*S); assert.equal(glows(),false); step(0,1000,0); wait(2n*S); assert.equal(glows(),false,name+' moved'); hit(c,T); rest(c); wait(2n*S); assert.equal(glows(),false,name+' was hurt'); wait(1_300_000n); assert.equal(glows(),true,name+' stood still')
      // There and back again between two looks of that clock is no standing still either.
      const anew=def=>{ spare(def); ready(def) }
      anew('still_ring'); wait(2n*S); { const {x,z}=c.body(), began=db.stood.key.find(c.key).at; step(1000,0,0); assert.notEqual(c.body().x,x); step(-1000,0,0); assert.deepEqual([c.body().x,c.body().z],[x,z],'back where it was'); const row=db.stood.key.find(c.key); assert.ok(row.at>began,name+' has moved, there and back'); wait(2n*S); assert.equal(glows(),false,name+' went there and back'); wait(1_300_000n); assert.equal(glows(),true) }
      wait(3n*S); assert.equal(glows(),false,'it rests'); wait(2_200_000n); assert.equal(glows(),true,'and goes on'); off(); wait(3n*S); assert.equal(Number(db.effectClock.count()),0,'nothing goes on without it')
      // A sprint of six cells, broken off for a moment only, and then a hit before long.
      ready('horn_ring'); const lap=(n,act)=>{ c.set(open); for (let i=0; i<n; i++) run(8,0,i%2?-1000:1000,act) }, hits=()=>{ T.set({x:open.x+3,z:open.z}); hit(T,c); return glows() }
      assert.equal(hits(),false); lap(5,0); assert.equal(hits(),false,name+' only walked'); lap(1,SPRINT); wait(S/2n); lap(1,SPRINT); assert.equal(hits(),false,'two short ones'); lap(5,SPRINT); wait(3n*S); assert.equal(hits(),false,'too late'); lap(5,SPRINT); assert.equal(hits(),true,name+' sprinted'); off(); assert.ok([...db.runUp.iter()].every(r=>[A,E].some(o=>o.key===r.key)),'kept only for who wore it')
      const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }, was=[A,B].map(o=>[o,db.allegiance.key.find(o.key)?.faction]), by=(o,d)=>o.set({x:open.x+d,z:open.z}), hasty=()=>api.inside.use.has(now(),c.key,'hasty')
      side(A,'ember'); side(B,'tide')
      // Exactly one foe near.
      ready('duel_ring'); by(B,20); by(T,20); assert.equal(hasty(),false,'nobody'); by(T,5); assert.equal(hasty(),true,name+' and one foe'); by(B,4); assert.equal(hasty(),false,'two'); by(B,20); side(B,'ember'); by(B,4); assert.equal(hasty(),true,'a friend is none'); by(T,7); assert.equal(hasty(),false,'too far off')
      // What would have a friend near it down is its own hit instead: once, with the health for it, and only a blow of somebody's.
      const falls=(d,own,n=5,how)=>{ c.set(open,own); by(B,d); B.set({x:open.x+d,z:open.z},3); by(T,20); hit(B,T,n,how); return [B.health(),c.health()] }
      ready('oath_ring'); assert.deepEqual([falls(6,20),falls(3,5),falls(3,20,2)],[[0,20],[0,5],[1,20]],name+' has no part in it'); assert.deepEqual(falls(3,20,5,{cause:'fall',who:''}),[0,20],'their own fall is theirs'); assert.deepEqual(falls(3,20),[3,15],name+' takes it'); assert.deepEqual(falls(3,20),[0,20],'once');
      // It costs them that much, whatever of theirs would have taken a hit of their own; and it is near them up and down as well as along the ground.
      { const again=()=>later(400n*S); again(); ail('shelled'); db.condition.id.update({...db.condition.id.find(c.key+' shelled'),left:9}); assert.deepEqual(falls(3,20),[3,15],name+"'s shell has no part in it"); assert.equal(db.condition.id.find(c.key+' shelled').left,9); hit(c,T,2); assert.equal(c.health(),15,'only in what is meant for them'); well()
        again(); ail('unburnt'); assert.deepEqual(falls(3,20),[3,15],name+' takes it unburnt too'); hit(c,T,2,{steady:true}); assert.equal(c.health(),15,'which steady harm of their own does nothing to'); well()
        const above=(b,o)=>{ again(); c.set({...open,y:o},20); B.set({x:open.x+1,z:open.z,y:b},3); by(T,20); hit(B,T,5); return [B.health(),c.health()] }
        assert.deepEqual([above(0,9.861),above(9.861,0),above(0,4.2)],[[0,20],[0,20],[0,20]],name+' is too far above or below'); assert.deepEqual(above(0,3),[3,15],'near enough'); again(); assert.ok(falls(3,20)[0]) }
      side(B,'tide'); later(400n*S); assert.deepEqual(falls(3,20),[0,20],'not for a foe'); for (const [o,f] of was) side(o,f); c.set(open); B.set({x:-9,z:9})
      // Twice as far off for its hands, and its wearer's client is told so.
      const far=d=>{ c.set(open); const it=spare('throwing_knife'); db.item.id.update({...db.item.id.find(it),x:open.x+d,z:open.z}); if (c===A) try { api.pickUp(tabs.A,{itemId:it}) } catch {} else api.inside.perform(now(),actor(c),{act:'take',item:it},scene()); const got=db.item.id.find(it).owner===c.owner; db.item.id.delete(it); return got }
      settle(); assert.deepEqual([far(1.4),far(2.8)],[true,false]); ready('reach_ring'); step(0,0,0); assert.deepEqual(told(tabs.A),c===A?[['reach',0n,100]]:[]); assert.deepEqual([far(2.8),far(3.2)],[true,false],name+' reaches further')
      // In whole hundredths, for both of them: 1.5 cells and 11 of those.
      ready('long_ring'); step(0,0,0); assert.deepEqual(told(tabs.A),c===A?[['reach',0n,11]]:[]); assert.deepEqual([far(1.661),far(1.67)],[true,false],name+' reaches just as far as its client is told')
      off(); step(0,0,0); settle(); assert.deepEqual(told(tabs.A),[]) }
  }
  // Told so before its wearer's first input, too: nobody moves in all of this, so only what they wear and the clock can say it.
  {
    wait(2n*S); assert.equal(Number(db.effectClock.count()),0,'nothing lasts'); A.set({x:0,z:0}); B.set({x:3,z:0}); const from=A.body().sequence
    const is=(why,...want)=>{ assert.deepEqual(api.conditionsInMyRoom(tabs.A).map(r=>[r.who,r.is,r.until,r.left]),want.map(w=>[A.key,w,0n,0]),why); assert.deepEqual(api.conditionsInMyRoom(tabs.B),[],why+': nobody else is told'); assert.equal(A.body().sequence,from,why) }
    const taken=(def,slot)=>{ spare(def); return A.take(def,slot) }
    const drift=taken('drift_ring','ringLeft'); is('put on'); wait(9n*S); is('not for long enough yet'); wait(S+100_000n); is('worn long enough','feathered')
    // The clock looks at what is worn alone, and an input at that and at what is in its hands: never through every item there is for each thing it may do.
    { const {iter}=db.item; let looks=0; db.item.iter=()=>{ looks++; return iter.call(db.item) }; try { wait(S) } finally { db.item.iter=iter } assert.equal(looks,0); is('and still','feathered') }
    const turn=taken('turn_ring','ringRight'); wait(S); is('another beside it','feathered'); wait(9n*S+100_000n); is('both','nimble','feathered')
    const pack=()=>[...Array(8).keys()].map(i=>'pack:'+i).find(s=>!itemAt(A.owner,s))
    A.move(turn,pack()); is('one put away','feathered')
    // Away and back, and a session that takes over from another.
    api.leave(tabs.A); assert.deepEqual([db.wornWays,db.runUp,db.stood].map(t=>[...t.iter()].filter(r=>r.key===A.key).length),[0,0,0]); wait(S); api.joinRoom(tabs.A,{roomId:'alpha',intent:'join'}); is('back','feathered')
    api.joinRoom(tabs.A,{roomId:'alpha',intent:'resume'}); is('taken over','feathered')
    // Another in its place is another's ten seconds; then dropped.
    A.move(turn,'ringLeft'); is('swapped'); wait(10n*S+100_000n); is('and worn long enough','nimble'); api.dropItem(tabs.A,{itemId:turn}); is('dropped')
    A.move(drift,'ringLeft'); wait(10n*S+100_000n); is('on again','feathered'); api.inside.unmake(timer(clock),drift); is('no more')
    // One that works only for the hurt: by their health, whoever changes it; and for nobody who is down.
    const sore=taken('sore_ring','ringLeft'), health=n=>{ db.player.identity.update({...A.me(),health:n}); wait(100_000n) }
    wait(10n*S+100_000n); is('whole'); health(8); is('hurt','swift'); health(0); is('down'); health(8); is('up again','swift'); health(20); is('mended'); api.dropItem(tabs.A,{itemId:sore}); is('dropped')
    wait(2n*S); assert.equal(Number(db.effectClock.count()),0,'and nothing keeps the clock going'); for (const i of [...db.item.iter()]) if (worn.some(e=>e.id===i.def)) db.item.id.delete(i.id)
  }
  // An NPC's own mind under them: it stays put rooted or asleep, comes on sooner quick, and no further than it meant to.
  {
    const its=itemAt(E.key,'quick:1'); db.item.id.delete(its.id)
    const from={x:-5,z:0}, foe={x:8,z:0}, nears=is=>{ later(100n*S); clear(); for (const r of [...db.condition.iter()]) db.condition.id.delete(r.id); [A,B].forEach((o,i)=>o.set({x:-9,z:9-i})); E.set(from); db.npcBody.key.update({...E.body(),equipment:held}); T.set(foe); later(9n*S); E.set(from); T.set(foe)
      if (is) db.condition.insert({id:E.key+' '+is,key:E.key,is,by:'',until:clock+60n*S,left:0,nextAt:clock+99n*S,resting:false}); for (let i=0; i<20; i++) { tick(true); T.set(foe) } return Math.hypot(E.body().x-from.x,E.body().z-from.z) }
    const usual=nears(), brisk=nears('quick'); assert.ok(usual>1,'it goes for its foe'); assert.deepEqual([nears('rooted'),nears('asleep')],[0,0]); assert.ok(brisk>usual*1.3,'quicker '+[usual,brisk]); db.item.insert(its)
  }
  // Where a run builds up by skills (walk.ts run): swift is a skill more of both, and no turn costs who is nimble any of it.
  {
    const {run,sprintUnder,sprintTop,PACE}=walk, skills={sprint:2,acceleration:2,juke:0}, s={step:0,skills}, leg=(w,_act,step,mx,mz)=>({...w,x:w.x+mx/1000*step,z:w.z+mz/1000*step})
    const after=(ways,...inputs)=>{ let w={x:0,z:0,y:0,vy:0}; for (const [n,mx,mz] of inputs) for (let i=0; i<n; i++) w=run(w,mx,mz,SPRINT,sprintUnder(s,ways),leg); return w.pace/PACE }
    const top=after({},[400,1000,0]); near(top,sprintTop(2),'all it has'); near(after({swift:true},[400,1000,0]),sprintTop(3),'swift'); assert.ok(after({swift:true},[10,1000,0])>after({},[10,1000,0]),'and sooner')
    assert.ok(after({},[400,1000,0],[1,-1000,0])<top-.05,'a turn costs'); near(after({nimble:true},[400,1000,0],[1,-1000,0]),top,'but not the nimble')
    assert.equal(sprintUnder({step:0},{swift:true}).step,0,'nobody runs where nobody does')
  }
  // The numbers for a client whose own player may have it from an item.
  assert.deepEqual(api.wallrunRulesView(tabs.A).map(r=>r.seconds),[0])
  db.npcBody.key.update({...E.body(),equipment:held}); for (const r of [...db.condition.iter()]) db.condition.id.delete(r.id); clear(); [A,B,E,T].forEach((o,i)=>o.set(far[i])); wait(S); notes.push('what changes how somebody moves or holds them, and is told to whoever wears it')
}

const near01=(a,b,by)=>Math.abs(a-b)<=by
// 8h. Somewhere else at once, and leaps, a player and an NPC by the same path.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  emptyKit(A); wait(S)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), scene=()=>api.inside.sceneOf(now(),'alpha',true), feet=c=>api.inside.targetOf(scene().world,actor(c)).y
  const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const at=(dx,dz=0)=>({x:start.x+dx,z:start.z+dz}), HERE=start, far=[{x:-9,z:9},{x:9,z:-9},{x:-9,z:-9},{x:9,z:9}], {equipment:held}=E.body()
  const is=(c,{x,z},why)=>assert.ok(Math.hypot(c.body().x-x,c.body().z-z)<.02,why+': '+JSON.stringify(c.body(),(_,v)=>typeof v==='bigint'?''+v:v))
  const off=(c,{x,z})=>Math.hypot(c.body().x-x,c.body().z-z), stands=c=>assert.deepEqual([c.body().vy,c.body().crouch,c.body().grip],[0,false,0])
  // Everybody clear of everybody, and nobody in a wall.
  const sound=why=>{ const all=[A,B,E,T].map(c=>({k:c.key,...c.body(),y:feet(c)})); for (const p of all) for (const q of all) if (p.k<q.k) assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>2*RADIUS-.01||Math.abs(p.y-q.y)>1.7,why+' '+p.k+' is in '+q.k) }
  side(A,'ember'); side(B,'tide'); db.npcBody.key.update({...E.body(),equipment:''})
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    let item
    const well=()=>{ for (const t of ['condition','waiting']) for (const r of [...db[t]?.iter()??[]]) db[t].id.delete(r.id) }
    const drop=()=>{ if (!item) return; if (c===A&&db.item.id.find(item)?.owner) api.dropItem(tabs.A,{itemId:item}); db.item.id.delete(item); item=undefined }
    const settle=(where=HERE)=>{ later(100n*S); clear(); well(); [A,B,E,T].forEach((o,i)=>{ if (o!==c) o.set(far[i]) }); c.set(where) }
    const give=def=>{ drop(); settle(); item=spare(def); if (c===A) item=A.take(def,'quick:3'); else E.move(item,'quick:3'); c.set(HERE) }
    const go=(micros=S,aim=EAST)=>{ assert.equal(c.use(3,aim),'',name); wait(micros) }
    // Every tick they do nothing but fall or fly, the NPC as the camps' clock has it.
    const step=(who,bits=0,mx=0,mz=0)=>{ tick(); api.inside.perform(now(),actor(who),{act:'walk',mx,mz,bits},scene()) }
    const up=()=>{ assert.equal(c.use(3),'',name); let t=0; while (!T.body().vy&&t++<20) tick(); assert.ok(T.body().vy>0) }
    const jumps=()=>c===A?c.body().jump:0, ail=(who,what)=>db.condition.insert({id:who.key+' '+what,key:who.key,is:what,by:'',until:clock+60n*S,left:0,nextAt:clock+99n*S,resting:false})

    // Up to six cells that way, on its feet, and told to a client as something it didn't walk.
    give('side_step'); let had=c.charges(item), j=jumps(); go(); is(c,at(6),name+' steps'); stands(c); assert.equal(c.charges(item),had-1); if (c===A) assert.ok(c.body().jump>j)
    settle(); go(S,{ax:800,ay:300,az:-600}); { const b=c.body(); assert.ok(off(c,at(4.8,-3.6))<1&&b.x===cellOf(b.x)&&b.z===cellOf(b.z),name+' any way '+[b.x,b.z,api.usesInMyRoom(tabs.A).map(u=>u.phase+u.who)]) }
    // Not into anybody, whoever: short of them; and past them if there is room.
    settle(); T.set(at(6)); go(); is(c,at(5),'short of somebody'); settle(); friend.set(at(3)); go(); is(c,at(6),'past somebody'); sound('step')
    // With no way to look, or straight up, there is none to go, and it costs nothing.
    settle(); had=c.charges(item); assert.notEqual(c.use(3,{ax:0,ay:1000,az:0}),'',name+' has nowhere to go'); wait(S); is(c,HERE,'stays'); assert.equal(c.charges(item),had)
    // Rooted it goes all the same; steadfast nothing moves it.
    settle(); ail(c,'rooted'); go(); is(c,at(6),'rooted'); settle(); ail(c,'steadfast'); go(); is(c,at(6),'steadfast against others')
    // In a tower: along its floor and no further than its wall, to no other storey, and not through a wall from outside.
    settle({x:-16,z:-30,y:2}); go(); is(c,{x:-10,z:-30},name+' upstairs'); assert.equal(c.body().y,2)
    settle({x:-16,z:-30,y:2}); go(S,WEST); is(c,{x:-16,z:-30},'against a wall'); assert.equal(c.body().y,2)
    settle({x:-20,z:-28}); go(); is(c,{x:-19,z:-28},'up to a wall'); settle({x:-22,z:-24}); go(); { const b=c.body(); is(c,{x:-16,z:-24},'in by the door'); assert.equal(b.y,-1) }
    settle({x:-16,z:-24,y:-1}); go(S,WEST); is(c,{x:-22,z:-24},'and out')
    give('long_step'); settle({x:-16,z:-30,y:2}); go(); is(c,{x:-9,z:-30},'as far as there is room')
    // Later on, the way it looked as it was used.
    give('late_step'); go(700_000n); is(c,HERE,'not yet'); wait(S); is(c,at(6),name+' later')
    // That very use's way: whatever it left to be done keeps it, while they use something else that takes them another way, or none.
    settle(); go(800_000n); is(c,HERE,'not yet'); go(700_000n,WEST); is(c,at(6),name+': the first one east'); wait(S); is(c,HERE,'and the second one back west'); assert.equal(Number(db.heading.count()),0,'no more of it')
    const lies=()=>[...db.heading.iter()].map(r=>r.id.replace(/\d+$/,'')).join(), down=(who,by=c)=>api.inside.hitCharacter(now(),actor(who),99,scene().land,{who:by.key,impact:0,cause:'swing',weapon:'pike',from:HERE})
    for (const [def,keeps,then] of [['slow_way','spark'],['late_way','waiting'],['last_way','waiting',()=>down(T)],['trap_way','trap',()=>T.set(at(2,3))],['spot_way','field'],['zone_way','spark']])
      for (const [other,moved] of [['side_step',-6],['swift_sip',0]]) {
        give(def); const second=spare(other); if (c===A) A.take(other,'quick:2'); else E.move(second,'quick:2'); c.set(def==='trap_way'?at(2,3):HERE); if (def!=='trap_way') T.set(at(6))
        go(800_000n); c.set(HERE); assert.ok(lies().split(',').includes(keeps),name+' '+def+' '+lies()); assert.equal(c.use(2,WEST),''); wait(550_000n); is(c,at(moved),name+' '+def+' '+other); then?.(); wait(3n*S); is(c,at(moved+3),name+' '+def+' after '+other)
        wait(4n*S); assert.equal(lies(),'',def+' is over'); if (c===A) api.dropItem(tabs.A,{itemId:second}); db.item.id.delete(second)
      }
    // Sent back it is the other one's, and takes them the way it flies now.
    give('slow_way'); T.set(at(6)); ail(T,'mirrored'); db.condition.id.update({...[...db.condition.iter()].find(r=>r.is==='mirrored'),left:1}); go(4n*S); is(c,HERE,name+' stays'); is(T,at(3),'whoever sent it back goes'); wait(4n*S); assert.equal(lies(),'')
    // Gone with whoever it waits on, with who laid it, and with the room.
    if (c===A) { give('late_step'); go(800_000n); assert.equal(lies(),'waiting'); down(c,T); assert.equal(lies(),'','down') }
    give('late_step'); go(800_000n); api.inside.use.left(now(),c.key); assert.equal(lies(),'','away')
    give('trap_way'); go(800_000n); api.inside.use.left(now(),c.key); assert.equal(lies(),'','and its traps'); for (const def of ['trap_way','late_step']) { give(def); go(800_000n); api.inside.use.cleared(now(),'alpha'); assert.equal(lies(),'','another world') }

    // Back where it was, exactly, and from where it stood before a step.
    give('home_rum'); { const spot={x:HERE.x-.3,z:HERE.z+.2}; c.set(spot); go(); c.set(at(4)); wait(2n*S); is(c,at(4),'not yet'); wait(2n*S); is(c,spot,name+' is back'); stands(c) }
    settle(); go(); c.set(at(4)); T.set(HERE); wait(5n*S); is(c,at(4),'not onto somebody'); T.set(far[3]); wait(5n*S); is(c,at(4),'nor afterwards')
    give('bottled_door'); go(); is(c,at(6),name+' through the door'); wait(2n*S); is(c,HERE,'and back')
    give('loop_dart'); T.set(at(4)); go(); T.set(at(4,3)); wait(2n*S); is(T,at(4),'a foe goes back'); T.set(at(4)); later(60n*S); go(); T.set(at(4,3),0); assert.equal(T.health(),0)
    wait(3n*S); is(T,at(4,3),'nobody who is down'); T.set(far[3])

    // Off some way nobody chose.
    give('wild_goose'); const ways=new Set(); for (let i=0; i<8; i++) { settle(); rolls.push(i/8+.01); go(); assert.equal(rolls.length,0); assert.ok(off(c,HERE)>4.9&&off(c,HERE)<7,name+' '+off(c,HERE)); stands(c); sound('scatter'); ways.add(Math.round(Math.atan2(c.body().x-HERE.x,c.body().z-HERE.z)*4)) } assert.ok(ways.size>2,'not always the same way')
    settle({x:-16,z:-30,y:2}); go(); assert.ok(off(c,{x:-16,z:-30})>2,'where there is room'); assert.equal(feet(c)>1,true,'on that floor')
    give('send_off'); T.set(at(4)); go(); assert.ok(off(T,at(4))>3.9,'a foe goes'); sound('banish'); settle(); T.set(at(4)); ail(T,'steadfast'); go(); is(T,at(4),'but not the steadfast')
    { const had=friend.body(); settle(); friend.set(at(4)); go(); is(friend,at(4),'nor a friend') }

    // Each where the other one was.
    for (const [def,o] of [['trade_dart',T],['mirror_dart',friend]]) {
      give(def); o.set({x:HERE.x+5.25,z:HERE.z}); go(); is(c,at(5.25),name+' '+def); is(o,HERE,'and the other'); stands(c); sound(def)
      settle({x:-16,z:-30,y:2}); o.set({x:-11,z:-30,y:2}); go(); is(c,{x:-11,z:-30},'upstairs'); is(o,{x:-16,z:-30},'too'); assert.deepEqual([c.body().y,o.body().y],[2,2])
      settle(); o.set(at(5)); ail(o,'steadfast'); go(); is(o,at(5),'steadfast'); is(c,HERE,'so nobody does')
    }
    // Next to the user, on the side it came from.
    for (const [def,o] of [['summon_dart',T],['rescue_dart',friend]]) { give(def); o.set(at(7)); go(); is(o,at(1),name+' '+def); is(c,HERE,'stays'); stands(o); sound(def); B.set(at(1)); o.set(at(7,0)); B.set(far[1]) }
    settle(); friend.set(at(1,1)); B.set(at(0,1)); sound('before')

    // A leap: up and that way, at that speed, whatever is pressed; and down again on its feet.
    give('dash_scroll'); assert.equal(c.use(3),''); let n=0; while (!c.body().vy&&n++<20) tick(); assert.ok(c.body().vy>0&&n<20,name+' leaps')
    { const from=c.body().x; let top=0, t=0; while (c.body().vy&&t++<60) { step(c,SPRINT,-1000); top=Math.max(top,c.body().y) } assert.ok(near01(c.body().x-from,13*t/20,.7),name+' '+[c.body().x-from,t]); assert.ok(top>.05&&top<.3&&near01(c.body().z,HERE.z,.01),[top,c.body().z]+''); const on=c.body().x; step(c); assert.ok(Math.abs(c.body().x-on)<.01,'and stops') }
    give('updraft'); go(500_000n); { let t=0; while (c.body().vy&&t++<60) step(c); is(c,HERE,'straight up and down'); stands(c) }
    // Nobody rooted or grounded gets off the ground by their own leap, for all they use.
    for (const what of ['rooted','grounded']) { settle(); ail(c,what); had=c.charges(item); go(); is(c,HERE,name+' '+what); assert.deepEqual([c.body().vy,c.charges(item)],[0,had-1]) }
    // Away from what they strike, and a foe that way from the user; rooted a foe is thrown all the same but goes nowhere.
    give('parting_gale'); T.set(at(2)); assert.equal(c.use(3),''); for (let i=0; i<40; i++) step(c); assert.ok(c.body().x<HERE.x-1.5,name+' backwards '+c.body().x); assert.equal(T.health(),19)
    give('toss_up'); T.set(at(3)); go(400_000n); for (let i=0; i<40; i++) step(T); assert.ok(T.body().x>at(4.5).x,'thrown off '+T.body().x); assert.equal(T.body().vy,0)
    settle(); T.set(at(3)); ail(T,'rooted'); up(); for (let i=0; i<40; i++) step(T); is(T,at(3),'up it goes, but no way off')
    // As the camps' clock has whoever was thrown, two ticks at a time.
    settle(); T.set(at(3)); up(); { const from=T.body().x; let t=0; while (T.body().vy&&t<4) { tick(true); t++ } assert.ok(t===4&&near01(T.body().x-from,5*t/10,.02),'carried '+[T.body().x-from,t]) }
    // An artifact that takes its wearer away from a blow.
    drop(); settle(); const band=spare('scatter_ring'); if (c===A) A.take('scatter_ring','ringLeft'); else E.move(band,'ringLeft'); wait(11n*S); c.set(HERE)
    rolls.length=0; rolls.push(.26); api.inside.hitCharacter(now(),actor(c),1,scene().land,{who:T.key,impact:0,cause:'swing',weapon:'pike',from:{x:0,z:2}}); wait(200_000n); assert.ok(off(c,HERE)>3,name+' is gone '+off(c,HERE)); item=itemAt(c.owner,'ringLeft').id; drop(); settle()
  }
  // An NPC's own mind: hurt, away from its foe; with one far enough off, toward it.
  {
    const kept=[0,1,2,3].map(n=>itemAt(E.key,'quick:'+n)).filter(Boolean); for (const i of kept) db.item.id.delete(i.id)
    const mind=(def,foe,health)=>{ later(100n*S); clear(); const i=spare(def); E.move(i,'quick:3'); [A,B].forEach((o,n)=>o.set(far[n])); T.set(at(foe)); E.set(HERE,health); let t=0; while (db.used.id.find(E.key)?.item!==i&&t++<60) { tick(true); T.set(at(foe)) }
      const x=E.body().x; let x2=x; for (let k=0; k<30&&Math.abs(x2-x)<2; k++) { tick(true); T.set(at(foe)); x2=E.body().x } db.item.id.delete(i); return [t<60,x2-x] }
    const [used,gone]=mind('flee_step',3,5); assert.ok(used&&gone<-1.5,'away '+[used,gone]); const [went,on]=mind('close_step',7,20); assert.ok(went&&on>1.5,'nearer '+[went,on])
    for (const i of kept) db.item.insert(i)
  }
  db.npcBody.key.update({...E.body(),equipment:held}); side(A,''); side(B,''); clear(); [A,B,E,T].forEach((o,i)=>o.set(far[i])); wait(S); notes.push('somewhere else at once, and leaps')
}

// 8i. Shots that turn, come back, jump on, bounce, stick and pull, and those that go one after another, a player and an NPC by the same path.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  emptyKit(A); wait(S)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), {equipment:held}=E.body()
  const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const at=(dx,dz=0)=>({x:start.x+dx,z:start.z+dz}), HERE=start, far=[{x:-9,z:9},{x:9,z:-9},{x:-9,z:-9},{x:9,z:9}], hp=(...all)=>all.map(c=>c.health())
  // Nothing of any of them is left once it is over.
  const none=why=>assert.deepEqual(['course','barrage','spark','volley','heading'].filter(t=>Number(db[t].count())),[],why)
  side(A,'ember'); side(B,'tide'); db.npcBody.key.update({...E.body(),equipment:''})
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    let item
    const well=()=>{ for (const t of ['condition','waiting','veil']) for (const r of [...db[t].iter()]) db[t][t==='veil'?'key':'id'].delete(t==='veil'?r.key:r.id) }
    const drop=()=>{ if (!item) return; if (c===A&&db.item.id.find(item)?.owner) api.dropItem(tabs.A,{itemId:item}); db.item.id.delete(item); item=undefined }
    const settle=(where=HERE)=>{ later(100n*S); clear(); for (const t of ['course','volley','heading']) for (const r of [...db[t].iter()]) db[t].id.delete(r.id); well(); [A,B,E,T].forEach((o,i)=>{ if (o!==c) o.set(far[i]) }); c.set(where) }
    const give=def=>{ drop(); settle(); item=spare(def); if (c===A) item=A.take(def,'quick:3'); else E.move(item,'quick:3'); c.set(HERE) }
    const go=(micros=S,aim=EAST)=>{ assert.equal(c.use(3,aim),'',name); wait(micros) }
    const ail=(who,what,left=0)=>{ if (!Number(db.effectClock.count())) db.effectClock.insert({scheduledId:0n,scheduledAt:0n}); db.condition.insert({id:who.key+' '+what,key:who.key,is:what,by:'',until:clock+60n*S,left,nextAt:clock+99n*S,resting:false}) }
    // Every tick until nothing flies any more, with what it is by then.
    const fly=(each=()=>{},most=200)=>{ let t=0; while (t++<most&&(t<12||shots().length||Number(db.barrage.count()))) { tick(); each(t) } assert.ok(t<most,'it ends'); wait(500_000n) }
    const legs=new Set(), note=()=>{ for (const s of shots()) legs.add(s.id) }

    // From one to the next nearest, each once, as far as it jumps and as often as it may; and only whom it can see.
    give('chain_spark'); T.set(at(4)); B.set(at(7,3)); go(0n); fly(); assert.deepEqual(hp(T,B,friend),[19,19,20],name+' has it jump'); assert.equal(c.charges(item),3); none('a chain')
    settle(); T.set(at(4)); B.set(at(9,3)); go(0n); fly(); assert.deepEqual(hp(T,B),[19,20],'too far off'); none()
    settle(); T.set(at(4)); friend.set(at(6,1)); B.set(at(8,1)); go(0n); fly(); assert.deepEqual(hp(T,B,friend),[19,19,20],'never at a friend'); none()
    settle(); go(0n); fly(); none('one that meets nobody')
    give('chain_two'); T.set(at(4)); B.set(at(5,3)); go(0n); fly(); assert.deepEqual(hp(T,B),[19,19]); none(); settle(); T.set(at(4)); ail(T,'mirrored',1); B.set(at(5,3)); go(0n); fly(); assert.deepEqual([...hp(T,B)],[20,20],'sent back it is a plain one'); assert.equal(c.health(),19); none()
    give('chain_balm'); friend.set(at(4),10); T.set(at(4,3),10); go(0n); fly(); assert.deepEqual(hp(friend,T),[11,10],'for friends'); none()
    // On to an ally in sight, and to no neutral player, mount or hidden friend.
    const hide=who=>db.veil.insert({key:who.key,roomId:'alpha',until:clock+60n*S,by:who.key}), mount=where=>db.ridable.insert({key:'alpha/calm',roomId:'alpha',kind:'steed',faction:'ember',home:'',parked:false,keeper:'',rider:'',...where,y:friend.body().y,vy:0,crouch:false,grip:0,fx:1,fz:0,spotX:where.x,spotZ:where.z,health:3,owed:0,readyAt:0n,downUntil:0n,fears:'',placed:-1,until:0n,revision:0})
    const steed=()=>{ const {health}=db.ridable.key.find('alpha/calm'); db.ridable.key.delete('alpha/calm'); return health }
    for (const [why,to,faction,left] of [['an ally',()=>{},'ember',11],['a neutral player',()=>{},'',10],['a hidden one',()=>hide(B),'ember',10]]) { settle(); side(B,faction); friend.set(at(4),10); B.set(at(4,3),10); to(); go(0n); fly(); assert.deepEqual(hp(friend,B),[11,left],name+' has it go on to '+why); none() } side(B,'tide')
    settle(); friend.set(at(4),10); mount(at(4,3)); go(0n); fly(); assert.equal(friend.health(),11); assert.equal(steed(),3,'never to a mount'); none()

    // It turns after a foe that isn't where it was sent, and after one that walks off; not after a friend, one unseen, or one who is no foe.
    give('seek_star'); T.set(at(7,4)); legs.clear(); go(0n); fly(note); assert.deepEqual(hp(T,B,friend),[19,20,20],name+' has it find'); assert.ok(legs.size>1&&legs.size<12,'in few legs '+legs.size); none('a seeker')
    settle(); T.set(at(7,0)); go(0n); fly(t=>{ if (t>8&&T.health()===20) T.set(at(7,Math.min(5,(t-8)*.2)),T.health()) }); assert.equal(T.health(),19,'after them'); none()
    settle(); friend.set(at(6,3)); go(0n); fly(); assert.equal(friend.health(),20); none()
    settle(); T.set(at(7,4)); db.veil.insert({key:T.key,roomId:'alpha',until:clock+60n*S,by:T.key}); go(0n); fly(); assert.equal(T.health(),20,'unseen'); none()
    settle(); side(B,''); B.set(at(7,4)); go(0n); fly(); assert.equal(B.health(),20,'nobody\'s foe'); side(B,'tide'); none()
    // One that turns slowly gets round to somebody ahead of it, and to nobody close by to the side or behind.
    give('seek_dart'); T.set(at(9,3)); go(0n); fly(); assert.equal(T.health(),19,name+' so far ahead'); none(); settle(); T.set(at(1,4)); go(0n); fly(); assert.equal(T.health(),20,'not that sharply'); none(); settle(); T.set(at(-4)); go(0n); fly(); assert.equal(T.health(),20,'nor behind'); none()
    give('seek_kind'); friend.set(at(6,3),10); T.set(at(6,-1),10); go(0n); fly(); assert.deepEqual(hp(friend,T),[12,10],'a friend is found too'); none()
    settle(); friend.set(at(6,3),10); hide(friend); go(0n); fly(); assert.equal(friend.health(),10,name+' finds no hidden friend'); none()
    settle(); side(B,''); B.set(at(6,3),10); go(0n); fly(); assert.equal(B.health(),10,'nor a neutral player'); none(); settle(); B.set(at(6),10); go(0n); fly(); assert.equal(B.health(),12,'who is helped by a plain hit'); side(B,'tide'); none()
    settle(); mount(at(6,3)); go(0n); fly(); assert.equal(steed(),3,'nor a mount'); none()
    // One it is after that goes unseen on the way is left alone.
    settle(); friend.set(at(7,4),10); go(0n); fly(t=>{ if (t===12) { hide(friend); friend.set(at(4,6),10) } }); assert.equal(friend.health(),10,'hidden on the way'); wait(12n*S); none()
    give('seek_ball'); T.set(at(6,3)); B.set(at(6,4)); go(0n); fly(); assert.deepEqual(hp(T,B),[19,19],'and it goes off there'); none()

    // One charge, one after another, from wherever they are by then, the way they looked.
    give('salvo_three'); T.set(at(5)); B.set(at(5,3)); assert.equal(c.use(3),''); let seen=0, last=[]; const starts=[]
    fly(()=>{ for (const s of shots()) if (!legs.has(s.id)) { legs.add(s.id); starts.push([clock,s.z]); seen++; if (seen===1) c.set(at(0,3)) } }); assert.equal(seen,3); assert.deepEqual([hp(T,B),c.charges(item)],[[19,18],3],name+' '+starts)
    for (const [i,[t]] of starts.entries()) { const late=t-starts[0][0]-200_000n*BigInt(i); assert.ok(late>=0n&&late<100_000n,'one after another '+late) } none('a volley')
    for (const [why,stop] of [['down',()=>c.set(HERE,0)],['asleep',()=>ail(c,'asleep')],['another world',()=>api.inside.use.cleared(now(),'alpha')],['gone',()=>api.inside.use.left(now(),c.key)]]) {
      settle(); T.set(at(5)); assert.equal(c.use(3),''); let n=0; for (let i=0; i<40; i++) { const had=shots().length; tick(); if (!n&&shots().length>had) { n=1; stop() } } assert.equal(T.health()>=19,true,name+' is '+why+': no more of it '+T.health()); assert.equal(Number(db.barrage.count()),0) }

    // Out and back into the hand: through whoever is on its way, once each way, and turned for nobody.
    give('home_blade'); let top=0, end; go(0n); fly(()=>{ for (const s of shots()) { top=Math.max(top,s.x-HERE.x); end=s } }); assert.ok(top>8&&top<10.5,name+' as far as it goes '+top); none('one that comes back')
    settle(); T.set(at(6)); B.set(at(8)); go(0n); fly(); assert.deepEqual(hp(T,B),[19,19],'the first on its way out, the first on its way back'); none(); settle(); T.set(at(6)); go(0n); fly(); assert.equal(T.health(),18,'or the same one'); none()
    give('moon_blade'); T.set(at(4)); B.set(at(6)); go(0n); fly(); assert.deepEqual(hp(T,B),[18,18],'through both, both ways'); none()
    // It heads for where they are by then; and lies still at last if it can't get there.
    settle(); go(0n); fly(t=>{ if (t===14) c.set(at(3,5)) }); none(); settle(); go(0n); fly(t=>{ if (t===14) c.set(HERE,0) }); none('nobody to catch it')
    settle({x:-26,z:-28}); go(0n); top=-99; fly(()=>{ for (const s of shots()) top=Math.max(top,s.x) }); assert.ok(top<-17,'back from a wall '+top); none()
    // Two in the air at once: each has its own way, and comes home by itself.
    give('moon_blade'); const other=spare('home_blade'); if (c===A) A.take('home_blade','quick:2'); else E.move(other,'quick:2'); c.set(HERE); T.set(at(4)); B.set(at(3,3)); go(850_000n); assert.equal(c.use(2,{ax:695,ay:-130,az:695}),''); let both=0; fly(()=>{ both=Math.max(both,shots().length) }); assert.equal(both,2); assert.deepEqual(hp(T,B),[18,18],name+' both ways at once'); none('two of them')
    { const it=itemAt(c.owner,'quick:2').id; if (c===A) api.dropItem(tabs.A,{itemId:it}); db.item.id.delete(it) }
    give('ring_blade'); T.set(at(4)); go(0n); fly(); assert.deepEqual(hp(T),[18],name+' has some go out side by side'); none()

    // Off walls and floors, as often as it may; each foe once, if it says so.
    give('hop_pot'); T.set(at(3)); go(0n); fly(); assert.equal(T.health(),19,name+' once'); none('one that bounces'); give('hop_twice'); go(0n); const hops=new Set(), floor=[]; let was; fly(()=>{ for (const s of shots()) { if (was&&was.id!==s.id) floor.push([s.x-HERE.x,s.y].map(n=>+n.toFixed(1))); hops.add(s.id); was=s } }); assert.equal(hops.size,3,name+' '+JSON.stringify(floor)); none(); T.set(at(4.5,1)); go(0n); fly(); assert.equal(T.health(),19,'where it first lands'); settle(); T.set(at(12.5,1)); go(0n); fly(); assert.equal(T.health(),19,'and next'); none()
    give('hop_knife'); settle({x:-26,z:-28}); T.set({x:-28,z:-28}); go(0n); fly(); assert.equal(T.health(),19,name+' off a wall, behind them'); none()

    // On whom it hits it goes where they go, and goes off there after a while; on a wall or a floor it stays.
    give('cling_pot'); T.set(at(4)); go(S); assert.equal(T.health(),20,'not yet'); assert.equal(shots().length,1); T.set(at(4,6)); B.set(at(4,5)); wait(200_000n); assert.ok(Math.abs(shots()[0].z-T.body().z)<.8,'goes with them'); fly(); assert.deepEqual(hp(T,B),[18,18],name+' there'); none('one that sticks')
    settle(); T.set(at(4)); go(S); T.set(far[3],0); fly(); none('on somebody who fell'); settle(); go(0n); let still=0; fly(()=>{ if (shots()[0]?.vx===0) still++ }); assert.ok(still>=28&&still<=32,'as long '+still); none()

    // What is for whoever it is on comes then too, and once; not to one who fell meanwhile, back up or not. What goes off round it leaves them out.
    give('cling_dart'); T.set(at(4)); B.set(at(4,1)); go(S); assert.deepEqual([T.health(),shots().length],[20,1],name+' has done nothing yet'); T.set(at(4,6)); fly(()=>assert.ok(T.health()===20||!shots().length,'not before it ends')); wait(2n*S); assert.deepEqual(hp(T,B),[18,20],'once, where they are by then'); none('one that sticks and is for them')
    settle(); T.set(at(4)); go(S); T.set(at(4),0); tick(); tick(); tick(); T.set(at(4),9); fly(); assert.equal(T.health(),9,'back up, and rid of it'); none(); settle(); T.set(at(4)); go(S); T.set(at(4),0); fly(); assert.equal(T.health(),0); none()
    settle(); go(0n); fly(); none('on the ground')
    give('cling_both'); T.set(at(4)); B.set(at(4,1)); go(S); assert.deepEqual(hp(T,B),[20,20]); fly(); assert.deepEqual(hp(T,B),[19,18],name+' each their own part'); none(); settle(); T.set(at(4)); go(S); T.set(at(4),0); tick(); tick(); tick(); T.set(at(4),9); B.set(at(4,1)); fly(); assert.deepEqual(hp(T,B),[7,18],'and what goes off is for whoever is there'); none()
    give('cling_balm'); friend.set(at(4),10); go(S); assert.equal(friend.health(),10); fly(); assert.equal(friend.health(),12,name+' for a friend'); none()

    // Taken along to where it holds: a wall or somebody, and nobody rooted.
    give('vine_dart'); T.set(at(9)); go(1_200_000n); assert.ok(c.body().vy!==0||c.body().x>HERE.x+1,name+' is pulled '+c.body().x); none('one that pulls')
    settle(); T.set(at(9)); ail(c,'rooted'); go(1_200_000n); assert.deepEqual([c.body().x,c.body().vy],[HERE.x,0],'rooted'); none()
    drop(); settle()
  }
  // The sums of it.
  const {apart,toward,bounced,passed}=require(out+'/check/flights.js'), v=(x,y=0,z=0)=>({x,y,z}), near=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-6,JSON.stringify([a,b]))
  assert.equal(Math.round(apart(v(1),v(0,0,3))),90); assert.equal(apart(v(1),v(0)),0); near(toward(v(4),v(0,0,9)),v(0,0,4)); near(toward(v(4),v(0,0,9),30),v(4*Math.cos(Math.PI/6),0,2)); near(toward(v(4),v(-1),90),v(0,0,-4)); near(toward(v(4),v(0)),v(4))
  near(bounced(v(4,-2),v(0),(x,y)=>x>.1),v(-3,-2)); near(bounced(v(4,-2),v(0),(x,y)=>y<-.1),v(4,1.5)); near(bounced(v(4,-2),v(0),(x,y)=>x>.1&&y<-.1),v(-3,1.5))
  assert.equal(passed(v(1,1),v(0),v(4)),1); assert.equal(passed(v(-3),v(0),v(4)),3); assert.equal(passed(v(2),v(2),v(2)),0)
  db.npcBody.key.update({...E.body(),equipment:held}); side(A,''); side(B,''); clear(); [A,B,E,T].forEach((o,i)=>o.set(far[i])); wait(S); notes.push('shots that turn, jump on, come back, bounce, stick and pull, and volleys')
}

// 8j. Ties: from its user to whoever they looked at, for as long as neither is out of reach or sight, and half of a friend's hits with one; a player and an NPC by the same path.
{
  later(100n*S); clear(); for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  emptyKit(A); wait(S)
  const now=()=>timer(clock), actor=c=>api.inside.characterOf(now(),c.key), {equipment:held}=E.body(), land=()=>api.inside.sceneOf(now(),'alpha').land
  const side=(c,faction)=>{ db.allegiance.key.delete(c.key); if (faction) db.allegiance.insert({key:c.key,roomId:'alpha',faction}) }
  const at=(dx,dz=0)=>({x:start.x+dx,z:start.z+dz}), HERE=start, far=[{x:-9,z:9},{x:9,z:-9},{x:-9,z:-9},{x:9,z:9}], hp=(...all)=>all.map(c=>c.health())
  const ties=()=>[...db.field.iter()].filter(r=>r.kind==='tether'), tied=()=>ties().map(r=>r.met)
  const hits=(c,by,n,more={})=>api.inside.hitCharacter(now(),actor(c),n,land(),{who:by.key,impact:0,cause:'swing',weapon:'pike',from:HERE,...more})
  side(A,'ember'); side(B,'tide'); db.npcBody.key.update({...E.body(),equipment:''})
  for (const [name,c,friend] of [['a player',A,E],['an NPC',E,A]]) {
    let item
    const well=()=>{ for (const t of ['condition','waiting','veil','field']) for (const r of [...db[t].iter()]) db[t][t==='veil'?'key':'id'].delete(t==='veil'?r.key:r.id) }
    const drop=()=>{ if (!item) return; if (c===A&&db.item.id.find(item)?.owner) api.dropItem(tabs.A,{itemId:item}); db.item.id.delete(item); item=undefined }
    const settle=()=>{ later(100n*S); clear(); for (const r of [...db.heading.iter()]) db.heading.id.delete(r.id); well(); [A,B,E,T].forEach((o,i)=>{ if (o!==c) o.set(far[i]) }); c.set(HERE) }
    const give=def=>{ drop(); settle(); item=spare(def); if (c===A) item=A.take(def,'quick:3'); else E.move(item,'quick:3'); c.set(HERE) }
    // It takes hold 0.4 seconds after it was asked for.
    const go=(aim=EAST)=>{ assert.equal(c.use(3,aim),'',name); wait(450_000n) }, is=(o,what)=>conditions(o).includes(what)
    // Without a gap, for as long as it holds.
    const all=(o,what,micros)=>{ for (let t=0n; t<micros; t+=TICK_MICROS) { tick(); if (!is(o,what)) return Number(t)/1e6 } return true }

    // It does its part as it takes hold and again and again, for its time, and what it puts on them doesn't run out in between.
    give('tie_grip'); T.set(at(4)); go(); assert.deepEqual([tied(),T.health(),is(T,'rooted'),c.charges(item)],[[T.key],19,true,3],name+' ties them')
    assert.deepEqual(api.tiesInMyRoom(tabs.B).map(({who,other,def})=>[who,other,def]),[[c.key,T.key,'tie_grip']],'seen by all'); assert.equal(api.fieldsInMyRoom(tabs.B).length,0)
    wait(1_800_000n); assert.equal(T.health(),19); wait(300_000n); assert.equal(T.health(),18,'every two seconds'); assert.equal(all(T,'rooted',3_300_000n),true); assert.equal(T.health(),17); wait(S); assert.deepEqual([tied(),T.health(),api.tiesInMyRoom(tabs.B)],[[],17,[]],'six seconds'); wait(2n*S); assert.ok(!is(T,'rooted'))
    give('tie_awe'); T.set(at(4)); go(); assert.equal(all(T,'cowed',4_800_000n),true,name+': a short one too'); wait(1_600_000n); assert.ok(!is(T,'cowed'))

    // Whoever is nearest to the aim, not nearest to them; nobody aside, behind, behind a wall, of their own side or nobody's foe: that charge is gone.
    settle(); T.set(at(5)); B.set(at(3,1)); go(); assert.deepEqual(tied(),[T.key],name+' looks at that one'); settle(); T.set(at(5)); B.set(at(3,1)); go({ax:950,ay:0,az:320}); assert.deepEqual(tied(),[B.key])
    for (const [why,set] of [['aside',()=>T.set(at(3,3))],['behind',()=>T.set(at(-3))],['too far',()=>T.set(at(11))],['a friend',()=>friend.set(at(3))],['nobody\'s foe',()=>{ side(B,''); B.set(at(3)) }]]) { settle(); set(); const had=c.charges(item); go(); assert.deepEqual([tied(),c.charges(item)],[[],had-1],name+' '+why); side(B,'tide') }
    // Another use of it ends the first; two of different kinds hold two.
    settle(); T.set(at(4)); B.set(at(3,2)); go(); assert.deepEqual(tied(),[T.key]); wait(400_000n); go({ax:830,ay:0,az:555}); assert.deepEqual(tied(),[B.key],'one at a time')

    // It is over when either falls, leaves or turns friend, or when they lose sight of each other.
    for (const [why,ends] of [['its user falls',()=>{ if (c===A) hits(c,T,99); else { c.set(HERE,0); wait(100_000n) } }],['the other falls',()=>hits(B,c,99)],['its user leaves',()=>api.inside.use.left(now(),c.key)],['the other leaves',()=>api.inside.use.left(now(),B.key)],['the room is made anew',()=>api.inside.use.cleared(now(),'alpha')]]) {
      settle(); B.set(at(4)); go(); assert.equal(ties().length,1); ends(); assert.equal(ties().length,0,name+': '+why) }
    settle(); B.set(at(4)); go(); side(B,'ember'); wait(200_000n); assert.deepEqual(tied(),[],'no foe any more'); side(B,'tide')
    settle(); T.set(at(4)); go(); c.set({x:-20,z:-28}); T.set({x:-15,z:-28}); wait(200_000n); assert.deepEqual(tied(),[],'out of sight')

    // It holds a few cells further than it reaches; one who goes that far off is dragged back or fetched, and has got away beyond that.
    give('tie_breath'); T.set(at(5)); go(); assert.ok(is(T,'silenced')); const x=T.body().x; wait(1_100_000n); assert.ok(Math.abs(T.body().x-x)<.1,'near enough'); T.set(at(9)); let least=99; for (let i=0; i<30; i++) { tick(); least=Math.min(least,T.body().x-HERE.x) } assert.ok(least<7,name+' drags them back '+least); assert.equal(ties().length,1)
    T.set(at(11.5)); wait(100_000n); assert.deepEqual(tied(),[],'and lets go'); least=99; for (let i=0; i<30; i++) { tick(); least=Math.min(least,T.body().x-HERE.x) } assert.ok(least<9.5,'with one last pull '+least)
    give('tie_leash'); T.set(at(6)); go(); T.set(at(9)); wait(1_100_000n); assert.ok(Math.hypot(T.body().x-HERE.x,T.body().z-HERE.z)<3,name+' fetches them'); assert.equal(ties().length,1)
    // Rooted neither is dragged: that is what it does to them, as anywhere.

    // What is there for its user is theirs each time; what waits, waits once.
    give('tie_spark'); T.set(at(4)); go(); assert.ok(is(c,'quick')); assert.equal(all(c,'quick',5n*S),true); assert.equal(T.health(),14,name+' once a second')
    give('tie_late'); T.set(at(6)); go(); assert.equal([...db.waiting.iter()].length,1); wait(3n*S); assert.equal([...db.waiting.iter()].length,1,'once'); assert.ok(is(T,'slowed')); least=99; for (let i=0; i<70; i++) { tick(); least=Math.min(least,T.body().x-HERE.x) } assert.ok(least<4,'dragged after five seconds '+least)

    // Half of each hit on a friend they are linked to, and the odd one; not what wears them down, and it goes on to nobody else.
    give('tie_share'); friend.set(at(4)); T.set(at(5,1)); go(); assert.deepEqual([tied(),is(friend,'linked')],[[friend.key],true],name+' ties a friend, not a foe')
    hits(friend,T,3); assert.deepEqual(hp(friend,c),[19,18],'half and the odd one'); hits(friend,T,1); assert.deepEqual(hp(friend,c),[19,17],'one'); hits(friend,T,2,{steady:true}); assert.deepEqual(hp(friend,c),[17,17],'nothing steady')
    hits(c,T,2); assert.deepEqual(hp(friend,c),[17,15],'nor the other way'); assert.equal(hits(friend,T,1),'hit','it is a hit all the same'); assert.equal(c.health(),14)
    db.condition.insert({id:c.key+' linked',key:c.key,is:'linked',by:friend.key,until:clock+9n*S,left:0,nextAt:0n,resting:false}); const back=db.field.insert({...ties()[0],id:0n,key:friend.key,met:c.key,nextAt:clock+9n*S}); hits(friend,T,4); assert.deepEqual(hp(friend,c),[15,12],'and no further'); assert.equal(api.inside.use.shares(now(),actor(friend),2,{who:c.key,cause:'swing'}),0,'none of their own')
    assert.equal(api.inside.use.shares(now(),actor(c),2,{who:T.key,cause:'swing'}),1,'each has the other on a tie'); db.field.id.delete(back.id); assert.equal(api.inside.use.shares(now(),actor(c),2,{who:T.key,cause:'swing'}),0,'linked by nobody who holds on to them'); friend.set(at(4),15); c.set(HERE,12)
    db.condition.id.delete(c.key+' linked'); assert.equal(all(friend,'linked',9n*S),true,'all along'); if (c===A) { c.set(HERE,1); hits(friend,T,2); assert.deepEqual([...hp(friend,c),ties().length],[14,0,0],'it can be the end of them, and of it'); hits(friend,T,2); assert.equal(friend.health(),12,'nobody to share with') }
    // With the tie the sharing is over, at once: broken, run out, or on somebody else by now. Another's tie on them takes over.
    const part=o=>api.inside.use.shares(now(),actor(o),2,{who:T.key,cause:'swing'}), afresh=()=>{ settle(); friend.set(at(4)); T.set(at(5,6)); go(); assert.deepEqual([tied(),is(friend,'linked')],[[friend.key],true]) }, alone=why=>{ assert.deepEqual([ties().filter(r=>r.met===friend.key).length,is(friend,'linked'),part(friend)],[0,false,0],name+': '+why); hits(friend,T,2); assert.deepEqual(hp(friend,c),[18,20],why) }
    afresh(); c.set({x:-20,z:-28}); friend.set({x:-15,z:-28}); wait(200_000n); alone('broken'); afresh(); for (let i=0; i<140&&ties().length; i++) wait(100_000n); alone('run out')
    side(B,'ember'); afresh(); B.set(at(3,2)); wait(400_000n); go({ax:830,ay:0,az:555}); assert.deepEqual(tied(),[B.key]); alone('on another'); assert.equal(part(B),1); side(B,'tide')
    afresh(); const its=db.field.insert({...ties()[0],id:0n,key:B.key,nextAt:clock+9n*S}); side(B,'ember'); B.set(at(3,2)); c.set(at(0),0); wait(200_000n); assert.deepEqual([db.condition.id.find(friend.key+' linked')?.by,part(friend)],[B.key,1],name+': the other tie holds'); db.field.id.delete(its.id); side(B,'tide')
    give('tie_share')
    // An AI asks for it where it would take hold, and not while it holds.
    if (c===E) {
      const mine=[...db.item.iter()].filter(i=>i.owner===E.key&&/^quick:[01]$/.test(i.slot)).map(i=>({...i})); for (const i of mine) db.item.id.update({...i,slot:'pack:'+(7+i.slot.at(-1)/1)})
      const wish=foe=>{ const {act,slot,ax}=api.inside.use.wish(now(),actor(E),foe&&{key:foe.key,...foe.body(),y:0,radius:.4,height:1.8},api.inside.sceneOf(now(),'alpha').world)??{}; return act&&[act,slot,ax>0] }
      give('tie_grip'); wait(S); T.set(at(6)); assert.deepEqual(wish(T),['use',3,true]); T.set(at(11)); assert.equal(wish(T),undefined,'too far'); T.set(at(6)); go(); wait(S); assert.deepEqual(tied(),[T.key]); assert.equal(wish(T),undefined,'it holds')
      give('tie_share'); wait(S); friend.set(at(5)); assert.equal(wish(),undefined,'no need'); friend.set(at(5),10); assert.deepEqual(wish(),['use',3,true]); go(); wait(S); assert.deepEqual(tied(),[friend.key]); assert.equal(wish(),undefined)
      for (const i of mine) db.item.id.update(i)
    }
    drop(); settle()
  }
  assert.deepEqual([...db.heading.iter()].length,0)
  db.npcBody.key.update({...E.body(),equipment:held}); side(A,''); side(B,''); clear(); [A,B,E,T].forEach((o,i)=>o.set(far[i])); wait(S); notes.push('ties, and hits shared by one')
}

// 9. An NPC's AI, and what it leaves.
{
  // A trap of the other side right on its way.
  const past=(at,foe,who='tide',by={x:9,z:9})=>{
    later(100n*S); clear(); for (const t of [...db.trap.iter()]) db.trap.id.delete(t.id); for (const c of [...db.condition.iter()]) db.condition.id.delete(c.id)
    E.set(at); T.set(foe); B.set({x:-9,z:9}); A.set(by); later(9n*S); E.set(at); T.set(foe)
    const lies=db.trap.insert({id:0n,roomId:'alpha',def:'tangle_net',key:T.key,faction:who,sparing:false,x:at.x+3,y:0,z:at.z,armsAt:clock,until:clock+100n*S}); let near=9, i=0
    for (; i<200&&E.body().x<lies.x+1&&!conditions(E).includes('slowed'); i++) { tick(true); T.set(foe); near=Math.min(near,Math.hypot(E.body().x-lies.x,E.body().z-lies.z)) }
    return {there:E.body().x>=lies.x+1,near,slowed:conditions(E).includes('slowed')}
  }
  const round=past({x:-5,z:0},{x:8,z:0}); assert.ok(round.there,'it gets there'); assert.ok(round.near>1&&!round.slowed,'round it: '+round.near)
  // The step aside takes it out of sight of the trap: it goes on round it, and doesn't walk back to look again.
  for (const by of [{x:8,z:1},{x:8,z:-1},{x:9,z:0}]) for (const z of [-1,0,1]) { const r=past({x:-5,z},{x:8,z:0},'tide',by); assert.ok(r.there&&!r.slowed,'on it goes: '+JSON.stringify([by,z,r])) }
  const led=past({x:-5,z:0},{x:0,z:0}); assert.ok(led.slowed,'its eyes are on a foe that near')
  const own=past({x:-5,z:0},{x:8,z:0},'ember'); assert.ok(own.near<0.5&&!own.slowed,'one of its own side is nothing to it')
  // Rings, strips and zones the same: round them where there is a way, unless they are its own side's or its eyes are on a foe.
  const over=(lay,foe={x:8,z:0},side='tide')=>{
    const [l,off]=lay(side); A.set({x:l.x+9,z:l.z+9}); B.set({x:l.x-9,z:l.z+9}); E.set({x:l.x-5,z:l.z},20); T.set(foe,20); wait(TICK_MICROS); E.set({x:l.x-5,z:l.z},20); let within=0, i=0
    for (; i<240&&E.body().x<l.x+3; i++) { tick(true); T.set(foe,20); const {x,z}=E.body(); if (off(x-l.x,z-l.z)<.4) within++ }
    const there=E.body().x>=l.x+3; clear(); for (const kind of ['trap','condition','field','left']) for (const r of [...db[kind].iter()]) db[kind].id.delete(r.id); return {there,within}
  }
  const field=(kind,def,length,radius)=>side=>[db.field.insert({id:0n,roomId:'alpha',kind,def,key:T.key,faction:side,sparing:false,x:0,y:0,z:0,dx:0,dz:1,radius,length,nextAt:clock+100n*S,until:clock+100n*S,met:''}),
    (x,z)=>Math.hypot(x,Math.max(0,Math.abs(z)-length/2))-radius]
  const zone=side=>{ if (itemAt(A.owner,'quick:0')?.def!=='pitch_jar') A.take('pitch_jar','quick:0'); A.set({x:-6,z:2}); assert.equal(A.use(0),''); wait(S); const [l]=[...db.left.iter()], f=db.flight.id.find(l.id), by=db.shotBy.id.find(l.id)
    db.flight.id.update({...f,end:200n*S}); db.shotBy.id.update({...by,who:T.key,faction:side,sparing:false}); return [db.projectile.id.find(l.id),(x,z)=>Math.hypot(x,z)-l.radius] }
  for (const [what,lay] of [['a ring',field('spot','sink_ring',0,2)],['a strip',field('line','chalk_line',4,.4)],['a zone',zone]]) {
    later(100n*S); assert.deepEqual(over(lay),{there:true,within:0},'round '+what)
    later(100n*S); const under=over(s=>{ const [l,off]=lay(s), row=db.field.id.find(l.id)??l, name=db.field.id.find(l.id)?'field':'projectile'; db[name].id.update({...row,y:l.y-3}); return [l,off] }); assert.ok(under.there&&under.within,'over the floor of '+what)
    later(100n*S); const led=over(lay,{x:1,z:0}); assert.ok(led.within,'a foe that near: into '+what)
    later(100n*S); const own=over(lay,{x:8,z:0},'ember'); assert.ok(own.there&&own.within,'through its own side\'s: '+what)
  }
  // On natural ground what lies there has its height in the world, and a body's own counts from the ground: up a hill (the last one steep) and down in a hollow
  // it goes round what lies on the floor it is on, and minds nothing over or under that.
  const feet=(x,z)=>api.inside.sceneOf(timer(clock),'alpha',true).world.feet({x,z,y:0,vy:0,crouch:false}), net=side=>[db.trap.insert({id:0n,roomId:'alpha',def:'tangle_net',key:T.key,faction:side,sparing:false,x:0,y:0,z:0,armsAt:clock,until:clock+100n*S}),(x,z)=>Math.hypot(x,z)-1]
  for (const [x,z,up,from] of [[-39,31,2.553,1.7],[11,-28,2.461,-1],[-49,-12,-2.061,-.629]]) for (const [what,lay] of [['a trap',net],['a ring',field('spot','sink_ring',0,2)],['a strip',field('line','chalk_line',4,.4)],['a zone',zone]]) {
    const there=y=>side=>{ const [l,off]=lay(side), name=['trap','field'].find(n=>db[n].id.find(l.id))??'projectile', row={...db[name].id.find(l.id),x,y:feet(x,z)+y,z}; db[name].id.update(row); return [row,off] }
    A.set({x:x+9,z:z+9}); assert.deepEqual([feet(x,z),feet(x-5,z)].map(n=>+n.toFixed(1)),[up,from].map(n=>+n.toFixed(1)),'the lie of the land'); assert.equal(E.body().y,0)
    const near=y=>{ later(100n*S); return over(there(y),{x:x+8,z,y:6}) } // up in the air, where the hill between hides nobody
    assert.deepEqual(near(0),{there:true,within:0},'round '+what+' on its own floor at '+up)
    for (const y of [-up,3,-3]) { const r=near(y); assert.ok(r.there&&r.within,'nothing to it: '+what+' '+y+' off its floor at '+up+': '+JSON.stringify(r)) }
  }
  for (const i of [...db.item.iter()].filter(i=>i.owner===A.owner)) api.dropItem(tabs.A,{itemId:i.id})
  later(100n*S); B.set({x:-9,z:9}); T.set({x:9,z:-9}); E.set({x:-8,z:2},6); const mine=itemAt(E.key,'quick:0').id, had=E.charges(mine)
  for (let i=0; i<40&&E.health()<8; i++) tick(true)
  assert.ok(E.health()>=8,'hurt, it drinks'); assert.ok(E.charges(mine)<had)
  const its=[...db.item.iter()].filter(i=>i.owner===E.key&&list.some(e=>e.id===i.def)&&db.issued.id.find(i.id)).map(i=>i.id); assert.ok(its.length)
  api.inside.hitCharacter(timer(clock),api.inside.characterOf(timer(clock),E.key),99,api.inside.sceneOf(timer(clock),'alpha').land,{who:B.key,impact:0,cause:'swing',weapon:'sword',from:{x:0,z:2}})
  for (const i of its) assert.equal(db.item.id.find(i),undefined,'what it was sent out with to use is not to be had by felling it')
  notes.push('an NPC drinks when hurt, and leaves none of that')
}

// 10. What a game may not have.
{
  const armour=rules.equipmentSlots, one=id=>JSON.parse(JSON.stringify(list.find(e=>e.id===id))), bad=(id,change,why)=>{ const e=one(id); change(e); assert.throws(()=>checkUsables([e],armour),why) }
  assert.equal(checkUsables(list,armour).size,list.length); assert.equal(checkUsables([],armour).size,0)
  bad('healing_draught',e=>{e.charges=0},/charges/); bad('healing_draught',e=>{e.does[0].n=9},/mend\.n/); bad('ember_dart',e=>{delete e.form.speed},/./); bad('ember_dart',e=>{e.form.kind='blink'},/blink/)
  bad('phoenix_feather',e=>{e.slots=['nose']},/./); bad('ember_dart',e=>{e.does.push({do:'raise'})},/raise/); assert.deepEqual(missing(one('ember_dart')),[])
  for (const p of [{do:'harm',n:1},{do:'push',n:1},{do:'has',is:'burning',seconds:2}]) { bad('kind_dart',e=>{e.does.push(p)},/not for friends/); bad('kind_flask',e=>{e.does[0].then.push(p)},/not for friends/) }
  // Nor inside of something else that is for friends, whether it is there or further out that it says so.
  for (const p of [harm,{do:'push',n:1},{do:'has',is:'burning',seconds:2}]) {
    for (const id of ['in_dart','in_dew','in_flask','in_call','in_rune']) bad(id,e=>{ let l=e.does; while (l[0].then) l=l[0].then; l.push(p) },/not for friends/)
    bad('spite_dart',e=>{e.does[0].then[1].then=[{...low,then:[p]}]},/not for friends/); bad('ember_dart',e=>{e.does=[{...low,who:'friends',then:[p]}]},/not for friends/)
    { const e=one('in_dart'); e.does[0].then[0].who='foes'; e.does[0].then[0].then=[{...low,then:[p]}]; assert.equal(checkUsables([e],armour).size,1) }
    { const e=one('spite_ring'); e.does[0].then[0].then=[{...low,then:[p]}]; assert.equal(checkUsables([e],armour).size,1) } }
  bad('in_dart',e=>{e.does[0].then[0].then[0].who='foes'},/who goes with/); bad('hush_sigil',e=>{e.does[0].who='foes'},/who goes with/); bad('spite_ring',e=>{e.does[0].who='friends'},/who goes with/); bad('in_dart',e=>{e.does[0].who='rivals'},/when\.who/)
  assert.throws(()=>checkUsables([list[0],list[0]],armour),/twice/)
  bad('pitch_jar',e=>{e.does[0].every=0.1},/a zone needs/); bad('pitch_jar',e=>{delete e.does[0].then},/does must list/); bad('pitch_jar',e=>{e.does.push(e.does[0])},/one zone/); bad('pitch_jar',e=>{e.does=[{do:'burst',radius:1,then:e.does}]},/inside a burst/)
  bad('hush_sigil',e=>{e.does[0].takes=99},/a halo needs/); bad('gloam_draught',e=>{e.does[0].seconds=0},/veil/); bad('far_eye',e=>{e.does[0].radius=99},/a reveal needs/); bad('gloam_draught',e=>{e.does[0].if='hurt'},/go with when/)
  bad('pitch_jar',e=>{e.does=[{do:'breach',n:1,radius:9}]},/a breach needs/); bad('tangle_net',e=>{e.does.push({do:'harm',n:1})},/conditions only/); bad('ember_dart',e=>{e.form.keeps=true},/keeps is for a trap/); bad('tangle_net',e=>{delete e.form.keeps; e.does=[{do:'breach',n:1,radius:1}]},/nothing to a building/)
  bad('ash_end',e=>{e.does[1].if='sleepy'},/sleepy/); bad('ash_end',e=>{e.does[1].if='hurt'},/goes with a condition/); bad('ash_end',e=>{e.does[1].if={healthAtMost:0}},/healthAtMost/)
  for (const is of ['burning','shelled','regrowing','silenced','slowed']) bad('root_band',e=>{e.while[0].is=is},/while must list/); bad('root_band',e=>{e.on='struck'},/while goes without/); bad('root_band',e=>{e.if={other:'hurt'}},/no other one/); bad('cinder_ring',e=>{delete e.cooldown},/cooldown/)
  // What comes later, what is on a weapon, and what goes to the user.
  for (const [id,change,why] of [['slow_dart',e=>{e.does[0].seconds=0.2},/after\.seconds/],['death_mark',e=>{e.does[0].seconds=90},/fell\.seconds/],['plague_dart',e=>{e.does[0].radius=9},/spread\.radius/],['hook_dart',e=>{e.does[0].n=1.5},/pull\.n/],['toss_dart',e=>{e.does[0].n=20},/lift\.n/],
    ['hand_spark',e=>{e.form.reach=9},/touch\.reach/],['hand_spark',e=>{e.form.who='all'},/a touch is for/],['flame_fan',e=>{e.form.arc=200},/a cone needs/],['flame_fan',e=>{delete e.form.reach},/a cone needs/],['tar_oil',e=>{e.form.hits=0},/a coat needs/],['tar_oil',e=>{e.form.who='friends'},/for friends|a coat needs/],
    ['leech_dart',e=>{e.does.push(e.does[1])},/the user once at most/],['healing_draught',e=>{e.does=[{do:'user',then:[{do:'mend',n:1}]}]},/other than the user/],['healing_draught',e=>{e.does=[{do:'steal'}]},/other than the user/],['spite_ring',e=>{e.does=[{do:'user',then:[{do:'mend',n:1}]}]},/not for one/],
    ['side_step',e=>{e.does[0].n=13},/blink\.n/],['side_step',e=>{e.does[0].n=1.5},/blink\.n/],['wild_goose',e=>{e.does[0].n=17},/scatter\.n/],['home_rum',e=>{e.does[0].seconds=31},/anchor\.seconds/],['dash_scroll',e=>{delete e.does[0].out},/go with leap/],['dash_scroll',e=>{e.does[0].up=13},/go with leap/],['side_step',e=>{e.does[0].out=3},/go with leap/],
    ['scatter_ring',e=>{e.does=[{do:'blink',n:3}]},/needs a way to go/],['scatter_ring',e=>{e.does=[{do:'leap',up:3,out:2}]},/needs a way to go/],['side_step',e=>{e.does=[{do:'swap'}]},/other than the user/],['side_step',e=>{e.does=[{do:'fetch'}]},/other than the user/],
    ['slow_dart',e=>{delete e.does[0].then},/does must list/],
    ['fork_spray',e=>{e.form.count=1},/a fan needs/],['fork_spray',e=>{e.form.arc=200},/a fan needs/],['fork_spray',e=>{e.form.who='friends'},/a fan needs/],['slow_dart',e=>{e.form.once=true},/once is for a fan/],...['sink_ring','chalk_line','cold_aura'].map(id=>[id,e=>{e.form.once=true},/once is for a fan/]),
    ...['after','fell'].flatMap(d=>[boom([harm]),{do:'spread',radius:2},{...low,then:[boom([harm])]}].map(p=>['fork_spray',e=>{e.does.push({do:d,seconds:2,then:[p]})},/reaches nobody twice/])),['fork_spray',e=>{e.does.push({do:'user',then:[{do:'mend',n:1}]})},/nothing to its user/],
    ['sink_ring',e=>{e.form.radius=9},/a spot needs/],['sink_ring',e=>{e.form.delay=0},/a spot needs/],['sink_ring',e=>{e.form.who='all'},/a spot needs/],['chalk_line',e=>{e.form.length=30},/a line needs/],['chalk_line',e=>{delete e.form.seconds},/a line needs/],['warm_aura',e=>{e.form.every=0.1},/an aura needs/],
    ...[e=>{e.form.reach=17},e=>{delete e.form.reach},e=>{e.form.seconds=.5},e=>{e.form.every=.1},e=>{e.form.who='all'},e=>{delete e.form.who}].map(f=>['tie_grip',f,/a tether needs/]),['tie_share',e=>{e.does.push(harm)},/not for friends/],['chain_balm',e=>{e.does=[gets('linked',2)]},/linked is for a tether/],['tie_grip',e=>{e.does.push({do:'hook'})},/hook/],
    ...['fork_spray','chalk_line','cold_aura','tie_grip'].map(id=>[id,e=>{e.does=[{do:'zone',radius:2,seconds:3,every:1,then:[harm]}]},/zone can't be inside/])]) bad(id,change,why)
  // Shots that turn.
  for (const [id,change,why] of [['salvo_three',e=>{e.form.count=1},/a volley needs/],['salvo_three',e=>{e.form.count=10},/a volley needs/],['salvo_three',e=>{e.does.push({do:'user',then:[{do:'mend',n:1}]})},/nothing to its user/],['salvo_three',e=>{e.does=[{do:'zone',radius:2,seconds:3,every:1,then:[harm]}]},/zone can't be inside/],
    ['chain_spark',e=>{delete e.form.jump},/a chain needs/],['chain_spark',e=>{e.form.count=9},/a chain needs/],['chain_spark',e=>{e.form.jump=13},/a chain needs/],['chain_spark',e=>{e.does=[blast]},/chain/],['chain_spark',e=>{e.form.through=1},/through/],['chain_spark',e=>{e.form.gravity=9},/gravity/],
    ['seek_dart',e=>{e.form.seeks=5},/seeks/],['seek_dart',e=>{e.form.through=1},/through/],['home_blade',e=>{e.form.seeks=90},/seeks/],['seek_star',e=>{e.form.jump=3},/jump/],['moon_blade',e=>{e.form.curve=91},/curve/],['seek_star',e=>{e.form.curve=30},/curve/],['home_blade',e=>{e.form.gravity=9},/gravity/],
    ['hop_twice',e=>{e.form.bounces=7},/bounces/],['hop_twice',e=>{e.form.bounces=1.5},/bounces/],['salvo_three',e=>{e.form.bounces=2},/bounces/],['cling_pot',e=>{e.form.sticks=9},/sticks/],['cling_pot',e=>{e.form.bounces=2},/sticks|bounces/],['seek_star',e=>{e.form.sticks=1},/sticks/],
    ['vine_dart',e=>{e.does.push({do:'hook'})},/hook/],['salvo_three',e=>{e.does=[{do:'hook'}]},/hook/],['vine_dart',e=>{e.does=[{do:'burst',radius:1,then:[{do:'hook'}]}]},/hook/],['hop_twice',e=>{e.does=[{do:'hook'}]},/hook/],['cling_pot',e=>{e.form.once=true},/once is for/],['hop_pot',e=>{e.does.push({do:'after',seconds:1,then:[blast]})},/reaches nobody twice/]]) bad(id,change,why)
  for (const e of flying) assert.deepEqual(missing(e),[],e.id)
  for (const is of ['linked','disarmed','unyielding','leeching','farsighted','arrowproof','mirrored','primed']) bad('root_band',e=>{e.while[0].is=is},/while must list/)
  for (const is of ['surefooted','clearheaded','piercing','sweeping','hasty','thorny']) { const e=one('root_band'); e.while[0].is=is; assert.equal(checkUsables([e],armour).size,1,is) }
  for (const p of [{do:'steal'},{do:'hand'},{do:'lift',n:4},{do:'spread',radius:3},{do:'pull',n:2},{do:'after',seconds:1,then:[harm]},{do:'fell',seconds:9,then:[harm]},...['slowed','bleeding','exposed','dulled','clumsy','dazed','cowed','charged'].map(is=>({do:'has',is,seconds:2}))]) bad('kind_dart',e=>{e.does.push(p)},/not for friends/)
  { const e=one('kind_dart'); e.does.push({do:'has',is:'hushed',seconds:2}); assert.equal(checkUsables([e],armour).size,1) }
  // What its wearer's own movement sets off, how they stand, and what goes with only one of these.
  for (const [id,change,why] of [['still_ring',e=>{delete e.seconds},/seconds, 1 to 60/],['still_ring',e=>{e.seconds=61},/seconds, 1 to 60/],['on_juked',e=>{e.seconds=3},/goes with on still/],['oath_ring',e=>{e.radius=17},/radius, 1 to 16/],['on_juked',e=>{e.radius=3},/goes with on friendFalling/],
    ['on_juked',e=>{e.does=[{do:'takeFor'}]},/takeFor goes with/],['oath_ring',e=>{e.does=glad},/needs one takeFor/],['oath_ring',e=>{e.does=[{do:'other',then:[{do:'takeFor'}]}]},/takeFor goes with/],['on_juked',e=>{e.does=[{do:'other',then:glad}]},/no other one on juked/],
    ['on_hit',e=>{e.if={other:'sprinted'}},/sprinted is what/],['on_hit',e=>{e.does=[{do:'when',if:'sprinted',then:glad}]},/sprinted is what/],['reach_ring',e=>{e.while[0].by=3},/while must list/],['reach_ring',e=>{e.while[0].is='swift'},/while must list|mustn't|not/],['on_hit',e=>{e.does=[{do:'reach',by:1}]},/reach goes in while|by/]]) bad(id,change,why)
  for (const e of worn) assert.deepEqual(missing(e),[],e.id)
  // What an artifact answers, and what only one does.
  for (const [id,change,why] of [['on_hit',e=>{e.on='sneezed'},/sneezed|on /],['on_low',e=>{e.does=[{do:'other',then:[harm]}]},/no other one on low/],['on_drank',e=>{e.if={other:'hurt'}},/no other one on drank/],['on_hit',e=>{e.cause='shot'},/cause is/],['edge_ring',e=>{e.cause='kick'},/cause is/],
    ['on_hit',e=>{e.does=[{do:'absorb'}]},/absorb goes with/],['glass_ring',e=>{e.does=[round({do:'absorb'},'foes')]},/absorb goes with/],['on_hit',e=>{e.does=[{do:'linger',seconds:3}]},/linger goes with/],['candle_ring',e=>{e.does[0].seconds=11},/linger goes with/],['candle_ring',e=>{e.does.push({do:'revive',n:2,down:1})},/one revive or one linger/],['candle_ring',e=>{e.does=glad},/one revive or one linger/],
    ['return_ring',e=>{e.on='hit'},/refund is for/],['return_ring',e=>{e.does[0].charges=1},/refund is for/],['wind_ring',e=>{e.does[0].charges=5},/refund is for/],['wind_ring',e=>{e.does=[round(e.does[0],'others')]},/refund is for|./],['healing_draught',e=>{e.does.push({do:'refund',what:'quick',charges:1})},/refund|artifact/],
    ['belt_ring',e=>{e.while[0].by=0.6},/while must list/],['belt_ring',e=>{e.while[0].what='sword'},/while must list/],['belt_ring',e=>{e.while[0].is='hasty'},/while must list/],['on_hit',e=>{e.does=[{do:'recharge',what:'potion',by:0.2}]},/recharge goes in while/],['belt_ring',e=>{e.while[1].is='lingering'},/while must list/],
    ['arc_ring',e=>{e.does[0].most=0},/most goes with/],['on_hit',e=>{e.does=[{...glad[0],most:1}]},/most goes with/],['cup_ring',e=>{e.does[0].then=[harm]},/not for friends/],['kind_dart',e=>{e.form.who='others'},/./],['on_hit',e=>{e.does=[{do:'has',is:'lingering',seconds:3}]},/engine's own/],['fork_blast',e=>{e.does[1].most=1},/without most/]]) bad(id,change,why)
  { const e=one('on_blocked'); e.cause='shot'; assert.deepEqual(missing(e),['shot'],'no shield takes a shot') }
  assert.equal(spent({max:4,every:10n},0n,5n,0.2),13n); assert.equal(spent({max:4,every:10n},13n,5n,0.5),18n); assert.equal(spent({max:4,every:1000n},0n,5n,0.5),505n)
  { let full=0n; for (let i=1; i<=4; i++) { full=spent({max:4,every:1000n},full,5n,0.5); assert.equal(chargesLeft({max:4,every:1000n},full,5n),4-i,'each one counts, however much sooner it is back') } }
  // What it costs in a shop is the item's own price (trade.ts), as with any other.
  { const id='healing_draught', made=price=>withUsables({[id]:{worth:2}},checkUsables([{...one(id),...price}],armour))[id]
    assert.deepEqual(made({price:36}),{worth:2,price:36,quick:true}); assert.deepEqual(made({}),{worth:2,quick:true}) }
  assert.equal(chargesLeft({max:4,every:10n},0n,5n),4); assert.equal(spent({max:4,every:10n},0n,5n),15n); assert.equal(chargesLeft({max:4,every:10n},15n,5n),3)
  notes.push('numbers and words a game may not have')
}
fs.rmSync(out,{recursive:true,force:true})
console.log('usables: '+notes.join('; '))
