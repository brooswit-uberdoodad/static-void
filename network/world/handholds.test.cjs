// Ways by the hands (handholds.ts, nav.ts leap): along ledges and round their corners, under beams, down from
// one to the next and every jump off them, on small maps; which there are for whom, that whoever is sent on
// one gets there by walk.ts alone, and the same over odd places and through a whole building's own.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/handholds.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {leaps, findPath, who, go, moves} = require('./leaps.test.cjs')
const zero = who(0), four = who(4), notes = [], says = v => JSON.stringify(v)

// A place by its rows, north (+z) up. A digit is how high the cubes stand there and a letter ten and more; '.' is
// deeper than anybody lands from, T a wall nobody gets over, L that wall with a ledge right round it whose top is at
// ledge, l one with it 4 lower, B a beam with its underside at beam, joined to those beside it, C one over a floor.
const FLOOR = 20, TALL = 40
const place = (text, {ledge = 23, beam = 22.7} = {}) => {
  const rows = text.trim().split('\n').map(r => r.trim()).reverse(), at = (x, z) => rows[z]?.[x] ?? 'T', bar = (x, z) => 'BC'.includes(at(x, z))
  const lip = hi => ({faces: 15, lo: hi - 0.2, hi})
  return {rows, solid: () => false, columns: (x, z) => {
    const c = at(x, z)
    if (c === '.') return {base: 0, spans: []}
    if (c === 'T' || c === 'L' || c === 'l') return {base: 0, spans: [{lo: 0, hi: TALL, ...c !== 'T' && {lip: lip(c === 'L' ? ledge : ledge - 4)}}]}
    if (bar(x, z)) return {base: 0, spans: [...c === 'C' ? [{lo: 0, hi: FLOOR}] : [], {lo: beam, hi: beam + 0.3, beam: (bar(x + 1, z) ? 1 : 0) | (bar(x - 1, z) ? 2 : 0) | (bar(x, z + 1) ? 4 : 0) | (bar(x, z - 1) ? 8 : 0)}]}
    return {base: 0, spans: [{lo: 0, hi: parseInt(c, 36)}]}
  }}
}
const by = (one, g, hands = true) => ({...one.in(g), hands})
const find = (g, one, from, to, hands = true) => {
  const trials = new leaps.Trials(1000), spent = {looked: 0}
  return {path: findPath(g, from, [to], {leaps: {by: by(one, g, hands), trials}, spent}), flown: trials.flown, spent}
}
const at = (x, z, y = FLOOR) => ({x, z, y}), kinds = path => moves(path).map(m => m.split(' ')[1])
let ticks = 0
/** The way there, and there: walked with free hands, and lost at the first hold with full ones. */
const walk = (what, g, one, from, to) => {
  const {path} = find(g, one, from, to)
  assert.ok(path, what + ': no way')
  const did = go(g, one, from, path), last = path.at(-1)
  assert.ok(!did.lost && !did.stuck && !did.w.grip && did.w.vy === 0 && Math.hypot(did.w.x - last.x, did.w.z - last.z) < 0.6 && Math.abs(did.w.y - last.y) < 0.01, what + ': ' + says([did.w, path]))
  assert.ok(go(g, one, from, path, {hands: false}).w.y < FLOOR - 1 || go(g, one, from, path, {hands: false}).lost || go(g, one, from, path, {hands: false}).stuck, what + ' takes both hands')
  ticks += did.ticks
  return {path, kinds: kinds(path), track: did.track}
}

// ---- Every kind, for whoever goes by the hands and nobody else ----
const box = (columns) => ({solid: () => false, columns: (x, z) => ({base: 0, spans: columns(x, z) ?? [{lo: 0, hi: 60}]})})
/** A wall at x 0 with a ledge on its east side every so many cubes, in a shaft so many cells wide with its floor at 1. */
const shaft = (every, many, wide) => box((x, z) => z || x < 0 || x > wide ? undefined : x ? [{lo: 0, hi: 1}]
  : Array.from({length: many}, (_, i) => ({lo: i * every, hi: (i + 1) * every, lip: {faces: 1, lo: (i + 1) * every - 0.2, hi: (i + 1) * every}})))
