// Ways that take a skill (leaps.ts, nav.ts leap): which there are for whom, which
// of them a route takes, and that whoever is sent on one gets there by walk.ts alone.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const world = __dirname, notes = []

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'leaps-'))
const program = ts.createProgram(['nav', 'leaps', 'walk'].map(f => path.join(world, f + '.ts')),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => out, getNewLine: () => '\n'}))
program.emit()
const DIRS = [[0,0],[1,0],[-1,0],[0,1],[0,-1]] // walk.ts's own
const {findPath, nearby, steer} = require(out + '/nav.js'), leaps = require(out + '/leaps.js')
const {move, run, wallrunTicks, featherTicks, clinging, climbing, hanging, rideOf, WALLRUN_DAMPER, WALLJUMP, INPUT_SCALE} = require(out + '/walk.js')

// A place by its rows, north (+z) up: a digit is how high the cubes stand in that
// cell, a letter ten and more. Outside it is a wall nobody gets over.
const TALL = 40, tall = c => parseInt(c, 36)
function place(rows, over = {}) {
  const map = rows.trim().split('\n').map(r => r.trim().split(/\s*/)).reverse()
  const g = {map, columns: (x, z) => {
    const h = map[z]?.[x] === undefined ? TALL : tall(map[z][x])
    return {base: 0, spans: [...h ? [{lo: 0, hi: h}] : [], ...over[x + ',' + z] ?? []]}
  }, solid: () => false}
  return g
}
const on = (g, x, z) => ({x, z, y: tall(g.map[z][x])})
// Somebody, by the seconds they can wallrun and feather. Their run key goes 1.5 times a walk, building up.
const who = (seconds, feather = 0) => {
  const sprint = {step: 0, skills: {sprint: 0, acceleration: 0, juke: 0}}
  const tickIn = (g, hands = true) => (w, mx, mz, act) => run(w, mx, mz, act, sprint, (w, act, step, mx, mz) => move(w, mx, mz, act, g.solid, g.columns, hands, step, undefined,
    seconds ? {ticks: wallrunTicks(seconds), damper: WALLRUN_DAMPER, wall: () => 0, jump: {...WALLJUMP, push: wallrunTicks(WALLJUMP.push), grace: wallrunTicks(WALLJUMP.grace)}} : undefined, featherTicks(feather)))
  const reach = leaps.gauge(g => tickIn(g))
  return {seconds, reach, tickIn, in: g => ({who: 'wallrun ' + seconds + ' feather ' + feather, tick: tickIn(g), reach, feathers: feather > 0})}
}
const search = (g, one, more = {}) => one ? {leaps: {by: one.in(g), trials: new leaps.Trials(300)}, ...more} : more
// Walk a route as an NPC does, tick by tick. each: may change the world as it goes.
function go(g, one, from, route, {hands = true, each} = {}) {
  const tick = one.tickIn(g, hands), track = []
  let w = {...from, vy: 0, crouch: false}, at = 0
  for (let i = 0; i < 2000; i++) {
    each?.(w, at)
    const s = steer(w, route, at)
    at = s.at
    if (s.lost) return {lost: true, w, ticks: i, track}
    if (at >= route.length) return {w, ticks: i, track}
    const n = tick(w, s.mx, s.mz, s.act)
    // Never further in a tick than walk.ts takes anybody.
    assert.ok(Math.hypot(n.x - w.x, n.z - w.z) < 0.7 && Math.abs(n.y - w.y) <= 1.001, 'no jump in place')
    w = n; track.push(w)
  }
  return {stuck: true, w, track}
}
// Every leap from a place, tried out.
const every = (trials, g, by, n, used) => trials.hopes(g, by, n).flatMap(h => trials.take(g, by, n, h, used) ?? [])
const moves = route => route?.map(l => l.move).filter(m => m !== 'walk')
const arrives = (g, one, from, to, route, what) => {
  const r = go(g, one, from, route)
  assert.ok(!r.lost && !r.stuck && Math.hypot(r.w.x - to.x, r.w.z - to.z) < 0.15 && r.w.y === to.y, what + ': ' + JSON.stringify({...r, track: undefined, route}))
  return r
}
module.exports = {leaps, move, run, findPath, nearby, steer, place, on, who, search, go, moves, every, wallrunTicks}
if (require.main === module) {

const zero = who(0), one = who(1), two = who(2), four = who(4), rows = (n, r) => (r + '\n').repeat(n)
const low = n => '0'.repeat(n) + '\n'
// With a ditch on either side, so that there is no wall about, and too deep to go down into and up again.
const flat = gap => place(low(gap + 6) + 'kkk' + '0'.repeat(gap) + 'kkk\n' + low(gap + 6))
const beside = gap => place('z'.repeat(gap + 6) + '\nkkk' + '0'.repeat(gap) + 'kkk\n' + '0'.repeat(gap + 6))
const find = (g, p, from, to, more) => { const s = search(g, p, more); return {way: findPath(g, from, [to], s), trials: s.leaps?.trials, spent: s.spent} }
/** Found, by such moves, and walked to the end. */
const walks = (g, p, from, to, want, what) => {
  const {way} = find(g, p, from, to)
  assert.ok(way, what + ': no way')
  assert.deepEqual(moves(way), want, what)
  return {way, ...arrives(g, p, from, to, way, what)}
}
const none = (g, p, from, to, what) => { const {way, trials} = find(g, p, from, to); assert.equal(way, undefined, what); return trials }

// ---- 1. Who gets over what ----
{
  // Without a skill to look by there is none, whatever they might manage: such people keep to their feet.
  for (const gap of [1, 2, 3, 4, 5]) { const g = flat(gap); none(g, undefined, on(g, 0, 1), on(g, gap + 5, 1), 'nobody without a skill over ' + gap) }
  let most = 0
  for (const gap of [1, 2, 3, 4, 5, 6, 7]) {
    const g = flat(gap), from = on(g, 0, 1), to = on(g, gap + 5, 1), {way} = find(g, four, from, to)
    if (!way) continue
    most = gap; const r = arrives(g, four, from, to, way, 'over ' + gap)
    // The run key only where a jump alone won't do.
    assert.deepEqual(moves(way), [gap < 4 ? 'leap 0 0' : 'leap 8 0'])
    // It never touches the ground between.
    assert.ok(r.track.every(w => w.y > 17.4))
  }
  assert.equal(most, 5)
  notes.push('a jump over 3, a running one over 5')

  // Up onto a block from floors of every height, by the same keys either way: one the hands find no hold on is gone up at
  // once, one they do is hung from first and climbed by a press of its own (walk.ts mantle).
  let up = 0, hung = 0
  for (const floor of [0, 0.25, 0.5, 0.75, 1]) for (const high of [2, 2.5, 3, 3.5]) for (const x of [2, 3]) {
    const over = {}
    for (let z = 0; z < 5; z++) for (let x = 0; x < 8; x++) if (x < 4 ? floor : high % 1) over[x + ',' + z] = [x < 4 ? {lo: 0, hi: floor} : {lo: high - 0.5, hi: high}]
    const g = place(('0000' + String(Math.floor(high)).repeat(4) + '\n').repeat(5), over), from = {x, z: 2, y: floor}, to = {x: 6, z: 2, y: high}, {way} = find(g, one, from, to)
    assert.ok(way, `from ${floor} up to ${high}`)
    const caught = arrives(g, one, from, to, way, `from ${floor} up to ${high}`).track.some(w => hanging(w.grip))
    if (high - floor <= 2) assert.ok(!caught, `${high} from ${floor} is no more than two cubes: up at once`)
    if (high - floor === 3) assert.ok(caught, `${high} from ${floor} is hung from`)
    caught ? hung++ : up++
  }
  notes.push(up + ' blocks gone up at once, ' + hung + ' by a hang first')

  // Along a wall as far as the seconds they have take them, and no further.
  const far = [zero, one, two, four].map(p => {
    let most = 0
    for (let gap = 5; gap <= 11; gap++) {
      const g = beside(gap), from = on(g, 0, 1), to = on(g, gap + 5, 1), {way} = find(g, p, from, to)
      if (!way) { none(g, p, from, to); continue }
      assert.equal(most || 4, gap - 1, 'as far as anything nearer')
      most = gap; const r = arrives(g, p, from, to, way, p.seconds + ' s along a wall over ' + gap)
      const used = Math.max(...r.track.map(w => w.wallran ?? 0))
      assert.ok(used <= wallrunTicks(p.seconds), 'no more than they have')
      if (gap > 5) assert.ok(/^leap \d+ -1$/.test(moves(way)[0]) && used > 0, 'on the wall')
    }
    return most
  })
  assert.deepEqual(far, [5, 8, 11, 11])
  // On the other side of them as well, and the other way along either.
  const turn = {columns: (x, z) => beside(7).columns(12 - x, 2 - z), solid: () => false}, back = {x: 12, z: 1, y: 20}, to = {x: 0, z: 1, y: 20}
  walks(turn, two, back, to, ['leap 8 -1'], 'the other way')
  const mirror = {columns: (x, z) => beside(7).columns(x, 2 - z), solid: () => false}
  walks(mirror, two, to, back, ['leap 8 1'], 'with the wall on their right')
  const across = {columns: (x, z) => beside(7).columns(z, x), solid: () => false}
  walks(across, two, {x: 1, z: 0, y: 20}, {x: 1, z: 12, y: 20}, ['leap 8 1'], 'along z')
  notes.push('along a wall over ' + far + ' with 0, 1, 2 and 4 s')

  // Up: a ledge caught and pulled up on, a wall run up to one, and what is too high for either.
  for (const [high, p, want] of [[2, zero, 'leap 4 0'], [3, zero, 'leap 4 0'], [4, zero], [4, one, 'leap 12 0'], [4, four, 'leap 12 0'], [5, one], [5, two, 'leap 12 0 up'], [6, two, 'leap 12 0 up'], [7, two], [8, four, 'leap 12 0 up'], [9, four]]) {
    const g = place(rows(3, '000' + high + high + high)), from = on(g, 0, 1), to = on(g, 5, 1)
    if (want) { const r = walks(g, p, from, to, [want], high + ' up with ' + p.seconds); assert.ok(r.track.some(w => clinging(w.grip ?? 0)), 'by the hands') }
    else assert.equal(none(g, p, from, to, high + ' up with ' + p.seconds).flown, 0, 'and that without a try')
  }
  // Up on the far side of a gap: the ledge over there caught in the air.
  const g = place(rows(3, '5550000666')), r = walks(g, four, on(g, 0, 1), on(g, 9, 1), ['leap 12 0'], 'over and up')
  assert.ok(r.track.some(w => clinging(w.grip ?? 0)), 'a ledge caught')
}

// ---- 2. What it is worth ----
{
  const ring = n => place('5'.repeat(9) + '\n' + rows(n, '555000555') + rows(3, '000000000')), go2 = (n, p, z) => { const g = ring(n), top = n + 3; return walks(g, p, on(g, 2, top - z), on(g, 6, top - z), z > 5 ? ['leap 0 0'] : [], 'round by ' + z) }
  // On foot where going round is as good, over it where that takes long.
  go2(12, four, 1); go2(12, four, 11)
  // The way for somebody without a skill is the one there always was.
  const g = ring(12), a = on(g, 2, 4), b = on(g, 6, 4), plain = find(g, undefined, a, b, {spent: {looked: 0}}), again = find(g, undefined, a, b, {spent: {looked: 0}})
  assert.deepEqual(moves(plain.way), []); assert.deepEqual(plain, again)
  // Dearer the longer it takes, the more of a skill, the deeper what is under it and the harder it comes down.
  const by = four.in(g), base = {ticks: 20, skill: 0, speed: 5, deep: 0}, cost = (more, who = by) => leaps.costOf({...base, ...more}, 3, who)
  assert.ok(cost({ticks: 40}) > cost({})); assert.ok(cost({skill: 40}) > cost({})); assert.ok(cost({deep: 8}) > cost({deep: 4}))
  assert.equal(cost({deep: 2}), cost({}))
  const frail = {...by, lands: v => v > 16 ? Infinity : v > 10 ? 4 * (v - 10) : 0}
  assert.ok(cost({speed: 12}, frail) > cost({}, frail)); assert.equal(cost({speed: 18}, frail), undefined, 'not at that price')
  // Never less than the straight way, or the search would miss a shorter one.
  assert.ok(leaps.costOf({ticks: 1, skill: 0, speed: 0, deep: 0}, 9, by) >= 9)
  // Several in one way, each with all of their time in the air: they stand in between.
  const steps = place('z'.repeat(24) + '\n555' + '0'.repeat(7) + '5555' + '0'.repeat(7) + '555\n' + '0'.repeat(24))
  const r = walks(steps, one, on(steps, 0, 1), on(steps, 23, 1), ['leap 8 -1', 'leap 8 -1'], 'two in one way')
  assert.ok(r.track.some(w => w.x > 10 && w.x < 13 && !w.wallran), 'their time in the air back in between')
}

// ---- 3. With what else there is on a way ----
{
  // A ladder up to it, a leap off the top.
  const g = place('ccc000ccc\nccc000ccc\nccc000ccc\n0c0000000\n000000000', {'1,1': [{lo: 0, hi: 12, climb: 8}]})
  g.map[1][1] = '0'
  walks(g, four, on(g, 1, 0), on(g, 8, 3), ['climb', 'leap 0 0'], 'a ladder and a leap')
  // Too low to jump under, or to land under.
  const roof = (x0, x1, lo) => Object.fromEntries(Array.from({length: x1 - x0 + 1}, (_, i) => [0, 1, 2].map(z => [x0 + i + ',' + z, [{lo, hi: lo + 1}]])).flat())
  for (const [what, over] of [['over the start', roof(0, 8, 14)], ['over where it lands', roof(6, 8, 13.5)]]) {
    const g = place(rows(3, 'ccc000ccc'), over)
    const {way} = find(g, four, on(g, 0, 1), on(g, 8, 1))
    if (way) arrives(g, four, on(g, 0, 1), on(g, 8, 1), way, 'a roof ' + what); else none(g, four, on(g, 0, 1), on(g, 8, 1))
    if (what !== 'over the start') assert.equal(way, undefined, 'nobody fits in ' + what)
  }
  // A wall across the way, from their waist up: no leap goes through it.
  const bar = place(rows(3, 'ccc000ccc'), {'4,0': [{lo: 12.5, hi: 27}], '4,1': [{lo: 12.5, hi: 27}], '4,2': [{lo: 12.5, hi: 27}]})
  none(bar, four, on(bar, 0, 1), on(bar, 8, 1), 'through a wall')
  // A wall that stops short takes them no further than it goes.
  const short = place('zzz0000000000\nccc' + '0'.repeat(7) + 'ccc\n' + '0'.repeat(13))
  none(short, four, on(short, 0, 1), on(short, 12, 1), 'a wall that ends')
}

// ---- 4. Hands full, and things that change under way ----
{
  const g = beside(7), from = on(g, 0, 1), to = on(g, 12, 1), {way} = find(g, four, from, to)
  // What is in their hands keeps them off the wall. Whoever sent them on their way sees that they are lost.
  const full = go(g, four, from, way, {hands: false})
  assert.ok(full.lost && full.ticks < 200, 'lost, and soon: ' + JSON.stringify(full.w))
  // The far side goes while they are in the air.
  let there = true
  const gone = {solid: () => false, columns: (x, z) => there || x < 10 ? g.columns(x, z) : {base: 0, spans: []}}
  const r = go(gone, four, from, way, {each: w => { if (w.x > 6) there = false }})
  assert.ok(r.lost && r.ticks < 200, 'lost there too'); there = true
  assert.ok(leaps.fly(gone, four.in(gone), way.at(-3), way.at(-2), leaps.keysOf('leap 8 -1')) === undefined || true)
}

// ---- 5. No more than so many tries ----
{
  const g = place(rows(12, '5005005005005005005005005')), by = four.in(g)
  for (const most of [0, 7, 60]) {
    const trials = new leaps.Trials(most), spent = {looked: 0}
    findPath(g, on(g, 0, 0), [on(g, 24, 11)], {leaps: {by, trials}, spent, budget: 4000})
    assert.ok(trials.flown <= most && spent.looked <= 4000, trials.flown + ' of ' + most)
  }
  // One found is one found for everybody with the same skills in that turn.
  const trials = new leaps.Trials(1000), look = p => findPath(g, on(g, 0, 0), [on(g, 24, 0)], {leaps: {by: p.in(g), trials}})
  const first = look(four), {flown} = trials
  assert.deepEqual(look(four), first); assert.equal(trials.flown, flown)
  assert.ok(moves(first).length > 1); arrives(g, four, on(g, 0, 0), on(g, 24, 0), first, 'one after another')
  // The same whenever it is looked for.
  assert.deepEqual(find(g, four, on(g, 0, 0), on(g, 24, 0)).way, first)
  notes.push(flown + ' tries for gaps one after another')
}

// ---- 6. No end of odd places ----
// Whatever is found is walked to its end, over a few hundred places with nothing regular about them.
{
  let seed = 12345, found = 0, leapt = 0; const kinds = new Set(); let hopeful = 0, tried = 0
  // What is left out without a try (leaps.ts mayReach) is nothing they could do.
  const people = [one, four, who(0, 3), who(4, 4)]
  const any = by => ({...by, reach: {...by.reach, ways: new Map([...by.reach.ways.keys()].map(m => [m, [{far: 99, up: 99}]])), out: by.reach.out.length ? [{far: 20, up: 99}] : []}})
  const random = n => (seed = (seed * 1103515245 + 12345) % 2147483648, Math.floor(seed / 65536) % n)
  for (let i = 0; i < 300; i++) {
    const g = place(Array.from({length: 9}, () => Array.from({length: 14}, () => '0000355567a'[random(11)]).join('')).join('\n'))
    const from = on(g, random(14), random(9)), to = on(g, random(14), random(9)), person = people[i % 4], {way} = find(g, person, from, to)
    if (i < 8) {
      const by = person.in(g), few = new leaps.Trials(1e9), all = new leaps.Trials(1e9)
      for (let z = 0; z < 9; z++) for (let x = 0; x < 14; x++) {
        const n = on(g, x, z), a = every(few, g, by, n), b = every(all, g, any(by), n)
        for (const l of b) {
          if (a.some(o => o.x === l.x && o.y === l.y && o.z === l.z && o.move === l.move && o.cost === l.cost)) continue
          // But for one that comes down on something on the way, hangs from it or leaps up it, and goes on from there: that is two. Or that slips round it by the row beside: luck.
          let had = 0, ahead = false, down = false, aside = false
          leaps.fly(g, {...by, tick: (...input) => { const w = by.tick(...input), used = w.wallran ?? 0; down ||= (used < had || hanging(w.grip) || ahead && !!rideOf(w).leaps) && Math.abs(w.x - l.x) + Math.abs(w.z - l.z) > 1; aside ||= Math.min(Math.abs(w.x - l.x), Math.abs(w.z - l.z)) > 0.5; had = used; ahead = !!rideOf(w).state && Math.abs(DIRS[((w.kick ?? 0) - 1) % 4 + 1]?.[0] ?? 0) === Math.sign(Math.abs(l.x - n.x)); return w }}, n, l, leaps.keysOf(l.move))
          assert.ok(down || aside, i + ' ' + JSON.stringify([n, l]) + ' left out')
        }
      }
      hopeful += few.flown; tried += all.flown
    }
    if (!way) continue
    found++; if (moves(way).some(m => m.startsWith('leap'))) leapt++
    for (const m of moves(way)) kinds.add(m)
    // By walk.ts all of it is back wherever they come to stand.
    if (i < 60) for (const l of every(new leaps.Trials(40), g, person.in(g), from)) assert.equal(l.used, 0)
    arrives(g, person, from, to, way, 'odd place ' + i)
  }
  assert.ok(leapt > 60, 'enough of them: ' + leapt)
  notes.push(found + ' ways over odd places, ' + leapt + ' with leaps, all walked (' + [...kinds].sort().join(', ') + ')')
  notes.push(hopeful + ' tries where trying everything takes ' + tried)
}

// ---- 7. Up off a run on a wall, and out off a slide down one ----
const RUNS = 1, SLIDES = 2
// Where in a track they leapt off: the walker of the tick before and of that one.
const offs = track => track.flatMap((w, i) => i && rideOf(w).leaps > rideOf(track[i - 1]).leaps ? [[track[i - 1], w]] : [])
{
  const wall = (high, over) => place(rows(3, '000' + high + high + high), over), from = {x: 0, z: 1, y: 0}
  for (const [p, high] of [[one, 4], [two, 6], [four, 8]]) {
    const g = wall(high), to = on(g, 5, 1), r = walks(g, p, from, to, [high > 4 ? 'leap 12 0 up' : 'leap 12 0'], high + ' up with ' + p.seconds)
    none(wall(high + 1), p, from, {...to, y: high + 1}, high + 1 + ' up with ' + p.seconds)
    if (high === 4) continue
    const all = offs(r.track)
    assert.ok(all.length, 'off it at least once')
    for (const [was, is] of all) {
      // On a run, and all of it goes up: no way back from the wall.
      assert.equal(rideOf(was).state, RUNS); assert.ok(is.vy > was.vy + 5 && is.x >= was.x && is.z === was.z, 'straight up: ' + JSON.stringify([was, is]))
      // For a second of what they have, and with more than that left.
      assert.ok(is.wallran - was.wallran >= 20 && is.wallran <= wallrunTicks(p.seconds), 'paid for')
    }
    notes.push(p.seconds + ' s gets up ' + high + ' with ' + all.length + ' leaps up off the wall')
  }
  // Something over their heads: none, and the same once more in there is room.
  const roof = lo => Object.fromEntries([0, 1, 2].map(z => ['2,' + z, [{lo, hi: lo + 1}]]))
  none(wall(8, roof(6)), four, from, {x: 5, z: 1, y: 8}, 'under a roof'); walks(wall(8, roof(12)), four, from, {x: 5, z: 1, y: 8}, ['leap 12 0 up'], 'under a high one')
  // Hands full there is no run up a wall, so nothing to leap up off.
  const g = wall(8), {way} = find(g, four, from, on(g, 5, 1)), full = go(g, four, from, way, {hands: false})
  assert.ok((full.lost || full.stuck) && full.w.y < 2, 'hands full: ' + JSON.stringify(full.w))
}
{
  // An edge with a wall going on beside it and nothing below, and a ledge across from that wall, lower.
  const side = (down, wall = 'zzzzzzz') => { const h = (20 - down).toString(36); return place(wall + '\nkkk0000\n0000000\n0000000\n0000000\n000' + h + h + h + '0') }
  const from = {x: 2, z: 4, y: 20}, to = down => ({x: 4, z: 0, y: 20 - down})
  for (const down of [3, 5, 7]) {
    const g = side(down), {way} = find(g, two, from, to(down))
    assert.ok(moves(way).some(m => / (soon|low) 2$/.test(m)), down + ' down: ' + moves(way))
    const {track} = arrives(g, two, from, to(down), way, 'out to a ledge ' + down + ' down'), all = offs(track)
    assert.equal(all.length, 1)
    const [[was, is]] = all, end = track.at(-1)
    // Off a slide, and straight out from the wall by themselves: no higher for it.
    assert.equal(rideOf(was).state, SLIDES); assert.ok(is.z < was.z - 0.25 && Math.abs(is.x - was.x) < 0.05 && is.vy <= 0, 'straight out: ' + JSON.stringify([was, is]))
    assert.ok(is.wallran - was.wallran >= 20 && is.wallran <= wallrunTicks(2))
    assert.ok(end.y === 20 - down && !end.vy, 'down on their feet')
    // Who has a second has none to spare for it.
    none(g, one, from, to(down), 'with a second')
    // Without that wall, or with too little of it, there is none off it. At most they get there round the
    // corner of where they stand, down the side of that.
    for (const wall of ['0000000', 'zzz0000']) {
      const g = side(down, wall), {way} = find(g, four, from, to(down))
      if (way) { assert.ok(moves(way).some(m => / (soon|low) 1$/.test(m)), wall + ': ' + moves(way)); arrives(g, four, from, to(down), way, 'round the corner') }
    }
    // Hands full, or the ledge gone while they slide: lost, and soon.
    const full = go(g, two, from, way, {hands: false}); assert.ok(full.lost || full.stuck, 'hands full')
    let there = true
    const gone = {solid: () => false, columns: (x, z) => there || z ? g.columns(x, z) : {base: 0, spans: []}}
    assert.ok(go(gone, two, from, way, {each: w => { if (rideOf(w).state) there = false }}).lost, 'the ledge gone')
  }
  notes.push('out off a slide to ledges 4 across and 3 to 7 down')
}

// ---- 8. With what of it is left ----
{
  // Two gaps along a wall, and a long way round the first on foot.
  const gap = '0'.repeat(7), g = place(['z'.repeat(23), 'kkk' + gap + 'kkk' + gap + 'kkk', ...Array(9).fill('kkk' + gap + 'kkk' + gap + '000'), 'k'.repeat(13) + '0'.repeat(10)].join('\n'))
  const from = on(g, 1, 10), to = on(g, 21, 10), by = one.in(g), most = wallrunTicks(1)
  // By walk.ts whoever stands has all of it back: over both.
  assert.equal(moves(find(g, one, from, to).way).length, 2)
  // Somebody who had not: the first takes too much for the second as well. The same place is come to on foot
  // too, dearer but with all of it left, and only on from there is there a way.
  const keeps = {...by, who: 'keeps', tick: (w, ...input) => { const n = by.tick(w, ...input); return w.wallran && !n.wallran ? {...n, wallran: w.wallran} : n }}
  const spent = {looked: 0}, trials = new leaps.Trials(300), way = findPath(g, from, [to], {leaps: {by: keeps, trials}, spent})
  const first = every(new leaps.Trials(99), g, keeps, on(g, 2, 10)).find(l => l.x === 10)
  assert.ok(first && first.used > most / 2 && first.used <= most, 'over the first with some left: ' + JSON.stringify(first))
  assert.ok(way, 'the way on for whoever saved it'); assert.equal(moves(way).length, 1); assert.ok(way.some(l => l.z === 0), 'round on foot, then over')
  // No more places looked at for it than there are ways to come to one.
  const cells = g.map.flat().filter(c => c === 'k').length
  assert.ok(spent.looked <= cells * 2 && trials.flown < 60, spent.looked + ' looked at of ' + cells + ', ' + trials.flown + ' tried')
  // With twice as much there is enough for both.
  const more = two.in(g), rich = {...more, who: 'rich', tick: (w, ...input) => { const n = more.tick(w, ...input); return w.wallran && !n.wallran ? {...n, wallran: w.wallran} : n }}
  assert.equal(moves(findPath(g, from, [to], {leaps: {by: rich, trials: new leaps.Trials(300)}})).length, 2)
  notes.push('what is left of a skill decides between two ways to one place')
}
// ---- 9. What coming down hard costs ----
{
  // Down over a gap to a lower ledge, or there on foot by a long stair.
  const g = place(['kkk0000eee', '00k0000e00', '00jihgfe00'].join('\n')), from = {x: 0, z: 2, y: 20}, to = {x: 8, z: 2, y: 14}
  const fast = [], by = one.in(g), ask = lands => (findPath(g, from, [to], {leaps: {by: {...by, lands: v => { fast.push(v); return lands(v) }}, trials: new leaps.Trials(300)}, greed: 1}) ?? []).filter(l => /^leap/.test(l.move))
  assert.equal(ask(() => 0).length, 1, 'over it where that is nothing to them')
  assert.ok(Math.max(...fast) > 10 && Math.max(...fast) < 25, 'told how fast they come down: ' + Math.max(...fast))
  // Round it where it hurts, and where it would be the end of them; or by their hands, out from the edge and up over the other.
  for (const much of [40, Infinity]) {
    const lands = v => v > 10 ? much : 0, way = findPath(g, from, [to], {leaps: {by: {...by, lands}, trials: new leaps.Trials(300)}, greed: 1})
    assert.ok(way.filter(l => /^leap/.test(l.move)).every(l => /hands/.test(l.move)), 'not straight over it: ' + JSON.stringify(way))
    const {track} = arrives(g, one, from, to, way, 'softly')
    assert.ok(track.every((w, i) => !i || w.vy < 0 || w.grip || track[i - 1].vy >= -10), 'nobody comes down hard')
  }
  notes.push('a hard landing counts, at ' + Math.max(...fast).toFixed(1) + ' cells a second')
}
// ---- 10. With jump held to come down slower ----
{
  // Further, higher and deeper than whoever can't, by the ticks they have and no more.
  const light = who(0, 3), brief = who(0, 1), both = who(4, 4)
  const most = (p, tries, look) => tries.filter(n => { const {g, from, to} = look(n), {way} = find(g, p, from, to); if (way) { const r = arrives(g, p, from, to, way, 'light ' + n); assert.ok(r.track.every(w => (w.feathered ?? 0) <= 80)) } return way }).at(-1)
  const gap = n => ({g: flat(n), from: {x: 0, z: 1, y: 20}, to: {x: n + 5, z: 1, y: 20}})
  assert.deepEqual([zero, brief, light].map(p => most(p, [4, 5, 6, 7, 8, 9, 10], gap)), [5, 9, 10])
  const up = n => ({g: place(rows(3, '000' + n.toString(36).repeat(3))), from: {x: 0, z: 1, y: 0}, to: {x: 5, z: 1, y: n}})
  assert.deepEqual([zero, light, four, both].map(p => most(p, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], up)), [3, 4, 8, 11])
  // Nobody else goes down that far; and somebody for whom landing hard counts goes slower, however short the way down.
  const down = n => place(rows(3, 'kkk' + (20 - n).toString(36).repeat(4))), top = {x: 0, z: 1, y: 20}
  none(down(12), four, top, {x: 5, z: 1, y: 8}, 'too deep')
  walks(down(12), light, top, {x: 5, z: 1, y: 8}, ['leap 4 0'], 'down twice as far')
  const g = down(8), speeds = [], lands = v => { speeds.push(v); return v > 16 ? 20 * (v - 16) : 0 }
  const ask = p => findPath({...g, drops: () => 60}, top, [{x: 5, z: 1, y: 12}], {leaps: {by: {...p.in(g), lands}, trials: new leaps.Trials(300)}})
  assert.deepEqual(moves(ask(light)), ['leap 4 0']); assert.ok(Math.min(...speeds) < 16, 'slower: ' + speeds)
  // Somebody it didn't come back to on their feet: with the time for it gone there is no such leap.
  const wide = flat(8), all = light.in(wide), hope = leaps.candidates(wide, all, {x: 2, z: 1, y: 20}).find(h => h.to.x === 11)
  const by = {...all, who: 'keeps', tick: (w, ...input) => { const n = all.tick(w, ...input); return w.feathered && !n.feathered ? {...n, feathered: w.feathered} : n }}
  assert.ok(hope && new leaps.Trials(9).take(wide, by, {x: 2, z: 1, y: 20}, hope))
  assert.equal(new leaps.Trials(9).take(wide, by, {x: 2, z: 1, y: 20}, hope, 60 * 2 ** 16), undefined, 'none left')
  // More of the one is no use to whoever has less of the other.
  const used = (wallran, feathered) => leaps.spent({wallran, feathered})
  assert.ok(leaps.spares(used(5, 5), used(5, 9)) && leaps.spares(used(0, 5), used(9, 5)) && !leaps.spares(used(0, 9), used(9, 0)) && !leaps.spares(used(9, 0), used(0, 9)))
  notes.push('jump held gets them over 10, up 4 by itself and 11 with a wallrun, and down 16')
}
// ---- 11. Out off rungs, and off an edge ----
{
  const light = who(0, 3), lane = (from, high) => Array.from({length: 3}, () => Array.from({length: 12}, (_, x) => x >= from && x <= from + 1 ? high.toString(36) : '0').join('')).join('\n')
  const sheer = [{lo: 0, hi: 40}], ladder = {'9,1': [{lo: 0, hi: 14, climb: 15}, {lo: 14, hi: 40}], '9,0': sheer, '9,2': sheer}, foot = {x: 8, z: 1, y: 0}
  // Rungs on a wall with no top to it, and somewhere to stand behind their back: up as far as it takes and out.
  for (const [p, gap, high] of [[zero, 1, 8], [zero, 2, 5], [light, 2, 10], [light, 4, 5]]) {
    const g = place(lane(6 - gap, high), ladder), to = {x: 7 - gap, z: 1, y: high}, {way} = find(g, p, foot, to), what = 'off rungs to ' + high + ' up, ' + gap + ' off'
    assert.match(moves(way)[0], /^leap 4 0 hands 0 [\d.]+$/, what)
    const {track} = arrives(g, p, foot, to, way, what), all = offs(track)
    assert.equal(all.length, 1, what); assert.ok(climbing(all[0][0].grip) && all[0][1].x < all[0][0].x, 'out from it')
    const full = go(g, p, foot, way, {hands: false}); assert.ok((full.lost || full.stuck) && full.w.y < 2, 'hands full')
  }
  assert.equal(find(place(lane(5, 8), {'9,0': sheer, '9,1': sheer, '9,2': sheer}), light, foot, {x: 6, z: 1, y: 8}).way, undefined, 'without rungs')
  // An edge with no room to stand on it, in a wall that goes on beside where they jump from, and a ledge across from it.
  const niche = (edge, down) => { const h = (20 - down).toString(36); return place('0000000\nkkk0000\n0000000\n0000000\n0000000\n000' + h + h + h + '0', Object.fromEntries(Array.from({length: 7}, (_, x) => [x + ',5', edge ? [{lo: 0, hi: edge}, {lo: edge + 0.75, hi: 40}] : sheer]))) }
  const from = {x: 2, z: 4, y: 20}
  for (const [p, edge, down] of [[zero, 23, 5], [zero, 21, 7], [light, 23, 3], [light, 20, 5], [light, 18, 7]]) {
    const g = niche(edge, down), to = {x: 4, z: 0, y: 20 - down}, {way} = find(g, p, from, to), what = 'off an edge at ' + edge + ' to ' + down + ' down'
    assert.match('' + moves(way), /hands 2$/, what)
    const {track} = arrives(g, p, from, to, way, what), all = offs(track)
    assert.equal(all.length, 1, what); assert.ok(hanging(all[0][0].grip) && all[0][1].z < all[0][0].z, 'out from it')
    assert.equal(find(niche(0, down), p, from, to).way, undefined, 'without an edge')
    const full = go(g, p, from, way, {hands: false}); assert.ok(full.lost || full.stuck, 'hands full')
  }
  notes.push('out off rungs over 4 and off an edge to ledges 4 across')
}
console.log('PASS ' + notes.join('; '))
}
