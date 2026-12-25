// Buying a home a town has no need of (townsfolk.ts onSale, homeOffer and sellHome; index.ts buyHome; towns.ts sales), as anybody's intent, a player's
// or somebody's of a town, by one and the same rule. Beds are places in the rooms here, and three houses are more than either town needs.
//   price    What its ground came to when it was paid and what its blocks cost, in gold: the game's percentage of that. The ground of one that was
//            there on the first day goes by what it costs now, and what was paid stays what it was when a new build asks more.
//   spare    Only while a bed is left for everybody who lives there or is on the way, and for each place at a job that nobody has or without a job can take. None
//            that somebody has a bed in, bought, grows up in or keeps something in, with a block gone or cracked, or with goods of the town's in it.
//   hired    A town whose houses had jobs, saved with somebody on the way to one and their sword put by, goes on where a house is a home and nothing else.
//            It isn't sold before they have both, or before they are dead: what the job took is used up with them. One bought first gives nobody a job or a bed, whatever a later build makes of it.
//   turned   A home somebody has bought stays theirs in a later build where such a house is something else: takes loads, grows, makes, keeps a shop, has jobs.
//            Nobody of the town puts anything down there, takes anything up, picks, works, learns or sleeps there, and its owner goes on keeping their
//            things in it, there and back in the build it was bought in. The other houses are what the new build says.
//   paid     A house that was a workshop isn't sold while anything there is paid for and not done. In a build where it is only a home the town has what
//            went into that back, once and in the purse it came out of, and then it is for sale. The same for one somebody has already, and nothing
//            is put down in it. It is as much as was paid then, whatever the game asks now. The same at a building the town no longer has. Where nobody
//            wrote down what it came to nothing is made up: it stays, unsold, until a build where it can be done. Done before, what was made is there.
//   rule     Only standing in it, up, no foe of the town's, for no more than was said, and with all of the gold. Then it is theirs, the town has
//            exactly that gold and they have exactly that much less. Whoever else comes is too late.
//   use      A player's own calls: what is for sale in their room and what is theirs, buy it, put something in, leave, come back and take it out.
//   saved    A room from before any of this sells what is spare, and one with a home sold goes on with that. A town cleared takes only its own.
//   nobody   Rich as they are, nobody of a town buys one by themselves, and a game that says nothing about sales sells none.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-buys.test.cjs [price|spare|hired|turned|paid|rule|use|saved|nobody]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const ROOM = 'alpha', PART = 150, WORTH = {gold: 100, wood: 30, stone: 20}
const pack = (sales, plot = 2, endless = false, job = '', house = '') => p => {
  const t = p.towns
  t.raid = {size: 2, first: 36_000, for: 60}
  t.order = ['hall', 'farm', 'house', 'smelter', 'barracks', 'house', 'house', 'house', 'farm', 'ring']
  t.start = {...t.start, gold: 3000, wood: 3000, metal: 400, food: 2000, stone: 2000, built: 14}
  t.workers = 2; Object.assign(t.folk, {start: 3, hands: 2})
  t.land.plot = {gold: plot, wood: 1}
  if (sales && job !== 'house') t.sales = {homes: PART}
  t.tilesets.town.tiles.find(o => o.room === 'stores').stations.push({kind: 'till', x: 3, z: 2})
  for (const town of t.towns) for (const u of town.units) if (['militia', 'guard', 'soldier'].includes(u.role)) { if (endless && u.role === 'soldier') delete u.places; else u.places = 1 }
  for (const b of Object.values(t.buildings)) if (b.structure === 'farm') b.homes ??= 0
  const cells = [[2, 4], [2, 3], [3, 2]], rooms = {council: ['desk', 'bed', 'bed'], granary: ['bed', 'bed', job ? 'drill' : 'bed']}
  // One more job, for one with a sword out of the town's own stores, at each house or only at the barracks: a house is a home and nothing else then.
  if (job) {
    t.buildings.hall.recipes = [{name: 'sword', from: {metal: 10}, items: {sword: 1}, seconds: 10, station: ['desk']}]
    for (const town of t.towns) town.units.push({creature: town.name + '-watch', role: 'soldier', at: job, cost: {gold: 30, wood: 6}, seconds: 20, equipment: 'sword', health: 3, places: 1, rest: 1, station: ['drill'], kit: [{'kit0.mainHand': 'sword'}]})
  }
  if (house === 'store') t.buildings.house.takes = ['ore']
  if (house === 'all') Object.assign(t.buildings.house, {takes: ['ore', 'gold', 'wood', 'food', 'stone', 'metal'], grows: {each: 40, again: 90}, makes: {from: {stone: 5}, to: {metal: 5}, seconds: 15},
    recipes: [{name: 'house-sword', from: {metal: 10}, items: {sword: 1}, seconds: 10, station: ['drill']}]})
  if (house) delete t.sales
  for (const o of t.tilesets.town.tiles) if (rooms[o.room]) o.stations = rooms[o.room].map((kind, i) => ({kind, x: cells[i][0], z: cells[i][1]}))
}
const ruled = s => [['twoHandedEquipment?:string,', '$& resource?:string, stack?:number, hundred?:number,'],
  ["  bow: {hand:'two', equipment:'bow'},", `$&\n  gold: {resource:'gold', stack:500}, wood: {resource:'wood', stack:50, hundred:${WORTH.wood}}, stone: {resource:'stone', stack:50, hundred:${WORTH.stone}},`]]
  .reduce((s, [was, now]) => { assert.ok(s.includes(was), was); return s.replace(was, now) }, s)
const stages = new Map(), stage = (...args) => {
  const key = args.join('/')
  if (!stages.has(key)) stages.set(key, homes({coast: true, gather: true, metal: 400, stations: true, ruled, change: pack(...args)}))
  return stages.get(key)
}
const {blockOf, landOf} = require(stage(true).out + '/check/towns.js'), {unpackBlocks} = require(stage(true).out + '/check/masonry.js')

