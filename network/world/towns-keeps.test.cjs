// What people of a town have of their own and no use for they put away at home (townsfolk.ts keepAtHome; holdings.ts home:WHO; index.ts keep and fetch):
// the very same piece, theirs still, by their own bed. Beds are places in the rooms here, and gear has a price or none.
//   home     On every tick, everything a town has and everything anybody owns is accounted for. What nobody would ever buy goes home at once, once, and
//            no store, shop or fence has it. What they could sell stays with them up to half of their places, and with no fence only the rest goes home.
//            What came with them, what a custodian found, what they wear and their gold stay on them.
//   rule     Anybody's intent, a player's too: into a home only standing in it, only of theirs, and only one they may use (residence.ts). A home somebody
//            bought is only its owner's. Out of it only what is their own. No more in one than a backpack holds. A home with something in it isn't empty.
//   inside   Standing in there is on a floor one can walk to from its rooms: beside the bed and across the room, and not 50 blocks over it, in the air or
//            on its roof, to put something away as to get it back, for a player as for one of the town's. In ruins without floors, on what is left.
//   private  What goes from a backpack to a home, or back, has no name for anybody else in the room; what was in hand has, as ever.
//   moved    With a bed in another house they get what they left in the old one, and bring it to the new. With no bed at all it stays where it is.
//   fallen   What somebody had at home lies there when they fall, each piece once.
//   saved    A room saved half way there goes on: put away once. One saved before there was any of this has nothing new in it until somebody has something.
//   over     One town cleared: what its people had at home lies there, a stack as many as it was, and the other town's is as it was. A fresh room has
//            none, nor anything left of it: how many it was, what charges it had, that it was handed out.
//   plain    A game with no beds in its rooms goes on as it did: they keep it all on them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-keeps.test.cjs [home|rule|inside|private|moved|fallen|saved|over|plain]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', PRICE = 60, PLACES = 8, FINDS = 3, MOST = PLACES - FINDS >> 1
const quiet = pack => {
  const t = pack.towns
  t.raid = {size: 2, first: 36_000, for: 60}
  t.start = {...t.start, gold: 3000, wood: 2000, metal: 400, food: 2000, stone: 800, built: 7}
  Object.assign(t.folk, {start: 6, hands: 2, wanders: true})
  t.buildings.farm.homes = 0 // the same rooms as a house, and nobody lives there
  t.tilesets.town.tiles.find(o => o.room === 'stores').stations.push({kind: 'till', x: 3, z: 2})
  for (const town of t.towns) {
    const n = town.name
    town.units.push({creature: n + '-custodian', role: 'custodian', at: 'hall', cost: {gold: 20}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8, station: ['till']})
  }
}
/** Beds in the rooms of the hall and the houses, and nobody lives anywhere else. */
const bedded = pack => {
  quiet(pack); for (const b of Object.values(pack.towns.buildings)) if (b.structure === 'farm') b.homes ??= 0
  const cells = [[2, 4], [2, 3], [3, 2]], rooms = {council: ['desk', 'bed', 'bed'], granary: ['bed', 'bed', 'bed']}
  for (const o of pack.towns.tilesets.town.tiles) if (rooms[o.room]) o.stations = rooms[o.room].map((kind, i) => ({kind, x: cells[i][0], z: cells[i][1]}))
}
const ruled = s => [["impact?:number, block?:boolean", "impact?:number, price?:number, block?:boolean"], ["sword: {hand:'one',", `sword: {price:${PRICE}, hand:'one',`],
  ['twoHandedEquipment?:string,', '$& resource?:string, stack?:number,'], ["  bow: {hand:'two', equipment:'bow'},", "$&\n  gold: {resource:'gold', stack:50},"]]
  .reduce((s, [was, now]) => { assert.ok(s.includes(was), was); return s.replace(was, now) }, s)
const with_ = change => homes({coast: true, gather: true, metal: 400, stations: true, change, ruled})
const stage = with_(bedded), charged = with_(pack => { bedded(pack); pack.usables = require('./fixtures/usables.json').items.filter(e => e.id === 'healing_draught') })
// Whether a home is empty, as the engine itself asks (holdings.ts).
const {keptIn} = (exports => (new Function('require', 'exports', ts.transpileModule(fs.readFileSync(stage.out + '/src/holdings.ts', 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}}).outputText)(() => ({}), exports), exports))({})

