'use strict';

const assert = require('node:assert/strict');
const {plan, transform} = require('./structures.js');
const {mix} = require('./terrain.js');
const flat = {sample: () => 5};
const seed = 42;

// Rotation convention, including negative world cells.
for (const [turns, x, z] of [[0, 2, 3], [1, -3, 2], [2, -2, -3], [3, 3, -2]]) {
  assert.deepEqual(transform({x: -7, z: 9, turns}, 2, 3), {x: x - 7, z: z + 9});
}

// Size one fixes anchor positions. Only this parent passes the terrain rule.
// Neither child is owned by its own anchor chunk. Duplicate slots and cycles stop.
const detail = {id: 3, radius: 0};
const house = {id: 2, radius: 0, children: [{rule: detail, x: 0, z: 0}]};
detail.children = [{rule: house, x: 0, z: 0}];
const town = {id: 1, radius: 1, minHeight: 5, children: [
  {rule: house, x: 1, z: 0, turns: 1},
  {rule: house, x: 1, z: 0, turns: 1},
  {rule: house, x: -1, z: 0},
]};
const hill = {sample: (x, z) => x === -1 && z === 0 ? 5 : 2};
const village = (...limits) => plan(seed, hill, -1, 0, 1, [town], ...limits);
const full = village();
assert.deepEqual(full.map(p => [p.id, p.depth]), [[1, 0], [2, 1], [3, 2], [2, 1], [3, 2]]);
const [root, a, ornament, b] = full;
assert.equal(root.seed, mix(seed, -1, 0, town.id));
assert.equal(root.radius, 1);
assert.deepEqual({x: a.x, z: a.z}, transform(root, 1, 0));
assert.equal(a.turns, (root.turns + 1) & 3);
assert.equal(ornament.turns, a.turns);
assert.equal(a.seed, mix(root.seed, 1, 0, house.id));
assert.equal(b.seed, mix(root.seed, -1, 0, house.id));
assert.equal(a.height, 2);
assert.deepEqual(plan(seed, hill, a.x, a.z, 1, [town]), []);
assert.deepEqual(village(0), [root]);
assert.deepEqual(village(1), [root, a, b]);
assert.deepEqual(village(4, 2), [root, a]);

// Opposite anchors two chunks apart touch on a shared inclusive edge.
const pair = {sample: (x, z) => Math.abs(x) === 1 && z === 0 ? 5 : 0};
const touching = x => plan(seed, pair, x, 0, 1, [{id: 7, radius: 1, minHeight: 5}]);
assert.equal(touching(-1).length + touching(1).length, 1);

// Normal 32-cell chunks: reload in reverse with reversed rules, then check
// root ownership, deduplication and overlap across all returned footprints.
const rules = [{id: 10, radius: 5}, {id: 11, radius: 3}, {id: 12, radius: 0}];
const frames = [];
const seen = [];
for (let cx = -3; cx <= 3; cx++) {
  for (let cz = -3; cz <= 3; cz++) {
    const placements = plan(seed, flat, cx, cz, 32, rules);
    frames.push({cx, cz, placements});
    for (const p of placements) {
      assert.equal(Math.floor(p.x / 32), cx);
      assert.equal(Math.floor(p.z / 32), cz);
      for (const q of seen) {
        assert.ok(Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z)) > p.radius + q.radius);
      }
      seen.push(p);
    }
  }
}
assert.ok(seen.length > 0);
for (const {cx, cz, placements} of frames.reverse()) {
  assert.deepEqual(plan(seed, flat, cx, cz, 32, rules.slice().reverse()), placements);
}

const incline = {sample: (x, z) => 5 + 2 * z};
const at = (z, extra = {}) => plan(seed, incline, 0, z, 1,
  [{id: 9, radius: 0, minHeight: 5, maxHeight: 5, maxSlope: 2, ...extra}]);
assert.equal(at(0).length, 1);
assert.deepEqual(at(-1), []);
assert.deepEqual(at(1), []);
assert.deepEqual(at(0, {maxSlope: 1}), []);
for (let x = -8; x <= 8; x++) {
  const rare = plan(seed, flat, x, 0, 1, [{id: 8, radius: 0, oneIn: 5}]);
  const roll = mix(seed, x, 0, 8);
  assert.equal(rare.length, Number((mix(roll, x, 0, 3) >>> 0) % 5 === 0));
}
assert.throws(() => at(0, {oneIn: 0}), RangeError);
assert.throws(() => village(65), RangeError);
assert.throws(() => village(1, 0), RangeError);
assert.throws(() => plan(seed, flat, 0, 0, 32, [town, town]), RangeError);
assert.throws(() => plan(seed, flat, 0, 0, 32, [{id: 1, radius: 33}]), RangeError);
assert.throws(() => plan(seed, flat, 0, 0, 32,
  [{id: 1, radius: 2, children: [{rule: house, x: 3, z: 0}]}]), RangeError);
const bounded = {sample(x, z) {
  assert.ok(Math.max(Math.abs(x), Math.abs(z)) <= 1e7);
  return 0;
}};
assert.deepEqual(plan(seed, bounded, -1e7, 0, 1, [{id: 7, radius: 1}]), []);

// A landmark appears once, in the chunk that owns its anchor, at a seeded spot
// on the ring, and outranks an ordinary root it overlaps. keepOut clears spawn.
const ring = {id: 9, radius: 2, landmark: {min: 10, max: 12}};
const filler = {id: 8, radius: 1};
const all = [];
for (let i = -2; i <= 1; i++) for (let j = -2; j <= 1; j++)
  all.push(...plan(seed, flat, i, j, 8, [ring, filler], {keepOut: 3}).filter(p => p.id === 9));
assert.equal(all.length, 1);
const [mark] = all;
assert.ok(mark.landmark);
assert.ok(Math.max(Math.abs(mark.x), Math.abs(mark.z)) >= 10 && Math.max(Math.abs(mark.x), Math.abs(mark.z)) <= 12);
assert.deepEqual(plan(seed, flat, Math.floor(mark.x / 8), Math.floor(mark.z / 8), 8, [ring], {keepOut: 3}).find(p => p.id === 9), mark);
const markOf = s => [-1, 0].flatMap(i => [-1, 0].flatMap(j => plan(s, flat, i, j, 64, [ring])));
assert.equal(markOf(seed).length, 1);
assert.notDeepEqual(markOf(seed + 1), markOf(seed));
for (let i = -1; i <= 0; i++) for (let j = -1; j <= 0; j++)
  for (const p of plan(seed, flat, i, j, 8, [filler], {keepOut: 3}))
    assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) - p.radius > 3);
assert.throws(() => plan(seed, flat, 0, 0, 8, [{id: 9, radius: 2, landmark: {min: 5, max: 4}}]), RangeError);
