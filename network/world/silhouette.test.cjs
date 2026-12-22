// Buildings seen from far away (silhouette.ts, survey.ts farTile, index.ts
// drawWorks), over the module's real reducers with in-memory tables:
//   - boxes fill just what the blocks do, as seen from outside, in their
//     colours, and stop at chunk lines;
//   - a far tile has every tower its chunks have, where and as tall as it is,
//     once, on the ground those chunks have, inside its budget;
//   - a town is seen by those far from it as it stands: half built, breached,
//     and gone; in a few works a tick, and only inside the view asked for;
//   - nothing of it changes a town, and it goes when the towns do.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/silhouette.test.cjs [--cases OUT]
// OUT, if given, receives boxes the C# FarBuilt must draw (tools/world/FarBuiltCheck.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage} = require('./stage.cjs')

const made = []
function build(name, files, write) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), name))
  made.push(out)
  const more = write(out)
  const program = ts.createProgram(files.map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
  const errors = ts.getPreEmitDiagnostics(program)
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
  program.emit()
  return {out, more, get: f => require(out + '/check/' + f + '.js')}
}
const coast = seeds => ({profile: {name: 'coast-to-summit', version: 1, seeds, view: {default: 512, max: 768}}})
const notes = []

// --- Boxes alone --------------------------------------------------------------
const towers = build('silhouette-', ['survey', 'walk', 'items', 'horizon', 'silhouette', 'tower', 'land'], out => {
  const pack = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/tower-world.json'), 'utf8'))
  pack.seeds = [11, ...pack.seeds]
  pack.terrain = {...pack.terrain, ...coast([11])}
  fs.writeFileSync(out + '/World.json', JSON.stringify(pack))
  stage(out, {world: out + '/World.json', catalog: path.join(__dirname, 'fixtures/tower-tiles.json')})
})
const {silhouette, join, packBoxes, chunkOf, UNIT} = towers.get('silhouette')
// The cells a set of boxes fills, as "x,y,z" -> colour, for boxes of whole cells.
const filled = boxes => {
  const cells = new Map()
  for (const [x0, y0, z0, x1, y1, z1, rgb] of boxes) for (let y = y0 / UNIT; y < y1 / UNIT; y++)
    for (let z = (z0 + UNIT / 2) / UNIT; z < (z1 + UNIT / 2) / UNIT; z++) for (let x = (x0 + UNIT / 2) / UNIT; x < (x1 + UNIT / 2) / UNIT; x++) cells.set(x + ',' + y + ',' + z, rgb)
  return cells
}
const RED = 0xaa0000, BLUE = 0x0000aa
const room = [] // 7 by 7 and 4 tall, walls red with a blue corner and a doorway (which may be shut from afar), a blue roof
for (let x = 0; x < 7; x++) for (let z = 0; z < 7; z++) {
  if ((x % 6 === 0 || z % 6 === 0) && !(x === 3 && z === 0)) for (let y = 0; y < 3; y++) room.push({x: x + 10, y, z: z - 3, height: 1, rgb: x + z ? RED : BLUE})
  room.push({x: x + 10, y: 3, z: z - 3, height: 1, rgb: BLUE})
}
const boxes = silhouette(room), cells = filled(boxes)
for (const s of room) assert.equal(cells.get([s.x, s.y, s.z].join()), s.rgb, 'every block that shows is there in its colour')
for (const key of cells.keys()) { const [x, y, z] = key.split(',').map(Number); assert.ok(x >= 10 && x < 17 && y >= 0 && y < 4 && z >= -3 && z < 4, 'and nothing outside') }
assert.ok(boxes.length <= 8, 'a room is a few boxes: ' + boxes.length)
assert.deepEqual(silhouette([]), [])
assert.deepEqual(silhouette([{x: 0, y: 2, z: 0, height: 3, rgb: RED}]), [[-4, 16, -4, 4, 40, 4, RED]], 'a cell\'s middle is its whole number')
// A long wall over two chunk lines is three boxes, or one when nobody cuts it.
const wall = Array.from({length: 70}, (_, i) => ({x: i - 3, y: 0, z: 5, height: 2, rgb: RED}))
assert.deepEqual([silhouette(wall).length, silhouette(wall, 1, false).length, silhouette(wall, 2).length], [4, 1, 4])
for (const b of silhouette(wall)) assert.equal(chunkOf(b[0], b[3]), Math.floor((b[0] + 4) / 8 / 32), 'each belongs to one chunk')
assert.deepEqual([...new Set(silhouette(wall).map(b => chunkOf(b[0], b[3])))].sort((a, b) => a - b), [-1, 0, 1, 2])
// The same blocks in another order are the same boxes: a row is only sent again when it has to be.
assert.deepEqual(silhouette([...room].reverse()), boxes)
assert.deepEqual(join([[0, 0, 0, 8, 8, 8, RED], [8, 0, 0, 16, 8, 8, RED], [16, 0, 0, 24, 8, 8, BLUE], [0, 8, 0, 8, 16, 8, RED]]).length, 3)
const packed = packBoxes(boxes, 10, -3)
assert.ok(packed.boxes.length === boxes.length * 7 && packed.colors.length === 2 && packed.boxes.every(Number.isInteger))
assert.deepEqual([packed.boxes[0] + 10 * UNIT, packed.boxes[2] - 3 * UNIT, packed.colors[packed.boxes[6]]], [boxes[0][0], boxes[0][2], boxes[0][6]])

