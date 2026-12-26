// The world server that is built once for every game: with a game's text in front
// it is the server that would have been built for that game alone.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/any-game.test.cjs [ANOTHER GAME'S DIRECTORY]
// It runs the rules of the games it is given.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const {test, after} = require('node:test')
const ts = require('typescript')
const {stage} = require('./stage.cjs')
const {gameText} = require('./any-game.cjs')
const {openProject} = require('../../project/open.cjs')

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'any-game-'))
after(() => fs.rmSync(scratch, {recursive: true, force: true}))
let count = 0

/** One text out of a staged build, as the real one's bundle.js is: nothing but
 * spacetimedb/server comes from outside. Its result is its files by name. */
function bundle(options) {
  const out = path.join(scratch, `${++count}`)
  fs.mkdirSync(out)
  stage(out, options)
  const src = path.join(out, 'src')
  return '(() => { const made = {}, files = {' + fs.readdirSync(src).map(f => `${JSON.stringify('./' + f.replace(/\.ts$/, ''))}: (exports, require) => {` +
    ts.transpileModule(fs.readFileSync(path.join(src, f), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, isolatedModules: true}}).outputText + '\n}').join(',\n') +
    `};
const load = id => {
  if (id === 'spacetimedb/server') return sdk
  if (made[id]) return made[id]
  if (!files[id]) throw Error('no ' + id)
  files[id](made[id] = {}, load)
  return made[id]
}
load('./index')
return Object.fromEntries(Object.keys(files).map(id => [id, load(id)]))
})()`
}

/** Runs it with as much of an SDK as writes down what is declared with it. */
function run(text) {
  const declared = []
  const column = kind => {
    const said = [kind]
    return new Proxy(() => {}, {get: (_, name) => name === 'toJSON' ? () => said : typeof name === 'symbol' ? undefined : (...args) => { said.push([name, args]); return column([...said]) }})
  }
  const sdk = {
    SenderError: Error, ScheduleAt: {interval: micros => ({interval: micros})},
    t: new Proxy({}, {get: (_, name) => (...args) => column([name, args])}),
    table: (options, columns) => { const it = {options: {...options, scheduled: undefined}, columns}; declared.push(['table', it]); return it },
    schema: tables => {
      declared.push(['schema', Object.keys(tables)])
      return Object.fromEntries(['reducer', 'view', 'clientDisconnected', 'clientConnected', 'init'].map(kind =>
        [kind, (...args) => { declared.push([kind, args.slice(0, -1)]); return args.at(-1) }]))
    }
  }
  const files = vm.runInNewContext(text, {sdk})
  return {files, declared: JSON.stringify(declared, (_, value) => typeof value === 'bigint' ? `${value}n` : value)}
}

const read = paths => ({rules: fs.readFileSync(paths.rules), world: fs.readFileSync(paths.world), catalog: fs.readFileSync(paths.tiles)})
const generic = bundle({anyGame: true})
let tables
const games = [path.join(__dirname, '../../project/examples/pocket-yard'), ...process.argv.slice(2)].map(dir => openProject(dir))
for (const project of games) test(`${project.name}: the same server as its own build`, () => {
  const {hash, text} = gameText(read(project.paths))
  const own = run(bundle({rules: project.paths.rules, world: project.paths.world, catalog: project.paths.tiles})), any = run(text + generic)
  const survey = own.files['./survey'], other = any.files['./survey'], plain = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? `${v}n` : typeof v === 'function' ? String(v) : v)
  assert.equal(any.files['./catalog'].hash, hash)
  assert.equal(own.files['./catalog'].hash, hash)
  for (const file of ['./catalog', './worlddata']) assert.equal(plain(any.files[file]), plain(own.files[file]), file)
  assert.deepEqual(Object.keys(any.files['./game'].gameRules), Object.keys(own.files['./game'].gameRules))
  assert.equal(plain(any.files['./game'].gameRules), plain(own.files['./game'].gameRules))
  assert.deepEqual(Object.keys(other), Object.keys(survey))
  assert.equal(any.declared, own.declared)
  // One client is generated for them all, so there can't be a table or an argument that only one of them has.
  assert.equal(any.declared, tables ??= any.declared)
  assert(tables.includes('"schema"') && tables.includes('"primaryKey"') && tables.length > 10_000)
})

