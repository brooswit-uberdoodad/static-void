// Run from the repository root after the editor-only ReplayMenu.Run.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'

const [moduleDir, project, log] = process.argv.slice(2)
assert(moduleDir && project && log, 'Expected module directory, Survey project and editor log')
const fixture = resolve('tools/world/replay.json')
const frame = resolve(project, 'Assets/Resources/Frame.json')
const tiles = resolve(project, 'Assets/Resources/Tiles.json')
const read = file => readFileSync(file, 'utf8')
assert.equal(read(resolve(project, 'Assets/Editor/replay.json')), read(fixture))
for (const f of ['survey', 'structures', 'terrain', 'wfc', 'building', 'tower', 'walk', 'pack', 'spawns', 'camps'])
  assert.equal(read(resolve(moduleDir, 'src/' + f + '.ts')), read('network/world/' + f + '.ts'))
assert.equal(read(resolve(moduleDir, 'src/worlddata.ts')), 'export const world=' + JSON.stringify(JSON.parse(read('Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/World.json'))) + ';\n')
assert.equal(read(tiles), read('Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/Tiles.json'))

// Check the fixture still exercises the properties named in the traces.
const {chunks} = JSON.parse(read(frame))
assert.deepEqual(chunks.find(c => c.cx === -1 && c.cz === 1)?.tiles, [])
assert.deepEqual(chunks.flatMap(c => c.tiles).find(p => p.x === 21 && p.z === -15),
  {id:30, x:21, z:-15, turns:1})
const wreck = JSON.parse(read(tiles)).definitions.find(d => d.id === 30)
assert.deepEqual([wreck.halfX, wreck.halfZ], [2, 0])

// Expectations are used here only; neither sampler consults them.
const expected = []
const {routes} = JSON.parse(read(fixture))
assert.deepEqual(routes.map(r => r.name),
  ['seam', 'wreck-south', 'wreck-west', 'loaded-empty', 'missing', 'missing-halo', 'hedge-wall', 'hedge-door'])
for (const route of routes) {
  let {x, z} = route
  for (const [i, {dx, dz, result}] of route.steps.entries()) {
    if (result === 'open') { x += dx; z += dz }
    expected.push([route.name, i, result, x, z].join(' '))
  }
}
assert.equal(expected.length, 18)
const server = execFileSync(process.execPath, [
  resolve('network/world/replay.cjs'), resolve(moduleDir, 'check/survey.js'), frame, tiles, fixture
], {encoding:'utf8'}).trimEnd().split('\n')
const lines = read(log).split(/\r?\n/)
const editor = lines.filter(s => s.startsWith('GRID TRACE ')).map(s => s.slice(11))
assert.deepEqual(lines.filter(s => s.startsWith('GRID FACE ')), ['GRID FACE 21 -17.5 1 5'])
assert.deepEqual(server, expected)
assert.deepEqual(editor, server)
console.log(editor.join('\n'))
console.log('PASS grid v1: 8 routes / 18 steps, through a WFC hedge wall and doorway, TS blocked + Unity sampler + rotated BoxCollider')
