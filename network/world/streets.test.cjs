// The pieces of roads and paths (streets.ts), without a town or a game: on ground made here.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/streets.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'streets-'))
process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
const program = ts.createProgram([path.join(__dirname, 'streets.ts')],
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out, rootDir: __dirname})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => __dirname, getNewLine: () => '\n'}))
program.emit()
const {besides, edged, edgesOf, endOf, leads, noStreets, overOf, packPiece, rowsOf, seekStreet, startAt, starting, streetsFor, threshold, unpackPiece} = require(out + '/streets.js')
const {LEVEL, SIDES, footUnder, lowest} = require(out + '/grades.js'), {finish} = require(out + '/seeking.js')
const ground = {footing: 1, stair: 2, deep: 3, steps: 4}, key = c => c.x + ',' + c.z, level = h => () => h
const kinds = ['picket', 'plank', 'brick', 'stone'], fences = [{name: 'none', tall: 0, weight: 3}, ...kinds.flatMap((name, i) => [1, 2].map(tall => ({name: name + tall, tall, weight: 4, block: 10 + i})))]
const plain = streetsFor(4), rules = {...plain, fences}

// ---- What a game may say ----
assert.deepEqual([plain.road.size, plain.path.size], [4, 2]); assert.equal(noStreets(plain, 4), undefined); assert.equal(noStreets(rules, 4), undefined)
for (const wide of [1, 2, 3, 4, 6]) assert.equal(noStreets(streetsFor(wide), wide), undefined)
for (const [change, why] of [[r => { r.road.size = 2 }, /4 cells/], [r => { r.path.size = 5 }, /wider/], [r => { r.path.most = 0 }, /1\.\.16/], [r => { r.road.rises = 4 }, /rises/], [r => { r.every = 0 }, /every/],
  [r => { r.fences[1].tall = 3 }, /tall/], [r => { delete r.fences[1].block }, /block/], [r => { r.fences.shift() }, /none/], [r => { r.fences = [] }, /fences/]]) {
  const r = structuredClone(rules); change(r); assert.match(noStreets(r, 4) ?? '', why)
}

// ---- Pieces ----
for (const [d] of SIDES.entries()) for (const size of [1, 2, 4]) for (const rows of ['='.repeat(size), '+'.repeat(size > 1) + '='.repeat(size - (size > 1)), '='.repeat(size - 1) + '-']) {
  const p = {kind: 'road', x: 5, z: -7, y: 3, d, rows, edge: [1, -1]}, cells = rowsOf(p).flat()
  assert.equal(new Set(cells.map(key)).size, size * size); for (const c of cells) assert.ok(c.x >= 5 && c.x < 5 + size && c.z >= -7 && c.z < -7 + size, 'its own square, whichever way it goes')
  assert.deepEqual(unpackPiece('road', p, p.y, packPiece(p)), p)
  assert.equal(endOf(p) - 3, rows.includes('+') ? 1 : rows.includes('-') ? -1 : 0)
  const [a, b] = [rowsOf(p)[0][0], rowsOf(p).at(-1)[0]]; if (size > 1) assert.equal((b.x - a.x) * SIDES[d][0] + (b.z - a.z) * SIDES[d][1], size - 1, 'the way it leads')
  for (const side of [0, 1]) for (const c of besides(p, side)) { assert.ok(!cells.some(o => key(o) === key(c))); assert.ok(cells.some(o => Math.abs(o.x - c.x) + Math.abs(o.z - c.z) === 1)) }
  assert.ok(rowsOf(p)[0].some(c => key(c) === key(threshold(p))))
}
for (const [d, [dx, dz]] of SIDES.entries()) {
  const s = startAt({x: 0, z: 0}, d, 0, 4), cells = rowsOf({...s, rows: '===='})
  assert.ok(cells[0].some(c => key(c) === '0,0'), 'before the door'); for (const c of cells.flat()) assert.ok(c.x * dx + c.z * dz >= 0, 'and never back into it')
}

// ---- A way to a door ----
/** All that must be so of any: from the root over road, off the side of it over path to the door, each on from another at its height, none over
 * another, neither in the ground nor in the air. */
