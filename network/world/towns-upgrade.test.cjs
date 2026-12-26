// A server with towns in it is published again with other data (townsfolk.ts
// footing). In-memory tables go from one build to the next, as a publish keeps
// them, over what the module's own reducers made of a room in eight minutes:
//   - an edit to the catalog, to prices, people, looks or what a building is
//     made of changes nothing that was laid out, paid for, damaged or stocked,
//     and the towns go on from there with the new data;
//   - buildings put into the order before others are built next, in towns that
//     were begun without them too, on ground still free, and nothing they have
//     moves, whatever they had by then;
//   - towns beside those there were are founded, and what those had stays as and
//     where it was, to the coin; a player who left off where a new one lies comes back there;
//   - a town that no longer lies where it was, or whose blocks the game no
//     longer has, is founded again, and only that one.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-upgrade.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const made = []
function build(change) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-upgrade-'))
  made.push(out)
  const {towns} = require('./fixtures/towns.cjs')(out, change)
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  assert.equal(ts.getPreEmitDiagnostics(program).length, 0)
  program.emit()
  return {out, towns}
}
const load = require('./test-module.cjs')
const copy = v => typeof v === 'object' && v !== null && !v.isEqual && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v
const text = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x)
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}

const first = build(), old = load(first.out)
let clock = 1_000_000n, ticks = 0
function run({api, db, timer}, seconds) {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n
    const camp = db.campClock.roomId.find('alpha')
    if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    for (const [table, turn] of [['attackClock', 'attackTurn'], ['shotClock', 'shotTurn']]) {
      const row = db[table].roomId.find('alpha'); if (row) api[turn](timer(clock), {clock: row})
    }
  }
}
const player = old.client(who)
player.timestamp.microsSinceUnixEpoch = clock
old.api.joinRoom(player, {roomId: 'alpha', intent: 'host'})
run(old, 8 * 60)

// Damage: one block of a finished building gone, another hurt.
const tables = ['town', 'townWork', 'townPlan', 'townSite', 'townBlocks', 'felling', 'training', 'folk']
const farm = [...old.db.townWork.iter()].find(w => w.town === 'alpha/ember' && w.name === 'farm' && w.finished)
assert.ok(farm && [...old.db.townWork.iter()].some(w => !w.finished && w.missing < w.total && w.missing), 'a farm stands, and something is half built')
{
  const {unpackBlocks} = require(first.out + '/check/masonry.js')
  const blocks = unpackBlocks(old.db.townPlan.key.find(farm.key).blocks), high = blocks.map((q, i) => [q.y, i]).sort((a, b) => b[0] - a[0]).map(q => q[1])
  const section = old.db.townBlocks.key.find(farm.key + '/0'), c = [...section.state], [gone, hurt] = high.filter(i => i < c.length && c[i] !== '0')
  c[gone] = '0'; c[hurt] = '1'
  old.db.townBlocks.key.update({...section, state: c.join('')})
  old.db.townWork.key.update({...farm, missing: 1, hurt: 1, stamp: farm.stamp + 1n})
}
const saved = Object.fromEntries(Object.entries(old.db).map(([name, table]) => [name, [...table.iter()].map(copy)]))
const rows = (db, table, town) => text([...db[table].iter()].filter(r => !town || r.key === town || r.town === town || r.key.startsWith(town + '/')).sort((a, b) => a.key < b.key ? -1 : 1))

