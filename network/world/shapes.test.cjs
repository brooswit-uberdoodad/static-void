// Ledges and beams as data (tower.ts LedgeDef, BeamDef): what a catalog may say
// of one, what each fills however its object is turned, and what a building
// makes of them. The buildings are fixtures/ledges-and-beams.json: a course of
// ledge round the outside and beams under the ceilings, which hang together
// from tile to tile. On them walk.ts really goes hand over hand, one tick at a
// time, right round the walls and from one end of the beams to the other.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/shapes.test.cjs [cases]
// cases: where to write what the client's own shapes are held to
// (tools/world/TileShapesCheck.cs).
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {stage} = require('./stage.cjs')

const casesOut = process.argv[2], out = fs.mkdtempSync(path.join(os.tmpdir(), 'shapes-')), notes = []
stage(out)
const program = ts.createProgram(['mason', 'masonry', 'support', 'arrow', 'nav', 'walk', 'tower'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, noUnusedLocals: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const lib = name => require(out + '/check/' + name + '.js')
const {blueprint, checkMason, checkStructure, columnsOf, spanAt} = lib('mason'), {alike, badShape, looseEnds} = lib('tower')
const {move, fills, hanging, slung, handsOn, quantize, climbFaces, HANG, HANG_REACH, BEAM_HANG, SLUNG, RADIUS, LIP, BEAM, BODY, HOLD, JUMP, SHIMMY_SPEED, TICK_SECONDS} = lib('walk')
const {Fabric} = lib('masonry'), {Support} = lib('support'), {space} = lib('arrow'), {findPath, steer} = lib('nav')

const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ledges-and-beams.json'), 'utf8'))
const set = data.tilesets.lodge, objects = new Map(data.objects.map(o => [o.id, o])), known = id => objects.has(id)
const shapeOf = id => { const o = objects.get(id); return o && {shape: o.shape, height: o.height ?? 1, climb: o.climb, ledge: o.ledge, beam: o.beam} }
const E = 1, W = 2, N = 4, S = 8, step = [[0, 1], [1, 0], [0, -1], [-1, 0]], face = [N, E, S, W], says = v => JSON.stringify(v)

// --- What a catalog may say ------------------------------------------------
{
  const of = id => objects.get(id), wrong = (id, change) => badShape({...of(id), ...change}, of)
  for (const o of data.objects) assert.equal(badShape(o, of), undefined, 'object ' + o.id)
  const [course, beam] = [720, 725], {ledge} = of(course), {beam: bar} = of(beam), l = more => ({ledge: {...ledge, ...more}}), b = more => ({beam: {...bar, ...more}})
  for (const sides of [[], ['n', 'n'], ['north'], 'n', undefined]) { assert.equal(wrong(course, l({sides})), 'ledge'); assert.equal(wrong(beam, b({ways: sides})), 'beam') }
  for (const size of [{base: -0.1}, {base: 0.9}, {height: 0.05}, {height: 0.7}, {base: NaN}, {base: undefined}, {height: '1'}]) assert.equal(wrong(course, l(size)), 'ledge', says(size))
  for (const size of [{base: -0.1}, {base: 0.8}, {height: 0.05}, {height: Infinity}, {base: undefined}]) assert.equal(wrong(beam, b(size)), 'beam', says(size))
  assert.equal(wrong(course, {shape: 'floor'}), 'ledge'); assert.equal(wrong(course, {shape: undefined}), 'ledge'); assert.equal(wrong(course, {ledge: null}), 'ledge')
  assert.equal(wrong(beam, {beam: undefined}), 'beam'); assert.equal(wrong(beam, {shape: 'block', height: 1}), 'beam'); assert.equal(wrong(beam, {shape: 'plank'}), 'shape')
  assert.equal(wrong(course, {height: 9}), 'shape'); assert.equal(wrong(course, {climb: ['up']}), 'climb'); assert.equal(wrong(beam, {climb: ['n']}), 'climb')
  // The block for the corner has the same ledge, out of two sides that meet.
  for (const corner of [1, 700, 720, 724, 725]) assert.equal(wrong(course, l({corner})), 'ledge corner', 'corner ' + corner)
  const straight = id => id === 5 ? {...of(722), ledge: {...of(722).ledge, sides: ['n', 's']}} : of(id)
  assert.equal(badShape({...of(course), ...l({corner: 5})}, straight), 'ledge corner'); assert.equal(wrong(course, l({sides: ['n', 'w']})), 'ledge corner')
  // One may stand for another only where hands and feet find it the same.
  assert.ok(alike(shapeOf(720), {...shapeOf(720), climb: ['n']}) && alike(shapeOf(726), {...shapeOf(726), beam: {...bar, ways: ['e', 'n']}}))
  for (const [a, z] of [[700, 720], [720, 722], [720, 723], [725, 726], [725, 700]]) assert.ok(!alike(shapeOf(a), shapeOf(z)) && !alike(shapeOf(z), shapeOf(a)), a + ' is not ' + z)
  notes.push('catalogs refused by what is wrong with them')
}

// --- What each fills -------------------------------------------------------
{
  const lines = [], word = list => list ? list.join('') : '-'
  let points = 0
  for (const o of data.objects) for (let turns = 0; turns < 4; turns++) for (const y of [0, 3]) {
    const s = spanAt({id: o.id, x: 0, y, z: 0, turns}, shapeOf(o.id)), about = o.id + ' turned ' + turns
    const {ledge, beam} = o, reach = ledge ?? (beam && {sides: beam.ways, base: beam.base, height: beam.height})
    lines.push(['obj', o.shape, o.height ?? 1, word(o.climb), word(ledge?.sides), ledge?.base ?? 0, ledge?.height ?? 0, word(beam?.ways), beam?.base ?? 0, beam?.height ?? 0, y, turns].join(' '),
      ['span', s.lo, s.hi, s.climb ?? 0, s.lip?.faces ?? 0, s.lip?.lo ?? 0, s.lip?.hi ?? 0, beam ? 1 : 0, s.beam ?? 0].join(' '))
    if (!reach) { assert.ok(!s.lip && s.beam === undefined); continue }
    // Written out here once more: which way a side points after so many quarter turns.
    const ways = reach.sides.map(side => { let [dx, dz] = step['nesw'.indexOf(side)]; for (let i = 0; i < turns; i++) [dx, dz] = [-dz, dx]; return [dx, dz] })
    const bar = beam ? BEAM : LIP, lo = y + reach.base, hi = lo + reach.height
    assert.equal(beam ? s.beam : s.lip.faces, ways.reduce((bits, [dx, dz]) => bits | face[step.findIndex(([x, z]) => x === dx && z === dz)], 0), about)
    for (let x = -0.95; x < 1; x += 0.1) for (let z = -0.95; z < 1; z += 0.1) for (const h of [lo - 0.01, lo + 0.01, hi - 0.01, hi + 0.01]) {
      const block = !beam && Math.abs(x) < 0.5 && Math.abs(z) < 0.5, level = h > lo && h < hi
      const has = beam ? (Math.abs(x) < bar && Math.abs(z) < bar) || ways.some(([dx, dz]) => { const a = x * dx + z * dz, b = Math.abs(x * dz + z * dx); return a > 0 && a < 0.5 && b < bar })
        : [x, z].every((v, i) => Math.abs(v) < 0.5 || (Math.abs(v) < 0.5 + bar && ways.some(w => w[i] === Math.sign(v))))
      const inside = block ? h > y && h < y + 1 : level && has
      assert.equal(fills(s, 0, 0, x, h, z), inside, says([about, x, h, z]))
      if (!block) lines.push([inside ? 'in' : 'out', x, h, z].join(' ')), points++
    }
  }
  if (casesOut) fs.writeFileSync(casesOut, lines.join('\n') + '\n')
  notes.push(points + ' points in and out of them, turned each way')
}

// --- Buildings -------------------------------------------------------------
const seeds = [1, 2, 3, 4, 5, 6], none = () => false, made = {}
{
  checkMason('lodge', set, known, shapeOf)
  const tile = (name, change) => ({...set, tiles: set.tiles.map(t => t.name === name ? {...t, ...change} : t)}), bad = (s, why) => assert.throws(() => checkMason('bad', s, known, shapeOf), why)
  const at = (ch, r = 3) => Array.from({length: 6}, (_, i) => i === r ? '..' + ch + '...' : '......')
  bad({...set, legend: {...set.legend, x: {id: 725}}, ...{tiles: tile('bare', {over: at('x', 0)}).tiles}}, /beam in the floor/)
  bad(tile('workshop', {over: at('-').map((r, i) => i === 3 ? '.--...' : r), rows: set.tiles.find(t => t.name === 'workshop').rows.map((r, i) => i === 3 ? '.P..T.' : r)}), /two objects in one cube/)
  bad(tile('rafters', {over: ['......']}), /over must be/); bad({...set, frames: {...set.frames, lodge: {...set.frames.lodge, solid: set.frames.lodge.solid.map(c => [725, ...c.slice(1)])}}}, /not a block/)
  // Too low to walk under, a beam is in the way as any block; over the head it isn't.
  bad({...set, legend: {...set.legend, '-': {id: 725, y: 1, turns: 1}}}, /in the way|open side/)
  let beams = 0, corners = 0
  for (const [name, plan] of Object.entries(data.structures)) {
    checkStructure(name, plan, data.tilesets)
    made[name] = seeds.map(seed => {
      const b = blueprint(set, plan, seed, shapeOf), about = name + ' ' + seed
      assert.ok(b, about + ' gives a blueprint')
      assert.equal(new Set(b.cubes.map(c => [c.x, c.y, c.z, shapeOf(c.id).shape === 'floor'].join())).size, b.cubes.length, about + ' puts one block in each place')
      assert.deepEqual(looseEnds(b.cubes, shapeOf), [], about + ' has no beam that ends in the air')
      beams += b.cubes.filter(c => shapeOf(c.id).beam).length
      // Every ledge looks outward, all along every wall, and round its corners.
      const ledges = new Map(b.cubes.filter(c => shapeOf(c.id).ledge).map(c => [[c.x, c.y, c.z].join(), spanAt(c, shapeOf(c.id)).lip.faces]))
      for (let level = 0; level < plan.levels.length; level++) for (let x = 0; x < b.width; x++) for (let z = 0; z < b.depth; z++) {
        const outward = (x === 0 ? W : 0) | (z === 0 ? S : 0) | (x === b.width - 1 ? E : 0) | (z === b.depth - 1 ? N : 0)
        // The course goes all the way round, over the door too; the sills leave the doorway free.
        for (const y of [3, 1]) {
          const key = [x, level * set.storeyHeight + y, z].join(), here = ledges.get(key) ?? 0
          assert.ok(here === outward || (y === 1 && !here && z === 0 && !level), about + ' at ' + key + ' ' + here); ledges.delete(key)
        }
        if (outward & (outward - 1)) corners++
      }
      assert.equal(ledges.size, 0, about + ' has no other ledge')
      return b
    })
  }
  notes.push(`${2 * seeds.length} buildings, ${beams} beams with no loose end, ledges outward on every wall and round ${corners} corners`)
}
// A walk to every room and back: what hangs over the head is in nobody's way.
{
  let walks = 0
  for (const b of Object.values(made).flat()) {
    const columns = columnsOf(b.cubes, b.width, b.depth, shapeOf), inside = (x, z) => x >= -3 && z >= -3 && x <= b.width + 2 && z <= b.depth + 2
    for (const to of [...b.spots.slice(1), ...b.ways.map(w => w.to)]) for (const [from, goal] of [[b.spots[0], to], [to, b.spots[0]]]) {
      const way = findPath({columns, solid: none}, from, [goal], {inside, hands: true})
      assert.ok(way, 'a way ' + says([from, goal]))
      let w = {x: from.x, z: from.z, y: from.y, vy: 0, crouch: false, grip: 0}, at = 0
      for (let tick = 0; at < way.length; tick++) {
        assert.ok(tick < way.length * 12 + 400, 'stuck at ' + says(w))
        const s = steer(w, way, at); at = s.at
        if (at < way.length) w = move(w, s.mx, s.mz, s.act, none, columns, true)
      }
      walks++
    }
  }
  notes.push(walks + ' walks under them')
}
// Hand over hand round the whole building, both ways, on each storey's ledge.
{
  let ticks = 0
  for (const [name, turn] of [['hut', 1], ['hut', -1], ['lodge', 1]]) for (let level = 0; level < data.structures[name].levels.length; level++) {
    const b = made[name][0], columns = columnsOf(b.cubes, b.width, b.depth, shapeOf), top = level * set.storeyHeight + 3.6, faces = []
    // Falling down the south wall past it is enough to be held.
    let w = {x: 2, z: quantize(-0.5 - LIP - RADIUS), y: top, vy: -8, crouch: false, grip: 0}
    for (let i = 0; i < 10 && !hanging(w.grip); i++) w = move(w, 0, 0, 0, none, columns, true)
    assert.ok(hanging(w.grip) && Math.abs(w.y - (top - HANG_REACH)) < 0.001, 'held ' + says(w))
    const around = 2 * (b.width + b.depth) + 8 * (LIP + RADIUS), most = Math.ceil(around / (SHIMMY_SPEED * TICK_SECONDS)) + 20, start = w
    for (let i = 0; i < most; i++) {
      const [dx, dz] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]][handsOn(w.grip) - HANG]
      if (faces.at(-1) !== handsOn(w.grip)) faces.push(handsOn(w.grip))
      w = move(w, -dz * turn * 1000, dx * turn * 1000, 0, none, columns, true); ticks++
      assert.ok(hanging(w.grip) && w.y === start.y, `${name} round at ${i} ${says(w)}`)
    }
    assert.ok(faces.length >= 5 && new Set(faces).size === 4 && faces[4] === faces[0] && Math.abs(w.x - start.x) < 3, says([faces, w]))
    // A press of jump, held, gets it up onto the ledge, back to the wall.
    for (let i = 0; i < 25; i++) w = move(w, 0, 0, i ? HOLD : JUMP | HOLD, none, columns, true)
    assert.ok(w.grip === 0 && w.vy === 0 && Math.abs(w.y - top) < 0.001, 'up onto it ' + says(w))
  }
  notes.push(`right round the walls in the hands (${ticks} ticks)`)
}
// And along the beams, as they turn, from any to all the others in the room.
{
  const b = made.lodge[0], columns = columnsOf(b.cubes, b.width, b.depth, shapeOf), underside = 2.7, feet = Math.floor((underside - BEAM_HANG) * 4096) / 4096
  // Over a bench there is no room for the feet.
  const bars = b.cubes.filter(c => c.y === 2 && shapeOf(c.id).beam && !columns(c.x, c.z).spans.some(s => s.beam === undefined && s.hi > feet && s.lo < feet + BODY))
  const at = new Map(bars.map(c => [c.x + ',' + c.z, climbFaces(shapeOf(c.id).beam.ways, c.turns)])), seen = new Set()
  let ticks = 0, w, group
  const go = (x, z) => {
    for (let i = 0; Math.abs(w.x - x) > 0.05 || Math.abs(w.z - z) > 0.05; i++) {
      assert.ok(i < 40, 'on to ' + says([x, z, w]))
      const scale = 1000 * Math.min(1, Math.hypot(x - w.x, z - w.z) / (SHIMMY_SPEED * TICK_SECONDS))
      const mx = Math.abs(w.x - x) > 0.05 ? Math.sign(x - w.x) : 0, mz = mx ? 0 : Math.sign(z - w.z)
      w = move(w, Math.round(mx * scale), Math.round(mz * scale), 0, none, columns, true); ticks++
      assert.ok(slung(w.grip) && Math.abs(w.y - feet) < 0.001, 'still under it ' + says(w))
    }
  }
  const visit = (x, z) => {
    seen.add(x + ',' + z); group++
    step.forEach(([dx, dz], s) => {
      const next = (x + dx) + ',' + (z + dz)
      if (!(at.get(x + ',' + z) & face[s]) || !at.has(next) || seen.has(next)) return
      go(x + dx, z + dz); visit(x + dx, z + dz); go(x, z)
    })
  }
  const groups = []
  for (const c of bars) if (!seen.has(c.x + ',' + c.z)) {
    w = {x: c.x, z: c.z, y: feet, vy: 0, crouch: false, grip: SLUNG + HANG + (at.get(c.x + ',' + c.z) & (E | W) ? 1 : 3)}; group = 0
    visit(c.x, c.z); groups.push(group)
  }
  assert.equal(seen.size, bars.length); assert.ok(Math.max(...groups) > 30, 'many hang together ' + says(groups))
  // A jump from the floor of the room is enough to take hold of one.
  let j = {x: bars[0].x, z: bars[0].z, y: 0, vy: 0, crouch: false, grip: 0}
  for (let i = 0; i < 12; i++) j = move(j, 0, 0, i ? 0 : 1, none, columns, true)
  assert.ok(slung(j.grip), 'a jump takes it ' + says(j))
  notes.push(`under all ${bars.length} beams of a storey that have room under them (${ticks} ticks)`)
}
// Block by block: what a tool and an arrow meet, where nobody can stand while
// one is put up, and what holds a beam once a wall is gone.
{
  const b = made.hut[0], fabric = new Fabric(b.cubes, new Uint8Array(b.cubes.length), c => spanAt(c, shapeOf(c.id))), find = f => b.cubes.findIndex(f)
  const ledge = find(c => c.x === 3 && c.z === 0 && c.y === 3), inIt = [3, 3.5, -0.5 - LIP / 2]
  assert.ok(ledge >= 0 && fabric.blockAt(...inIt) === undefined, 'not there yet')
  for (let i = 0; i < b.cubes.length; i++) fabric.set?.(i, 1) ?? (fabric.state[i] = 1)
  assert.equal(fabric.blockAt(...inIt), ledge); assert.equal(fabric.blockAt(3, 3.3, -0.6), undefined); assert.equal(fabric.blockAt(3, 3.5, -0.75), undefined)
  const near = -0.5 - RADIUS - LIP / 2
  assert.ok(fabric.meets(ledge, 3, near, 3.5, RADIUS, BODY) && fabric.meets(ledge, 3, near, 2, RADIUS, BODY) && !fabric.meets(ledge, 3, near, 0, RADIUS, BODY) && !fabric.meets(ledge, 3, near - LIP / 2, 3.5, RADIUS, BODY))
  const hit = space(columnsOf(b.cubes, b.width, b.depth, shapeOf), () => 0, () => 0)
  assert.ok(hit(...inIt) && !hit(3, 3.3, -0.6) && !hit(3, 3.5, -0.75) && hit(-0.6, 3.5, -0.6) && !hit(-0.6, 3.3, -0.6))
  const beam = b.cubes.find(c => shapeOf(c.id).beam && c.x === 1 && c.z === 1)
  assert.ok(beam && hit(beam.x, 2.8, beam.z) && !hit(beam.x, 2.6, beam.z) && !hit(beam.x + 0.3, 2.8, beam.z + 0.3))
  // Walls carry the beams. Between two of them, a line comes down only when it is cut off from both.
  const line = [[1, 0, 0], ...[1, 2, 3].map(x => [x + 1, 2, 0]), [5, 0, 0]], pieces = []
  const cell = (x, z) => pieces.filter(p => p.x === x && p.z === z), add = (x, y, z, id, turns = 0) => { const s = spanAt({id, x, y, z, turns}, shapeOf(id)); pieces.push({x, z, lo: s.lo, hi: s.hi, strength: 4, bears: true, there: true, ...(s.beam === undefined ? {} : {ways: s.beam})}); return pieces.at(-1) }
  for (const x of [1, 5]) for (let y = 0; y < 3; y++) add(x, y, 0, 700)
  const span = line.slice(1, 4).map(([x, y, z]) => add(x, y, z, 725, 1)), aside = add(3, 2, 1, 725, 1), under = new Support(cell, () => 0)
  const strike = first => { const down = []; for (let next = [first]; next.length;) { down.push(...next); next = under.fall(next) } return down }
  assert.deepEqual(strike(pieces[2]), [pieces[2]], 'the other wall still holds them all')
  assert.deepEqual(strike(span[1]).sort((a, b) => a.x - b.x), [span[0], span[1], ...(aside.there ? [] : [aside])].sort((a, b) => a.x - b.x), 'cut in the middle, only the half that hung on it comes down')
  assert.ok(span[2].there, 'and the rest hangs on')
  notes.push('arrows, tools, builders and what holds a beam up')
}
fs.rmSync(out, {recursive: true, force: true})
console.log('PASS shapes: ' + notes.join('; '))