function sound(height, starts, laid, found, what, maximum = rules.path.most) {
  const all = [...laid, ...found.pieces], at = new Map(), paths = found.pieces.filter(p => p.kind === 'path')
  assert.ok(paths.length >= 1 && paths.length <= maximum, what + ': one path, as long as it takes')
  assert.deepEqual(found.pieces.map(p => p.kind), [...found.pieces.filter(p => p.kind === 'road'), ...paths].map(p => p.kind))
  for (const p of all) for (const row of rowsOf(p)) for (const c of row) {
    assert.ok(!at.has(key(c)), what + ': none twice'); at.set(key(c), c)
    if (laid.includes(p)) continue
    assert.ok(height(c.x, c.z) - (c.up === undefined ? c.y : c.y + 0.5) <= LEVEL, what + ': not under the ground')
    assert.ok(c.y - footUnder(lowest(height, c.x, c.z), c) <= ground.deep, what + ': not on stilts')
  }
  // Everybody who can walk it from a start gets to all of it.
  const ends = c => c.up === undefined ? [c.y, c.y] : [c.y, c.y + 1], tops = (c, d) => c.up === undefined ? [c.y] : c.up === d ? [c.y + 1] : c.up === ((d + 2) & 3) ? [c.y] : ends(c)
  const been = new Set(starts.map(threshold2)), next = [...been]
  for (const k of next) { const c = at.get(k); if (!c) continue; for (const [d, [dx, dz]] of SIDES.entries()) {
    const o = at.get((c.x + dx) + ',' + (c.z + dz)); if (!o || been.has(key(o))) continue
    if (tops(c, d).some(a => tops(o, (d + 2) & 3).some(b => a === b))) { been.add(key(o)); next.push(key(o)) }
  } }
  for (const p of found.pieces) for (const c of rowsOf(p).flat()) assert.ok(been.has(key(c)), what + ': on foot to all of it')
  return all
}
const threshold2 = s => key(threshold({...s, kind: 'road', rows: '====', edge: [-1, -1]}))
const field = (height, more = {}) => ({height, open: () => true, road: () => undefined, ...more})
const seek = (land, starts, door, {laid = [], seed = 5, near = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < 32, by = rules, looks} = {}) => finish(seekStreet(by, ground, seed, starts, laid, land, near, (at, d, y) => door({x: at.x + SIDES[d][0], z: at.z + SIDES[d][1]}, d, y), looks))
const small = (x, z) => Math.abs(x) < 7 && z > -4 && z < 16 // where a search finds nothing, it looks everywhere
const start = startAt({x: 0, z: 0}, 0, 0, 4), beyond = n => (c, d, y) => c.z >= n ? {...c, d, y} : undefined
{ // One short road into a tight 2-cell corridor: the useful path is longer than even the old maximum.
  const biased = {road:{...plain.road,cost:32},path:{size:2,rises:1}};
  assert.equal(noStreets(biased,4),undefined);
  assert.match(noStreets({...biased,road:{...biased.road,cost:0}},4),/cost/);
  const pathOnly = (x,z) => x >= -2 && x <= 1 && z >= 0 && z <= 3 || x >= 2 && x <= 43 && z >= 1 && z <= 2;
  const land = field(level(0),{open:pathOnly});
  const door = (c,d,y) => c.x===44 && c.z>=1 && c.z<=2 && d===1 ? {...c,y} : undefined;
  const long = seek(land,[start],door,{by:biased,near:(x,z)=>x<48 && x>-4 && z<6 && z>-4});
  assert(long); sound(level(0),[start],[],long,'long narrow access',Infinity);
  assert.equal(long.pieces.filter(p=>p.kind==='road').length,1);
  assert.equal(long.pieces.filter(p=>p.kind==='path').length,21);
  const open = seek(field(level(0)),[start],(c,d,y)=>c.x===20 && c.z>=1 && c.z<=2 && d===1 ? {...c,y} : undefined,{by:biased});
  assert(open); sound(level(0),[start],[],open,'long access on open ground',Infinity);
  assert.equal(open.pieces.filter(p=>p.kind==='road').length,1,'prefer narrow access even where a wide road would fit');
  assert.equal(seek(land,[start],door,{near:(x,z)=>x<48 && x>-4 && z<6 && z>-4}),undefined,'old length limit still works when explicitly configured');
  console.log('PASS one 4x4 road plus 21 2x2 path pieces, through narrow terrain');
}