/** The room as saved, under another build. */
function publish(change, from = saved) {
  const next = build(change), module = load(next.out)
  for (const [name, all] of Object.entries(from)) for (const row of all) module.db[name].insert(copy(row))
  return {...module, towns: next.towns, out: next.out}
}
const worth = db => Object.fromEntries([...db.town.iter()].map(t => {
  const mine = [...db.folk.iter()].filter(f => f.town === t.key)
  return [t.name, {works: t.next, born: t.born, folk: mine.length, raids: t.raids}]
}))
const standing = db => [...db.townBlocks.iter()].reduce((n, s) => n + [...s.state].filter(c => c !== '0').length, 0)
const before = worth(old.db), blocks = standing(old.db), done = []
function keeps(why, change, look) {
  const now = publish(change), {db} = now
  // Who is there is looked at, but nobody acts or pays yet: what one look by itself does to what was saved.
  for (const f of [...db.folk.iter()]) db.folk.key.update({...f, nextAt: clock + 60_000_000n})
  for (const t of [...db.town.iter()]) db.town.key.update({...t, nextAt: clock + 60_000_000n})
  // How a town lies is the same; by which orders is written down.
  const read = t => rows(db, t).replace(/(:\d+):[\d@,]+"/g, '$1"'), was = tables.map(read)
  run(now, 0.5)
  tables.forEach((t, i) => assert.ok(read(t) === was[i], why + ': ' + t + ' is as it was saved'))
  // And they go on: the damage is mended, and more goes up.
  for (const row of saved.folk) db.folk.key.update({...db.folk.key.find(row.key), nextAt: clock})
  for (const row of saved.town) db.town.key.update({...db.town.key.find(row.key), nextAt: clock})
  run(now, 90)
  const after = worth(db)
  for (const name of Object.keys(before)) for (const what of ['works', 'born', 'raids']) assert.ok(after[name][what] >= before[name][what], why + ': ' + name + ' starts over')
  assert.ok(standing(db) > blocks, why + ': building goes on')
  const mended = db.townWork.key.find(farm.key)
  assert.deepEqual([mended.missing, mended.hurt], [0, 0], why + ': the damage is mended')
  assert.ok(db.townPlan.key.find(farm.key).blocks === saved.townPlan.find(p => p.key === farm.key).blocks, why + ': to the blueprint it was built from')
  look?.(now)
  done.push(why)
}
keeps('a catalog edit', (_, catalog) => {
  catalog.definitions[0].boxes[0].rgb ^= 1
  catalog.definitions.push({id: 9001, halfX: 0, halfZ: 0, solidHeight: 0, boxes: [], shape: 'block', height: 1, rgb: 9})
})
// Other prices and strengths, people in another order with a new one among them, another look.
keeps('other prices, people and looks', ({towns}, catalog) => {
  const wall = catalog.definitions.find(d => d.id === 701)
  catalog.definitions.push({...wall, id: 9001, rgb: 9})
  for (const b of Object.values(towns.blocks)) b.hits += 2
  for (const t of towns.towns) {
    t.units.reverse()
    t.units.unshift({...t.units[0], creature: t.name + '-guard'})
    for (const u of t.units) u.cost.gold = (u.cost.gold ?? 0) + 5
  }
  towns.towns[0].paint = {701: 9001}
}, ({db}) => {
  for (const f of saved.folk) { const now = db.folk.key.find(f.key); if (now) assert.equal(db.npc.key.find(f.key).creature, now.unit, 'everyone keeps their trade') }
})
// Walls of houses with a ledge from now on, and a new building with beams too: what stands stays as it was built, what is begun next has them.
keeps('ledges on the walls and beams in the rooms', ({towns}, catalog) => {
  const fresh = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ledges-and-beams.json'), 'utf8'))
  for (const o of fresh.objects) if (!catalog.definitions.some(d => d.id === o.id)) { catalog.definitions.push(o); towns.blocks[o.id] = {wood: 1, hits: 3} }
  Object.assign(towns.tilesets, fresh.tilesets); Object.assign(towns.structures, fresh.structures)
  const {solid} = towns.tilesets.town.frames.house
  towns.tilesets.town.frames.house.solid = solid.map(column => [...column.slice(0, 3), 720])
  towns.buildings.hut = {structure: 'hut'}; towns.order.push('hut', 'farm')
}, now => {
  const {db, out} = now, {unpackBlocks} = require(out + '/check/masonry.js'), {shapeOf} = require(out + '/check/survey.js')
  const works = name => [...db.townWork.iter()].filter(w => w.town === 'alpha/ember' && w.name === name), plan = w => unpackBlocks(db.townPlan.key.find(w.key).blocks)
  const rich = () => db.town.key.update({...db.town.key.find('alpha/ember'), gold: 5000, wood: 5000, raidAt: clock + 3_600_000_000n, raidUntil: 0n})
  const until = (what, when) => { for (let m = 0; !when(); m++) { assert.ok(m < 60, what); rich(); run(now, 20) } }
  until('the hut goes up', () => works('hut')[0]?.finished)
  until('and a farm after it', () => works('farm').some(w => w.finished && w.index > works('hut')[0].index))
  for (const w of [...works('hut'), ...works('farm')]) {
    const old = saved.townPlan.find(p => p.key === w.key), ledged = plan(w).filter(c => shapeOf(c.id).ledge)
    if (old) assert.ok(!ledged.length && old.blocks === db.townPlan.key.find(w.key).blocks, 'the old ones have none'); else assert.ok(ledged.length > 20, w.name + ' has them')
  }
  // One of each knocked out is put back, as any block.
  const hut = works('hut')[0], blocks = plan(hut), {SECTION} = require(out + '/check/masonry.js'), hits = i => db.townBlocks.key.find(hut.key + '/' + Math.floor(i / SECTION)).state[i % SECTION]
  const lost = [blocks.findIndex(c => shapeOf(c.id).ledge), blocks.findIndex(c => shapeOf(c.id).beam)]
  for (const i of lost) {
    assert.ok(i >= 0 && hits(i) !== '0')
    const row = db.townBlocks.key.find(hut.key + '/' + Math.floor(i / SECTION)), state = [...row.state]; state[i % SECTION] = '0'
    db.townBlocks.key.update({...row, state: state.join('')})
  }
  db.townWork.key.update({...hut, missing: 2, stamp: hut.stamp + 1n})
  until('both are mended', () => !works('hut')[0].missing)
  for (const i of lost) assert.notEqual(hits(i), '0')
})
keeps('more to build after the rest', ({towns}) => { towns.order.push('farm') })

// New buildings that come before others, and that archers need from now on.
const trades = towns => {
  towns.former = [towns.order]
  Object.assign(towns.buildings, {mill: {structure: 'farm', needs: ['farm'], takes: ['wood']}, smith: {structure: 'barracks', needs: ['mill']}})
  towns.order = ['hall', 'farm', 'mill', 'smith', 'barracks', 'farm', 'ring']
  for (const t of towns.towns) for (const u of t.units) if (u.creature.endsWith('-archer')) u.needs = ['mill']
}
keeps('new buildings before the rest', ({towns}) => trades(towns), now => {
  const {db} = now, town = name => db.town.key.find('alpha/' + name), work = (name, what) => [...db.townWork.iter()].find(w => w.town === 'alpha/' + name && w.name === what)
  const archers = name => [...db.folk.iter()].filter(f => f.town === 'alpha/' + name && f.unit === name + '-archer')
  const names = Object.keys(before), had = saved.townWork.length
  for (const n of names) assert.match(town(n).plan, new RegExp(`:0@${before[n].works}$`), 'it is written down what it was begun by')
  // Until its own mill has stood a town trains archers as it did; they are told apart by who is new.
  const known = new Set(saved.folk.map(f => f.key)), trained = new Set()
  for (let m = 0; m < 60 && !names.every(n => work(n, 'smith')?.finished); m++) {
    for (const n of names) {
      if (!work(n, 'mill')?.finished) for (const f of archers(n)) { if (!known.has(f.key)) trained.add(n); db.npc.key.update({...db.npc.key.find(f.key), health: 0}) }
      db.town.key.update({...town(n), gold: 5000, wood: 5000, warGold: 500, warWood: 500, raidAt: clock + 3_600_000_000n, raidUntil: 0n})
    }
    run(now, 20)
  }
  assert.deepEqual([...trained].sort(), [...names].sort(), 'archers go on without the mill until it stands')
  const {unpackBlocks} = require(now.out + '/check/masonry.js')
  for (const n of names) {
    const all = [...db.townWork.iter()].filter(w => w.town === 'alpha/' + n).sort((a, b) => a.index - b.index), fresh = all.slice(before[n].works).map(w => w.name)
    assert.deepEqual(fresh.filter(w => w !== 'road' && w !== 'ring').slice(0, 2), ['mill', 'smith'], n + ' builds what is new next: ' + fresh)
    const at = new Map()
    for (const w of all) for (const q of unpackBlocks(db.townPlan.key.find(w.key).blocks)) {
      const k = q.x + ',' + q.y + ',' + q.z, there = at.get(k)
      assert.ok(!there || there === w.key, `no block of ${w.name} is where ${there} has one`); at.set(k, w.key)
    }
  }
  assert.equal([...db.townPlan.iter()].filter(p => saved.townPlan.some(o => o.key === p.key && o.blocks === p.blocks)).length, had, 'all it had is as it was')
  // Then its archers need it like anybody's.
  const mill = work('ember', 'mill')
  for (const s of [...db.townBlocks.iter()]) if (s.work === mill.key) db.townBlocks.key.update({...s, state: s.state.replace(/./g, '0')})
  db.townWork.key.update({...mill, missing: mill.total, hurt: 0, stamp: clock + 1n})
  for (const f of archers('ember')) db.npc.key.update({...db.npc.key.find(f.key), health: 0})
  for (const r of [...db.training.iter()]) db.training.key.delete(r.key)
  db.town.key.update({...town('ember'), gold: 0, wood: 0, warGold: 500, warWood: 500}); run(now, 20)
  assert.equal(archers('ember').length, 0, 'without its mill none comes')
  // And the next version with another order still: that is written down after the first.
  const again = publish(({towns}) => { trades(towns); towns.former.push(towns.order); towns.order = ['hall', 'farm', 'store', 'mill', 'smith', 'barracks', 'farm', 'ring']; towns.buildings.store = {structure: 'farm'} },
    Object.fromEntries(Object.entries(db).map(([name, table]) => [name, [...table.iter()].map(copy)])))
  const laid = rows(db, 'townPlan'), next = Object.fromEntries(names.map(n => [n, town(n).next]))
  run(again, 0.5)
  assert.ok(rows(again.db, 'townPlan') === laid, 'nothing it had moves this time either')
  for (const n of names) assert.match(again.db.town.key.find('alpha/' + n).plan, new RegExp(`:0@${before[n].works},1@${next[n]}$`))
})

// Whatever a town had by the time an order changed: on many seeds, the rest of
// it is laid by today's round that, clear of it, and every door is on a road
// that reaches the hall by then.
{
  const {out, towns} = build(({towns}) => trades(towns)), {planTown} = require(out + '/check/towns.js'), tile = Object.values(towns.tilesets)[0].tileSize
  let cuts = 0, both = 0
  for (let seed = 1; seed <= 12; seed++) {
    const by = {wood: {x: -40, z: 30 * seed % 120}, gold: {x: 160, z: 40}}, front = seed & 3
    const first = planTown({...towns, order: towns.former[0], former: undefined}, seed, front, by).works
    for (let until = 1; until <= first.length; until++) {
      const plan = planTown(towns, seed, front, by, [{order: 0, until}]), taken = new Map(), road = new Set()
      assert.deepEqual(plan.works.slice(0, until), first.slice(0, until), 'what it had lies where it did'); cuts++
      if (['mill', 'smith'].every(n => plan.works.some(w => w.name === n))) both++
      assert.deepEqual(plan.late, ['mill', 'smith'])
      for (const [i, w] of plan.works.entries()) {
        const s = towns.structures[w.structure], odd = w.turns & 1, cells = w.cells ?? []
        if (s) for (let x = 0; x < (odd ? s.depth : s.width) * tile; x++) for (let z = 0; z < (odd ? s.width : s.depth) * tile; z++) cells.push({x: w.tx * tile + x, z: w.tz * tile + z})
        for (const c of cells) { const k = c.x + ',' + c.z, was = taken.get(k); assert.ok(!was || was === 'ring' && w.name === 'ring', `seed ${seed} after ${until}: ${w.name} over ${was}`); taken.set(k, w.name) }
        if (w.cells) for (const c of w.cells) road.add(c.x + ',' + c.z)
        if (!w.front || w.name === 'hall') continue
        const goal = plan.works.find(w => w.name === 'hall').front, seen = new Set([w.front.x + ',' + w.front.z]), queue = [w.front]
        for (const c of queue) for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
          const k = (c.x + dx) + ',' + (c.z + dz); if (road.has(k) && !seen.has(k)) { seen.add(k); queue.push({x: c.x + dx, z: c.z + dz}) }
        }
        assert.ok(seen.has(goal.x + ',' + goal.z), `seed ${seed} after ${until}: work ${i}, ${w.name}, is on the road`)
      }
    }
  }
  assert.ok(both > cuts * .9, `there is nearly always room: ${both} of ${cuts}`)
  done.push(`both new buildings fit in ${both} of ${cuts} towns stopped anywhere`)
}

