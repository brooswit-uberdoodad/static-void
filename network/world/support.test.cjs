// What holds a building up (support.ts), by itself: what a way to the ground
// costs, what falls when a block goes and what then falls with it, against a
// search of everything written out here the long way.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/support.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const lib = {}
new Function('exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, 'support.ts'), 'utf8'),
  {compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}}).outputText)(lib)
const {Support, stepCost, maxStrength, NONE} = lib

/** Blocks on level ground: [x, y, z, strength, more], a cube of a cell unless more says how high it lies. */
function build(list) {
  const cells = new Map(), all = list.map(([x, y, z, strength = 4, more = {}]) => {
    const p = {x, z, lo: y, hi: y + 1, strength, bears: true, there: true, ...more}, k = x + ',' + z
    cells.set(k, [...cells.get(k) ?? [], p])
    return p
  })
  const support = new Support((x, z) => cells.get(x + ',' + z) ?? [], () => 0)
  /** Take some away, and all that comes down with them. Returns what did, as [x, y, z]. */
  const strike = (...first) => {
    const down = []
    for (let next = first; next.length;) { down.push(...next); next = support.fall(next) }
    return down.filter(p => !first.includes(p)).map(p => [p.x, p.lo, p.z])
  }
  return {all, support, strike, at: (x, y, z) => all.find(p => p.x === x && p.z === z && p.lo === y)}
}
/** Every piece's cost by looking at every pair until nothing changes. */
function long(all) {
  const cost = new Map(all.filter(p => p.there).map(p => [p, p.lo <= 0 ? 0 : NONE]))
  for (let more = true; more;) {
    more = false
    for (const p of cost.keys()) for (const q of cost.keys()) {
      const step = q.bears || !p.bears ? stepCost(p, q) : undefined
      if (step !== undefined && cost.get(q) + step < cost.get(p)) { cost.set(p, cost.get(q) + step); more = true }
    }
  }
  return cost
}
/** What is left when whatever doesn't hold is taken away, everywhere, until all does. */
function settled(all) {
  for (;;) { const cost = long(all), weak = [...cost].filter(([p, c]) => c > p.strength); if (!weak.length) return cost; for (const [p] of weak) p.there = false }
}
const row = (n, f) => Array.from({length: n}, (_, i) => f(i))

// ---- What a step costs, each way ----
{
  const cube = (x, y, z) => ({x, z, lo: y, hi: y + 1}), from = cube(0, 5, 0)
  for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) for (const dy of [-1, 0, 1]) if (dx || dy || dz)
    assert.equal(stepCost(from, cube(dx, 5 + dy, dz)), {'-1': 0, 0: 1, 1: 2}[dy], 'to ' + [dx, dy, dz])
  for (const far of [cube(2, 5, 0), cube(0, 3, 0), cube(0, 7, 0), cube(1, 5, -2)]) assert.equal(stepCost(from, far), undefined, 'and to nothing it does not touch')
  // A floor is thin: it lies on the wall under it, and is level with the top of the wall beside it.
  const slab = {x: 0, z: 0, lo: 4.75, hi: 5}
  assert.equal(stepCost(slab, {x: 0, z: 0, lo: 3.75, hi: 4.75}), 0); assert.equal(stepCost(slab, {x: 1, z: 0, lo: 4.75, hi: 5}), 1)
  assert.equal(stepCost(slab, cube(1, 4, 0)), 1); assert.equal(stepCost(slab, cube(0, 5, 0)), 2); assert.equal(stepCost(cube(0, 5, 0), slab), 0)
}

