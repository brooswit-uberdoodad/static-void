// The towns of fixtures/towns.cjs as towns with townsfolk, running in memory:
// homes raise people for food, the farms grow it, and the buildings give them
// their jobs. change(pack, catalog) edits the data first. coast: on the two
// coast worlds instead, so rooms alpha and beta each stand on one. metal: what
// they begin with of it, for guards and soldiers; without, there are only militia.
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

const COAST = [21, 4242]
/** The data: two homes to live in besides the hall, and wooden clubs for whoever holds the town. */
function homely(pack, metal) {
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
    // Metal is only what a town begins with, until there is a way to smelt some.
    if (metal) town.units.push(
      {creature: n + '-guard', role: 'guard', at: 'barracks', cost: {gold: 50, metal: 10}, seconds: 10, equipment: 'sword', health: 4, places: 2, rest: 1},
      {creature: n + '-fighter', role: 'soldier', at: 'barracks', cost: {gold: 60, metal: 20}, seconds: 10, equipment: 'sword', health: 4, share: 2, rest: 0.6})
  }
}

module.exports = function stageHomes({coast, metal, change} = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'homes-'))
  process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
  const {towns, catalog} = require('./towns.cjs')(out, (pack, tiles) => {
    if (coast) {
      pack.seeds = [...COAST, ...pack.seeds]
      pack.terrain.profile = {name: 'coast-to-summit', version: 1, seeds: COAST, view: {default: 512, max: 768}}
    }
    homely(pack, metal); change?.(pack, tiles)
  })
  const names = ['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'ledger', 'jobs']
  const program = ts.createProgram(names.map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  const {SECTION, unpackBlocks} = require(out + '/check/masonry.js'), {blockOf, checkTowns} = require(out + '/check/towns.js')
  const {RESOURCES} = require(out + '/check/ledger.js')
  const objects = new Map(catalog.definitions.map(o => [o.id, o]))
  const shapeOf = id => { const o = objects.get(id); return o?.shape && {shape: o.shape, height: o.height ?? 1, climb: o.climb} }
  const check = def => checkTowns(def, id => objects.has(id), shapeOf, id => !!objects.get(id) && !shapeOf(id) && objects.get(id).solidHeight > 0)

  /** One room, by itself: its own tables, its own clock and its own dice. */
  function open(room, dice = 2463534242) {
    const m = require('../test-module.cjs')(out), {db, api} = m
    const w = {...m, room, clock: 1_000_000n}
    let roll = dice | 0, ticks = 0
    const next = () => { roll ^= roll << 13; roll ^= roll >>> 17; roll ^= roll << 5; return (roll >>> 0) / 4294967296 }
    w.host = m.client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
    w.host.timestamp.microsSinceUnixEpoch = w.clock
    api.joinRoom(w.host, {roomId: room, intent: 'host'})
    w.seed = db.roomSeed.roomId.find(room)?.seed ?? m.survey.seedFor(room, 0)
    w.sites = m.survey.townsOf(w.seed)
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
      assert.ok(Math.min(t.gold, t.wood, t.warGold, t.warWood) >= 0, name + ' is never in debt')
      return has
    }
    const plans = new Map(), blocksOf = work => { if (!plans.has(work)) plans.set(work, unpackBlocks(db.townPlan.key.find(work).blocks)); return plans.get(work) }
    const read = () => {
      const r = {towns: {}, blocks: new Map(), training: new Map(), hiring: new Map(), folk: new Map(), felled: 0, growth: new Map()}
      for (const {name} of w.sites) if (w.town(name)) r.towns[name] = {row: {...w.town(name)}, has: w.stores(name)}
      for (const s of db.townBlocks.iter()) r.blocks.set(s.key, {...s})
      for (const t of db.training.iter()) r.training.set(t.key + '@' + t.until, {...t})
      for (const t of db.hiring.iter()) r.hiring.set(t.key, {...t})
      for (const g of db.growth.iter()) r.growth.set(g.key, {...g})
      for (const f of db.folk.iter()) r.folk.set(f.key, {...f, burden: {...db.burden.key.find(f.key) ?? {amount: 0}}})
      for (const f of db.felling.iter()) r.felled += towns.wood.each - f.left
      return r
    }
    w.ledger = {blocks: 0, raised: 0, learnt: 0, picked: 0, ticks: 0, fees: new Map()}
    let was
    // What the test takes away itself is on nobody's books.
    w.lose = change => { change(); was = undefined }
    w.kill = f => w.lose(() => db.npc.key.update({...db.npc.key.find(f.key), health: 0}))
    w.raze = work => w.lose(() => { for (const s of [...db.townBlocks.iter()]) if (s.work === work.key) db.townBlocks.key.update({...s, state: s.state.replace(/./g, '0')})
      const now = db.townWork.key.find(work.key); db.townWork.key.update({...now, missing: now.total, hurt: 0, stamp: now.stamp + 1n}) })
    w.books = () => {
      const now = read(), L = w.ledger
      if (was && Object.keys(was.towns).length === 2) {
        const due = {}, pay = (name, price) => { for (const [r, n] of Object.entries(price)) due[name][r] -= n }
        for (const {name} of w.sites) { due[name] = Object.fromEntries(RESOURCES.map(r => [r, 0])); due[name].gold += was.towns[name].row.ore - now.towns[name].row.ore }
        for (const [key, s] of now.blocks) {
          const before = was.blocks.get(key)?.state ?? '', name = s.work.split('/')[1]
          // What stands there on the first day was never built.
          if (before === s.state || !was.blocks.has(key) && db.townWork.key.find(s.work).index < towns.start.built) continue
          for (let k = 0; k < s.state.length; k++) if (parseInt(s.state[k], 36) > parseInt(before[k] ?? '0', 36)) {
            const {hits, ...price} = blockOf(towns, now.towns[name].row.index, blocksOf(s.work)[s.section * SECTION + k].id)
            pay(name, price); L.blocks++
          }
        }
        for (const [key, t] of now.training) if (!was.training.has(key)) {
          const name = t.town.split('/')[1], {cost, role} = w.unit(name, t.unit)
          assert.equal(role, 'folk', 'nobody is trained out of nothing')
          // Only a pack that grants relief has somebody for whatever there is to eat.
          const none = towns.folk.relief && !w.people(name, 'worker').length && !w.people(name, 'folk').length
          pay(name, none ? {food: Math.min(cost.food, was.towns[name].has.food)} : cost); L.raised++
        }
        for (const [key, t] of now.hiring) if (t.until && !was.hiring.get(key)?.until) {
          const name = t.town.split('/')[1], {cost, role} = w.unit(name, t.unit), n = L.fees.get(key) ?? 0
          assert.ok(!n, 'paid for once: ' + key); L.fees.set(key, 1)
          const least = Object.fromEntries(Object.entries(cost).map(([r, v]) => [r, Math.min(v, was.towns[name].has[r])]))
          pay(name, role === 'worker' && towns.folk.relief ? least : cost); L.learnt++
        }
        for (const [key, g] of now.growth) {
          const name = key.split('/')[1], work = db.townWork.key.find(key), each = towns.buildings[work.name].grows.each, b = was.growth.get(key)
          if (b && b.left === g.left && b.at === g.at) continue
          const had = b?.left || each
          due[name].food += had - g.left; L.picked += had - g.left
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
      was = now
    }
    return w
  }
  return {towns, catalog, check, open, out, COAST}
}
