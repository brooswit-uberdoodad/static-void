// A town that would lie in the sea (towns.ts townSites, `ashore`). On some coasts
// the least rough ground for one of the first two is the sea floor, where nobody
// can stand: world 221732 has one eleven cells down.
//   1. Where they lie. Without `ashore` all is as it always was. With it the one
//      in the sea goes to dry land, a walk from the other, with its forest and
//      its mine; every other town stays, however many a game has, and so does
//      every chunk of a seed with none in the sea.
//   2. The module's real reducers over in-memory tables: nobody is ever born in
//      the sea. The same room as saved, published again without `ashore`, stays as
//      it is; with it that town is founded on land and its people bring in gold and wood.
//      In a saved room of four the other three keep all they own, to the last block and coin.
//   3. The check every game's pack goes through (generation.test.cjs), over the
//      engine's sample world with these towns on 221732 and on a seed that keeps its own.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-ashore.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const ts = require('typescript')
const stage = require('./fixtures/towns.cjs'), load = require('./test-module.cjs')

const made = []
function build(change) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-ashore-'))
  made.push(out)
  const {towns} = stage(out, pack => {
    pack.terrain.profile = {name: 'coast-to-summit', version: 1, view: {default: 512, max: 768}}
    pack.seeds = [221732]
    change?.(pack)
  })
  const program = ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  assert.equal(ts.getPreEmitDiagnostics(program).length, 0)
  program.emit()
  return {out, towns, survey: require(out + '/check/survey.js')}
}
const land = ({towns}) => { towns.ashore = towns.towns.length }, four = ({towns}) => stage.more(towns, 'reef', 'moor')
const plain = build(), ashore = build(land), many = build(four), more = build(p => { four(p); land(p) }), added = build(p => { land(p); four(p) })
const sitesOf = (b, seed) => b.survey.townsOf(seed).map(t => t.site)