// And where there isn't room for it all: what the order before still had to come is not crowded out
// by what is new, as long as the game says so (keeps), and a town laid out before it did keeps its plan.
{
  const {out, towns} = build(({towns}) => {
    towns.buildings.keep = {structure: 'hall', needs: ['barracks']}
    towns.former = [['hall', 'farm', 'barracks', 'farm', 'ring', 'ring', 'keep']]
    towns.order = ['hall', 'farm', ...Array(9).fill('farm'), 'barracks', 'ring', 'keep']
  }), {planTown, checkTowns} = require(out + '/check/towns.js')
  const names = p => p.works.map(w => w.name), text = p => JSON.stringify(p.works), by = {wood: {x: -40, z: 30}, gold: {x: 160, z: 40}}
  const kept = {...towns, keeps: 1}, last = [...towns.order, 'farm', 'farm', 'keep'], next = {...towns, former: [...towns.former, towns.order], order: last}
  let stops = 0, crowded = 0
  for (let seed = 1; seed <= 12; seed++) {
    const front = seed & 3, first = planTown({...towns, order: towns.former[0], former: undefined}, seed, front, by).works
    for (let until = 1; until <= first.length; until++) {
      const past = [{order: 0, until}], plain = planTown(towns, seed, front, by, past), plan = planTown(kept, seed, front, by, past)
      assert.deepEqual(plan.works.slice(0, until), first.slice(0, until), 'what it had lies where it did')
      assert.ok(names(plan).includes('keep'), `seed ${seed} after ${until}: it still has its keep`)
      stops++; if (!names(plain).includes('keep')) crowded++
      // The version after: whoever was laid out without this goes on without, whoever had it has the same ground.
      const had = Math.min(until + 6, plan.works.length), then = [...past, {order: 1, until: had}]
      assert.equal(text({works: planTown({...next, keeps: 2}, seed, front, by, then).works.slice(0, had)}), text({works: plain.works.slice(0, had)}), 'laid out before keeps')
      const again = planTown({...next, keeps: 1}, seed, front, by, then)
      assert.equal(text({works: again.works.slice(0, had)}), text({works: plan.works.slice(0, had)}), 'laid out with keeps')
      assert.ok(names(again).includes('keep'));
    }
  }
  assert.ok(crowded > stops / 10, `it does get crowded: ${crowded} of ${stops}`)
  const shapes = require(out + '/check/survey.js').shapeOf
  for (const n of [0, 2, 1.5]) assert.throws(() => checkTowns({...towns, keeps: n}, () => true, shapes, () => true), /keeps must be the number of an order/)
  done.push(`${crowded} of ${stops} crowded towns keep room for what they still had to build`)
}

