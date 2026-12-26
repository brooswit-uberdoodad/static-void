// Stage the world server's sources and a game's data into a build folder:
// OUT/src/*.ts, catalog.ts and worlddata.ts. build.sh and the offline tests share
// this so every build reads the same files. Usage from a shell:
//   node network/world/stage.cjs OUT [--rules F] [--world F] [--catalog F]
//   node network/world/stage.cjs OUT --any-game
// Paths must be absolute files (no links). Defaults are the engine's sample data.
// With --any-game the build is every game's: it reads them from the text that
// any-game.cjs makes of a game, and the sample's are there for their types only.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')

const world = __dirname
const sample = path.join(world, '../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey')
const sources = ['index', 'survey', 'walk', 'bodies', 'skills', 'items', 'structures', 'terrain', 'land', 'horizon', 'silhouette', 'wfc', 'building', 'tower', 'pack', 'ridables', 'spawns', 'character', 'camps', 'nav', 'leaps', 'handholds', 'manners', 'mason', 'towns', 'repute', 'masonry', 'support', 'ledger', 'jobs', 'escorts', 'guards', 'outposts', 'seeking', 'grades', 'streets', 'country', 'townsfolk', 'arrow', 'impact', 'knockback', 'places', 'sweep', 'projectile', 'rules', 'game']
// What index.ts can't do without in a game's rules. A game's own build has the types say so.
const needed = {turnMicros: 'bigint', initialPlayerHealth: 'number', ...Object.fromEntries(
  ['initialEntity', 'entityStep', 'counterDamage', 'validLoadout', 'selectEquipment', 'equipmentFor', 'primaryAction'].map(name => [name, 'function']))}
const defaults = {
  rules: path.join(world, 'rules.ts'),
  world: path.join(sample, 'World.json'),
  catalog: path.join(sample, 'Tiles.json')
}
// What a town makes and keeps by, and how its people go from one job to another.
sources.push('goods', 'steps', 'holdings', 'trade', 'masters', 'residence', 'errands', 'keepers', 'making', 'stores')
// What a character carries of what towns are made of, what it fetches there, which tree or rock a stroke is for, and what it buys and sells.
sources.push('market', 'stacks', 'aim', 'stalls')
// Usable items: what is used from a quick slot, artifacts, and what either does.
sources.push('usables', 'effects', 'uses', 'flights', 'conjured', 'likeness', 'called')

function input(file, name) {
  if (!path.isAbsolute(file)) throw Error(name + ' must be an absolute path')
  const stat = fs.lstatSync(file)
  if (!stat.isFile()) throw Error(name + ' must be a plain file')
  return fs.readFileSync(file)
}

function stage(out, options = {}) {
  const {anyGame, ...own} = options
  if (anyGame && Object.values(own).some(Boolean)) throw Error('A build for any game takes no game')
  const o = {...defaults, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v))}
  const src = path.join(out, 'src')
  fs.mkdirSync(src, {recursive: true})
  for (const f of sources) if (f !== 'rules') fs.copyFileSync(path.join(world, f + '.ts'), path.join(src, f + '.ts'))
  fs.writeFileSync(path.join(src, 'rules.ts'), input(o.rules, 'rules'), {flag: 'wx'})
  const tiles = input(o.catalog, 'catalog')
  if (anyGame) {
    const typed = (name, text) => `const sample=${JSON.stringify(JSON.parse(text))};\ndeclare const STATIC_VOID_GAME: {hash:string, ${name}:typeof sample};\n`
    fs.writeFileSync(path.join(src, 'catalog.ts'), typed('catalog', tiles) +
      'export const hash=STATIC_VOID_GAME.hash;\nexport const catalog=STATIC_VOID_GAME.catalog;\n', {flag: 'wx'})
    fs.writeFileSync(path.join(src, 'worlddata.ts'), typed('world', input(o.world, 'world')) + 'export const world=STATIC_VOID_GAME.world;\n', {flag: 'wx'})
    fs.writeFileSync(path.join(src, 'game.ts'), "import type * as sample from './rules';\ndeclare const STATIC_VOID_GAME: {rules:typeof sample};\n" +
      'export const gameRules=STATIC_VOID_GAME.rules;\n' +
      `for (const [name, type] of Object.entries(${JSON.stringify(needed)})) if (typeof gameRules[name as keyof typeof sample] !== type)\n` +
      "  throw Error(`The rules' ${name} has to be a ${type}`);\n")
    return {}
  }
  const hash = createHash('sha256').update(tiles).digest('hex')
  fs.writeFileSync(path.join(src, 'catalog.ts'),
    'export const hash=' + JSON.stringify(hash) + ';\nexport const catalog=' + JSON.stringify(JSON.parse(tiles)) + ';\n', {flag: 'wx'})
  const data = JSON.parse(input(o.world, 'world'))
  fs.writeFileSync(path.join(src, 'worlddata.ts'), 'export const world=' + JSON.stringify(data) + ';\n', {flag: 'wx'})
  return {hash}
}

module.exports = {stage, sources, defaults, needed}

if (require.main === module) {
  const [out, ...rest] = process.argv.slice(2)
  const options = {}
  if (rest.length === 1 && rest[0] === '--any-game') options.anyGame = Boolean(rest.pop())
  if (!out || rest.length % 2) throw Error('Usage: stage.cjs OUT [--rules F] [--world F] [--catalog F] | OUT --any-game')
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i].replace(/^--/, '')
    if (!(key in defaults)) throw Error('Unknown option ' + rest[i])
    options[key] = rest[i + 1]
  }
  stage(out, options)
}
