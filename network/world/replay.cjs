// Offline survey replay. The caller compares stdout with the fixture's expectations.
'use strict'
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const {readFileSync} = require('node:fs')
const path = require('node:path')

const args = process.argv.slice(2)
assert(args.length === 4 && args.every(path.isAbsolute),
  'Expected absolute paths: check/survey.js Frame.json Tiles.json replay.json')
const [source, frameFile, tilesFile, replayFile] = args
const replay = JSON.parse(readFileSync(replayFile, 'utf8'))
assert.equal(replay.version, 1)
assert.equal(replay.format, 2)
assert.equal(replay.roomId, 'alpha')
assert.equal(replay.frameSha256, '8568fc56ae37476621e2c58d73cb97787ae0d01bc9c8e7b33765c9db2100b964')
assert.equal(replay.catalogSha256, 'f65a4b9f718edd04c5921717a5632ac65dbd0ff7cc75577b929830c9e078a10e')

function pinned(file, digest) {
  const bytes = readFileSync(file)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest)
  return JSON.parse(bytes.toString('utf8'))
}
const frame = pinned(frameFile, replay.frameSha256)
const tiles = pinned(tilesFile, replay.catalogSha256)
assert.equal(frame.roomId, replay.roomId)
assert.equal(tiles.format, replay.format)
const {size, blocked} = require(source)
const compiled = require(path.join(path.dirname(source), 'catalog.js'))
assert.equal(size, 32)
assert.equal(typeof blocked, 'function')
assert.equal(compiled.hash, replay.catalogSha256)
assert.deepEqual(compiled.catalog, tiles)

const key = (cx, cz) => cx + ':' + cz
const chunks = new Map()
for (const chunk of frame.chunks) {
  assert.equal(chunk.roomId, frame.roomId)
  assert.equal(chunk.format, replay.format)
  assert.equal(chunk.catalog, replay.catalogSha256)
  const id = key(chunk.cx, chunk.cz)
  assert(!chunks.has(id))
  chunks.set(id, JSON.stringify(chunk))
}

// Quarter turns can swap axes. Establish residency for the entire halo
// before asking the server solver about any individual owner.
const halo = Math.max(...tiles.definitions.filter(d => d.solidHeight > 0)
  .map(d => Math.max(d.halfX, d.halfZ)))
const owner = n => Math.floor(n / size)
function resolve(resident, x, z) {
  const payloads = []
  for (let cz = owner(z - halo); cz <= owner(z + halo); cz++) {
    for (let cx = owner(x - halo); cx <= owner(x + halo); cx++) {
      const payload = resident.get(key(cx, cz))
      if (payload === undefined) return 'missing'
      payloads.push(payload)
    }
  }
  return payloads.some(payload => {
    const hit = blocked(payload, x, z)
    assert.equal(typeof hit, 'boolean')
    return hit
  }) ? 'blocked' : 'open'
}

const lines = []
assert(Array.isArray(replay.routes) && replay.routes.length)
for (const route of replay.routes) {
  let {x, z} = route
  assert(Number.isSafeInteger(x) && Number.isSafeInteger(z))
  assert.match(route.name, /^[a-zA-Z0-9_-]+$/)
  assert(Array.isArray(route.steps) && route.steps.length)
  const resident = new Map(chunks)
  if (route.omit !== undefined) assert.equal(typeof route.omit, 'boolean')
  if (route.omit) {
    assert(Number.isSafeInteger(route.cx) && Number.isSafeInteger(route.cz))
    assert(resident.delete(key(route.cx, route.cz)))
  }
  for (const [index, {dx, dz}] of route.steps.entries()) {
    assert(Number.isInteger(dx) && Number.isInteger(dz) && Math.abs(dx) + Math.abs(dz) === 1)
    const result = resolve(resident, x + dx, z + dz)
    if (result === 'open') {
      x += dx
      z += dz
    }
    lines.push([route.name, index, result, x, z].join(' '))
  }
}
process.stdout.write(lines.join('\n') + '\n')