// A kind of people the game no longer has goes; the rest stay.
{
  const now = publish(({towns}) => { for (const t of towns.towns) t.units = t.units.filter(u => !u.creature.endsWith('-archer')) })
  run(now, 1)
  const gone = saved.folk.filter(f => f.unit.endsWith('-archer'))
  assert.ok([...now.db.folk.iter()].every(f => !f.unit.endsWith('-archer')) && gone.every(f => !now.db.npc.key.find(f.key)))
  assert.ok(rows(now.db, 'townPlan') === rows(old.db, 'townPlan'), 'nothing they built goes with them')
}
// Before it had towns the game had a camp here: its members go, and nobody else does.
{
  const now = publish(() => {}), {db} = now, f = saved.folk[0], key = 'alpha/camp:old#1'
  db.npc.insert({...copy(saved.npc.find(n => n.key === f.key)), key, spawn: 'camp:old#1', creature: 'old-fighter'})
  db.npcBody.insert({...copy(saved.npcBody.find(b => b.key === f.key)), key})
  db.campUnit.insert({key, roomId: 'alpha', camp: 'old', kind: 0, foe: '', fx: 0, fz: 0, wx: 0, wz: 0, thinkAt: 0n, loot: 0n, lootAt: 0n})
  run(now, 0.5)
  assert.ok(!db.campUnit.key.find(key) && !db.npc.key.find(key) && !db.npcBody.key.find(key), 'nobody is left of a camp the game no longer has')
  assert.ok(saved.folk.every(o => db.folk.key.find(o.key)), 'and the townspeople stay')
}
// Homes, jobs and food (jobs.ts) come to towns that trained their people before: whoever has a trade keeps
// it, nobody goes hungry, and from now on whoever is new was raised in a home, for food, and took a job.
keeps('homes and jobs', ({towns}) => {
  towns.former = [towns.order]
  towns.buildings = {
    hall: {structure: 'hall', homes: 4}, farm: {structure: 'farm', grows: {each: 60, again: 60}}, house: {structure: 'farm', homes: 8},
    barracks: {structure: 'barracks', needs: ['farm']}}
  towns.order = ['hall', 'farm', 'house', 'barracks', 'farm', 'house', 'ring']
  towns.folk = {start: 1, hands: 4, near: 120, idle: 2}
  towns.start.metal = 60
  for (const t of towns.towns) {
    for (const u of t.units) if (u.role === 'soldier') u.cost.metal = 10
    t.units.push({creature: t.name + '-folk', role: 'folk', at: 'hall', cost: {food: 30}, seconds: 12, equipment: '', health: 2, pace: 0.8},
      {creature: t.name + '-militia', role: 'militia', at: 'barracks', cost: {gold: 30, wood: 20}, seconds: 8, equipment: 'sword', health: 3, places: 4})
  }
}, now => {
  const {db} = now, folk = n => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && db.npc.key.find(f.key)?.health)
  const names = Object.keys(before), known = new Map(saved.folk.map(f => [f.key, f.unit])), workers = n => folk(n).filter(f => f.unit === n + '-worker').length
  const look = () => { for (const n of names) for (const f of folk(n)) {
    if (known.has(f.key)) { if (known.get(f.key) !== n + '-folk') assert.equal(f.unit, known.get(f.key), 'everyone keeps their trade') }
    else assert.equal(f.unit, n + '-folk', 'whoever is new has no job yet')
    known.set(f.key, f.unit)
  } }
  const go = (seconds, yes) => { for (let i = 0; i < seconds * 2; i++) { run(now, 0.5); look(); if (yes()) return true } return false }
  assert.ok(go(20 * 60, () => names.every(n => [...db.townWork.iter()].some(w => w.town === 'alpha/' + n && w.name === 'house' && w.finished))), 'both build homes')
  for (const n of names) for (const f of folk(n).filter(f => f.unit === n + '-worker').slice(0, 3)) db.npc.key.update({...db.npc.key.find(f.key), health: 0})
  const born = worth(db), had = names.map(workers)
  assert.ok(go(20 * 60, () => names.every((n, i) => worth(db)[n].born > born[n].born && workers(n) >= Math.min(now.towns.workers, had[i] + 1))), 'and raise who is missing: ' + text(worth(db)))
})