// ---- 1. Where they lie ----
const middle = s => ({x: s.x + s.size / 2, z: s.z + s.size / 2}), box = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))
/** What a walk from the origin gets to, in steps of three cells over the towns' levelled ground: another reckoning than the game's. */
function walk(survey, seed, sites) {
  const step = 3, o = Math.floor(460 / step), wide = 2 * o + 1, tall = new Float32Array(wide * wide), sea = survey.landAt(seed, 0, 0).sea
  for (let i = 0; i < wide; i++) for (let j = 0; j < wide; j++) {
    const at = {x: (i - o) * step, z: (j - o) * step}, h = survey.landAt(seed, at.x, at.z).height
    let to = h <= sea + 0.3 ? NaN : h
    for (const s of sites) { const past = box(middle(s), at) - s.size / 2 - 4; if (past < 12) to = past <= 0 ? s.base : s.base + (h - s.base) * past / 12 }
    tall[i * wide + j] = to
  }
  const of = (x, z) => (Math.round(x / step) + o) * wide + Math.round(z / step) + o, todo = [of(0, 0)], seen = new Uint8Array(wide * wide)
  seen[todo[0]] = 1
  while (todo.length) {
    const k = todo.pop(), i = Math.floor(k / wide), j = k % wide
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = (i + a) * wide + j + b
      if (i + a < 0 || j + b < 0 || i + a >= wide || j + b >= wide || seen[n] || !(Math.abs(tall[n] - tall[k]) <= step * 1.2)) continue
      seen[n] = 1; todo.push(n)
    }
  }
  /** Somewhere within a few cells of it. */
  return (at, r) => { for (let x = -r; x <= r; x += step) for (let z = -r; z <= r; z += step) if (seen[of(at.x + x, at.z + z)]) return true; return false }
}
const NAMES = ['ember', 'tide'], chunkAt = (b, seed, s) => b.survey.materialize('alpha', seed, Math.floor(middle(s).x / 16), Math.floor(middle(s).z / 16))
for (const [seed, sunk] of [[221732, 0], [293003, 1], [459302, 1]]) {
  const was = sitesOf(plain, seed), now = sitesOf(ashore, seed), all = sitesOf(added, seed), why = seed + ': ', sea = plain.survey.landAt(seed, 0, 0).sea
  assert.ok(was[sunk].base <= sea - 1 && was[1 - sunk].base > sea, why + NAMES[sunk] + ' lies in the sea, and only it')
  assert.deepEqual(all.map(s => s.def), [0, 1, 2, 3], why + 'nobody is left out')
  assert.deepEqual(now[1 - sunk], was[1 - sunk], why + 'the other stays')
  const fourth = sitesOf(more, seed)
  assert.ok(fourth[sunk].base > sea && fourth.length === 4, why + 'on land in a world that had four')
  assert.deepEqual(fourth.filter(s => s.def !== sunk), sitesOf(many, seed).filter(s => s.def !== sunk), why + 'where the other three stay')
  assert.deepEqual(all.slice(0, 2), now, why + 'and both lie there whatever a game adds since')
  const there = walk(plain.survey, seed, all)
  for (const [i, s] of now.entries()) {
    const m = middle(s), [dx, dz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][s.front], r = s.size / 2 + 18
    assert.ok(s.base > sea, why + NAMES[i] + ' lies on land')
    assert.ok(there({x: m.x + dx * r, z: m.z + dz * r}, 0), why + 'a walk to the gate of ' + NAMES[i])
    for (const what of ['forest', 'mine']) assert.ok(there(s[what], 6), why + 'and to the ' + what + ' of ' + NAMES[i])
  }
  // Its chunks say so, and one kept from before is made again.
  const old = chunkAt(plain, seed, now[sunk]), made = chunkAt(ashore, seed, now[sunk]), told = JSON.parse(made)
  assert.equal(told.ashore, 2, why + 'told in the chunk'); assert.ok(!('ashore' in JSON.parse(old)))
  const row = {key: `alpha:${told.cx}:${told.cz}`, roomId: 'alpha', cx: told.cx, cz: told.cz, payload: old}
  assert.equal(ashore.survey.currentPayload(row, seed), made, why + 'a chunk from before is made again')
  assert.equal(plain.survey.currentPayload(row, seed), old, why + 'and not where a game says nothing')
}
for (const seed of [21, 4242, 1337, 2718, 31415, 8086, 7919]) {
  const was = sitesOf(plain, seed)
  assert.deepEqual(sitesOf(ashore, seed), was, seed + ': both on land stay')
  for (const s of was) assert.equal(chunkAt(ashore, seed, s), chunkAt(plain, seed, s), seed + ': and so does the ground, to the letter')
}
for (const wrong of [true, 1, 3]) assert.throws(() => build(({towns}) => { towns.ashore = wrong }).survey.townsOf(7), /ashore is how many towns/)

// ---- 2. Who lives there ----
const copy = v => typeof v === 'object' && v !== null && !v.isEqual && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v
const who = {name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}
let clock = 1_000_000n, ticks = 0
function run({api, db, timer}, seconds) {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    for (const [table, turn] of [['attackClock', 'attackTurn'], ['shotClock', 'shotTurn']]) { const row = db[table].roomId.find('alpha'); if (row) api[turn](timer(clock), {clock: row}) }
  }
}
const town = ({db}, n) => db.town.key.find('alpha/' + n), folk = ({db}, n) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && db.npc.key.find(f.key)?.health)
/** Where the hall it was begun with lies. */
const lies = (m, n) => { const w = [...m.db.townSite.iter()].filter(w => w.town === 'alpha/' + n).sort((a, b) => a.index - b.index)[0]; return w && [w.name, w.minX, w.minZ] }
const begin = (b, seconds) => {
  const module = load(b.out), player = module.client(who)
  player.timestamp.microsSinceUnixEpoch = clock
  module.api.joinRoom(player, {roomId: 'alpha', intent: 'host'})
  run(module, seconds)
  return module
}
const save = ({db}) => Object.fromEntries(Object.entries(db).map(([name, table]) => [name, [...table.iter()].map(copy)]))
const publish = (b, saved) => { const module = load(b.out); for (const [name, all] of Object.entries(saved)) for (const row of all) module.db[name].insert(copy(row)); return module }
const old = begin(plain, 90)
assert.ok(lies(old, 'ember') && lies(old, 'tide'), 'both are founded')
assert.deepEqual([town(old, 'ember').born, folk(old, 'ember').length], [0, 0], 'nobody is born in the sea')
assert.ok(folk(old, 'tide').length >= 6, 'the other is well')