const now = w => ({...w.host, timestamp: {microsSinceUnixEpoch: w.clock}}), hex = w => w.host.sender.toHexString(), me = w => 'player:' + hex(w)
const sellers = w => w.api.inside.people.homesFor(now(w), ROOM, me(w)), sale = (w, n) => sellers(w).filter(r => !r.mine && r.town === ROOM + '/' + n)
const plain = t => JSON.stringify([...t.iter()], (_, v) => typeof v === 'bigint' ? String(v) : v)
const bedIn = (w, work) => JSON.parse(w.db.townPlan.key.find(work).spots).find(s => s.name === 'station:bed')
const goldOf = (w, owner) => [...w.db.item.iter()].filter(i => i.owner === owner && i.def === 'gold').reduce((n, i) => n + w.db.stack.id.find(i.id).amount, 0)
const treasury = (w, n) => { const t = w.town(n); return t.gold + t.warGold }
const act = (w, who, intent) => w.api.inside.perform(now(w), w.api.inside.characterOf(now(w), who), intent)
const buy = (w, who, home, gold) => { act(w, who, {act: 'buyHome', home, gold}); return w.db.homeOwner.key.find(home)?.owner }
/** So much gold for somebody and nothing else in their own places. */
function rich(w, who, gold) {
  const npc = who.startsWith('npc:'), owner = npc ? who : hex(w), at = npc ? 'pack:4' : 'pack:0'
  for (const i of [...w.db.item.iter()]) if (i.owner === owner && i.def === 'gold') { w.db.item.id.delete(i.id); w.db.stack.id.delete(i.id) }
  if (gold) w.db.stack.insert({id: w.db.item.insert({id: 0n, roomId: ROOM, def: 'gold', owner, slot: at, scope: 'pack:' + owner, x: 0, z: 0}).id, roomId: ROOM, amount: gold})
}
/** Whoever that is there, the land round a player loaded as it is for whoever comes there. */
function goes(w, who, {x, z, y}) {
  const {db} = w
  if (who.startsWith('npc:')) { db.npcBody.key.update({...db.npcBody.key.find(who.slice(4)), x, z, y, vy: 0}); return }
  const id = w.host.sender, cell = {x: Math.round(x), z: Math.round(z)}
  db.explorer.identity.update({...db.explorer.identity.find(id), ...cell})
  for (const c of w.survey.windowFor(db.explorer.identity.find(id))) if (!db.chunk.key.find(c.key)) db.chunk.insert({key: c.key, roomId: ROOM, payload: JSON.stringify(w.survey.materialize(ROOM, w.seed, c.cx, c.cz))})
  db.player.identity.update({...db.player.identity.find(id), ...cell}); db.motion.identity.update({...db.motion.identity.find(id), x, z, y, vy: 0})
}
/** What it costs, worked out here from the blueprint and that ground. */
function costs(w, n, work, ground) {
  const blocks = unpackBlocks(w.db.townPlan.key.find(work).blocks).map(c => blockOf(stage(true).towns, w.town(n).index, c.id))
  const all = Object.entries(WORTH).reduce((sum, [what, each]) => sum + each * blocks.reduce((k, b) => k + b[what], 0), ground)
  assert.ok(all > ground); return Math.ceil(all * PART / 10000)
}
const area = (w, plot = 2) => { const {width, depth} = stage(true).towns.structures.farm; return width * depth * (plot * 100 + WORTH.wood) }
function begun(sales = true, from) {
  const w = stage(sales).open(ROOM, {from})
  w.until('two whole towns, everybody at work and four houses', 1500, () => w.sites.every(s => w.works(s.name, 'house').filter(k => k.finished && !k.missing).length === 4
    && w.people(s.name).length >= 6 && w.people(s.name).every(f => w.db.home.key.find(f.key))), w.books)
  return w
}
let first; const town = () => first ??= begun(), n = () => town().sites[0].name, far = () => town().sites[1].name
/** Tries it, and puts everything back as it was. */
function trying(w, what) {
  const tables = ['folk', 'homeOwner', 'item', 'stack', 'town', 'townStock', 'workStock', 'home', 'training', 'hiring', 'townWork', 'npcBody', 'player', 'motion', 'explorer', 'npc'], was = tables.map(t => [...w.db[t].iter()])
  what()
  tables.forEach((t, i) => { const key = {item: 'id', stack: 'id', player: 'identity', motion: 'identity', explorer: 'identity'}[t] ?? 'key'
    for (const r of [...w.db[t].iter()]) w.db[t][key].delete(r[key]); for (const r of was[i]) w.db[t].insert(r) })
}
const parts = {
  price() {
    const w = town(), paid = [...w.db.homeGround.iter()], built = new Set(paid.map(r => r.key))
    assert.deepEqual(paid.map(r => [r.town, r.worth]).sort(), w.sites.map(s => [ROOM + '/' + s.name, area(w)]).sort(), 'one house in each town had its ground paid')
    assert.ok(landOf(stage(true).towns, {kind: 'plot', structure: 'farm'}).gold * 100 < area(w), 'and wood counts too')
    for (const s of w.sites) { const all = sale(w, s.name); assert.ok(all.length); for (const r of all) assert.equal(r.gold, costs(w, s.name, r.key, area(w))) }
    // A new build that asks more for ground: what was paid is what it was, and only one that has no record goes by that.
    const dear = stage(true, 9).open(ROOM, {from: w}), seen = new Set()
    for (const s of w.sites) for (const k of dear.works(s.name, 'house')) trying(dear, () => {
      for (const r of [...dear.db.home.iter()]) if (r.work === k.key) dear.db.home.key.delete(r.key)
      const r = sale(dear, s.name).find(o => o.key === k.key); assert.ok(r, 'empty, it is one of those')
      assert.equal(r.gold, costs(w, s.name, k.key, area(w, built.has(k.key) ? 2 : 9))); seen.add(built.has(k.key))
    })
    assert.equal(seen.size, 2)
    return 'a home costs ' + PART + '% of ' + costs(w, n(), sale(w, n())[0].key, area(w)) / PART * 100 + ' gold, its ground as it was paid'
  },
  spare() {
    const w = town(), {db} = w, homes = w.works(n(), 'house'), key = sale(w, n())[0].key, k = db.townWork.key.find(key), who = w.people(n())[0], person = {...db.folk.key.find(who.key)}
    const gone = (what, why) => trying(w, () => { what(); assert.ok(!sale(w, n()).some(r => r.key === key), why); rich(w, me(w), 9999); goes(w, me(w), bedIn(w, key)); assert.notEqual(buy(w, me(w), key, 9999), me(w), why); assert.equal(goldOf(w, hex(w)), 9999) })
    gone(() => db.home.key.update({...db.home.key.find(who.key), work: key, n: 0}), 'somebody has a bed there')
    gone(() => db.homeOwner.insert({key, roomId: ROOM, town: k.town, owner: 'player:cc'}), 'somebody bought it')
    gone(() => db.training.insert({key, roomId: ROOM, town: k.town, unit: n() + '-folk', until: w.clock + 1_000_000_000n}), 'somebody grows up there')
    gone(() => db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: 'home:npc:' + who.key, slot: key, scope: 'away:home:npc:' + who.key, x: 0, z: 0}), 'somebody\'s things are there')
    gone(() => db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: 'stock:' + k.town, slot: key, scope: 'away:stock:' + k.town, x: 0, z: 0}), 'gear of the town\'s is there')
    gone(() => db.workStock.insert({key: key + '/stock/ore', roomId: ROOM, town: k.town, work: key, resource: 'ore', amount: 3, war: 0}), 'goods of the town\'s are there')
    for (const o of [{missing: 1}, {hurt: 1}, {finished: false}]) gone(() => db.townWork.key.update({...k, ...o}), 'it isn\'t whole')
    // Beds: four in the hall and three in each house. Jobs: two workers, a militia, a guard and a fighter at the barracks, two militia and a guard at the
    // hall. So with nobody there the town needs those eight, and with people who have none of them yet the same, or a bed for each if there are more. But
    // whoever has a job with no number of places, or one too many for its places, takes none of those eight: a bed for them, and one for each place left.
    const alone = w => { for (const t of ['home', 'folk', 'training']) for (const r of [...w.db[t].iter()]) if (r.town === k.town) w.db[t].key.delete(r.key) }
    const live = (w, ...has) => { const f = {...w.db.folk.key.find(who.key) ?? person}; alone(w); for (const [unit, many] of has) for (let i = 0; i < many; i++) w.db.folk.insert({...f, key: unit + i, unit: n() + '-' + unit}) }
    const spare = (w, need, most) => {
      for (let sold = 0; ; sold++) {
        const [next] = sale(w, n()); if (!next) { assert.equal(sold, most, need + ' needed'); return }
        w.db.homeOwner.insert({key: next.key, roomId: ROOM, town: k.town, owner: 'player:cc'})
      }
    }
    trying(w, () => { alone(w); assert.equal(sale(w, n()).length, 4, 'any of them'); spare(w, 8, 2) })
    for (const [there, most] of [[7, 2], [10, 2], [11, 1], [13, 1], [14, 0]]) {
      trying(w, () => { alone(w); for (let i = 0; i < there; i++) db.training.insert({key: k.town + '/9' + i, roomId: ROOM, town: k.town, unit: n() + '-folk', until: w.clock}); spare(w, there, most) })
      trying(w, () => { live(w, ['folk', there]); spare(w, there, most) })
    }
    for (const [has, need, most] of [[[['worker', 2]], 8, 2], [[['worker', 7]], 13, 1], [[['worker', 7], ['folk', 6]], 13, 1], [[['worker', 7], ['folk', 7]], 14, 0], [[['militia', 3], ['worker', 1]], 8, 2]])
      trying(w, () => { live(w, ...has); spare(w, need, most) })
    // What it learns, makes and forges is nobody who needs a bed.
    trying(w, () => { alone(w); for (let i = 0; i < 14; i++) db.training.insert({key: k.town + '/study/' + i, roomId: ROOM, town: k.town, unit: 'study:' + i, until: w.clock}); spare(w, 8, 2) })
    const endless = stage(true, 2, true).open(ROOM, {from: w}); trying(endless, () => { alone(endless); spare(endless, 7, 3) })
    // Seven fighters at a job without an end, and seven places nobody has: fourteen beds, of the sixteen there are.
    for (const [has, need, most] of [[[['fighter', 7]], 14, 0], [[['fighter', 6]], 13, 1], [[['fighter', 3], ['folk', 4]], 10, 2], [[['fighter', 7], ['worker', 2], ['folk', 2]], 14, 0]])
      trying(endless, () => { live(endless, ...has); spare(endless, need, most) })
    // Somebody on the way to a place has it already, and to one without an end leaves it for another.
    for (const [unit, work, need, most] of [['militia', 'barracks', 13, 1], ['fighter', 'barracks', 14, 0]]) trying(endless, () => {
      live(endless, ['fighter', 6], ['folk', 1]); endless.db.hiring.insert({key: 'folk0', roomId: ROOM, town: k.town, work: endless.works(n(), work)[0].key, unit: n() + '-' + unit, until: 0n}); spare(endless, need, most) })
    return 'only an empty, whole one, with a bed left for everybody and every job'
  },
  hired() {
    const asHome = stage(true, 2, false, 'barracks'), asWork = stage(true, 2, false, 'house')
    const w = asWork.open(ROOM); let r
    w.until('somebody on the way to a house for a job there, with a sword put by', 1500, () => (r = [...w.db.hiring.iter()].find(r => r.work.startsWith(ROOM) && w.db.townWork.key.find(r.work).name === 'house' && !r.until
      && w.works(w.sites.find(s => ROOM + '/' + s.name === r.town).name, 'house').filter(k => k.finished && !k.missing).length === 4)) && [...w.db.item.iter()].some(i => i.owner === 'aside:' + r.key && i.slot === r.work))
    // The new build makes a house a home and nothing else, with that person and their sword on the way.
    const old = asHome.open(ROOM, {from: w}), {db} = old, key = r.work, who = 'npc:' + r.key, town = r.town.split('/')[1], bed = bedIn(old, key), asked = () => sale(old, town).find(o => o.key === key)
    /** That home as it is but for them: nobody's bed or things are in it, and nobody else lives in the town. */
    const quiet = () => {
      for (const t of ['home', 'folk', 'training']) for (const o of [...db[t].iter()]) if (o.town === r.town && o.key !== r.key || t === 'home' && o.work === key) db[t].key.delete(o.key)
      for (const o of [...db.item.iter()]) if (o.slot === key && !o.owner.startsWith('aside:')) db.item.id.delete(o.id)
      for (const o of [...db.workStock.iter()]) if (o.work === key) db.workStock.key.delete(o.key)
    }
    const refused = why => { rich(old, me(old), 9999); goes(old, me(old), bed); const [items, jobs] = [plain(db.item), plain(db.hiring)]; assert.equal(asked(), undefined, why)
      assert.equal(buy(old, me(old), key, 9999), undefined, why); assert.deepEqual([plain(db.item), plain(db.hiring)], [items, jobs], why) }
    const free = () => { db.hiring.key.delete(r.key); db.paidFor.key.delete(r.key) }, back = () => { for (const o of [...db.item.iter()]) if (o.owner === 'aside:' + r.key) db.item.id.update({...o, owner: 'stock:' + r.town, slot: r.town + '/0'}) }
    trying(old, () => { quiet(); refused('somebody is on the way to a job there'); back(); refused('also with nothing put by') })
    trying(old, () => { quiet(); free(); refused('what is put by for them is there'); back(); assert.ok(asked(), 'neither'); assert.equal(buy(old, me(old), key, 9999), me(old)) })
    for (const [owner, slot, why] of [['bound:' + key, r.town + '/0', 'a piece waits there for another building'], ['load:' + r.key, key, 'one is on its way there']])
      trying(old, () => { quiet(); free(); back(); db.item.insert({id: 0n, roomId: ROOM, def: 'sword', owner, slot, scope: 'away:' + owner, x: 0, z: 0}); refused(why) })
    trying(old, () => { quiet(); free(); back(); db.training.insert({key: key + 'make:', roomId: ROOM, town: r.town, unit: 'make:house', until: old.clock}); refused('something is made there') })
    // Paid for, and then somebody's (a saved room from before a sale waited for that): they keep their pay, the town has the rest back, once, and nothing of it is in there.
    const paid = asWork.open(ROOM, {from: w}); paid.until('paid for', 120, () => !!paid.db.hiring.key.find(r.key)?.until)
    const note = paid.db.paidFor.key.find(r.key); assert.deepEqual([note.work, JSON.parse(note.cost)], [key, {wood: 6}]); paid.db.homeOwner.insert({key, roomId: ROOM, town: r.town, owner: me(old)})
    for (const known of [true, false]) {
      const next = asWork.open(ROOM, {from: paid}), none = asWork.open(ROOM, {from: paid}); if (!known) next.db.paidFor.key.delete(r.key); none.db.hiring.key.delete(r.key); none.db.paidFor.key.delete(r.key)
      const all = [next, none].map(o => { o.run(1.2); return o.stores(town) }); assert.deepEqual(Object.fromEntries(Object.keys(all[0]).filter(k => all[0][k] !== all[1][k]).map(k => [k, all[0][k] - all[1][k]])), known ? {wood: 6} : {}); assert.notEqual(next.db.hiring.key.find(r.key)?.work, key)
      next.run(10, () => assert.ok(next.db.paidFor.key.find(r.key)?.work !== key && ![...next.db.workStock.iter()].some(o => o.work === key && o.amount))); assert.ok(next.db.folk.key.find(r.key))
    }
    // Paid for, and then they die as anybody does: what it took is used up with them, nothing of it is written down any more, and the home is for sale.
    // The same in a room saved after such a death by a build that left that written down, and for one with no body left.
    for (const how of ['killed', 'no body', 'saved so']) {
      const w = asHome.open(ROOM, {from: asWork.open(ROOM, {from: paid})}), {db} = w; db.homeOwner.key.delete(key); const {wood, gold} = w.stores(town), it = db.paidFor.key.find(r.key); assert.ok(db.hiring.key.find(r.key)?.until && it)
      if (how === 'no body') db.npcBody.key.delete(r.key)
      w.kill(r); let on = 0; w.until('they are gone', 10, () => (++on, !db.npc.key.find(r.key)?.health && !db.hiring.key.find(r.key)))
      if (how === 'saved so') { db.paidFor.insert({...it}); assert.ok(db.paidFor.key.find(r.key)) } else assert.ok(!db.paidFor.key.find(r.key), how)
      for (const t of ['home']) for (const o of [...db[t].iter()]) if (o.work === key) db[t].key.delete(o.key)
      for (const o of [...db.item.iter()]) if (o.slot === key) db.item.id.delete(o.id); for (const o of [...db.workStock.iter()]) if (o.work === key) db.workStock.key.delete(o.key); for (const o of [...db.folk.iter()]) if (o.town === r.town) { db.folk.key.delete(o.key); db.home.key.delete(o.key); db.hiring.key.delete(o.key) }
      const o = sale(w, town).find(o => o.key === key); assert.ok(o, how); rich(w, me(w), o.gold); goes(w, me(w), bedIn(w, key)); assert.equal(buy(w, me(w), key, o.gold), me(w), how)
      const now = w.stores(town); w.run(3); assert.ok(!db.paidFor.key.find(r.key), how); assert.ok(w.stores(town).wood - now.wood < 6, how + ': nothing comes back')
    }
    // They learn it there and have their sword, and then the home is free.
    old.until('they have the job', 240, () => { assert.equal(asked(), undefined); return !db.hiring.key.find(r.key) })
    assert.equal(db.folk.key.find(r.key).unit, r.unit); assert.ok([...db.item.iter()].some(i => i.owner === who && i.def === 'sword')); assert.ok(![...db.item.iter()].some(i => i.owner === 'aside:' + r.key))
    // The other way round: bought first, and then a build with jobs in houses. Nobody goes there for one, is raised or sleeps there, and it has no place of theirs.
    trying(old, () => {
      for (const t of ['home']) for (const o of [...db[t].iter()]) if (o.work === key) db[t].key.delete(o.key)
      for (const o of [...db.item.iter()]) if (o.slot === key) db.item.id.delete(o.id)
      db.homeOwner.insert({key, roomId: ROOM, town: r.town, owner: me(old)})
      const next = asWork.open(ROOM, {from: old}), at = new Set(); next.run(5)
      next.run(240, () => {
        for (const t of ['hiring', 'station', 'home', 'training']) for (const o of next.db[t].iter()) assert.ok((o.work ?? o.key) !== key, t + ' at a home that was bought')
        assert.ok(![...next.db.item.iter()].some(i => i.slot === key), 'and nothing is put by there'); for (const o of next.db.hiring.iter()) at.add(next.db.townWork.key.find(o.work)?.name)
      })
      assert.equal(next.db.homeOwner.key.find(key).owner, me(old)); assert.ok(at.has('house'), 'the other houses have somebody on the way')
    })
    return 'a home and a job in it are never both given, whichever came first'
  },
  turned() {
    const w = begun(true, town()), {key} = sale(w, n())[0], town0 = ROOM + '/' + n(), seen = new Set()
    for (const who of [me(w), 'npc:' + w.people(n(), 'militia')[0].key]) trying(w, () => {
      rich(w, who, 9999); goes(w, who, bedIn(w, key)); assert.equal(buy(w, who, key, 9999), who)
      const id = w.db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: 'home:' + who, slot: key, scope: 'away:home:' + who, x: 0, z: 0}).id
      for (const house of ['store', 'all']) {
        const next = stage(true, 2, false, house === 'all' ? 'house' : 'barracks', house).open(ROOM, {from: w}), {db} = next, other = next.works(n(), 'house').filter(k => k.key !== key && k.finished && !k.missing)
        const f = next.people(n(), 'worker')[0], hand = 'npc:' + f.key, spots = work => JSON.parse(db.townPlan.key.find(work).spots)
        /** That worker does it from each place in a building in turn: whether it ever came to anything. */
        const does = (work, task) => spots(work).some(at => {
          goes(next, hand, at); const c = next.api.inside.characterOf(now(next), hand), was = plain(db.item) + plain(db.burden) + plain(db.growth)
          db.npcBody.key.update({...db.npcBody.key.find(f.key), readyAt: 0n, downUntil: 0n}); act(next, hand, {act: 'work', task}); return !!c && plain(db.item) + plain(db.burden) + plain(db.growth) !== was })
        const holds = work => [...db.workStock.iter()].filter(r => r.work === work && r.amount + r.war > 0).length
        /** The same load, piece and crop, at one of the town's houses and at that one. */
        const tries = (work, can) => trying(next, () => {
          const why = ' (' + house + ')' + (can ? ' at a house of the town\'s' : ' at the one that was bought')
          for (const o of [...db.home.iter()]) if (o.work === work) db.home.key.delete(o.key)
          const loaded = resource => { db.folk.key.update({...db.folk.key.find(f.key), gold: 0, wood: 0}); db.burden.key.delete(f.key); if (resource) db.burden.insert({key: f.key, roomId: ROOM, town: town0, resource, amount: 6}) }
          loaded('ore'); does(work, {on: 'store'}); assert.equal(holds(work) > 0, can, 'a load' + why); if (!can) assert.equal(db.burden.key.find(f.key)?.amount, 6, 'and they still have it')
          // The same for goods a deal is about (deal, at): put there, and taken from what lies there.
          const deal = what => next.api.inside.people.deal(now(next), town0, {...what, at: work}), lies = () => [...db.workStock.iter()].filter(r => r.work === work).map(r => [r.resource, r.amount])
          for (const r of [...db.workStock.iter()]) if (r.work === work) db.workStock.key.delete(r.key)
          assert.ok(deal({takes: {ore: 5}})); assert.deepEqual(lies(), can ? [['ore', 5]] : [], 'put there' + why)
          for (const r of [...db.workStock.iter()]) if (r.work === work) db.workStock.key.delete(r.key)
          db.workStock.insert({key: work + '/stock/ore', roomId: ROOM, town: town0, work, resource: 'ore', amount: 5000, war: 0})
          assert.equal(deal({gives: {ore: 3000}}), can, 'taken from there' + why); assert.deepEqual(lies(), [['ore', can ? 2000 : 5000]], 'what is left' + why); db.workStock.key.delete(work + '/stock/ore')
          loaded(); if (house !== 'all') return
          assert.equal(does(work, {on: 'crop', work}), can, 'a crop' + why); loaded()
          const {id} = db.item.insert({id: 0n, roomId: ROOM, def: 'sword', owner: 'load:' + f.key, slot: work, scope: 'away:load:' + f.key, x: 0, z: 0})
          does(work, {on: 'gear', work}); assert.equal(db.item.id.find(id).owner, can ? 'stock:' + town0 : 'load:' + f.key, 'a piece for its shelf' + why)
        })
        assert.ok(other.length); tries(other[0].key, true); tries(key, false)
        // Left to themselves.
        const mine = () => [...db.item.iter()].filter(i => i.slot === key || i.owner === 'bound:' + key).map(i => [i.id, i.owner])
        next.run(5); next.run(house === 'all' ? 240 : 60, () => {
          for (const t of ['workStock', 'training', 'craft', 'hiring', 'station', 'home', 'facility', 'growth']) for (const o of db[t].iter()) {
            const at = o.work ?? o.key; if (at.startsWith(key) && !/\d/.test(at[key.length] ?? '')) assert.fail(t + ' at a home that was bought: ' + o.key)
            if (other.some(k => at.startsWith(k.key))) seen.add(t)
          }
          // One of the town's comes for their own things themselves, to sell them (homes.ts); a player's stay.
          if (who === me(w) || mine().length) assert.deepEqual(mine(), [[id, 'home:' + who]], 'what is in it is theirs')
        })
        assert.equal(db.homeOwner.key.find(key).owner, who); assert.ok(!sellers(next).some(r => !r.mine))
        // Its owner comes and goes as before, now and in the build they bought it in.
        if (who === me(w)) for (const build of [next, stage(true).open(ROOM, {from: next})]) {
          goes(build, who, bedIn(build, key)); build.api.fetchFromHome(now(build), {itemId: id}); assert.equal(build.db.item.id.find(id).owner, hex(build))
          build.api.keepAtHome(now(build), {itemId: id, home: key}); assert.deepEqual([build.db.item.id.find(id).owner, build.db.item.id.find(id).slot], ['home:' + who, key])
        }
      }
    })
    for (const t of ['training', 'craft', 'hiring', 'station', 'growth']) assert.ok(seen.has(t), t + ' at the houses nobody bought')
    return 'whatever a house is later, one somebody bought is theirs'
  },
  paid() {
    const shop = stage(true, 2, false, 'house', 'all'), pure = stage(true), old = shop.open(ROOM, {from: town()}), {db} = old, open = (build, from) => build.open(ROOM, {from}), id = ROOM + '/' + n()
    const at = (w, key) => ['craft', 'training', 'paidFor'].flatMap(t => [...w.db[t].iter()].filter(r => (r.work ?? r.key).startsWith(key) && !/\d/.test((r.work ?? r.key)[key.length] ?? '') && r.unit !== n() + '-folk').map(r => [t, r.key]))
    const paid = (w, k, work, cost) => { const r = w.db.paidFor.key.find(k); assert.deepEqual([r?.town, r?.work, r?.war, r && JSON.parse(r.cost)], [id, work, false, cost], k) }
    const whole = r => r.town === id && r.paid && isHouse(r.work), isHouse = work => db.townWork.key.find(work).name === 'house'
    // A batch goes into a house as soon as there is no metal, and a sword is begun in one now that there is.
    const poor = open(shop, old), row = poor.db.townStock.key.find(id + '/stock/metal'), made = () => [...poor.db.training.iter()].find(r => r.key.startsWith(id + '/') && r.unit === 'make:house')
    poor.db.townStock.key.update({...row, amount: 0, war: 0}); poor.until('a batch', 60, () => !!made()); paid(poor, made().key, made().key.slice(0, -5), {stone: 5})
    old.until('a sword paid for in a house', 400, () => [...db.craft.iter()].some(whole))
    const craft = [...db.craft.iter()].find(whole), key = craft.work, batch = key + 'make:'; paid(old, craft.key, key, {metal: 10})
    db.training.key.delete(batch); db.paidFor.key.delete(batch)
    db.training.insert({key: batch, roomId: ROOM, town: id, unit: 'make:house', until: old.clock + 9_000_000n}); db.paidFor.insert({key: batch, roomId: ROOM, town: id, work: key, war: false, cost: '{"stone":5}'})
    // Everything else that would keep that house from being sold is somewhere else, so that it is for what is being made there or for nothing.
    for (const [t, its] of Object.entries({home: r => r.work === key, hiring: r => r.work === key, workStock: r => r.work === key, item: r => r.slot === key || r.owner === 'bound:' + key, training: r => r.key === key, station: r => r.work === key}))
      for (const r of [...db[t].iter()]) if (its(r)) db[t][t === 'item' ? 'id' : 'key'].delete(r[t === 'item' ? 'id' : 'key'])
    const forge = key + 'forge:', ride = key + 'ride:', later = old.clock + 9_000_000_000n, more = {[forge]: {metal: 7}, [ride]: {food: 9, wood: 3}}
    const extra = w => { for (const k in more) { w.db.training.insert({key: k, roomId: ROOM, town: id, unit: k.slice(key.length) + 'thing', until: later}); w.db.paidFor.insert({key: k, roomId: ROOM, town: id, work: key, war: true, cost: JSON.stringify(more[k])}) } }
    const drop = (w, ...tables) => { for (const t of tables) for (const r of [...w.db[t].iter()]) if ((r.work ?? r.key).startsWith(key) && [craft.key, batch, forge, ride].includes(r.key)) w.db[t].key.delete(r.key) }
    const purses = w => { const t = w.town(n()), sum = (f, g) => Object.fromEntries(Object.keys(w.stores(n())).map(r => [r, (r === 'gold' || r === 'wood' ? t[f + r[0].toUpperCase() + r.slice(1)] ?? t[r] : [...w.db.townStock.iter()].find(o => o.town === id && o.resource === r)?.[g] ?? 0)
      + [...w.db.workStock.iter()].filter(o => o.town === id && o.resource === r).reduce((k, o) => k + o[g], 0)])); return {town: {...sum('', 'amount'), gold: undefined}, all: w.stores(n())} }
    const looks = w => { w.run(1.2); return purses(w) }, less = (a, b) => Object.fromEntries(Object.keys(a.all).filter(r => a.all[r] !== b.all[r]).map(r => [r, a.all[r] - b.all[r]]))
    const owned = (w, who = 'player:elsewhere') => w.db.homeOwner.insert({key, roomId: ROOM, town: id, owner: who}), listed = w => sale(w, n()).some(r => r.key === key)
    const tries = w => { const who = me(w); rich(w, who, 9999); goes(w, who, bedIn(w, key)); return buy(w, who, key, 9999) }
    for (const k of [craft.key, batch, forge, ride]) {
      const w = open(pure, old); extra(w); for (const t of ['craft', 'training', 'paidFor']) for (const r of [...w.db[t].iter()]) if ([craft.key, batch, forge, ride].includes(r.key) && r.key !== k) w.db[t].key.delete(r.key)
      assert.ok(!listed(w), 'not for sale with only that in it, ' + k); drop(w, 'craft', 'training'); assert.ok(listed(w), 'what is written down of nothing keeps nobody from it, ' + k); const none = open(pure, w); drop(none, 'paidFor'); const a = looks(w), b = looks(none); assert.ok(!w.db.paidFor.key.find(k)); assert.deepEqual(a, b, k)
    }
    // The same room with nothing paid for there is what it is held against: with it the town has exactly that much more a second later, and never again.
    for (const build of [pure, shop]) for (const sold of build === pure ? [false, true] : [true]) {
      const why = (build === pure ? 'only a home' : 'a workshop again') + (sold ? ', bought before' : ''), w = open(build, old), none = open(build, old); extra(w); drop(none, 'craft', 'training', 'paidFor'); if (sold) { owned(w); owned(none) }
      assert.equal(at(w, key).length, 8, why); if (!sold) { assert.ok(!listed(w), 'not for sale with that in it'); assert.equal(tries(w), undefined); assert.ok(listed(none), 'and for sale but for that'); rich(none, me(none), 9999); goes(none, me(none), bedIn(none, key)) }
      const a = looks(w), b = looks(none); assert.deepEqual(less(a, b), {wood: 3, stone: 5, metal: 17, food: 9}, why); assert.deepEqual(at(w, key), [], why)
      const war = o => o.db.town.key.find(id).warWood; assert.equal(war(w) - war(none), 3, 'for war as before, ' + why)
      assert.ok(![...w.db.workStock.iter()].some(r => r.work === key), 'nothing put down there, ' + why)
      if (sold) { w.run(30, () => assert.deepEqual(at(w, key), [], why)); assert.equal(w.db.homeOwner.key.find(key).owner, 'player:elsewhere'); continue }
      for (const r of [...w.db.home.iter()].filter(r => r.work === key)) w.db.home.key.delete(r.key) // Whoever moved in meanwhile lives elsewhere.
      assert.ok(listed(w)); assert.equal(tries(w), me(w)); const again = open(shop, w); again.run(30, () => assert.deepEqual(at(again, key), [], 'bought, and a workshop again')); assert.equal(again.db.homeOwner.key.find(key).owner, me(w))
    }
    // As much as was paid then, and to the purse it came out of then, whatever such a thing costs now and is paid with.
    const dear = open(shop, old); for (const [k, cost, war] of [[craft.key, '{"metal":13}', true], [batch, '{"stone":2,"gold":1}', false]]) dear.db.paidFor.key.update({...dear.db.paidFor.key.find(k), cost, war}); owned(dear)
    const free = open(shop, old); owned(free); drop(free, 'craft', 'training', 'paidFor'); const metal = o => o.db.townStock.key.find(id + '/stock/metal').war; assert.deepEqual(less(looks(dear), looks(free)), {metal: 13, stone: 2, gold: 1}); assert.equal(metal(dear) - metal(free), 13); assert.deepEqual(at(dear, key), [])
    // At a building the town no longer has: the same, in its hall. Of what nobody wrote down nothing comes back, and it waits.
    const gone = id + '/77', lost = [[gone + '/desk#0', {metal: 13}], [gone + 'forge:', {metal: 7}], [gone + 'ride:', {food: 9, wood: 3}], [gone + 'make:', {stone: 6}]]
    // Whether the game knows what it was to be or not, and whether it is due or not: with nowhere to have been made nothing is done, a sword least of all.
    const has = (w, item = 'sword') => [...w.db.item.iter()].filter(i => i.def === item).length, stray = w => [...w.db.item.iter()].filter(i => i.owner === 'bound:' + gone || i.slot === gone)
    for (const [what, until] of [['thing', later], ['sword', later], ['sword', 1n]]) for (const known of [true, false]) {
      const w = open(shop, old), none = open(shop, old), who = [...w.db.folk.iter()].find(f => f.town === id && !w.db.hiring.key.find(f.key) && f.unit === n() + '-folk')
      for (const [k, cost] of lost) {
        if (k.includes('#')) w.db.craft.insert({...craft, key: k, work: gone, who: '', until: 0n, left: until === 1n ? 0 : 5}); else w.db.training.insert({key: k, roomId: ROOM, town: id, unit: k.slice(gone.length) + (k.endsWith('make:') && what !== 'thing' ? 'house' : what), until})
        if (known) w.db.paidFor.insert({key: k, roomId: ROOM, town: id, work: gone, war: k.endsWith('ride:'), cost: JSON.stringify(cost)})
      }
      w.db.hiring.insert({key: who.key, roomId: ROOM, town: id, unit: n() + '-soldier', work: gone, until}); if (known) w.db.paidFor.insert({key: who.key, roomId: ROOM, town: id, work: gone, war: true, cost: '{"wood":4}'})
      const a = looks(w), b = looks(none), why = `${what} ${until === 1n ? 'due' : 'not due'}, ${known ? '' : 'not '}written down`, left = ['craft', 'training', 'paidFor', 'hiring'].flatMap(t => [...w.db[t].iter()].filter(r => (r.work ?? r.key).startsWith(gone)).map(r => r.key)).sort()
      assert.deepEqual(less(a, b), known ? {wood: 7, stone: 6, metal: 20, food: 9} : {}, why); assert.deepEqual([has(w), stray(w)], [has(none), []], why); assert.deepEqual(left, known ? [] : lost.map(o => o[0]).sort(), why); assert.ok(w.db.folk.key.find(who.key), 'and they live')
      assert.ok(![...w.db.workStock.iter()].some(r => r.work === gone)); if (known) { const war = o => o.db.town.key.find(id).warWood; assert.equal(war(w) - war(none), 7) }
    }
    // In a building that is there it is finished as it was begun, if the game knows what it is: a sword lies there and nothing comes back, written down or not.
    for (const known of [true, false]) {
      const w = open(shop, old), none = open(shop, old), sword = o => o.db.training.insert({key: forge, roomId: ROOM, town: id, unit: 'forge:sword', until: 1n}); sword(w); if (known) w.db.paidFor.insert({key: forge, roomId: ROOM, town: id, work: key, war: true, cost: '{"metal":7}'})
      // In one that is somebody's by now nothing is: it comes back like all the rest.
      if (known) { const theirs = open(shop, w), bare = open(shop, none); for (const o of [theirs, bare]) { drop(o, 'craft'); o.db.paidFor.key.delete(craft.key); o.db.training.key.delete(batch); o.db.paidFor.key.delete(batch); owned(o) } assert.deepEqual(less(looks(theirs), looks(bare)), {metal: 7}); assert.equal(has(theirs), has(bare)); assert.ok(![...theirs.db.item.iter()].some(i => i.owner === 'bound:' + key || i.slot === key), 'nothing of the town lies in a home') }
      const a = looks(w), b = looks(none); assert.deepEqual(less(a, b), {}); assert.equal(has(w), has(none) + 1, 'the sword'); assert.ok(!w.db.training.key.find(forge) && !w.db.paidFor.key.find(forge)); assert.deepEqual(stray(w), [])
    }
    // A room saved with one lying where there is nothing: it is with the hall's, or on its way from there.
    const lying = open(shop, old), {id: it} = lying.db.item.insert({id: 0n, roomId: ROOM, def: 'sword', owner: 'bound:' + gone, slot: key, scope: 'away:bound:' + gone, x: 0, z: 0}); lying.run(1.2)
    const found = lying.db.item.id.find(it); assert.ok(found && [found.slot, ...found.owner.startsWith('bound:') ? [found.owner.slice(6)] : []].every(k => lying.db.townWork.key.find(k)), 'one lying there is found again: ' + found?.owner + ' for ' + found?.slot)
    // From before any of that was written down. Nobody says afterwards what it came to: it waits, unsold, and is done as it was begun where it can be.
    const was = open(shop, old); drop(was, 'paidFor'); const knows = open(shop, was); knows.run(1.2); assert.ok(!knows.db.paidFor.key.find(craft.key) && !knows.db.paidFor.key.find(batch), 'nothing made up'); assert.ok(at(knows, key).length)
    const blank = open(pure, was), empty = open(pure, was); drop(empty, 'craft', 'training'); assert.deepEqual(looks(blank), looks(empty), 'nothing comes back')
    blank.run(20, () => { assert.ok(blank.db.craft.key.find(craft.key)?.paid && blank.db.training.key.find(batch), 'still there'); assert.ok(!listed(blank)) }); assert.equal(tries(blank), undefined)
    const back = open(shop, blank), swords = () => [...back.db.item.iter()].filter(i => i.def === 'sword').length, had = swords(); let done = false
    back.until('both done after all', 400, () => { done ||= !back.db.craft.key.find(craft.key); return done && swords() > had && back.db.training.key.find(batch)?.until !== blank.db.training.key.find(batch).until })
    // Done first: the sword lies there, and it isn't sold with that in it.
    const soon = open(shop, old); drop(soon, 'training'); soon.until('the sword done', 60, () => !soon.db.craft.key.find(craft.key)); const its = [...soon.db.item.iter()].filter(i => i.slot === key)
    assert.deepEqual(its.map(i => i.def), ['sword']); const next = open(pure, old); drop(next, 'craft', 'training', 'paidFor'); assert.ok(listed(next)); next.db.item.insert(its[0]); assert.ok(!listed(next))
    // One town cleared takes what it was at with it, and leaves the other's.
    const other = sites => [...sites.db.paidFor.iter()].filter(r => r.town !== id).length, both = open(shop, old), theirs = other(both); both.api.inside.people.clear(now(both), ROOM, id)
    assert.deepEqual([...both.db.craft.iter(), ...both.db.paidFor.iter()].filter(r => r.town === id), []); assert.equal(other(both), theirs)
    return 'what was paid for comes back once, and only then is it sold'
  },
  rule() {
    const w = town(), {db} = w, {key, gold} = sale(w, n())[0], bed = bedIn(w, key), here = w.sites[0], npc = 'npc:' + w.people(n(), 'militia')[0].key, foe = 'npc:' + w.people(far(), 'militia')[0].key
    for (const who of [me(w), npc]) trying(w, () => {
      const owner = who === npc ? npc : hex(w), had = treasury(w, n()), other = treasury(w, far()), rows = plain(db.home)
      const no = (why, home = key, most = gold) => { const [mine, its] = [goldOf(w, owner), treasury(w, n())]; buy(w, who, home, most); assert.equal(db.homeOwner.count(), 0, why); assert.deepEqual([goldOf(w, owner), treasury(w, n())], [mine, its], why) }
      rich(w, who, gold + 7); goes(w, who, {x: here.x - 6, z: here.z - 6, y: 0}); no('not from outside')
      goes(w, who, bed); no('no more than was said', key, gold - 1); no('not another', w.works(n(), 'farm')[0].key); no('nor nowhere', 'nowhere'); no('nor nothing', '')
      for (const most of [NaN, -1, 0]) no('for that', key, most)
      rich(w, who, gold - 1); no('not without the gold'); rich(w, who, 0); no('not for nothing'); rich(w, who, gold + 7)
      assert.equal(buy(w, who, key, gold), who); assert.equal(goldOf(w, owner), 7); assert.equal(treasury(w, n()), had + gold); assert.equal(treasury(w, far()), other); assert.equal(plain(db.home), rows)
      assert.deepEqual({...db.homeOwner.key.find(key)}, {key, roomId: ROOM, town: ROOM + '/' + n(), owner: who})
      buy(w, who, key, 9999); assert.equal(goldOf(w, owner), 7, 'not twice')
      const late = who === npc ? me(w) : npc; rich(w, late, 9999); goes(w, late, bed); assert.equal(buy(w, late, key, 9999), who, 'too late'); assert.equal(goldOf(w, late === npc ? npc : hex(w)), 9999)
    })
    trying(w, () => { rich(w, foe, 9999); goes(w, foe, bed); assert.equal(w.api.inside.people.homeOffer(now(w), w.api.inside.characterOf(now(w), foe), key, w.api.inside.sceneOf?.(now(w), ROOM)), undefined); assert.equal(buy(w, foe, key, 9999), undefined, 'not a foe') })
    trying(w, () => { rich(w, npc, 9999); goes(w, npc, bed); db.npc.key.update({...db.npc.key.find(npc.slice(4)), health: 0}); assert.equal(buy(w, npc, key, 9999), undefined, 'nobody who has fallen') })
    return 'a player and one of the town\'s pay the same ' + gold + ' by the same rule'
  },
  use() {
    const w = begun(true, town()), {db, api} = w, {key, gold} = sale(w, n())[0], bed = bedIn(w, key), rows = () => api.homesInMyRoom(w.host), mine = () => db.item.id.find(id)
    assert.ok(rows().some(r => r.key === key && r.gold === gold && !r.mine && r.beds === 3))
    rich(w, me(w), gold); goes(w, me(w), bed)
    const id = db.item.insert({id: 0n, roomId: ROOM, def: 'mace', owner: hex(w), slot: 'pack:7', scope: 'pack:' + hex(w), x: 0, z: 0}).id
    api.keepAtHome(now(w), {itemId: id, home: key}); assert.equal(mine().owner, hex(w), 'not theirs yet')
    api.buyHomeIntent(now(w), {sequence: db.player.identity.find(w.host.sender).actionSeq + 1, home: key, gold}); assert.equal(db.homeOwner.key.find(key)?.owner, me(w)); assert.equal(goldOf(w, hex(w)), 0)
    w.lose(() => {}); assert.deepEqual(rows().filter(r => r.mine).map(r => [r.key, r.gold]), [[key, 0]]); assert.ok(!rows().some(r => r.key === key && !r.mine))
    api.keepAtHome(now(w), {itemId: id, home: key}); assert.deepEqual([mine().owner, mine().slot], ['home:' + me(w), key])
    assert.deepEqual(api.myThingsAtHome(w.host).map(o => ({...o})), [{id, home: key, def: 'mace', amount: 0}])
    const guest = w.client('dd'.repeat(32)); api.joinRoom(guest, {roomId: ROOM, intent: 'join'})
    assert.deepEqual(api.myThingsAtHome(guest), []); assert.ok(!api.homesInMyRoom(guest).some(r => r.key === key), 'nobody else is told of it'); api.leave(guest)
    api.leave(w.host); w.run(1); api.joinRoom(w.host, {roomId: ROOM, intent: 'resume'}); assert.equal(db.homeOwner.key.find(key)?.owner, me(w)); assert.equal(mine().owner, 'home:' + me(w))
    w.run(120, () => { w.books(); assert.ok(![...db.home.iter()].some(r => r.work === key), 'nobody of the town\'s has a bed in it'); assert.equal(mine().owner, 'home:' + me(w)) })
    goes(w, me(w), bed); api.fetchFromHome(now(w), {itemId: id}); assert.equal(mine().owner, hex(w)); assert.deepEqual(api.myThingsAtHome(w.host), [])
    parts.used = w
    return 'bought, filled, left, found again and emptied'
  },
  saved() {
    const w = town(), {homeGround, homeOwner, ...before} = w.db, old = stage(true).open(ROOM, {from: {...w, db: before}}), lived = old.sites.flatMap(s => old.people(s.name)).map(f => f.key)
    assert.deepEqual([old.db.homeGround.count(), old.db.homeOwner.count()], [0, 0]); for (const s of old.sites) assert.deepEqual(sale(old, s.name), sale(w, s.name), 'the same, at the same price of ground')
    old.run(30, old.books); assert.ok(lived.length && lived.every(key => old.db.folk.key.find(key)), 'everybody is still there')
    if (!parts.used) parts.use()
    const sold = parts.used, later = stage(true).open(ROOM, {from: sold}); assert.ok(sold.db.homeOwner.count()); for (const t of ['homeOwner', 'homeGround', 'town', 'item']) assert.equal(plain(later.db[t]), plain(sold.db[t]))
    later.run(20, later.books); assert.equal(plain(later.db.homeOwner), plain(sold.db.homeOwner)); assert.equal(plain(later.db.homeGround), plain(sold.db.homeGround))
    later.api.inside.people.clear(now(later), ROOM, ROOM + '/' + n()); assert.deepEqual([...later.db.homeGround.iter()].map(r => r.town), [ROOM + '/' + far()]); assert.equal(later.db.homeOwner.count(), 0)
    later.api.inside.people.clear(now(later), ROOM); assert.equal(later.db.homeGround.count(), 0)
    return 'from before and after, and cleared'
  },
  nobody() {
    const w = begun(true, town()); assert.ok(sellers(w).length); for (const s of w.sites) for (const f of w.people(s.name)) rich(w, 'npc:' + f.key, 400)
    w.lose(() => {}); w.run(180); assert.equal(w.db.homeOwner.count(), 0); assert.ok(sellers(w).length)
    const off = stage(false).open(ROOM, {from: town()}); assert.deepEqual(sellers(off), []); const {key} = sale(town(), n())[0]
    rich(off, me(off), 9999); goes(off, me(off), bedIn(off, key)); assert.equal(buy(off, me(off), key, 9999), undefined); assert.equal(goldOf(off, hex(off)), 9999)
    const {towns, check} = stage(true), fails = (sales, why) => assert.throws(() => check({...towns, sales}), why)
    for (const bad of [{}, null, {homes: 0}, {homes: 1.5}, {homes: 1001}, {homes: 100, farms: 1}]) fails(bad, /sales needs homes/)
    const {folk, ...none} = towns; assert.throws(() => check(none)); check({...towns, sales: {homes: 100}}); check({...towns, sales: undefined})
    return 'by themselves, or without the game saying so'
  },
}
for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(parts)) console.log('PASS towns-buys ' + name + ': ' + parts[name]())
