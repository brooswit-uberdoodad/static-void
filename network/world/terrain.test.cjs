'use strict';
const assert = require('node:assert/strict');
const { mix, PerlinTerrain, heights } = require('./terrain.js');

const hash = mix(123, -17, 41, 9);
assert.equal(hash, hash | 0);
assert.equal(hash, mix(123, -17, 41, 9));
assert.notEqual(hash, mix(123, 41, -17, 9));
assert.notEqual(hash, mix(123, -17, 41, 10));

const field = new PerlinTerrain(123, 4, 5.5);
const center = heights(field, -1, -1, 32);
const west = heights(field, -2, -1, 32);
const north = heights(field, -1, -2, 32);
const east = heights(field, 0, -1, 32);
assert.equal(center.length, 33 * 33);
for (let n = 0; n <= 32; n++) {
  assert.equal(center[n * 33], west[n * 33 + 32]);
  assert.equal(center[n], north[32 * 33 + n]);
  assert.equal(center[n * 33 + 32], east[n * 33]);
}
for (let z = 0; z <= 32; z++) {
  for (let x = 0; x <= 32; x++) {
    const value = center[z * 33 + x];
    assert.equal(value, field.sample(x - 32, z - 32));
    assert.equal(value, Math.round(value * 1000) / 1000);
  }
}
assert.equal(field.sample(-11, -22), 0);
assert.deepEqual(heights(field, -1, -1, 32), center);
assert.deepEqual(heights(new PerlinTerrain(123, 4, 5.5), -1, -1, 32), center);
assert.notDeepEqual(heights(new PerlinTerrain(124, 4, 5.5), -1, -1, 32), center);
assert.deepEqual(heights({ sample: (x, z) => x + z * 10 + 0.0006 }, -1, 0, 1),
  [-0.999, 0.001, 9.001, 10.001]);
assert.deepEqual(heights({ sample: () => -0.0001 }, 0, 0, 1), [0, 0, 0, 0]);

assert.ok(Number.isFinite(field.sample(-10_000_000, 10_000_000)));
assert.throws(() => field.sample(-10_000_001, 0), RangeError);
assert.throws(() => field.sample(0, 0.5), RangeError);
assert.throws(() => heights(field, 312500, 0, 32), RangeError);
assert.throws(() => heights(field, 0.5, 0, 32), RangeError);
assert.throws(() => heights(field, 0, 0, 0), RangeError);
assert.throws(() => new PerlinTerrain(1, 1, 0), RangeError);
assert.throws(() => new PerlinTerrain(1, NaN, 32), RangeError);
