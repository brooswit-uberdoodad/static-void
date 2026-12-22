// Two rival towns for the tests: a world pack with the structures of
// town-structures.json, small prices, and rules for a sword, staged as a
// module's sources in a directory. Returns the towns' data and the catalog.
// change(pack, catalog), if given, edits both first: the game's next version.
// ruled(source), if given, returns the rules to use for these.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

module.exports = function stageTowns(out, change, ruled = source => source) {
  let fixture = fs.readFileSync(path.join(__dirname, 'block-rules.ts'), 'utf8')
  const slime = "    if (ground.walkable(x, origin.z)) return {x, z:origin.z, health:7};"
  assert.ok(fixture.includes(slime))
  fixture = fixture.replace(slime, "    if (!ground) return {x, z:origin.z, health:7};")
  fs.writeFileSync(out + '/town-rules.ts', ruled(fixture) + '\nexport const sweep = {cooldownMicros:600_000n};\n')

  const built = JSON.parse(fs.readFileSync(path.join(__dirname, 'town-structures.json'), 'utf8'))
  const TREE = 20, STUMP = 721, MINE = 22, ROAD = 707
  const people = name => [
    {creature: name + '-worker', role: 'worker', at: 'hall', cost: {gold: 60}, seconds: 8, equipment: 'handaxe', health: 3, pace: 0.8},
    {creature: name + '-fighter', role: 'soldier', at: 'barracks', cost: {gold: 80}, seconds: 10, equipment: 'sword', health: 4, share: 2, rest: 0.6},
    {creature: name + '-archer', role: 'soldier', at: 'barracks', cost: {gold: 90, wood: 20}, seconds: 12, equipment: 'bow', health: 3, rest: 1}]
  const stone = new Set([700, ROAD, 715]) // paid in gold, the rest in wood
  const towns = {
    tilesets: built.tilesets, structures: built.structures,
    blocks: Object.fromEntries(built.objects.map(o => [o.id, stone.has(o.id) ? {gold: 1, hits: 5} : {wood: 1, hits: 3}])),
    size: 20, distance: {min: 145, max: 185}, road: ROAD, hall: 'hall',
    buildings: {hall: {structure: 'hall', food: 8}, farm: {structure: 'farm', food: 6}, barracks: {structure: 'barracks', needs: ['farm']}},
    order: ['hall', 'farm', 'barracks', 'farm', 'ring'], ring: {gate: 'gate', corner: 'corner', runs: ['wall', 'bastion']},
    start: {gold: 900, wood: 900, built: 2, workers: 6},
    wood: {trees: [TREE], stump: STUMP, each: 100, radius: 32}, gold: {mine: MINE, each: 1_000_000},
    load: 100, bite: 20, workers: 8, raid: {size: 4, first: 240, for: 300},
    towns: [{name: 'ember', units: people('ember')}, {name: 'tide', units: people('tide')}]}
  const pack = {format: 1, seeds: [7, 11, 13], terrain: {amplitude: 5, scale: 22}, spawn: {clear: 4},
    structures: [{id: 1, name: 'grove', root: true, radius: 3, chance: 0.5, children: []}], towns}
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/Tiles.json'), 'utf8'))
  for (const o of [...built.objects,
    {id: MINE, halfX: 1, halfZ: 1, solidHeight: 2.5, boxes: [{width: 3, depth: 3, base: -1, height: 3.5, rgb: 1}]},
    {id: STUMP, halfX: 0, halfZ: 0, solidHeight: 0, boxes: [], shape: 'block', height: 1, rgb: 5}])
    if (!catalog.definitions.some(d => d.id === o.id)) catalog.definitions.push(o)
  change?.(pack, catalog)
  fs.writeFileSync(out + '/World.json', JSON.stringify(pack))
  fs.writeFileSync(out + '/Tiles.json', JSON.stringify(catalog))
  require('../stage.cjs').stage(out, {rules: out + '/town-rules.ts', world: out + '/World.json', catalog: out + '/Tiles.json'})
  return {towns: pack.towns, catalog, STUMP}
}

/** More towns after a pack's own: each with the people of one of those, under its own name. */
module.exports.more = (towns, ...names) => names.forEach((name, i) => {
  const like = towns.towns[i % 2]
  towns.towns.push({...JSON.parse(JSON.stringify(like).split(like.name + '-').join(name + '-')), name})
})
