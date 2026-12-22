// A server with towns in it is published again with other data (townsfolk.ts
// footing). In-memory tables go from one build to the next, as a publish keeps
// them, over what the module's own reducers made of a room in eight minutes:
//   - an edit to the catalog, to prices, people, looks or what a building is
//     made of changes nothing that was laid out, paid for, damaged or stocked,
//     and the towns go on from there with the new data;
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
const copy = v => typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v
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
function publish(change) {
  const next = build(change), module = load(next.out)
  for (const [name, all] of Object.entries(saved)) for (const row of all) module.db[name].insert(copy(row))
  return {...module, towns: next.towns}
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
  const was = tables.map(t => rows(db, t))
  run(now, 0.5)
  tables.forEach((t, i) => assert.ok(rows(db, t) === was[i], why + ': ' + t + ' is as it was saved'))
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
keeps('more to build after the rest', ({towns}) => { towns.order.push('farm') })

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