// Two more towns come to a world that was begun with two: those two stay where they lie, with the walls
// and holes, the stores, the people and the stumps they had, and the new ones are founded beside them.
{
  const stage = require('./fixtures/towns.cjs'), names = Object.keys(before), added = ['reef', 'moor'], why = 'two more towns: '
  const from = Object.fromEntries(Object.entries(saved).map(([t, all]) => [t, all.map(copy)]))
  assert.ok(from.town.every(t => t.gold + t.wood > 0) && from.felling.length && from.folk.length > 8, 'there are stores, people and stumps to lose')
  from.town.forEach((t, i) => Object.assign(t, {gold: 311 + i, wood: 207 + i, warGold: 90 + i, warWood: 45 + i}))
  from.townStock.push(...names.map((n, i) => ({key: `alpha/${n}/stock/metal`, roomId: 'alpha', town: 'alpha/' + n, resource: 'metal', amount: 17 + i, war: 5})))
  const now = publish(({towns}) => stage.more(towns, ...added), from), {db, api} = now, sites = require(now.out + '/check/survey.js').townsOf(parseInt(from.town[0].plan)).map(t => t.site)
  const hold = at => { for (const t of ['folk', 'town']) for (const {key} of from[t]) { const row = db[t].key.find(key); if (row) db[t].key.update({...row, nextAt: at}) } }
  hold(clock + 60_000_000n)
  const kept = [...tables, 'townStock', 'burden', 'npc'], theirs = r => added.some(n => (r.key + '/').startsWith(`alpha/${n}/`) || r.town === 'alpha/' + n || r.key.startsWith(`alpha/town:${n}#`))
  const mine = t => text([...db[t].iter()].filter(r => !theirs(r)).sort((a, b) => a.key < b.key ? -1 : 1)), was = kept.map(mine)
  const places = () => text(from.npcBody.map(b => { const {x, z} = db.npcBody.key.find(b.key); return [b.key, x, z] })), stood = places()
  // One look by itself, before anybody acts or pays.
  run(now, 0.5)
  kept.forEach((t, i) => assert.ok(mine(t) === was[i], why + t + ' of the first two is as it was saved'))
  assert.ok(places() === stood, why + 'everybody stands where they stood')
  assert.deepEqual([...db.town.iter()].map(t => t.name), [...names, ...added])
  // A player whose saved place is the middle of what is now a town comes back there, on its ground, and walks on.
  const middle = {x: sites[2].x + sites[2].size / 2, z: sites[2].z + sites[2].size / 2}, a = now.client(who), at = c => { c.timestamp.microsSinceUnixEpoch = clock; return c }
  api.leave(at({...a, connectionId: player.connectionId, sender: player.sender})); db.lastTile.identity.update({...db.lastTile.identity.find(who), ...middle})
  const back = at(now.client(who)); api.joinRoom(back, {roomId: 'alpha', intent: 'resume'})
  const me = () => db.player.identity.find(who), came = {...me()}
  assert.ok(Math.hypot(came.x - middle.x, came.z - middle.z) < 12 && Math.abs(db.motion.identity.find(who).y - sites[2].base) < 1.5, why + 'a player comes back to where they were: ' + text([came, middle, db.motion.identity.find(who).y]))
  for (let i = 1; i <= 40; i++) { clock += 50_000n; at(back); api.walkIntent(back, {sequence: i, mx: 1000, mz: 0}) }
  assert.ok(Math.hypot(me().x - came.x, me().z - came.z) > 3, why + 'and walks on')
  assert.ok([...db.chunk.iter()].filter(c => c.roomId === 'alpha').every(c => JSON.parse(c.payload).towns === 4), why + 'the ground they see is today\'s')
  // Then all four go on: the damage is mended, and more goes up in each.
  hold(clock)
  run(now, 90)
  const after = worth(db), mended = db.townWork.key.find(farm.key)
  for (const n of names) for (const what of ['works', 'born', 'raids']) assert.ok(after[n][what] >= before[n][what], why + n + ' starts over')
  assert.deepEqual([mended.missing, mended.hurt], [0, 0], why + 'the damage is mended')
  assert.ok(db.townPlan.key.find(farm.key).blocks === from.townPlan.find(p => p.key === farm.key).blocks, why + 'to the blueprint it was built from')
  for (const n of added) assert.ok(after[n].works > 1 && after[n].folk >= now.towns.start.workers && db.townStock.key.find(`alpha/${n}/stock/metal`)?.amount !== 17, `${why}${n} gets going: ${text(after[n])}`)
  done.push('two more towns')
}