// ---- What stands ----
{
  // However tall, a pillar costs nothing, even of what can carry nothing across.
  const {all, support} = build(row(200, y => [0, y, 0, 0]))
  assert.ok(all.every(p => support.stands(p) && support.cost(p) === 0))
  // Nor does a stair of blocks that meet only at their corners.
  const stair = build(row(40, y => [y, y, y % 2, 0]))
  assert.ok(stair.all.every(p => stair.support.cost(p) === 0))
}
for (const n of [0, 1, 4, 9, maxStrength]) for (const dz of [0, 1]) {
  // The first cell beside a post's top still lies on its corner. From there a beam reaches as
  // many cells as it is strong, straight or cornerwise, and no further.
  const {support, at} = build([[0, 0, 0, 0], ...row(n + 2, i => [i + 1, 1, (i + 1) * dz, n])])
  for (let i = 0; i <= n; i++) { assert.equal(support.cost(at(i + 1, 1, (i + 1) * dz)), i); assert.ok(support.stands(at(i + 1, 1, (i + 1) * dz))) }
  assert.ok(!support.stands(at(n + 2, 1, (n + 2) * dz)), n + ' is enough for ' + n + ', not for ' + (n + 1))
}
{
  // A beam far too long, asked about from its end, from its foot, and by leaps: each cell of it costs what it costs.
  const cells = row(40, i => i), orders = [cells, [...cells].reverse(), cells.map(i => i * 7 % 40), [5, 30, 12, 39, 16, 17, ...cells]]
  for (const order of orders) {
    const {support, at} = build([[0, 0, 0, 0], ...cells.map(i => [i + 1, 1, 0, maxStrength])])
    for (const i of order) assert.equal(support.cost(at(i + 1, 1, 0)), Math.min(i, NONE), 'cell ' + i + ' of ' + order)
  }
}
{
  // Hanging, in a shaft with nothing beside it: 2 a block. A roof over two posts, and a chain under its middle.
  const chain = strength => build([...[0, 6].flatMap(x => row(10, y => [x, y, 0, 0])), ...row(7, x => [x, 10, 0, 3]), ...row(3, i => [3, 9 - i, 0, strength])])
  const seven = chain(7) // the roof's middle costs 2: down and across is free, so it is 2 from what lies on a post's top
  assert.equal(seven.support.cost(seven.at(3, 10, 0)), 2)
  assert.deepEqual([9, 8, 7].map(y => seven.support.cost(seven.at(3, y, 0))), [3, 5, 7])
  assert.ok([9, 8, 7].every(y => seven.support.stands(seven.at(3, y, 0))))
  const six = chain(6)
  assert.deepEqual([9, 8, 7].map(y => six.support.stands(six.at(3, y, 0))), [true, true, false], 'one less, and the last lets go')
}
{
  // An island in the air falls however strong it is, and so does a ring, each block of which leans on the next.
  const island = build(row(27, i => [i % 3, 5 + Math.floor(i / 9), Math.floor(i / 3) % 3, maxStrength]))
  assert.ok(island.all.every(p => island.support.cost(p) === NONE && !island.support.stands(p)))
  // One look round it settles that for all of it, however many ask.
  const big = build(row(900, i => [i % 30, 5, Math.floor(i / 30), maxStrength]))
  for (const p of big.all) assert.ok(!big.support.stands(p))
  assert.ok(big.support.looked < 20_000, big.support.looked + ' looks at 900 blocks')
  const ring = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]]
  const loop = build([...ring.map(([x, z]) => [x, 3, z, maxStrength]), ...row(3, y => [0, y, 0, 0])])
  assert.ok(loop.all.every(p => loop.support.stands(p)))
  assert.equal(loop.strike(loop.at(0, 1, 0)).length, 9, 'the ring on its post, and what is left of the post above')
  assert.ok(loop.at(0, 0, 0).there, 'not what stands on the ground')
}
{
  // Another way round holds, if it is cheap enough: a bridge between two towers, one of which goes.
  const bridge = strength => build([...[0, 6].flatMap(x => row(4, y => [x, y, 0, 0])), ...row(5, i => [i + 1, 3, 0, strength])])
  const strong = bridge(4), weak = bridge(3)
  for (const b of [strong, weak]) { assert.deepEqual(b.strike(b.at(0, 3, 0)), [], 'it lies on the corner of what is left'); assert.equal(b.support.cost(b.at(1, 3, 0)), 0) }
  assert.deepEqual(strong.strike(strong.at(0, 2, 0)), []); assert.equal(strong.support.cost(strong.at(1, 3, 0)), 4, 'all the way from the other side')
  assert.deepEqual(weak.strike(weak.at(0, 2, 0)), [[1, 3, 0]], 'one less, and the end that is now too far falls, no more')
}
{
  // Furniture stands on a floor, and more of it on that, but it holds up no wall.
  const {support, strike, at} = build([[0, 0, 0, 0], [0, 1, 0, 0, {bears: false}], [0, 2, 0, 0, {bears: false}], [0, 3, 0, 9]])
  assert.ok(support.stands(at(0, 2, 0)) && !support.stands(at(0, 3, 0)))
  assert.deepEqual(strike(at(0, 0, 0)), [[0, 1, 0], [0, 2, 0], [0, 3, 0]], 'and goes down with the floor')
}