{ // Paint rows follow native land, but never a forbidden slope or a legacy raised slab.
  const native={...plain,paint:true,road:{...plain.road,surface:890,cost:18},path:{size:2,rises:1,surface:891}};
  assert.equal(noStreets(native,4),undefined);
  assert.match(noStreets({...native,road:{...plain.road}},4),/material/);
  const curve=(x,z)=>z*.2+x*.1, land=field(curve,{walkable:()=>true});
  assert(starting(native,ground,land,start),'walkable natural slope accepts paint');
  assert(!starting(native,ground,{...land,walkable:(x,z)=>x!==0||z!==1},start),'no paint over steep terrain');
  assert(!starting(native,ground,{...land,road:(x,z)=>x===0&&z===0?5:undefined},start),'no painting through old elevated road');
  const found=seek(land,[start],beyond(20),{by:native});assert(found);
  assert(found.pieces.every(p=>p.rows==='p'.repeat(p.kind==='road'?4:2)&&rowsOf(p).flat().every(c=>c.up===undefined)), 'no new street ramp');
  assert.deepEqual(unpackPiece(found.pieces[0].kind,found.pieces[0],found.pieces[0].y,packPiece(found.pieces[0])),found.pieces[0]);
}

{
  const land = field(level(0)), found = seek(land, [start], beyond(20)), again = seek(land, [start], beyond(20))
  assert.deepEqual(found, again, 'the same again'); sound(level(0), [start], [], found, 'level')
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map(seed => JSON.stringify(seek(land, [start], beyond(20), {seed}).pieces))).size > 1, 'and others by other seeds')
  // More goes on from what is there, and lays none of it again.
  const laid = found.pieces, on = new Map(laid.flatMap(p => rowsOf(p).flat()).map(c => [key(c), c.up === undefined ? c.y : Infinity]))
  const more = seek(field(level(0), {open: (x, z) => !on.has(x + ',' + z), road: (x, z) => on.get(x + ',' + z)}), [start], (c, d, y) => c.x < -12 ? {c, d, y} : undefined, {laid})
  assert.ok(more.pieces.length); sound(level(0), [start], laid, more, 'more')
}
{ // Where another road crosses, over it at its height, by stairs if that is another; never over its stairs.
  const cross = y => field(level(0), {open: (x, z) => z < 8 || z > 11, road: (x, z) => z >= 8 && z <= 11 ? y : undefined})
  for (const y of [0, 1]) {
    const over = seek(cross(y), [start], beyond(24)); assert.ok(over)
    assert.equal(over.pieces.some(p => /[+-]/.test(p.rows)), !!y); for (const c of over.pieces.flatMap(p => rowsOf(p).flat())) assert.ok(cross(y).open(c.x, c.z) || c.y === y && c.up === undefined)
  }
  assert.equal(seek(cross(Infinity), [start], beyond(24), {near: small}), undefined)
}
{ // Up a slope and down one, by stairs; round what is too steep for them, and over a gully as far as footing goes.
  let stairs = 0
  for (const [what, h, door] of [['up', (x, z) => z * 0.2, beyond(28)], ['down', (x, z) => -z * 0.2, beyond(28)], ['across', x => x * 0.2, beyond(20)], ['gully', (x, z) => z > 7 && z < 10 ? -2 : 0, beyond(24)]]) {
    const found = seek(field(h), [start], door); assert.ok(found, what); sound(h, [start], [], found, what); stairs += found.pieces.filter(p => /[+-]/.test(p.rows)).length
  }
  assert.ok(stairs > 4)
  const cliff = (x, z) => z > 9 && x < 10 ? 6 : Math.max(0, Math.min(6, (z - 9) * 0.4)), round = seek(field(cliff), [start], (c, d, y) => y === 6 ? c : undefined, {near: (x, z) => x < 24 && z < 34 && x > -4 && z > -4})
  assert.ok(round, 'where it is easier'); sound(cliff, [start], [], round, 'round'); assert.ok(round.pieces.some(p => p.x > 8))
  assert.equal(seek(field((x, z) => z > 5 ? 5 : 0), [start], beyond(12), {near: small}), undefined, 'not up a cliff')
  assert.equal(seek(field((x, z) => z > 5 ? -5 : 0), [start], beyond(12), {near: small}), undefined, 'nor on stilts')
  assert.equal(starting(rules, ground, field(level(4)), start), false); assert.equal(starting(rules, ground, field(level(0)), start), true)
  assert.equal(seek(field(level(0)), [start], () => undefined, {looks: 3000}), undefined, 'and no longer than it is let')
}