// Where a town lies, or what its blocks are, changed: founded again, with what a town starts with.
function refounds(why, change, which) {
  const now = publish(change), {db, towns} = now, names = towns.towns.map(t => t.name)
  run(now, 0.5)
  assert.deepEqual([...db.town.iter()].map(t => t.name).sort(), [...names].sort())
  for (const t of tables.slice(1)) for (const r of t === 'felling' ? [] : db[t].iter()) assert.ok(names.some(n => r.key.startsWith('alpha/' + n + '/') || r.town === 'alpha/' + n), why + ': nothing is left of another')
  for (const name of names) {
    const town = 'alpha/' + name
    if (which.includes(name)) assert.ok(worth(db)[name].works <= 2 && db.town.key.find(town).raids === 0, why + ': ' + name + ' is founded again')
    else for (const t of ['townPlan', 'townSite']) assert.ok(rows(db, t, town) === rows(old.db, t, town), why + ': ' + name + ' stays')
  }
  run(now, 30)
  for (const name of names) assert.ok([...db.folk.iter()].some(f => f.town === 'alpha/' + name), why + ': ' + name + ' lives')
  done.push(why)
}
refounds('towns further off', ({towns}) => { towns.distance = {min: 190, max: 230} }, ['ember', 'tide'])
refounds('one town under another name', ({towns}) => { towns.towns[1].name = 'reef' }, ['reef'])
refounds('a block the game no longer has', ({towns}, catalog) => {
  // The banner, under a new number.
  const banner = catalog.definitions.find(d => d.id === 716), swap = JSON.stringify([towns.tilesets, towns.structures, towns.blocks]).replace(/\b716\b/g, '9001')
  banner.id = 9001;
  [towns.tilesets, towns.structures, towns.blocks] = JSON.parse(swap)
}, ['ember', 'tide'])
for (const out of made) fs.rmSync(out, {recursive: true, force: true})
console.log('towns upgrade: kept or founded again as they should be: ' + done.join('; '))