// --- Towers, on the ground they stand on ---------------------------------------
const survey = towers.get('survey'), {farTiles, farSize, farStep, farQuads, farBorder, farKey, farBudget, maxView} = towers.get('horizon')
const {CoastTerrain} = towers.get('land')
const {size} = survey, n1 = size + 1, row = farQuads + 1 + 2 * farBorder
const chunks = new Map()
const chunk = (cx, cz) => { const k = cx + ',' + cz; if (!chunks.has(k)) chunks.set(k, JSON.parse(survey.materialize('alpha', 11, cx, cz))); return chunks.get(k) }
const tileOf = t => JSON.parse(survey.farTile(11, t)), bare = new CoastTerrain(11)
const spread = (tile, b) => { // one box of a tile, in the world
  const s = farSize(tile.level), at = tile.built.boxes.slice(b * 7, b * 7 + 7)
  return [at[0] / UNIT + tile.x * s, at[1] / UNIT, at[2] / UNIT + tile.z * s, at[3] / UNIT + tile.x * s, at[4] / UNIT, at[5] / UNIT + tile.z * s, tile.built.colors[at[6]]]
}
let levelled = 0, seen = 0, most = 0, bytes = 0, corners = 0
const cases = []
for (const level of [0, 1, 2]) for (const [tx, tz] of level === 2 ? [[0, 0], [-1, -1]] : level ? [[0, 0], [-1, 0], [1, 1], [-1, -1]] : [[0, 0], [1, 0], [0, 1], [-1, 0], [-1, -1], [2, 2]]) {
  const t = {level, x: tx, z: tz}, tile = tileOf(t), s = farSize(level), step = farStep(level)
  assert.equal(survey.farTile(11, t), JSON.stringify(tile), 'the same tile every time')
  most = Math.max(most, (tile.built?.boxes.length ?? 0) / 7); bytes = Math.max(bytes, JSON.stringify(tile.built ?? '').length)
  // The ground: every corner as its chunk has it, levelled ones as well.
  for (let j = 0; j < farQuads; j += level + 1) for (let i = 0; i < farQuads; i += level + 1) {
    const x = tx * s + i * step, z = tz * s + j * step, c = chunk(Math.floor(x / size), Math.floor(z / size))
    const near = c.heights[(z - c.cz * size) * n1 + x - c.cx * size]
    assert.equal(tile.heights[(j + farBorder) * row + i + farBorder], Math.round(near * 1000), 'the ground of ' + [level, x, z])
    corners++
    if (Math.abs(near - bare.sample(x, z)) > 0.05) levelled++
  }
  // The towers: all its chunks have, and nothing where they have none.
  const tops = new Map()
  for (let cx = tx * s / size; cx < (tx + 1) * s / size; cx++) for (let cz = tz * s / size; cz < (tz + 1) * s / size; cz++) for (const c of chunk(cx, cz).cubes ?? []) {
    const d = {600: 3, 601: 3, 602: 0, 604: 3, 605: 1}[c.id] // how far it goes above its own height
    if (d !== undefined) tops.set(c.x + ',' + c.z, Math.max(tops.get(c.x + ',' + c.z) ?? -Infinity, c.y + d))
  }
  const drawn = Array.from({length: (tile.built?.boxes.length ?? 0) / 7}, (_, b) => spread(tile, b))
  for (const b of drawn) assert.ok(b[0] >= tx * s - 0.5 && b[3] <= (tx + 1) * s - 0.5 && b[2] >= tz * s - 0.5 && b[5] <= (tz + 1) * s - 0.5, 'a box is on its own tile')
  let covered = 0
  for (const [key, top] of tops) {
    const [x, z] = key.split(',').map(Number), over = drawn.filter(b => x > b[0] && x < b[3] && z > b[2] && z < b[5])
    if (level < 2) assert.equal(Math.max(...over.map(b => b[4])), top, 'as tall as it is, at ' + key)
    if (over.length) covered++
  }
  assert.ok(covered >= tops.size * 0.9, 'level ' + level + ' shows ' + covered + ' of ' + tops.size)
  seen += tops.size
  if (tile.built) cases.push([tx * s, tz * s, tile.built])
}
assert.ok(seen > 500 && levelled > 20, seen + ' wall cells, ' + levelled + ' levelled corners')
assert.ok(most <= survey.farMost, 'most boxes a tile: ' + most)
// Two tiles never both draw one building, however the levels meet.
{
  const all = farTiles(40, 40, maxView).map(tileOf).filter(t => t.built).flatMap(t => Array.from({length: t.built.boxes.length / 7}, (_, b) => spread(t, b)))
  const places = new Set()
  for (const b of all) { const key = b.join(); assert.ok(!places.has(key), 'drawn twice: ' + key); places.add(key) }
  notes.push(all.length + ' boxes in the widest view')
}
assert.equal(farKey('alpha', 11, {level: 1, x: 2, z: -3}, survey.farLook), 'alpha:11:1:2:-3:' + survey.farLook)
assert.match(survey.farLook, /^[0-9a-z]+$/)
notes.push(corners + ' corners on their chunks\' ground (' + levelled + ' levelled), ' + seen + ' tower cells as tall as they are, ' + most + ' boxes and ' + bytes + ' bytes a tile at most')