// ---- What is put up ----
{
  const {all, support} = build([[0, 0, 0, 0], ...row(6, i => [i + 1, 1, 0, 3])])
  for (const p of all) p.there = false
  const [post, ...beam] = all
  assert.ok(!support.stands(beam[0]), 'nothing to lay it on yet')
  support.place(post)
  for (const [i, p] of beam.entries()) { assert.equal(support.stands(p), i < 4, i + ' cells out'); support.place(p) } // the first lies cornerwise on the post
  // Taken away and put back, over and over: the same each time, and never held up by itself.
  for (let i = 0; i < 20; i++) {
    const down = support.fall([post])
    assert.deepEqual(new Set(down), new Set(beam), 'none of it holds up the rest'); assert.ok(beam.every(p => support.cost(p) === NONE))
    support.place(post); assert.deepEqual(beam.map(p => support.cost(p)), [0, 1, 2, 3, 4, 5])
  }
}

// ---- Any building, in any order ----
let seed = 20261222
const dice = n => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return (seed >>> 0) % n }
const shuffled = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = dice(i + 1); [a[i], a[j]] = [a[j], a[i]] } return a }
let struck = 0, fell = 0
for (let round = 0; round < 400; round++) {
  const w = 2 + dice(4), h = 3 + dice(5), list = []
  for (let x = 0; x < w; x++) for (let z = 0; z < w; z++) for (let y = 0; y < h; y++) {
    if (dice(3)) list.push([x, y, z, dice(4), {bears: !!dice(7)}])
    if (!dice(3)) list.push([x, y, z, dice(6), {lo: y - 0.25, hi: y, bears: true}])
  }
  const plan = () => { const b = build(list); settled(b.all); for (const p of b.all) p.cost = undefined; return b }
  const [one, two, sum] = [plan(), plan(), plan()], start = one.all.map((p, i) => i).filter(i => one.all[i].there)
  const go = shuffled(start).slice(0, 1 + dice(1 + (start.length >> 1)))
  // At once, with the costs known or not; and one after the other the other way round, all that falls shuffled too.
  if (dice(2)) for (const p of one.all) if (p.there) one.support.cost(p)
  one.strike(...go.map(i => one.all[i]))
  for (const i of [...go].reverse()) for (let next = [two.all[i]].filter(p => p.there); next.length;) {
    const [first, ...rest] = shuffled(next)
    next = [...new Set([...rest, ...two.support.fall([first])])].filter(p => p.there && !two.support.stands(p))
  }
  for (const i of go) sum.all[i].there = false
  const cost = settled(sum.all), there = b => b.all.map(p => p.there)
  assert.deepEqual(there(one), there(sum), 'round ' + round); assert.deepEqual(there(two), there(sum), 'in any order')
  sum.all.forEach((p, i) => { if (p.there) assert.deepEqual([one, two].map(b => b.support.cost(b.all[i])), [cost.get(p), cost.get(p)]) })
  // And back up, in any order.
  for (const p of shuffled(one.all)) one.support.place(p)
  const whole = long(one.all)
  for (const [p, c] of whole) assert.equal(one.support.cost(p), c)
  struck += go.length; fell += start.length - cost.size - go.length
}
assert.ok(fell > 200, String(fell))

// ---- A great hall, all of it in the air but its walls ----
{
  const n = 60, list = []
  for (let x = 0; x < n; x++) for (let z = 0; z < n; z++) for (let y = 0; y < 10; y++) {
    const wall = !x || !z || x === n - 1 || z === n - 1, post = x % 6 === 3 && z % 6 === 3
    if (wall || post || y === 9) list.push([x, y, z, wall || post ? 0 : 4])
  }
  const {all, support, strike, at} = build(list)
  assert.ok(all.every(p => support.stands(p)))
  // One block out of the roof costs a look round it, not at the building.
  const hole = at(33, 9, 30)
  support.looked = 0
  assert.deepEqual(strike(hole), [])
  const small = support.looked
  assert.ok(small < 2000, String(small))
  // Every post at its foot: the roof comes down but for what the walls hold.
  const began = Date.now(), down = strike(...all.filter(p => p.lo === 0 && p.x % 6 === 3 && p.z % 6 === 3))
  const left = all.filter(p => p.there && p.lo === 9), edge = p => Math.min(p.x, p.z, n - 1 - p.x, n - 1 - p.z)
  assert.ok(left.every(p => edge(p) <= 5) && all.every(p => p.there || !p.strength || edge(p) > 5 || p === hole), 'as far in as four and a corner reach')
  console.log(`PASS support: ${struck} blocks out of 400 buildings brought down ${fell} more, the same in any order; a roof of ${n * n} on 100 posts: ${small} looks for one block out of it, and ${down.length} down with the posts in ${Date.now() - began} ms`)
}