const scenes = [
  ['along a long ledge', place(`
    LLLLLLLLLLLLLLLLLL
    kkk............kkk
    ..................`), at(0, 1), at(17, 1), {catch: 1, along: 13, drop: 1}],
  ['round outside corners', place(`
    TTTTTTTTTT
    T...kkk..T
    T..LLLL..T
    T..LLLL..T
    Tkkk.....T
    T........T
    TTTTTTTTTT`), at(1, 2), at(5, 5), {catch: 1, along: 4, drop: 1}],
  ['round an inside corner', place(`
    TTTTTTTTTT
    TLLLLLLLLT
    TL......kT
    TL......TT
    Tkk.....TT
    TTTTTTTTTT`), at(2, 1), at(8, 3), {catch: 1, along: 8, drop: 1}],
  ['under a beam', place(`
    ................
    kkk..........kkk
    kkCBBBBBBBBBBCkk
    kkk..........kkk
    ................`), at(0, 2), at(15, 2), {catch: 1, along: 11, drop: 1}],
  ['under beams as they turn', place(`
    .......kkk......
    .......CBB......
    kkkB....B....kkk
    kkkCBBBBB....kkk
    kkk..........kkk
    ................`), at(0, 2), at(8, 5), {catch: 1, along: 8, drop: 1}],
  ['from a beam onto a ledge', place(`
    TTTTTTTTTTTTT
    T..........TT
    kkCBBBBBBBBLT
    T..........kT
    TTTTTTTTTTTTT`, {ledge: 22.6}), at(0, 2), at(11, 1), {catch: 1, along: 8, drop: 1}],
  ['sideways over a gap in a ledge', place(`
    LLLL..LLLL
    kk......kk
    ..........`), at(0, 1), at(9, 1), {catch: 1, side: 1, drop: 1}],
  ['down a shaft from ledge to ledge', shaft(6, 4, 1), at(0, 0, 24), at(1, 0, 1), {lower: 1, drop: 4}],
  ['straight out to a floor across', shaft(4, 5, 3), at(0, 0, 20), at(3, 0, 1), {lower: 1, out: 1}],
  ['up from ledge to ledge', shaft(1, 16, 3), at(1, 0, 1), at(0, 0, 16), {catch: 1, up: 12, pull: 1}],
  ['off a floor and in under it', box((x, z) => Math.abs(z) > 1 || x < -3 || x > 2 ? undefined : x > 0 ? [] : [{lo: 0, hi: 10}, {lo: 19, hi: 20}]),
    at(-1, 0), at(-2, 0, 10), {lower: 1, drop: 1, pull: 1}]]
for (const [what, g, from, to, least] of scenes) {
  const {path, kinds: has} = walk(what, g, zero, from, to)
  for (const [kind, n] of Object.entries(least)) assert.ok(has.filter(k => k === kind).length >= n, `${what}: ${n} ${kind} of ${has}`)
  assert.ok(path.filter(l => l.hold).length >= 1 && !path.at(-1).hold && !path[0].hold, what + ': on their feet at both ends')
  // Nobody else has it: on foot there is none, and none with a skill that doesn't use its hands so.
  assert.equal(findPath(g, from, [to]), undefined, what + ' on foot')
  const other = find(g, four, from, to, false).path
  assert.ok(!other || kinds(other).every(k => !isNaN(k)), what + ' with a skill only: ' + moves(other))
}
notes.push(scenes.length + ' ways: ' + scenes.map(s => s[0]).join(', '))