// --- Towns, as they stand ---------------------------------------------------------
const world = build('silhouette-towns-', ['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'horizon'], out =>
  require('./fixtures/towns.cjs')(out, pack => {
    pack.seeds = [11]; pack.terrain = {...pack.terrain, ...coast([11])}
    pack.towns.start = {...pack.towns.start, gold: 90000, wood: 90000}
  }))
const {api, client, timer, db} = require('./test-module.cjs')(world.out)
const {unpackBlocks, SECTION} = world.get('masonry')
const person = name => { const c = client({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}); c.timestamp.microsSinceUnixEpoch = clock; return c }
let clock = 1_000_000n
const ann = person('A')
api.joinRoom(ann, {roomId: 'alpha', intent: 'host'})
const land = () => { for (let i = 0; i < 80; i++) { const r = db.farClock.roomId.find('alpha'); if (!r) break; clock += 50_000n; api.farTurn(timer(clock), {clock: r}) } }
const turn = (n = 1) => { for (let i = 0; i < n; i++) { clock += 100_000n; ann.timestamp.microsSinceUnixEpoch = clock; api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')}) } }
land()
const views = () => api.distantWorks(ann).map(r => ({key: r.key, ...JSON.parse(r.payload)}))
const works = () => [...db.townWork.iter()].filter(w => w.roomId === 'alpha' && w.total)
const states = key => [...db.townBlocks.iter()].filter(b => b.key.startsWith(key + '/')).sort((a, b) => a.key.split('/').at(-1) - b.key.split('/').at(-1)).map(b => b.state).join('')
const text = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x)
const tables = ['town', 'townWork', 'townPlan', 'townSite', 'townBlocks', 'folk']
turn(20)
assert.ok(works().length >= 4 && db.farWork.count() === works().length, 'every work is drawn within two seconds: ' + db.farWork.count() + ' of ' + works().length)
const first = views()
assert.ok(first.length >= 2 && first.every(v => v.format === 1 && v.seed === 11 && v.boxes.length % 7 === 0 && v.boxes.length), 'the towns that stand are seen')
// Both towns' halls, where they are: the player stands between them.
for (const w of works().filter(w => w.name === 'hall')) {
  const v = first.find(v => v.key === w.key), site = db.townSite.key.find(w.key)
  assert.ok(v, w.key)
  const x = v.boxes.filter((_, i) => i % 7 === 0).map(n => n / UNIT + v.x), z = v.boxes.filter((_, i) => i % 7 === 5).map(n => n / UNIT + v.z)
  assert.ok(Math.min(...x) >= site.minX - 1 && Math.max(...z) <= site.maxZ + 2, 'a hall is where it stands')
}
// It only reads: the towns' own rows are as they were.
// Nobody in the towns acts for a while.
const quietly = act => {
  const folk = [...db.folk.iter()].map(f => ({...f})), towns = [...db.town.iter()].map(t => ({...t}))
  for (const f of folk) db.folk.key.update({...f, nextAt: clock + 600_000_000n})
  for (const t of towns) db.town.key.update({...t, nextAt: clock + 600_000_000n})
  act()
  for (const f of folk) db.folk.key.update({...db.folk.key.find(f.key), nextAt: f.nextAt})
  for (const t of towns) db.town.key.update({...db.town.key.find(t.key), nextAt: t.nextAt})
}
{
  const before = tables.map(t => text([...db[t].iter()]))
  quietly(() => {
    for (const r of [...db.farWork.iter()]) db.farWork.key.delete(r.key)
    turn(); assert.equal(db.farWork.count(), 2, 'two works a tick')
    turn(20)
  })
  tables.forEach((t, i) => assert.equal(text([...db[t].iter()]), before[i], t + ' is untouched'))
}
// Being built: more of a work is seen as more of it stands, every few seconds.
const partly = () => works().find(w => !w.finished && w.name !== 'road' && w.missing < w.total * 0.8 && w.missing > w.total * 0.4)
let half; for (let i = 0; i < 6000 && !(half = partly()); i++) turn()
assert.ok(half, 'something is half built')
const standing = key => { const state = states(key); return unpackBlocks(db.townPlan.key.find(key).blocks).filter((_, i) => (state[i] ?? '0') !== '0') }
const upToDate = () => { for (const w of works()) {
  const base = townOf(w).site.base, r = db.farWork.key.find(w.key), stands = standing(w.key)
  assert.deepEqual([r.near, r.far], [1, 2].map(d => world.get('survey').workBoxes(11, base, stands, d)), 'drawn as it stands: ' + w.key)
} }
const townOf = w => world.get('survey').townsOf(11).find(t => 'alpha/' + t.name === w.town)
const drawnAt = new Set(), start = clock, begun = db.farWork.key.find(half.key).near, laid = half.missing
while (clock - start < 30_000_000n) { turn(); const r = db.farWork.key.find(half.key); if (r) drawnAt.add(r.at) }
assert.ok(drawnAt.size >= 2 && drawnAt.size <= 8, 'a work being built is drawn again a few times in half a minute: ' + drawnAt.size)
assert.ok(db.townWork.key.find(half.key).missing < laid && db.farWork.key.find(half.key).near !== begun, 'and more of it is seen')
// The boxes say what stands, block for block, at the near detail.
const hall = works().find(w => w.name === 'hall' && w.finished)
const breach = () => { // knock down the half of the hall on one side
  const blocks = unpackBlocks(db.townPlan.key.find(hall.key).blocks), site = db.townSite.key.find(hall.key), middle = (site.minX + site.maxX) / 2
  let gone = 0
  for (const s of [...db.townBlocks.iter()].filter(b => b.key.startsWith(hall.key + '/'))) {
    const from = Number(s.key.split('/').at(-1)) * SECTION
    db.townBlocks.key.update({...s, state: [...s.state].map((c, i) => blocks[from + i].x < middle && c !== '0' ? (gone++, '0') : c).join('')})
  }
  const w = db.townWork.key.find(hall.key)
  db.townWork.key.update({...w, missing: w.missing + gone, stamp: w.stamp + 1n})
  return middle
}
let whole, middle, broken
quietly(() => {
  turn(80); upToDate()
  whole = views().find(v => v.key === hall.key); middle = breach()
  turn(80); upToDate()
  broken = views().find(v => v.key === hall.key)
  // Nothing left of it, drawn by a version that made other boxes: made again at once.
  for (const s of [...db.townBlocks.iter()].filter(b => b.key.startsWith(hall.key + '/'))) db.townBlocks.key.update({...s, state: s.state.replace(/./g, '0')})
  db.farWork.key.update({...db.farWork.key.find(hall.key), look: 'older'})
  turn(1); upToDate()
  assert.ok(db.farWork.key.find(hall.key).look !== 'older' && !views().some(v => v.key === hall.key), 'nothing left, nothing seen')
})
const bulk = v => { let left = 0, right = 0; for (let i = 0; i < v.boxes.length; i += 7) { const b = v.boxes.slice(i, i + 6), x = v.x + (b[0] + b[3]) / 2 / UNIT, n = (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]); if (x < middle - 1) left += n; else right += n } return {left, right} }
assert.ok(bulk(broken).left < bulk(whole).left * 0.7, 'a breach is seen from far away: ' + JSON.stringify([bulk(whole), bulk(broken)]))
// Only inside the view asked for, in fewer boxes from further off.
const stand = (x, z) => { const v = db.vista.identity.find(ann.sender); db.vista.identity.update({...v, x, z, nextX: x, nextZ: z}) }
const some = [...db.farWork.iter()].find(r => r.near && r.near !== r.far), size7 = p => JSON.parse(p).boxes.length
assert.ok(size7(some.far) < size7(some.near), 'far detail is less')
const payloadOf = () => api.distantWorks(ann).find(r => r.key === some.key)?.payload
stand(some.x + 100, some.z); assert.equal(payloadOf(), some.near)
stand(some.x + 300, some.z); assert.equal(payloadOf(), some.far)
stand(some.x + 600, some.z); assert.equal(payloadOf(), undefined, 'past the view')
stand(some.x, some.z)
api.setViewDistance(ann, {cells: 0}); land()
assert.deepEqual(api.distantWorks(ann), [], 'no view, no towns')
{
  for (const r of [...db.farWork.iter()]) db.farWork.key.delete(r.key)
  turn(5); assert.equal(db.farWork.count(), 0, 'and nothing is drawn for nobody')
}
api.setViewDistance(ann, {cells: 512}); land(); turn(20)
const all = [...db.farWork.iter()].filter(r => r.near)
for (const r of all) for (const p of [r.near, r.far]) { const v = JSON.parse(p); cases.push([v.x, v.z, v]) }
notes.push(all.length + ' works of two towns, ' + all.reduce((n, r) => n + size7(r.near) / 7, 0) + ' boxes near and ' + all.reduce((n, r) => n + size7(r.far) / 7, 0) + ' far, ' + Math.max(...all.map(r => r.near.length)) + ' bytes a work at most')
// Somebody in another room, or none, sees none of it.
assert.deepEqual(api.distantWorks(person('B')), [])
// They stay with their towns while a room stands empty, and go with them when it starts afresh.
api.leave(ann)
assert.equal(db.farWork.count(), works().length)
api.joinRoom(ann, {roomId: 'alpha', intent: 'host'})
assert.deepEqual([db.townWork.count(), db.farWork.count()], [0, 0], 'a fresh room keeps nothing')

const casesAt = process.argv.indexOf('--cases')
if (casesAt > 0) fs.writeFileSync(process.argv[casesAt + 1], cases.map(([x, z, v]) => [x, z, v.colors.join(), v.boxes.join(),
  // and the chunk the server counts each box to
  v.boxes.flatMap((n, i, b) => i % 7 ? [] : [chunkOf(n + x * UNIT, b[i + 3] + x * UNIT), chunkOf(b[i + 2] + z * UNIT, b[i + 5] + z * UNIT)]).join()].join(' ')).join('\n') + '\n')
for (const dir of made) fs.rmSync(dir, {recursive: true, force: true})
console.log('PASS distant buildings: ' + notes.join('; '))