test('the game\u2019s tiles are what the ground is made of', () => {
  const [yard] = games, given = read(yard.paths), tiles = JSON.parse(given.catalog)
  tiles.definitions[0].rgb = 0x123456
  const {files} = run(gameText({...given, catalog: JSON.stringify(tiles)}).text + generic)
  assert.equal(files['./catalog'].catalog.definitions[0].rgb, 0x123456)
})

test('without a game it says so and goes no further', () => {
  assert.throws(() => run(generic), /STATIC_VOID_GAME is not defined/)
  assert.throws(() => bundle({anyGame: true, rules: games[0].paths.rules}), /takes no game/)
})

test('what the engine refuses in a game it refuses here too', () => {
  const given = read(games[0].paths), tiles = JSON.parse(given.catalog)
  tiles.definitions.push(tiles.definitions[0])
  assert.throws(() => run(gameText({...given, catalog: JSON.stringify(tiles)}).text + generic), /Invalid catalog/)
})

test('rules that lack what the engine calls are refused by name', () => {
  const given = read(games[0].paths), rules = given.rules.toString(), {needed} = require('./stage.cjs')
  const load = rules => run(gameText({...given, rules}).text + generic)
  assert.throws(() => load(rules.replace('export function entityStep', 'function entityStep')), /The rules' entityStep has to be a function/)
  assert.throws(() => load(rules.replace('initialPlayerHealth = 3', 'initialPlayerHealth = "3"')), /The rules' initialPlayerHealth has to be a number/)
  assert.throws(() => load(rules + '\nthrow Error("not today");'), /not today/)
  // As the types have it in a game's own build: all that index.ts reads, but for the hooks that it does without.
  const index = fs.readFileSync(path.join(__dirname, 'index.ts'), 'utf8'), hooks = index.slice(index.indexOf('type OptionalHooks = {'), index.indexOf('const rules: typeof gameRules'))
  const optional = [...hooks.matchAll(/^  (\w+)\?:/gm)].map(m => m[1]), used = new Set([...index.matchAll(/\brules\.(\w+)/g)].map(m => m[1]))
  assert.deepEqual([...used].filter(name => name !== 'ts' && !optional.includes(name)).sort(), Object.keys(needed).sort())
})

test('what can\u2019t be put in front of it is said', () => {
  const given = read(games[0].paths), rules = given.rules.toString()
  assert.throws(() => gameText({...given, catalog: '{'}), /^Error: The tiles aren't JSON/)
  assert.throws(() => gameText({...given, world: ''}), /^Error: The world isn't JSON/)
  assert.throws(() => gameText({...given, rules: 'export const a = ;\n'}), /can't be read: Expression expected.* \(line 1\)/)
  assert.throws(() => gameText({...given, rules: "import {b} from './more';\nexport const a = b;\n" + rules}), /import \.\/more/)
  // Types alone are nothing to load.
  gameText({...given, rules: "import type {B} from './more';\nexport const a:B | undefined = undefined;\n" + rules})
})

test('no text of a game gets out of its place', () => {
  const given = read(games[0].paths), world = JSON.parse(given.world)
  const words = '`${1}` "); throw 1; (" \u2028 </script> \\'
  const {text} = gameText({...given, world: JSON.stringify({...world, words, '__proto__x': 1}).replace('__proto__x', '__proto__')})
  const it = vm.runInNewContext(text + 'STATIC_VOID_GAME.world')
  assert.equal(it.words, words)
  assert.equal(Object.hasOwn(it, '__proto__'), true)
})
