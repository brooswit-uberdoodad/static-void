// The towns of fixtures/towns.cjs as towns with townsfolk, running in memory:
// homes raise people for food, the farms grow it, and the buildings give them
// their jobs. change(pack, catalog) edits the data first. coast: on the two
// coast worlds instead, so rooms alpha and beta each stand on one. metal: what
// they begin with of it, for guards and soldiers; without, there are only militia.
// ruled(source) returns the rules to use for these.
// gather: a town that begins with none and comes by it: stone, ore, gems and
// berries lie round it, a smelter makes ore into metal, and it pays for its ground.
// grades: what goes up out there meets uneven ground, with stairs and footing.
// fences: along its roads and paths out there, none, or one or two high of four kinds; hall: how many buildings go up along roads from its own gates.
// natural: two more coast worlds come before the others, whose land is left as it is under the towns too.
// stations: places to work at in the rooms, and jobs for militia and a guard at the hall.
// storing: every building has room for some goods, and the fourth is a storehouse with room for many.
//
// Returns the room to play in, and books(): called on every tick, it accounts
// for every one of the seven resources against what was really dug, felled,
// picked, built, mended, raised and learnt since the tick before.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const COAST = [21, 4242], NUMBERS = COAST.map(s => 2 ** 31 + s), NATURAL = NUMBERS.map(s => 2 ** 32 + s) // as the pack lists them, and as the engine asks for them (pack.ts NATURAL)
/** The data: two homes to live in besides the hall, and wooden clubs for whoever holds the town. */
function homely(pack, metal, gather, catalog) {
  const t = pack.towns
  t.buildings = {
    hall: {structure: 'hall', homes: 4}, house: {structure: 'farm', homes: 6},
    farm: {structure: 'farm', grows: {each: 40, again: 90}}, barracks: {structure: 'barracks', needs: ['farm']}}
  t.order = ['hall', 'farm', 'house', 'barracks', 'farm', 'house', 'ring']
  t.folk = {start: 1, hands: 4, near: 120, idle: 2}
  t.start = {gold: 200, wood: 150, built: 4, workers: 0, ...metal && {metal}}
  for (const town of t.towns) {
    const n = town.name
    town.units = [
      {creature: n + '-folk', role: 'folk', at: 'hall', cost: {food: 30}, seconds: 12, equipment: '', health: 2, pace: 0.8},
      {creature: n + '-worker', role: 'worker', at: 'hall', cost: {gold: 40}, seconds: 8, equipment: 'handaxe', health: 3, pace: 0.8},
      {creature: n + '-militia', role: 'militia', at: 'barracks', cost: {gold: 30, wood: 20}, seconds: 8, equipment: 'sword', health: 3, places: 4, rest: 1}]
    if (metal || gather) town.units.push(
      {creature: n + '-guard', role: 'guard', at: 'barracks', cost: {gold: 50, metal: 10}, seconds: 10, equipment: 'sword', health: 4, places: 2, rest: 1},
      {creature: n + '-fighter', role: 'soldier', at: 'barracks', cost: {gold: 60, metal: 20}, seconds: 10, equipment: 'sword', health: 4, share: 2, rest: 0.6})
  }
  if (!gather) return
  const flat = (id, height, rgb) => catalog.definitions.push({id, halfX: 0, halfZ: 0, solidHeight: height, boxes: [{width: 1, depth: 1, base: 0, height, rgb}]})
  flat(STONE, 1.2, 1); flat(ORE, 1.2, 2); flat(GEMS, 0.8, 3); flat(BUSH, 0.9, 4)
  t.deposits = [{object: ORE, resource: 'ore', count: 6, each: 200}, {object: BUSH, resource: 'food', count: 4, each: 40, again: 120},
    {object: STONE, resource: 'stone', count: 5, each: 500}, {object: GEMS, resource: 'gems', count: 2, each: 40}]
  t.buildings.smelter = {structure: 'farm', needs: ['farm'], makes: {from: {ore: 20, wood: 5}, to: {metal: 10}, seconds: 15}}
  t.order = ['hall', 'farm', 'house', 'smelter', 'barracks', 'farm', 'house', 'ring']
  t.land = {road: {gold: 1}, plot: {gold: 2}}
  // Gems go into what is learnt, of which there is one thing here.
  for (const town of t.towns) town.studies = [{name: 'charm', at: 'barracks', cost: {gold: 60, gems: 30}, seconds: 20, units: [town.name + '-fighter'], health: 1}]
  // Its walls are of stone, and so is the hall's repair.
  for (const b of Object.values(t.blocks)) if (b.gold) { delete b.gold; b.stone = 1 }
}
/** Outposts (with grows: and what goes up round them): a farm's walls round a place to put things down, with a job for a worker and one to hold it. */
function further(t) {
  t.buildings.outpost = {structure: 'farm', takes: ['gold', 'wood', ...t.deposits ? ['ore', 'food', 'stone', 'gems'] : []]}
  t.outposts = {plot: 12, margin: 2, far: 110, apart: 70, walk: 200, most: 2, saves: 40, gains: 40, building: 'outpost', footing: 700, deep: 2, after: 2,
    jobs: Object.fromEntries(t.towns.flatMap(({name: n}) => [[n + '-worker', 1], [n + '-militia', 1]])), again: 60}
}
/** Places to work at in its rooms, one for each who has a job there, and a job or two at the hall for whoever holds the town. */
function furnished(t, metal) {
  const at = {council: ['desk', 'post', 'post'], stores: ['desk', 'post'], armory: ['drill', 'drill', 'drill'], granary: ['bench', 'post']}
  const cells = [[2, 4], [2, 3], [3, 2]] // off the aisle, x = 3, from the door to the middle
  for (const o of t.tilesets.town.tiles) if (at[o.room]) o.stations = at[o.room].map((kind, i) => ({kind, x: cells[i][0], z: cells[i][1]}))
  t.buildings.hall.jobs = Object.fromEntries(t.towns.flatMap(({name: n}) => [[n + '-militia', 2], ...metal ? [[n + '-guard', 1]] : []]))
  const kinds = {worker: ['desk', 'bench'], militia: ['post', 'drill'], guard: ['post', 'drill'], soldier: ['drill']}
  for (const town of t.towns) for (const u of town.units) if (kinds[u.role]) u.station = kinds[u.role]
}
/** Room for goods in every building, and a storehouse with places of its own to put them down. */
function storing(t) {
  const {tiles} = t.tilesets.town
  tiles.push({...tiles.find(o => o.room === 'granary'), name: 'depot', room: 'depot', stations: [[2, 4], [2, 3], [3, 2]].map(([x, z]) => ({kind: 'store', x, z}))})
  t.structures.depot = {...t.structures.farm, levels: t.structures.farm.levels.map(l => ({...l, rooms: ['depot']}))}
  t.buildings.storehouse = {structure: 'depot', holds: 2000, storehouse: true}
  t.stores = {each: 200, detour: 32}
  t.order.splice(3, 0, 'storehouse')
}
/** Roads and paths as they are without a word, with fences along them. */
const FENCES = {picket: 740, plank: 741, brick: 742, stone: 743}
function fenced(t, catalog) {
  for (const [name, id] of Object.entries(FENCES)) {
    catalog.definitions.push({id, halfX: 0, halfZ: 0, solidHeight: 0, boxes: [], shape: 'block', height: 1, rgb: id})
    t.blocks[id] = /brick|stone/.test(name) ? {stone: 1, hits: 5} : {wood: 1, hits: 3}
  }
  t.streets = {road: {size: 4, rises: 2}, path: {size: 2, rises: 1, most: 4}, every: 3,
    fences: [{name: 'none', tall: 0, weight: 3}, ...Object.entries(FENCES).flatMap(([name, block]) => [1, 2].map(tall => ({name: name + ' ' + tall, tall, weight: 1, block})))]}
}
const copied = v => v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copied(x)])) : v
/** Whoever has the room, the same one in every build: no plain object, so rows are copied with this very one. */
const HOST = Object.create({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
const [STONE, ORE, GEMS, BUSH] = [730, 731, 732, 733]

/** walls: what goes round a town on such land: closed pieces with a door to the inside, a long one with a way up, and a short low one for what is left between. */
function walled(t) {
  t.tilesets.town.tiles.push({name: 'postern', group: 'gallery', sockets: ['solid', 'open|door|solid', 'gate', 'open|door|solid'], rows: Array(6).fill('......')})
  const piece = (width, more) => ({tileset: 'town', width, depth: 1, border: 'solid', ...more, levels: [{groups: ['gallery', 'stair'], frame: 'wall'}, {groups: ['walk', 'stair'], frame: 'walk'}],
    openings: [{level: 0, side: 2, socket: 'gate', name: 'door'}]})
  t.structures.rampart = piece(3, {}); t.structures.stub = {...piece(1, {roof: true}), levels: [{groups: ['gallery'], frame: 'wall'}]}
  t.ring.land = {runs: ['rampart', 'stub'], gates: 3, deep: 8}; t.ring.watch ??= 4
  t.order = ['hall', 'farm', 'house', 'ring', 'ring', 'smelter', 'ring', 'ring', 'barracks', 'ring', 'ring', 'farm', 'ring', 'ring', 'house']
}
module.exports = stageHomes
module.exports.homely = homely
function stageHomes({coast, metal, gather, outposts, grows, grades, fences, hall, natural, walls, stations, storing: stored, change, ruled} = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'homes-'))
  process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
  let kinds
  const {towns, catalog} = require('./towns.cjs')(out, (pack, tiles) => {
    if (coast) {
      const seeds = [...natural ? NUMBERS : [], ...COAST]
      if (natural) pack.formerSeeds = pack.seeds
      pack.seeds = [...seeds, ...pack.seeds]
      pack.terrain.profile = {name: 'coast-to-summit', version: 1, seeds, view: {default: 512, max: 768}}
    }
    homely(pack, metal, gather, tiles); if (outposts) further(pack.towns); if (grows) pack.towns.outposts.grows = {order: ['house', 'farm', 'barracks', 'smelter'], most: 4, near: 34, gap: 2, after: 4, each: 0}; if (grades) pack.towns.grades = {footing: 700, stair: 703, deep: 3, steps: 4}; if (fences) fenced(pack.towns, tiles); if (hall) pack.towns.outposts.grows.hall = hall; if (natural) pack.towns.natural = {seeds: [...NUMBERS]}; if (walls) walled(pack.towns); if (stations) furnished(pack.towns, metal || gather); if (stored) storing(pack.towns); change?.(pack, tiles); kinds = pack.ridables?.kinds
  }, ruled)
  const names = ['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'manners', 'masonry', 'towns', 'ledger', 'stacks', 'aim', 'jobs', 'outposts', 'residence', 'seeking', 'grades', 'streets', 'country', 'making', 'stores']
  const program = ts.createProgram(names.map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  const {SECTION, unpackBlocks} = require(out + '/check/masonry.js'), {blockOf, checkTowns, hasBeds, isHome, landOf} = require(out + '/check/towns.js')
  const beds = Object.values(towns.buildings).some(b => hasBeds(towns, b))
  const {RESOURCES, plus} = require(out + '/check/ledger.js')
  const objects = new Map(catalog.definitions.map(o => [o.id, o]))
  const shapeOf = id => { const o = objects.get(id); return o?.shape && {shape: o.shape, height: o.height ?? 1, climb: o.climb} }
  const flat = id => !!objects.get(id) && !shapeOf(id) && objects.get(id).solidHeight > 0
  const check = (def, ridden = kinds) => checkTowns(def, id => objects.has(id), shapeOf, flat, id => flat(id) && !objects.get(id).halfX && !objects.get(id).halfZ, ridden)

  /** One room, by itself: its own tables, its own clock and its own dice. from: another
   * build's room, whose rows it goes on with, as a publish keeps them. */
  function open(room, {dice = 2463534242, from} = {}) {
    const m = require('../test-module.cjs')(out), {db, api} = m
    const w = {...m, room, clock: from?.clock ?? 1_000_000n}
    let roll = dice | 0, ticks = 0
    const next = () => { roll ^= roll << 13; roll ^= roll >>> 17; roll ^= roll << 5; return (roll >>> 0) / 4294967296 }
    w.host = m.client(HOST)
    w.host.timestamp.microsSinceUnixEpoch = w.clock
    if (from) w.host.connectionId = from.host.connectionId // still on
    if (from) for (const [name, table] of Object.entries(from.db)) for (const row of table.iter()) db[name].insert(copied(row))
    else api.joinRoom(w.host, {roomId: room, intent: 'host'})
    const kept = db.roomSeed.roomId.find(room)
    w.seed = kept ? kept.seed + (db.roomNatural.roomId.find(room) ? 2 ** 32 : 0) : m.survey.formerSeedFor(room, db.room.roomId.find(room)?.seedIndex ?? 0)
    w.sites = m.survey.townsOf(w.seed); w.natural = m.survey.isNatural(w.seed)
    w.run = (seconds, look = () => {}) => {
      for (let i = 0; i < seconds * 20; i++) {
        w.clock += 50_000n; w.host.timestamp.microsSinceUnixEpoch = w.clock
        while (m.rolls.length < 64) m.rolls.push(next())
        const camp = db.campClock.roomId.find(room), row = t => db[t].roomId.find(room)
        const thinks = camp && ++ticks % 2 === 0
        if (thinks) api.campTurn(m.timer(w.clock), {clock: camp})
        if (row('attackClock')) api.attackTurn(m.timer(w.clock), {clock: row('attackClock')})
        if (row('shotClock')) api.shotTurn(m.timer(w.clock), {clock: row('shotClock')})
        if (thinks && look() === true) return true
      }
      return false
    }
    w.until = (what, seconds, yes, look) => assert.ok(w.run(seconds, () => { look?.(); return yes() === true }), room + ': ' + what + ', within ' + seconds + ' s')
    w.town = name => db.town.key.find(room + '/' + name)
    w.defOf = name => towns.towns[w.town(name).index]
    w.unit = (name, creature) => w.defOf(name).units.find(u => u.creature === creature)
    w.people = (name, role) => [...db.folk.iter()].filter(f => f.town === room + '/' + name && db.npc.key.find(f.key)?.health && (!role || w.unit(name, f.unit).role === role))
    w.works = (name, building) => [...db.townWork.iter()].filter(k => k.town === room + '/' + name && (!building || k.name === building)).sort((p, q) => p.index - q.index)
    // What it has, of everything: in store, put by, and in hand.
    w.stores = name => {
      const t = w.town(name), has = Object.fromEntries(RESOURCES.map(r => [r, 0])), start = towns.start
      has.gold = t.gold + t.warGold; has.wood = t.wood + t.warWood
      for (const r of RESOURCES) if (r !== 'gold' && r !== 'wood') {
        const row = [...db.townStock.iter()].find(s => s.town === t.key && s.resource === r)
        has[r] = row ? row.amount + row.war : start[r] ?? 0
        assert.ok(has[r] >= 0 && (!row || row.amount >= 0 && row.war >= 0), name + ' is never in debt for ' + r)
      }
      // What lies in its other buildings, each thing on a row of its own while there is any.
      for (const s of db.workStock.iter()) if (s.town === t.key) {
        assert.ok(db.townWork.key.find(s.work) && s.key === s.work + '/stock/' + s.resource && s.amount >= 0 && s.war >= 0 && s.amount + s.war > 0, 'goods lie in a building of ' + name + ': ' + s.key)
        if (!isHome(towns, db.townWork.key.find(s.work).name)) has[s.resource] += s.amount + s.war // what is in somebody's home is theirs
      }
      assert.ok(Math.min(t.gold, t.wood, t.warGold, t.warWood) >= 0, name + ' is never in debt')
      return has
    }
    /** How it lies: by the orders it was begun by, too. */
    const laid = name => m.survey.townSince(w.seed, w.sites.find(s => s.name === name), (w.town(name).plan.split(':')[2] ?? '').split(',').filter(Boolean)
      .map(p => { const [order, until] = p.split('@').map(Number); return {order, until} }))
    const plans = new Map(), blocksOf = work => { if (!plans.has(work)) plans.set(work, unpackBlocks(db.townPlan.key.find(work).blocks)); return plans.get(work) }
    w.named = new Map()
    const read = () => {
      for (const k of db.townWork.iter()) w.named.set(k.key, k.name)
      const r = {towns: {}, blocks: new Map(), training: new Map(), hiring: new Map(), crafts: new Map(), folk: new Map(), felled: 0, growth: new Map(), works: new Set([...db.townWork.iter()].map(k => k.key))}
      for (const {name} of w.sites) if (w.town(name)) r.towns[name] = {row: {...w.town(name)}, has: w.stores(name)}
      for (const s of db.townBlocks.iter()) r.blocks.set(s.key, {...s})
      for (const t of db.training.iter()) r.training.set(t.key + '@' + t.until, {...t})
      for (const t of db.hiring.iter()) r.hiring.set(t.key, {...t})
      for (const c of db.craft.iter()) r.crafts.set(c.key, {...c})
      for (const g of db.growth.iter()) r.growth.set(g.key, {...g})
      for (const f of db.folk.iter()) r.folk.set(f.key, {...f, burden: {...db.burden.key.find(f.key) ?? {amount: 0}}})
      for (const f of db.felling.iter()) r.felled += towns.wood.each - f.left
      return r
    }
    w.ledger = {blocks: 0, raised: 0, learnt: 0, picked: 0, ticks: 0, got: {}, batches: 0, land: 0, studied: 0, crafts: 0, crafted: {}, made: {}, fees: new Map()}
    // What somebody handed in to a town since the tick before: [its name, what of each]. For a test to say.
    w.brought = []
    let was
    // What the test takes away itself is on nobody's books.
    w.lose = change => { change(); was = undefined }
    w.kill = f => w.lose(() => db.npc.key.update({...db.npc.key.find(f.key), health: 0}))
    w.raze = work => w.lose(() => { for (const s of [...db.townBlocks.iter()]) if (s.work === work.key) db.townBlocks.key.update({...s, state: s.state.replace(/./g, '0')})
      const now = db.townWork.key.find(work.key); db.townWork.key.update({...now, missing: now.total, hurt: 0, stamp: now.stamp + 1n}) })
    /** Most of it is gone, but what was laid first, its floors, stands: ruins somebody may still walk about in. */
    w.wreck = work => w.lose(() => { const now = db.townWork.key.find(work.key), keep = Math.floor(now.total * 0.3); let n = 0
      for (const s of [...db.townBlocks.iter()].filter(s => s.work === work.key).sort((a, b) => a.section - b.section)) db.townBlocks.key.update({...s, state: s.state.replace(/./g, c => n++ < keep ? c : '0')})
      db.townWork.key.update({...now, missing: now.total - keep, stamp: now.stamp + 1n}) })
    /** All of it is there at once, and nobody paid for it: for what comes after it is built. */
    w.raise = work => w.lose(() => { const full = db.townPlan.key.find(work.key).full
      for (let i = 0; i * SECTION < full.length; i++) { const value = {key: work.key + '/' + i, roomId: room, work: work.key, section: i, state: full.slice(i * SECTION, (i + 1) * SECTION)}
        if (db.townBlocks.key.find(value.key)) db.townBlocks.key.update(value); else db.townBlocks.insert(value) }
      const now = db.townWork.key.find(work.key); db.townWork.key.update({...now, missing: 0, hurt: 0, finished: true, stamp: now.stamp + 1n}) })
    w.books = () => {
      const now = read(), L = w.ledger
      if (was && Object.keys(was.towns).length === 2) {
        const due = {}, pay = (name, price) => { for (const [r, n] of Object.entries(price)) due[name][r] -= n }
        for (const {name} of w.sites) { due[name] = Object.fromEntries(RESOURCES.map(r => [r, 0])); due[name].gold += was.towns[name].row.ore - now.towns[name].row.ore }
        for (const [name, load] of w.brought) for (const [r, n] of Object.entries(load)) due[name][r] += n
        // Whoever is there on the first day of a game with beds has eaten, as anybody raised has.
        if (beds) for (const {name} of w.sites) if (!was.towns[name].row.born) for (let n = now.towns[name].row.born; n > 0; n--) { pay(name, w.defOf(name).units.find(u => u.role === 'folk').cost); L.settled = (L.settled ?? 0) + 1 }
        for (const [key, s] of now.blocks) {
          const before = was.blocks.get(key)?.state ?? '', name = s.work.split('/')[1]
          // What stands there on the first day was never built.
          if (before === s.state || !was.blocks.has(key) && (w.natural ? !was.towns[name].row.born : db.townWork.key.find(s.work).index < towns.start.built)) continue
          for (let k = 0; k < s.state.length; k++) if (parseInt(s.state[k], 36) > parseInt(before[k] ?? '0', 36)) {
            const {hits, ...price} = blockOf(towns, now.towns[name].row.index, blocksOf(s.work)[s.section * SECTION + k].id)
            pay(name, price); L.blocks++
          }
        }
        // The ground of whatever was begun, once.
        for (const key of now.works) if (!was.works.has(key) && +key.split('/')[2] >= towns.start.built && !(w.natural && !was.towns[key.split('/')[1]].row.born)) {
          const [, name, index] = key.split('/'), {name: what} = db.townWork.key.find(key), lot = +index >= 1000 && [...db.lot.iter()].find(l => l.town === room + '/' + name && 1000 + 2 * l.n === +index)
          const {width, depth, tileset} = towns.structures[towns.buildings[what]?.structure ?? (what === 'ring' && lot && lot.way.split(',')[3])] ?? {}
          // A lot's paid area follows the actual saved physical bounds, not its primary layout's footprint.
          // All authored variants share one tile size, so derive its area independently from the saved geometry.
          const tile = width && towns.tilesets[tileset].tileSize, area = width && lot ? (lot.maxX - lot.minX + 1) * (lot.maxZ - lot.minZ + 1) / (tile * tile) : width * depth
          if (width && lot) assert(Number.isInteger(area) && area > 0, 'saved lot has a whole positive tile area')
          const price = +index < 1000 ? landOf(towns, laid(name).plan.works[index]) : plus({}, (width ? towns.land?.plot : towns.land?.road) ?? {}, width ? area : new Set(blocksOf(key).map(c => c.x + ',' + c.z)).size)
          pay(name, price); L.land += price.gold
        }
        // A batch goes in at its price, and comes out once, when its time is up.
        const batches = r => new Map([...r.training.values()].filter(o => o.unit.startsWith('make:')).map(o => [o.key, o])), then = batches(was), here = batches(now)
        for (const [key, o] of here) { const b = then.get(key); if (!b || b.until <= w.clock) { pay(o.town.split('/')[1], towns.buildings[o.unit.slice(5)].makes.from); L.batches++ } }
        for (const [key, b] of then) if (b.until <= w.clock) for (const [r, n] of Object.entries(towns.buildings[b.unit.slice(5)].makes.to)) due[b.town.split('/')[1]][r] += n
          else assert.ok(here.has(key), 'a batch is never lost')
        // What somebody makes at a place is paid for once, as they begin, and is there once it is done; back it comes only if the place is gone.
        const recipe = c => { const b = towns.buildings[(db.townWork.key.find(c.work) ?? {}).name ?? w.named.get(c.work)]; return [...b.recipes ?? [], ...b.wares ?? []].find(o => o.name === c.recipe) }
        for (const c of now.crafts.values()) if (c.paid && !was.crafts.get(c.key)?.paid) { pay(c.town.split('/')[1], recipe(c).from); L.crafts++ }
        for (const [key, c] of was.crafts) if (c.paid && !now.crafts.get(key)?.paid) {
          const o = recipe(c), done = c.until && c.until <= w.clock
          assert.ok(done || !db.townWork.key.find(c.work), 'what somebody has begun is never lost: ' + key)
          for (const [r, n] of Object.entries(done ? o.to ?? {} : o.from)) due[c.town.split('/')[1]][r] += n
          if (done) { L.crafted[o.name] = (L.crafted[o.name] ?? 0) + 1; w.finished?.(c, o) }
        }
        for (const t of now.training.values()) if (t.unit.startsWith('study:') && ![...was.training.values()].some(o => o.key === t.key)) {
          const name = t.town.split('/')[1]; pay(name, w.defOf(name).studies.find(s => 'study:' + s.name === t.unit).cost); L.studied++
        }
        // What a building makes to ride is paid for once, as it is begun.
        for (const t of now.training.values()) if (t.unit.startsWith('ride:') && ![...was.training.values()].some(o => o.key === t.key)) {
          const name = t.town.split('/')[1]; pay(name, w.defOf(name).units.find(u => 'ride:' + u.rides?.ridable === t.unit).rides.cost); L.rides = (L.rides ?? 0) + 1
          const kind = t.unit.slice(5); L.made[kind] = (L.made[kind] ?? 0) + 1
        }
        for (const [key, t] of now.training) if (!was.training.has(key) && !/^(make|study|known|scout|ride|ridden):/.test(t.unit)) {
          const name = t.town.split('/')[1], {cost, role} = w.unit(name, t.unit)
          assert.equal(role, 'folk', 'nobody is trained out of nothing')
          // Only a pack that grants relief has somebody for whatever there is to eat.
          const none = towns.folk.relief && !w.people(name, 'worker').length && !w.people(name, 'folk').length
          pay(name, none ? {food: Math.min(cost.food, was.towns[name].has.food)} : cost); L.raised++
        }
        for (const [key, t] of now.hiring) if (t.until && !was.hiring.get(key)?.until) {
          const name = t.town.split('/')[1], {cost, role} = w.unit(name, t.unit), job = key + ' ' + t.unit, n = L.fees.get(job) ?? 0
          assert.ok(!n, 'paid for once: ' + job); L.fees.set(job, 1)
          const least = Object.fromEntries(Object.entries(cost).map(([r, v]) => [r, Math.min(v, was.towns[name].has[r])]))
          pay(name, role === 'worker' && towns.folk.relief ? least : cost); L.learnt++
        }
        for (const [key, g] of now.growth) {
          const [, name, , spot] = key.split('/'), b = was.growth.get(key), lies = spot && w.sites.find(s => s.name === name).deposits.find(d => d.x + ',' + d.z === spot)
          const {each, resource = 'food'} = spot ? towns.deposits[lies.kind] : towns.buildings[db.townWork.key.find(key).name].grows
          if (b && b.left === g.left && b.at === g.at) continue
          const had = b?.left || each
          due[name][resource] += had - g.left; L.got[resource] = (L.got[resource] ?? 0) + had - g.left
          if (!spot) L.picked += had - g.left
        }
        for (const [key, f] of was.folk) if (!now.folk.has(key)) { const d = due[f.town.split('/')[1]]; d.gold -= f.gold; d.wood -= f.wood; if (f.burden.amount) d[f.burden.resource] -= f.burden.amount }
        const all = (r, name) => { const has = {...r.towns[name].has}
          for (const f of r.folk.values()) if (f.town === room + '/' + name) { has.gold += f.gold; has.wood += f.wood; if (f.burden.amount) has[f.burden.resource] += f.burden.amount }
          return has }
        let wood = 0
        for (const {name} of w.sites) {
          const x = all(was, name), y = all(now, name)
          for (const r of RESOURCES) if (r === 'wood') wood += y.wood - x.wood - due[name].wood
            else assert.equal(y[r] - x[r], due[name][r], name + "'s " + r + ' at ' + w.clock)
        }
        assert.equal(wood, now.felled - was.felled, 'wood comes off trees at ' + w.clock)
        L.ticks++
      }
      was = now; w.brought = []
    }
    return w
  }
  return {towns, catalog, check, open, out, COAST, NUMBERS, NATURAL, load: name => require(out + '/check/' + name + '.js')}
}