const items = w => [...w.db.item.iter()], at = (w, id) => w.db.item.id.find(id), me = key => 'npc:' + key, jobOf = (w, key) => w.db.folk.key.find(key).job
const kind = (w, n, role) => w.people(n).filter(f => f.unit === n + '-' + role), homed = (w, f) => w.db.home.key.find(f.key)
const inPack = (w, key, def, place) => w.db.item.insert({id: 0n, roomId: ROOM, def, owner: me(key), slot: 'pack:' + place, scope: 'pack:npc:' + key, x: 0, z: 0}).id
const atHome = (w, key, id) => at(w, id).owner === 'home:npc:' + key && at(w, id).slot === w.db.home.key.find(key)?.work
const bedAt = (w, r) => JSON.parse(w.db.townPlan.key.find(r.work).spots).filter(s => s.name === 'station:bed')[r.n]
const now = w => ({...w.host, timestamp: {microsSinceUnixEpoch: w.clock}})
const put = (w, key, x, z, y = w.db.npcBody.key.find(key).y) => { const b = w.db.npcBody.key.find(key); w.db.npcBody.key.update({...b, x, z, y, vy: 0}) }
/** The host's player there, the land round them loaded as it is for whoever comes there. */
function walksTo(w, {x, z}, y, vy = 0) {
  const {db} = w, who = w.host.sender, cell = {x: Math.round(x), z: Math.round(z)}
  db.explorer.identity.update({...db.explorer.identity.find(who), ...cell})
  for (const c of w.survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: ROOM, payload: JSON.stringify(w.survey.materialize(ROOM, w.seed, c.cx, c.cz))})
  db.player.identity.update({...db.player.identity.find(who), ...cell}); db.motion.identity.update({...db.motion.identity.find(who), x, z, y, vy})
}
/** Everything there is of gear, each piece once and nobody's but whose it was, on every tick. */
function looks(w, ids) {
  const defs = new Map(ids.map(id => [id, at(w, id).def]))
  return () => {
    w.books()
    for (const [id, def] of defs) { const i = at(w, id); assert.equal(i?.def, def, 'there still'); assert.doesNotMatch(i.owner, /^(stock|fence|aside):/, 'no town has it') }
  }
}
function begun(s = stage, from) {
  const w = s.open(ROOM, {from}), ready = n => kind(w, n, 'militia').length >= 2 && kind(w, n, 'custodian').length && kind(w, n, 'worker').length &&
    (s !== stage && s !== charged || w.people(n).every(f => homed(w, f)))
  w.until('two towns with militia, a custodian and workers, each with a bed', 2400, () => w.sites.every(s => ready(s.name)))
  return {w, n: w.sites[0].name, far: w.sites[1].name}
}
let first; const town = () => first ??= begun()
const parts = {
  home() {
    const {w, n} = town(), [a, b] = kind(w, n, 'militia').map(f => f.key), c = kind(w, n, 'worker')[0].key, d = kind(w, n, 'custodian')[0].key
    const worn = key => items(w).filter(i => i.owner === me(key) && !i.slot.startsWith('pack:')).map(i => [i.id, i.slot]), gold = () => items(w).filter(i => i.def === 'gold').map(i => [i.id, i.owner])
    for (const i of items(w)) if ([a, b, c, d].some(key => i.owner === me(key)) && i.slot.startsWith('pack:')) { w.db.item.id.delete(i.id); w.db.stack.id.delete(i.id) }
    w.db.item.insert({id: 0n, roomId: ROOM, def: 'sword', owner: me(a), slot: 'kit0.mainHand', scope: 'hand:npc:' + a, x: 0, z: 0})
    const wear = [a, b, c, d].map(worn), purse = gold()
    const goes = [[a, inPack(w, a, 'mace', 5)], [a, inPack(w, a, 'mace', 6)], [b, inPack(w, b, 'mace', 7)], [c, inPack(w, c, 'mace', 4)]]
    const stays = [inPack(w, a, 'sword', 7), inPack(w, b, 'mace', 5), inPack(w, d, 'mace', 0)]; w.db.issued.insert({id: stays[1], roomId: ROOM})
    const sells = [3, 4, 5, 6].map(i => inPack(w, d, 'sword', i)), look = looks(w, [...goes.map(g => g[1]), ...sells, stays[0], stays[1]]), stored = new Set()
    const all = () => { look(); for (const [key, id] of goes) { if (at(w, id).owner !== me(key)) stored.add(id); assert.equal(at(w, id).owner, stored.has(id) ? 'home:npc:' + key : me(key), 'once, and theirs') } }
    w.until('all of it at home', 900, () => goes.every(([key, id]) => atHome(w, key, id)) && sells.filter(id => atHome(w, d, id)).length === sells.length - MOST, all)
    w.run(60, all)
    assert.equal(sells.filter(id => at(w, id).owner === me(d)).length, MOST); assert.equal(at(w, stays[0]).owner, me(a)); assert.equal(at(w, stays[1]).owner, me(b))
    assert.deepEqual([a, b, c, d].map(worn), wear); assert.deepEqual(gold(), purse); assert.ok([a, b, c, d].every(key => jobOf(w, key) !== 'keep'))
    for (const [key, id] of goes) { const i = at(w, id), bed = bedAt(w, w.db.home.key.find(key)); assert.ok(Math.hypot(i.x - bed.x, i.z - bed.z) < 1, 'by their bed'); assert.equal(i.scope, 'away:home:npc:' + key) }
    for (const i of items(w)) if ([a, b, c, d].some(key => [me(key), 'home:npc:' + key].includes(i.owner)) && i.slot !== 'kit0.mainHand') { w.db.item.id.delete(i.id); w.db.stack.id.delete(i.id); w.db.issued.id.delete(i.id) }
    return goes.length + ' pieces nobody would buy and ' + (sells.length - MOST) + ' of ' + sells.length + ' somebody would are by the beds of those who have them; ' + MOST + ' to sell, gold, what they wear, were handed and found stay on them'
  },
  rule() {
    const {w, n} = town(), {perform, characterOf, people} = w.api.inside, [a, b] = kind(w, n, 'militia').map(f => f.key), row = w.db.home.key.find(a), bed = bedAt(w, row)
    const act = (who, intent) => perform(now(w), characterOf(now(w), who), intent), was = w.db.npcBody.key.find(a), wasB = w.db.npcBody.key.find(b)
    const id = inPack(w, a, 'mace', 5), found = inPack(w, a, 'mace', 0), other = inPack(w, b, 'mace', 5), keep = (who, item, work = row.work) => act(who, {act: 'keep', item, work})
    const mine = i => at(w, i).owner, here = w.sites[0]
    // From outside, and a building nobody lives in.
    put(w, a, here.x - 6, here.z - 6); keep(me(a), id); assert.equal(mine(id), me(a), 'not from outside')
    put(w, a, bed.x, bed.z, bed.y); keep(me(a), id, w.works(n, 'farm')[0].key); keep(me(a), id, 'nowhere'); assert.equal(mine(id), me(a), 'not anywhere else')
    keep(me(a), found); keep(me(a), other); assert.equal(mine(found), me(a), 'a find is the town\'s'); assert.equal(mine(other), me(b), 'not somebody else\'s')
    assert.equal(keptIn(w.host, row.work).length, 0); keep(me(a), id); assert.equal(mine(id), 'home:npc:' + a); assert.deepEqual(keptIn(w.host, row.work).map(i => i.id), [id], 'it isn\'t empty')
    // Whoever has no bed there, though they stand in it.
    const [plan, bedB] = [w.db.home.key.find(b), {...w.db.home.key.find(b)}]; if (plan.work === row.work) w.db.home.key.delete(b)
    put(w, b, bed.x, bed.z, bed.y); keep(me(b), other); act(me(b), {act: 'fetch', item: id}); assert.equal(mine(other), me(b)); assert.equal(mine(id), 'home:npc:' + a, 'nobody else gets it')
    // A player, by the same rule: not in a home of the town's, and in one that is theirs nobody but them, whoever had a bed there.
    const player = characterOf(now(w), 'player:' + w.host.sender.toHexString()), hex = w.host.sender.toHexString(), p = w.db.player.identity.find(w.host.sender)
    const own = w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: hex, slot: 'pack:7', scope: 'pack:' + hex, x: 0, z: 0}).id
    const body = w.db.motion.identity.find(w.host.sender); walksTo(w, bed, bed.y)
    keep(player.key, own); assert.equal(mine(own), hex, 'nobody of this house')
    w.db.homeOwner.insert({key: row.work, roomId: ROOM, town: ROOM + '/' + n, owner: player.key})
    act(player.key, {act: 'fetch', item: id}); assert.equal(mine(id), 'home:npc:' + a, 'what was there is not the owner\'s')
    keep(player.key, own); assert.equal(mine(own), 'home:' + player.key); keep(me(a), found); act(me(a), {act: 'fetch', item: own}); assert.equal(mine(own), 'home:' + player.key)
    act(me(a), {act: 'fetch', item: id}); assert.equal(mine(id), me(a), 'their own they get back'); keep(me(a), id); assert.equal(mine(id), me(a), 'and can\'t leave it with an owner')
    act(player.key, {act: 'fetch', item: own}); assert.equal(mine(own), hex); assert.ok(at(w, own).slot.startsWith('pack:')); w.db.item.id.delete(own)
    w.db.homeOwner.key.delete(row.work); w.db.player.identity.update(p); w.db.motion.identity.update(body)
    // As much as a backpack holds.
    const full = Array.from({length: PLACES}, () => w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: 'home:npc:' + a, slot: row.work, scope: '', x: bed.x, z: bed.z}).id)
    keep(me(a), id); assert.equal(mine(id), me(a), 'no room at home'); w.db.item.id.delete(full[0]); keep(me(a), id); assert.equal(mine(id), 'home:npc:' + a)
    for (const i of [id, found, other, ...full]) w.db.item.id.delete(i)
    w.db.npcBody.key.update(was); w.db.npcBody.key.update(wasB); if (!w.db.home.key.find(b)) w.db.home.insert(bedB)
    return 'in there, theirs, and only for who may use it, a player as anybody'
  },
  inside() {
    const {w, n} = town(), {perform, characterOf} = w.api.inside, a = kind(w, n, 'militia')[0].key, row = w.db.home.key.find(a), bed = bedAt(w, row), was = w.db.npcBody.key.find(a), walk = stage.load('walk')
    const spots = JSON.parse(w.db.townPlan.key.find(row.work).spots).filter(s => !s.name.startsWith('fitted:')), hex = w.host.sender.toHexString(), who = 'player:' + hex
    const p = w.db.player.identity.find(w.host.sender), body = w.db.motion.identity.find(w.host.sender), id = inPack(w, a, 'mace', 5)
    const own = w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: hex, slot: 'pack:7', scope: 'pack:' + hex, x: 0, z: 0}).id
    const stand = {[a]: (x, z, y, vy = 0) => w.db.npcBody.key.update({...was, x, z, y, vy}),
      [who]: (x, z, y, vy) => walksTo(w, {x, z}, y, vy)}
    const act = (key, intent) => perform(now(w), characterOf(now(w), key === a ? me(a) : key), intent), home = key => key === a ? 'home:npc:' + a : 'home:' + who, pack = key => key === a ? me(a) : hex
    /** Both ways from there: in when it is on them, out when it is at home. */
    const tries = (key, item, yes, what, ...at_) => {
      for (const [act_, from, to] of [[{act: 'keep', item, work: row.work}, pack(key), home(key)], [{act: 'fetch', item}, home(key), pack(key)]]) {
        if (at(w, item).owner !== from) { stand[key](bed.x, bed.z, bed.y); act(key, act_.act === 'keep' ? {act: 'fetch', item} : {act: 'keep', item, work: row.work}) }
        assert.equal(at(w, item).owner, from); stand[key](...at_); act(key, act_); assert.equal(at(w, item).owner, yes ? to : from, act_.act + ' ' + what)
      }
    }
    const col = w.api.inside.sceneOf(now(w), ROOM, true).columns(bed.x, bed.z), tops = [...col.spans.map(s => s.hi), col.base].filter(y => walk.footing(col, y, bed.x, bed.z).at !== -2).sort((p, q) => q - p)
    const room = spots.filter(s => s.y === bed.y && Math.hypot(s.x - bed.x, s.z - bed.z) > 1).sort((p, q) => Math.hypot(q.x - bed.x, q.z - bed.z) - Math.hypot(p.x - bed.x, p.z - bed.z))[0]
    const each = (key, item) => {
      tries(key, item, true, 'beside the bed', bed.x, bed.z, bed.y); if (room) tries(key, item, true, 'across the house', room.x, room.z, room.y)
      tries(key, item, false, 'from 50 blocks over the bed', bed.x, bed.z, bed.y + 50); tries(key, item, false, 'in the air', bed.x, bed.z, bed.y + 1.5)
      tries(key, item, false, 'on the way down', bed.x, bed.z, bed.y, -0.1); tries(key, item, false, 'under it', bed.x, bed.z, bed.y - 2)
    }
    each(a, id); const lived = w.db.home.key.find(a)
    w.db.homeOwner.insert({key: row.work, roomId: ROOM, town: ROOM + '/' + n, owner: who}); each(who, own); w.db.homeOwner.key.delete(row.work); assert.deepEqual(w.db.home.key.find(a), lived)
    // Up on a floor over it with no way there: a deck laid over the bed, as a roof is.
    const scene = w.api.inside.sceneOf(now(w), ROOM, true), roof = bed.y + 6, decked = Object.assign((x, z) => { const c = scene.columns(x, z); return c && Math.abs(x - bed.x) <= 1 && Math.abs(z - bed.z) <= 1 ? {...c, spans: [...c.spans, {lo: roof - 1, hi: roof}]} : c }, {ground: scene.columns.ground})
    stand[a](bed.x, bed.z, bed.y); if (at(w, id).owner !== me(a)) act(a, {act: 'fetch', item: id})
    const over = (y, yes) => { stand[a](bed.x, bed.z, y); perform(now(w), characterOf(now(w), me(a)), {act: 'keep', item: id, work: row.work}, {...scene, columns: decked}); assert.equal(at(w, id).owner, yes ? home(a) : me(a), yes ? 'under a roof' : 'not on it') }
    assert.notEqual(walk.footing(decked(bed.x, bed.z), roof, bed.x, bed.z).at, -2); over(roof, false); over(bed.y, true)
    // A house in ruins, with no floor and no roof: out of what is left of it, and still not from over it.
    const work = w.works(n, 'house')[0], there = JSON.parse(w.db.townPlan.key.find(work.key).spots).find(s => s.name === 'station:bed'), low = scene.columns(there.x, there.z).base
    const bare = Object.assign((x, z) => { const c = scene.columns(x, z); return c && {...c, spans: []} }, {ground: scene.columns.ground}), left = w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: home(a), slot: work.key, scope: 'away:' + home(a), x: there.x, z: there.z}).id
    w.db.townWork.key.update({...work, missing: work.total})
    const gets = (y, yes) => { stand[a](there.x, there.z, y); perform(now(w), characterOf(now(w), me(a)), {act: 'fetch', item: left}, {...scene, columns: bare}); assert.equal(at(w, left).owner, yes ? me(a) : home(a), 'out of ruins from ' + (y - low)) }
    gets(low + 50, false); gets(low + 3, false); gets(low, true); w.db.townWork.key.update(work); w.db.item.id.delete(left)
    w.db.item.id.delete(id); w.db.item.id.delete(own); w.db.npcBody.key.update(was); w.db.player.identity.update(p); w.db.motion.identity.update(body)
    return 'on its floors and nowhere else, a player as one of the town\'s; ' + tops.length + ' places to stand over that bed'
  },
  private() {
    const {w, n} = begun(charged), {perform, characterOf} = w.api.inside, a = kind(w, n, 'militia')[0].key, row = w.db.home.key.find(a), bed = bedAt(w, row), was = w.db.npcBody.key.find(a), hex = w.host.sender.toHexString(), who = 'player:' + hex
    const c = w.client({name: 'B', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeB' }}); c.timestamp.microsSinceUnixEpoch = w.clock; w.api.joinRoom(c, {roomId: ROOM, intent: 'join'})
    const p = w.db.player.identity.find(w.host.sender), body = w.db.motion.identity.find(w.host.sender), sees = (ctx, key) => { const {item, other, kind} = w.api.gearInMyRoom(ctx).find(g => g.key === key); return {item, other, kind} }
    const act = (key, intent) => perform(now(w), characterOf(now(w), key), intent), hidden = key => w.db.gear.key.find(key).hidden
    // One of the town's.
    const id = inPack(w, a, 'mace', 5); put(w, a, bed.x, bed.z, bed.y)
    for (const [intent, owner] of [[{act: 'keep', item: id, work: row.work}, 'home:npc:' + a], [{act: 'fetch', item: id}, me(a)]]) {
      const seq = w.db.gear.key.find(me(a))?.seq ?? 0; act(me(a), intent); assert.equal(at(w, id).owner, owner); assert.equal(w.db.gear.key.find(me(a)).seq, seq + 1)
      assert.equal(hidden(me(a)), true, intent.act); assert.deepEqual([sees(w.host, me(a)), sees(c, me(a))].map(s => [s.item, s.other]), [['', ''], ['', '']], intent.act + ' tells nobody what')
    }
    // A player: they see what it is, and nobody else does. From their hand it was in sight before.
    w.db.homeOwner.insert({key: row.work, roomId: ROOM, town: ROOM + '/' + n, owner: who}); walksTo(w, bed, bed.y)
    const own = w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: hex, slot: 'pack:7', scope: 'pack:' + hex, x: 0, z: 0}).id
    for (const intent of [{act: 'keep', item: own, work: row.work}, {act: 'fetch', item: own}]) {
      act(who, intent); assert.equal(at(w, own).owner, intent.act === 'keep' ? 'home:' + who : hex); assert.equal(sees(w.host, who).item, 'mace'); assert.deepEqual([sees(c, who).item, sees(c, who).other, hidden(who)], ['', '', true], intent.act)
    }
    // Something with charges out of a quick slot, which only they see into: put away and got back, the same one with what is left of it.
    const quick = w.db.item.insert({id: 0n, roomId: ROOM, def: 'healing_draught', owner: hex, slot: 'quick:0', scope: 'pack:' + hex, x: 0, z: 0}).id, charge = () => w.db.usableCharge.id.find('item:' + quick)
    w.db.usableCharge.insert({id: 'item:' + quick, full: w.clock + 60_000_000n, owner: ''}); const left = {...charge()}
    for (const intent of [{act: 'keep', item: quick, work: row.work}, {act: 'fetch', item: quick}]) {
      act(who, intent); const i = at(w, quick); assert.deepEqual([i.def, i.owner, i.slot.split(':')[0]], ['healing_draught', ...intent.act === 'keep' ? ['home:' + who, row.work.split(':')[0]] : [hex, 'pack']])
      assert.equal(sees(w.host, who).item, 'healing_draught'); assert.deepEqual([sees(c, who).item, sees(c, who).other, hidden(who)], ['', '', true], intent.act + ', a quick slot'); assert.deepEqual(charge(), left)
    }
    w.db.item.id.delete(quick); w.db.usableCharge.id.delete('item:' + quick)
    const held = items(w).find(i => i.owner === hex && i.slot.endsWith('mainHand')); if (held) w.db.item.id.delete(held.id)
    w.db.item.id.update({...at(w, own), slot: 'kit0.mainHand', scope: 'hand:' + hex}); act(who, {act: 'keep', item: own, work: row.work}); assert.equal(at(w, own).owner, 'home:' + who); assert.equal(sees(c, who).item, 'mace', 'out of their hand')
    w.db.item.id.delete(own); if (held) w.db.item.insert(held); w.db.item.id.delete(id); w.db.homeOwner.key.delete(row.work); w.db.player.identity.update(p); w.db.motion.identity.update(body); w.db.npcBody.key.update(was)
    w.api.leaveRoom?.(c, {})
    return 'nobody else is told what goes there from a backpack or a quick slot, nor what comes back'
  },
  moved() {
    const {w, n} = town(), rows = w.people(n).map(f => homed(w, f)).filter(Boolean), a = kind(w, n, 'militia')[0].key, row = w.db.home.key.find(a), old = row.work
    const ids = [inPack(w, a, 'mace', 5), inPack(w, a, 'mace', 6), inPack(w, a, 'mace', 7)], look = looks(w, ids)
    w.until('at home', 600, () => ids.every(id => atHome(w, a, id)), look)
    // They change beds with somebody in another house.
    const with_ = rows.find(r => r.work !== old); assert.ok(with_, 'somebody lives elsewhere')
    w.db.home.key.update({...row, work: with_.work, n: with_.n}); w.db.home.key.update({...w.db.home.key.find(with_.key), work: old, n: row.n})
    w.until('all of it in the new one', 1200, () => ids.every(id => at(w, id).slot === with_.work), look); w.run(30, look)
    assert.ok(ids.every(id => atHome(w, a, id))); assert.equal(keptIn(w.host, old).length, 0, 'the old one is empty')
    // With none it stays.
    const bed = w.db.home.key.find(a); w.db.homeOwner.insert({key: bed.work, roomId: ROOM, town: ROOM + '/' + n, owner: 'player:somebody'})
    w.run(40, look); assert.ok(ids.every(id => at(w, id).owner === 'home:npc:' + a || at(w, id).owner === me(a)), 'theirs whoever has the house'); w.db.homeOwner.key.delete(bed.work)
    w.until('and at home again', 1200, () => ids.every(id => atHome(w, a, id)), look)
    for (const id of ids) w.db.item.id.delete(id)
    return ids.length + ' pieces fetched from the old house and put away in the new one'
  },
  fallen() {
    const {w, n} = town(), {hitCharacter, characterOf} = w.api.inside, a = kind(w, n, 'militia')[0].key, ids = [inPack(w, a, 'mace', 5), inPack(w, a, 'mace', 6)], look = looks(w, ids)
    w.until('at home', 600, () => ids.every(id => atHome(w, a, id)), look); const where = ids.map(id => at(w, id)), body = w.db.npcBody.key.find(a), count = items(w).filter(i => i.def === 'mace').length
    w.lose(() => assert.equal(hitCharacter(now(w), characterOf(now(w), me(a)), 50, {walkable: () => true}, {who: '', impact: 0, cause: 'swing', weapon: 'sword', from: body}), 'kill'))
    w.until('gone from the room', 5, () => !w.db.npc.key.find(a))
    for (const was of where) assert.deepEqual(at(w, was.id), {...was, owner: '', slot: '', scope: ROOM}, 'on the floor where it was put')
    assert.equal(items(w).filter(i => i.def === 'mace').length, count); w.run(20, () => w.books())
    for (const id of ids) if (at(w, id)) w.db.item.id.delete(id)
    first = undefined
    return ids.length + ' pieces lie where they were kept'
  },
  saved() {
    const {w, n} = town(), a = kind(w, n, 'militia')[1].key
    // Before there was any of this: nothing changes by itself.
    const kept = items(w).map(i => ({...i})), calm = stage.open(ROOM, {from: w}); calm.run(30, () => calm.books()); assert.ok(!items(calm).some(i => i.owner.startsWith('home:'))); assert.deepEqual(kept.map(i => at(calm, i.id)?.owner), kept.map(i => i.owner))
    const id = inPack(w, a, 'mace', 5), look = looks(w, [id]); w.until('on the way home', 300, () => jobOf(w, a) === 'keep', look); assert.equal(at(w, id).owner, me(a))
    const people = [...w.db.folk.iter()].map(f => [f.key, f.unit]), gear = items(w).map(i => ({...i})), next = stage.open(ROOM, {from: w})
    assert.deepEqual([...next.db.folk.iter()].map(f => [f.key, f.unit]), people); assert.deepEqual(items(next), gear)
    const after = looks(next, [id]); next.until('home after it', 300, () => atHome(next, a, id), after)
    const again = stage.open(ROOM, {from: next}), last = looks(again, [id]); again.run(60, last); assert.deepEqual(at(again, id), at(next, id), 'and there after one more')
    first = {w: again, n, far: w.sites[1].name}; again.db.item.id.delete(id)
    return 'put away after it, once, with everybody and everything else as it was'
  },
  over() {
    const {w, n, far} = begun(charged), [a, b] = [n, far].map(t => kind(w, t, 'militia')[0].key), [x, y] = [inPack(w, a, 'mace', 5), inPack(w, b, 'mace', 5)], look = looks(w, [x, y])
    w.until('both at home', 600, () => atHome(w, a, x) && atHome(w, b, y), look); const [was, other] = [at(w, x), at(w, y)], house = w.db.home.key.find(b).work
    const theirs = w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: 'home:player:somebody', slot: w.db.home.key.find(a).work, scope: '', x: was.x, z: was.z}).id
    // A stack of 27, something handed out and something with charges, at home in both towns.
    const things = [[a, was], [b, other]].map(([key, near]) => ['gold', 'mace', 'healing_draught'].map((def, i) => {
      const {id} = w.db.item.insert({id: 0n, roomId: ROOM, def, owner: 'home:npc:' + key, slot: near.slot, scope: near.scope, x: near.x, z: near.z})
      if (!i) w.db.stack.insert({id, roomId: ROOM, amount: 27}); else if (i === 1) w.db.issued.insert({id, roomId: ROOM, at: 0n}); else w.db.usableCharge.insert({id: 'item:' + id, full: w.clock + 60_000_000n, owner: ''})
      return id
    })), told = ([s, i, u]) => [w.db.stack.id.find(s)?.amount, !!w.db.issued.id.find(i), !!w.db.usableCharge.id.find('item:' + u)]
    w.api.inside.people.clear(now(w), ROOM, ROOM + '/' + n)
    assert.deepEqual(at(w, x), {...was, owner: '', slot: '', scope: ROOM}); assert.equal(at(w, theirs).owner, '', 'a player\'s as well'); assert.deepEqual(at(w, y), other); assert.equal(keptIn(w.host, house).length, 4)
    assert.equal(at(w, things[0][0]).owner, ''); assert.deepEqual(things.map(told), [[27, true, true], [27, true, true]], 'as many, and all that is known of them')
    // And what the other town has of its own: a stack in its store and at its fence.
    const towns_ = ['stock:', 'fence:'].map(of => { const {id} = w.db.item.insert({id: 0n, roomId: ROOM, def: 'gold', owner: of + ROOM + '/' + far, slot: '', scope: of + ROOM + '/' + far, x: 0, z: 0}); w.db.stack.insert({id, roomId: ROOM, amount: 27}); return id })
    const lying = things[0].map(id => at(w, id))
    w.api.inside.people.clear(now(w), ROOM); assert.equal(at(w, y), undefined); assert.ok(!items(w).some(i => i.owner.startsWith('home:')))
    assert.deepEqual(told(things[1]), [undefined, false, false], 'nothing is left of what is gone'); assert.ok(towns_.every(id => !at(w, id) && !w.db.stack.id.find(id)), 'nor of what was the town\'s'); assert.deepEqual(things[0].map(id => at(w, id)), lying, 'what lies about is for the room to clear')
    for (const row of w.db.stack.iter()) assert.ok(at(w, row.id), 'a stack of nothing: ' + row.amount)
    first = undefined
    return 'what one town\'s people had lies there, the other town\'s is untouched, and a fresh room has none'
  },
  plain() {
    const {w, n} = begun(with_(quiet)), a = kind(w, n, 'militia')[0].key, ids = [inPack(w, a, 'mace', 5), inPack(w, a, 'mace', 6)], look = looks(w, ids)
    w.run(120, () => { look(); assert.notEqual(jobOf(w, a), 'keep') }); assert.ok(ids.every(id => at(w, id).owner === me(a)))
    return 'with no beds in its rooms nobody puts anything away'
  }
}
for (const part of process.argv[2] ? [process.argv[2]] : Object.keys(parts)) console.log('PASS ' + part + ': ' + parts[part]())