const saved = save(old)
const same = publish(build(({towns}) => { towns.raid.first += 1 }), saved)
run(same, 20)
assert.deepEqual([lies(same, 'ember'), town(same, 'ember').born], [lies(old, 'ember'), 0], 'as it was, without a word from the game')

const now = publish(ashore, saved), start = ashore.towns.start
run(now, 1)
assert.notDeepEqual(lies(now, 'ember'), lies(old, 'ember'), 'ember is founded on land')
assert.deepEqual(lies(now, 'tide'), lies(old, 'tide'), 'tide stays')
assert.ok(town(now, 'tide').born >= town(old, 'tide').born, 'with its people')
const had = town(now, 'ember'); let gold = 0, wood = 0, last = had
for (let s = 0; s < 150; s++) { run(now, 1); const t = town(now, 'ember'); gold += Math.max(0, t.gold - last.gold); wood += Math.max(0, t.wood - last.wood); last = t }
assert.ok(folk(now, 'ember').length >= start.workers, 'its people are born')
assert.ok(last.ore < had.ore && gold >= 100 && wood >= 100, `and bring in gold and wood: ${gold} and ${wood}`)

// A saved room of four. Theirs is every row of any table that names one of the
// other three, and every felled tree: nobody else is there to fell one.
// Not how they look from afar (farWork), which is drawn again for any change to a game.
const full = begin(many, 60), room = save(full)
const text = row => JSON.stringify(row, (_, v) => typeof v === 'bigint' ? String(v) : v)
const theirs = module => Object.fromEntries(Object.entries(save(module))
  .map(([name, rows]) => [name, rows.filter(r => name === 'felling' || /tide|reef|moor/.test(text(r)))]).filter(([name, rows]) => rows.length && name !== 'farWork'))
for (const n of ['tide', 'reef', 'moor']) assert.ok(folk(full, n).length >= 6 && lies(full, n), n + ' is well before')
const at = clock, count = ticks, grown = publish(more, room)
run(grown, 1)
assert.notDeepEqual(lies(grown, 'ember'), lies(full, 'ember'), 'ember is founded on land there too')
clock = at; ticks = count
const without = publish(many, room)
run(without, 1)
const kept = theirs(grown)
for (const name of ['town', 'townSite', 'townBlocks', 'folk', 'npc', 'felling']) assert.ok(kept[name].length, name + ' says something of them')
assert.deepEqual(kept, theirs(without), 'and all that is said of the other three is what it would be without it')

// ---- 3. The check for any pack ----
const sample = path.join(__dirname, '../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/World.json')
for (const [count, change] of [[2, () => {}], [4, four]]) {
  const {out} = build(pack => {
    const {towns, terrain: {profile}} = pack
    Object.assign(pack, JSON.parse(fs.readFileSync(sample, 'utf8')), {towns, seeds: [221732, 21]})
    pack.terrain.profile = profile
    change(pack); land(pack)
  })
  const ran = spawnSync(process.execPath, [path.join(__dirname, 'generation.test.cjs'), '--world', out + '/World.json', '--catalog', out + '/Tiles.json'], {encoding: 'utf8'})
  assert.equal(ran.status, 0, count + ' towns: ' + ran.stderr)
  assert.match(ran.stdout, /^PASS .*2 seeds distinct.*a town taken out of the sea on 1$/m, count + ' towns')
}

for (const dir of made) fs.rmSync(dir, {recursive: true, force: true})
console.log(`towns ashore: out of the sea on 3 worlds, unmoved on 7; a saved room's town founded on land brought in ${gold} gold and ${wood} wood`)