// ---- Nowhere to hold ----
const none = (what, g, from, to) => assert.equal(find(g, zero, from, to).path, undefined, what)
none('a ledge higher than a jump', place('LLLLLLLLLLLL\nkk........kk\n............', {ledge: 26}), at(0, 1), at(11, 1))
none('a ledge that ends too far from the next', place('LLLLTTTTTTTTTLLLL\nkk.............kk\n.................'), at(0, 1), at(16, 1))
none('a beam with a floor too near under it', box((x, z) => z ? undefined : x < 2 || x > 9 ? [{lo: 0, hi: 20}] : [{lo: 0, hi: x === 5 ? 21.5 : 1}, {lo: 22.7, hi: 23, beam: 3}]), at(0, 0), at(10, 0))
none('a wall across the way along', place('LLLLLLLLLLLL\nkk...T....kk\n.....T......'), at(0, 1), at(11, 1))
{
  // A block hung in the way at the height of their feet shuts it, one over their hands doesn't.
  const g = place('LLLLLLLLLLLL\nkk........kk\nTTTTTTTTTTTT'), over = (lo, hi) => ({...g, columns: (x, z) => x === 5 && z === 1 ? {base: 0, spans: [{lo, hi}]} : g.columns(x, z)})
  none('with something about their legs', over(21, 22), at(0, 1), at(11, 1))
  walk('under something', over(24, 25), zero, at(0, 1), at(11, 1))
}
notes.push('none where there is nothing to hold or no room')

// ---- What goes while they are on it ----
{
  let gone = false
  const g = place('LLLLLLLLLLLL\nkk........kk\n............'), h = {...g, columns: (x, z) => {
    const c = g.columns(x, z); return gone && z === 2 && x > 5 ? {base: 0, spans: [{lo: 0, hi: TALL}]} : c
  }}
  const {path} = find(h, zero, at(0, 1), at(11, 1))
  const did = go(h, zero, at(0, 1), path, {each: w => { gone ||= w.x > 4 }})
  assert.ok(!did.w.vy && did.w.grip && did.w.x < 5.5 && did.w.y > FLOOR, 'at the end of what is left, and not off into the air: ' + says(did.w))
  notes.push('held up where the ledge has gone')
}

// ---- Odd places ----
{
  let state = 77, ways = 0, held = 0, looked = 0, most = 0
  const random = n => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) % n }
  for (let i = 0; i < 60; i++) {
    const size = 9, text = Array.from({length: size}, (_, z) => Array.from({length: size}, (_, x) => {
      if ((x === 1 || x === 7) && z === 4) return 'k'
      return random(100) < 30 ? 'L' : random(100) < 25 ? 'k' : random(100) < 45 ? 'B' : random(100) < 30 ? 'l' : '.'
    }).join('')).join('\n')
    const g = place(text, {ledge: [22.4, 23, 23.4][random(3)], beam: [22.5, 22.7][random(2)]}), one = random(2) ? zero : four
    const {path, flown, spent} = find(g, one, at(1, 4), at(7, 4))
    looked += flown; most = Math.max(most, flown)
    if (!path) continue
    ways++; held += path.filter(l => l.hold).length
    const did = go(g, one, at(1, 4), path)
    assert.ok(!did.lost && !did.stuck && Math.hypot(did.w.x - 7, did.w.z - 4) < 0.6, `place ${i}: ${says([did.w, path])}\n${text}`)
    ticks += did.ticks
  }
  assert.ok(ways >= 20 && held >= 60, says([ways, held]))
  notes.push(`${ways} of 60 odd places with a way, ${held} holds on them, each walked; ${Math.round(looked / 60)} moves tried for one, ${Math.round(most)} at most`)
}
// ---- In a whole building ----
// The lodge and the hut of fixtures/ledges-and-beams.json, as the mason lays them (mason.ts): its own courses and rafters.
{
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'handholds-'))
  ts.createProgram([path.join(__dirname, 'mason.ts')], {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out}).emit()
  const {blueprint, columnsOf} = require(out + '/mason.js'), data = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ledges-and-beams.json'), 'utf8'))
  const objects = new Map(data.objects.map(o => [o.id, o])), shapeOf = id => { const o = objects.get(id); return o && {shape: o.shape, height: o.height ?? 1, climb: o.climb, ledge: o.ledge, beam: o.beam} }
  let round = 0, under = 0
  for (let seed = 1; seed <= 3; seed++) {
    const b = blueprint(data.tilesets.lodge, data.structures.hut, seed, shapeOf), inside = columnsOf(b.cubes, b.width, b.depth, shapeOf)
    // On scaffolds at two corners of it, with the ground between them too deep to land on.
    const stand = (x, z) => z === -1 && (x === 2 || x === b.width - 3)
    const g = {solid: () => false, columns: (x, z) => {
      if (x >= 0 && z >= 0 && x < b.width && z < b.depth) return inside(x, z)
      return {base: -20, spans: stand(x, z) ? [{lo: 0, hi: 1}] : []}
    }}
    // The course a storey up is over 2 cubes above it: a jump takes it.
    const {path: way} = find(g, zero, at(2, -1, 1), at(b.width - 3, -1, 1))
    assert.ok(way && way.filter(l => l.hold).length > 3, 'along the front, seed ' + seed)
    const did = go(g, zero, at(2, -1, 1), way); assert.ok(!did.lost && !did.stuck && did.w.y === 1, says(did.w)); ticks += did.ticks; round++
    // Inside, along the rafters, where the floor under the middle of them is gone.
    const l = blueprint(data.tilesets.lodge, data.structures.lodge, seed, shapeOf), rooms = columnsOf(l.cubes, l.width, l.depth, shapeOf), beams = (x, z) => rooms(x, z).spans.filter(s => s.beam && s.hi === 3)
    for (let z = 1; z < l.depth - 1; z++) for (let x = 1, from = 0; x < l.width; x++) {
      if (beams(x, z).some(s => s.beam & 3)) { from ||= x; continue }
      const to = x - 1, start = from; from = 0
      if (!start || to - start < 4) continue
      const h = {solid: () => false, columns: (i, j) => ({base: -20, spans: j !== z || i < start || i > to ? [{lo: 0, hi: TALL}] : [...i === start || i === to ? [{lo: 0, hi: 1 / 8}] : [], ...beams(i, j)]})}
      const {path: along} = find(h, zero, at(start, z, 1 / 8), at(to, z, 1 / 8))
      assert.ok(along && along.filter(l => l.hold).length > to - start - 2, `under the rafters, seed ${seed}, ${start} to ${to} at ${z}`)
      const went = go(h, zero, at(start, z, 1 / 8), along); assert.ok(!went.lost && !went.stuck, says(went.w)); ticks += went.ticks; under++
    }
  }
  assert.ok(under > 5, under + ' rafters'); notes.push(round + ' walls of a building along its own ledge, ' + under + ' of its rafters')
  fs.rmSync(out, {recursive: true, force: true})
}
console.log('PASS handholds: ' + notes.join('; ') + '; ' + ticks + ' ticks')