// ---- A way on ----
{
  const near = (x, z) => Math.abs(x) < 40 && Math.abs(z) < 40, none = () => false, flat = field(level(0)), of = (starts, laid, land, taken = none, by = near) => leads(rules, ground, starts, laid, land, by, taken)
  const lane = (x, z) => x > -3 && x < 4 && z > -2, road = [0, 1].map(i => ({kind: 'road', x: start.x, z: start.z + 4 * i, y: 0, d: 0, rows: '====', edge: [-1, -1]}))
  assert.ok(of([start], [], flat)); assert.ok(of([start], [], field(level(0), {open: lane})), 'straight on is enough')
  assert.equal(of([start], [], flat, none, (x, z) => near(x, z) && z < 16), true, 'or round to a side'); assert.equal(of([start], [], field(level(0), {open: lane}), (x, z) => z > 14), false, 'not up to a wall')
  assert.equal(of([start], [], field((x, z) => z > 14 ? 6 : 0, {open: lane})), false, 'nor a cliff'); assert.ok(of([start], [], field((x, z) => Math.max(0, z) * 0.2, {open: lane})), 'but up a slope')
  assert.ok(of([start], road, field(level(0), {open: (x, z) => lane(x, z) && z >= start.z + 8})), 'on from what is laid'); assert.equal(of([start], road, field(level(0), {open: (x, z) => lane(x, z) && z >= start.z + 8}), (x, z) => z > 20), false)
  // Of two doors the nearer, unless that leaves no way on; and still that where there is no other.
  const look = leaves => finish(seekStreet(rules, ground, 5, [start], [], flat, near, (at, d, y) => (at.z >= 14 || at.x < -9) ? {...at, y} : undefined, 200000, leaves))
  const any = look(() => true).end, west = p => p.x < -9 && p.z < 14
  const other = look((pieces, end) => west(end) !== west(any)).end
  assert.notEqual(west(other), west(any), 'another that does'); assert.deepEqual(look(none).end, any, 'or the first, if none does')
}

// ---- Fences ----
let stood = 0, bare = 0, tall = new Set()
for (let seed = 1; seed <= 24; seed++) {
  const h = seed % 3 ? level(0) : (x, z) => z * 0.12, land = field(h), found = seek(land, [start], beyond(20 + seed % 9), {seed, near: (x, z) => Math.abs(x) < 24 && z > -8 && z < 36}), door = found.end
  const free = (x, z) => Math.max(Math.abs(x - door.x), Math.abs(z - door.z)) > 1, half = found.pieces.length >> 1
  const pieces = edged(rules, ground, seed, start, [], found.pieces, land, free); assert.deepEqual(pieces, edged(rules, ground, seed, start, [], found.pieces, land, free))
  assert.deepEqual(pieces.map(({edge, ...p}) => p), found.pieces.map(({edge, ...p}) => p), 'the way is as it was')
  const over = overOf(rules, pieces)
  for (const [i, p] of pieces.entries()) for (const side of [0, 1]) {
    const f = fences[p.edge[side]]; if (!f?.tall) { bare++; continue }
    stood++; tall.add(f.name); assert.equal(p.rows, p.kind === 'road' ? '====' : '==', 'none along stairs')
    for (const c of besides(p, side)) assert.ok(!over(c.x, c.z) && free(c.x, c.z), 'none over a crossing, a road\'s end or a door')
    if (p.kind === 'path') assert.ok(pieces[i - 1]?.kind === 'path' && pieces[i + 1]?.kind === 'path', 'a path is open where it comes off the road and before the door')
  }
  // What is there keeps what it has, whatever comes on after it.
  const first = edged(rules, ground, seed, start, [], found.pieces.slice(0, half), land, free), rest = edged(rules, ground, seed, start, first, found.pieces.slice(half), land, free)
  assert.equal(rest.length, pieces.length - half)
  assert.equal(edgesOf(rules, pieces[0]).length, 0, 'the root itself is open'); assert.deepEqual(edged(plain, ground, seed, start, [], found.pieces, land, free), found.pieces)
}
assert.ok(stood > 15 && bare > stood, stood + ' of ' + (stood + bare)); assert.ok(tall.size >= 6, 'all sorts: ' + [...tall])
console.log('PASS streets: pieces of road and path every way round, up, down and over; the same by the same seed; ' + stood + ' edges with a fence of ' + tall.size + ' kinds and ' + bare + ' without')