// Natural town routes must use the physical world height of a hold. With
// the terrain a cell above the wall foundation, a Rogue can catch a ledge
// three cells above the ground, then pull itself onto the right floor.
{
  const {steer} = require('./leaps.test.cjs')
  for (const lip of [false, true]) {
    const columns=(x,z)=>x<2?undefined:{base:10,spans:[{lo:10,hi:14,...lip&&{lip:{faces:2,lo:13.8,hi:14}}}]}
    columns.ground=(x,z)=>11+z*.25
    const g={solid:(x,z)=>Math.abs(x)>10||Math.abs(z)>8,columns}
    const rogue=who(4,4), by=byRogue(rogue,g)
    const from={x:1,z:0,y:0}, to={x:3,z:0,y:14}
    const route=findPath(g,from,[to],{leaps:{by,trials:new leaps.Trials(1000)},budget:4000})
    assert.ok(route, 'natural ledge route exists')
    assert.ok(route.some(n=>n.hold && n.y===12),'route uses the actual world hold height')
    let w={...from,vy:0,crouch:false}, at=0
    for(let i=0;i<1000&&at<route.length;i++){
      const s=steer(w,route,at,undefined,0.2,columns)
      at=s.at
      assert.ok(!s.lost,'the same NPC can execute its route')
      if(at<route.length)w=by.tick(w,s.mx,s.mz,s.act)
    }
    assert.ok(at===route.length&&!w.grip&&w.y===14&&w.vy===0,'NPC reaches natural structure top')
  }
  console.log('PASS natural-town NPC catch and pull routes on a full block and a projecting lip')
}
function byRogue(one,g){return {...one.in(g),hands:true}}
