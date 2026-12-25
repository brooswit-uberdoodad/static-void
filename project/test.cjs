'use strict'
// Opening a game's directory, the recent ones, what data a game has, and the
// engine's own check of it. Needs typescript, as the server's tests do:
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node project/test.cjs [ANOTHER_GAME...]
// Another game's directory is only read, and put through the same.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {test, after} = require('node:test')
const {openProject, kindOf} = require('./open.cjs')
const {recents} = require('./recents.cjs')
const {inventory} = require('./inventory.cjs')
const {check} = require('./check.cjs')
const registry = require('./resource-types.json')

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-project-')))
after(() => fs.rmSync(scratch, {recursive: true, force: true}))
const yard = path.join(__dirname, 'examples/pocket-yard')
let made = 0
/** A game of its own to spoil. */
const copy = change => {
  const dir = path.join(scratch, 'game ' + ++made)
  fs.cpSync(yard, dir, {recursive: true})
  change?.(dir)
  return dir
}
const edit = (file, change) => { const data = JSON.parse(fs.readFileSync(file)); fs.writeFileSync(file, JSON.stringify(change(data) ?? data)) }
const refused = (dir, code, words) => assert.throws(() => openProject(dir), e => {
  assert.equal(e.name, 'ProjectError'); assert.equal(e.code, code); assert.match(e.message, words); return true
})
const print = dir => fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(d => d.isFile())
  .map(d => path.join(d.parentPath, d.name)).filter(f => !f.includes(`${path.sep}.git${path.sep}`)).sort()
  .map(f => path.relative(dir, f) + ' ' + createHash('sha256').update(fs.readFileSync(f)).digest('hex')).join('\n')

test('a small game opens, by any way to its folder', () => {
  const p = openProject(yard)
  assert.equal(p.name, 'Pocket Yard')
  assert.deepEqual(p.files, {tiles: 'data/tiles.json', rules: 'rules.ts', world: 'data/world.json'})
  assert.deepEqual(p.documents, [{document: 'tiles', file: 'data/tiles.json'}, {document: 'world', file: 'data/world.json'}])
  assert(Object.values(p.paths).every(f => path.isAbsolute(f) && fs.existsSync(f)))
  assert.equal(openProject(path.relative(process.cwd(), yard) || '.').root, p.root)
  const link = path.join(scratch, 'link')
  fs.symlinkSync(yard, link)
  assert.equal(openProject(link).root, p.root)
})

test('a game that pins the engine opens by its pin file, at its root or a folder down', () => {
  const pin = {package: 'com.brooswit.staticvoid', tiles: 'data/tiles.json', rules: 'rules.ts', world: 'data/world.json'}
  for (const at of ['.', 'staging']) {
    const dir = copy(d => {
      fs.rmSync(path.join(d, 'static-void.json'))
      fs.mkdirSync(path.join(d, at), {recursive: true})
      fs.writeFileSync(path.join(d, at, 'static-void-package.lock.json'), JSON.stringify(pin))
      fs.mkdirSync(path.join(d, 'ProjectSettings'))
      fs.writeFileSync(path.join(d, 'ProjectSettings/ProjectSettings.asset'), 'PlayerSettings:\n  productName: Pinned Yard\n')
    })
    assert.equal(openProject(dir).name, 'Pinned Yard')
  }
  refused(copy(d => {
    fs.rmSync(path.join(d, 'static-void.json'))
    for (const n of ['one', 'two']) { fs.mkdirSync(path.join(d, n)); fs.writeFileSync(path.join(d, n, 'static-void-package.lock.json'), JSON.stringify(pin)) }
  }), 'ambiguous', /one, two/)
})

test('what is no game says why', () => {
  refused('', 'no-path', /Pick the folder/)
  refused(path.join(scratch, 'nowhere'), 'missing', /no folder at/)
  refused(path.join(yard, 'rules.ts'), 'not-a-folder', /is a file/)
  const empty = path.join(scratch, 'empty'); fs.mkdirSync(empty)
  refused(empty, 'not-a-game', /isn't a Static Void game/)
  refused(copy(d => fs.writeFileSync(path.join(d, 'static-void.json'), '{')), 'bad-json', /static-void\.json isn't valid JSON/)
  refused(copy(d => fs.writeFileSync(path.join(d, 'static-void.json'), '[]')), 'bad-manifest', /JSON object/)
  refused(copy(d => fs.rmSync(path.join(d, 'data/tiles.json'))), 'missing-file', /tiles is missing: data\/tiles\.json/)
  const naming = tiles => copy(d => edit(path.join(d, 'static-void.json'), m => { m.tiles = tiles }))
  for (const bad of [undefined, 5, '/etc/hostname', 'C:/tiles.json', 'data\\tiles.json']) refused(naming(bad), 'bad-path', /inside its folder/)
  refused(naming('../../tiles.json'), 'outside', /outside its folder/)
  refused(copy(d => {
    fs.writeFileSync(path.join(scratch, 'elsewhere.json'), '{}')
    fs.rmSync(path.join(d, 'data/tiles.json')); fs.symlinkSync(path.join(scratch, 'elsewhere.json'), path.join(d, 'data/tiles.json'))
  }), 'outside', /link to a file outside/)
})

test('its other data is found by what is in it, wherever it is', () => {
  const dir = copy(d => {
    fs.mkdirSync(path.join(d, 'art/deep'), {recursive: true})
    fs.writeFileSync(path.join(d, 'art/deep/anything.json'), JSON.stringify({format: 1, sounds: [{event: 'swing', weapon: '', clips: ['a'], volume: 1, near: 1, far: 9}]}))
    fs.writeFileSync(path.join(d, 'art/other.json'), '{"sounds": 3}')
    fs.writeFileSync(path.join(d, 'art/broken.json'), '{"sounds": ')
    fs.mkdirSync(path.join(d, 'node_modules')); fs.copyFileSync(path.join(d, 'data/tiles.json'), path.join(d, 'node_modules/tiles.json'))
  })
  const p = openProject(dir)
  assert.deepEqual(p.documents.slice(2), [{document: 'combat-sounds', file: 'art/deep/anything.json'}])
  assert.equal(p.problems.length, 1); assert.equal(p.problems[0].file, 'art/broken.json')
  const seen = inventory(dir)
  assert.deepEqual(seen.unknown, []); assert.deepEqual(seen.uncovered, [])
})

test('data that no kind covers is named', () => {
  const dir = copy(d => {
    edit(path.join(d, 'data/world.json'), w => { w.weather = {rain: 1}; w.towns = {comets: []} })
    fs.writeFileSync(path.join(d, 'data/banners.json'), '{"banners": [{"town": "a", "cloth": "#ffffff"}]}')
  })
  const seen = inventory(dir)
  assert.deepEqual(seen.uncovered.map(u => u.at).sort(), ['towns.comets', 'weather'])
  assert.deepEqual(seen.unknown, ['data/banners.json'])
})

test('a game adds kinds of its own', () => {
  const own = {documents: [{id: 'banners', label: 'Banners', looks: {keys: ['banners']}}],
    types: [{id: 'banner', label: 'Banner', document: 'banners', shape: 'list', at: ['banners'], key: 'town', fields: [{key: 'town', kind: 'ref', to: 'town', label: 'Town'}, {key: 'cloth', kind: 'colour', label: 'Cloth'}]}]}
  const dir = (types = own) => copy(d => {
    fs.writeFileSync(path.join(d, 'data/banners.json'), '{"banners": [{"town": "a", "cloth": "#ffffff"}]}')
    fs.writeFileSync(path.join(d, 'kinds.json'), JSON.stringify(types))
    edit(path.join(d, 'static-void.json'), m => { m.types = 'kinds.json' })
  })
  const {rows, unknown} = inventory(dir())
  assert.deepEqual(unknown, [])
  assert.equal(rows.find(r => r.type === 'banner').records, 1)
  refused(dir({types: [{...own.types[0], id: 'tile'}]}), 'bad-types', /there already: tile/)
  refused(dir({types: own.types}), 'bad-types', /which document/)
})

test('records that something else makes say what does', () => {
  const dir = copy(d => edit(path.join(d, 'static-void.json'), m => { m.generated = [{file: 'data/tiles.json', type: 'tile', keys: [1, 3], by: 'tools/tiles.py'}] }))
  assert.deepEqual(inventory(dir).rows.find(r => r.type === 'tile').generated, [{by: 'tools/tiles.py', records: 2}])
  refused(copy(d => edit(path.join(d, 'static-void.json'), m => { m.generated = [{file: 'data/tiles.json'}] })), 'bad-manifest', /what makes it/)
})

test('kinds are told apart, each by its own and no other', () => {
  const ids = [...registry.documents, ...registry.types].map(t => t.id)
  assert.equal(new Set(registry.types.map(t => t.id)).size, registry.types.length)
  assert.equal(new Set(ids).size, ids.length, 'an id is used twice')
  const kinds = new Set(registry.types.map(t => t.id))
  const fields = list => list.flatMap(f => [f, ...fields(f.fields ?? []), ...f.of ? fields([f.of]) : []])
  for (const f of fields(registry.types.flatMap(t => t.fields ?? []))) {
    assert(['int', 'number', 'text', 'bool', 'choice', 'colour', 'list', 'record', 'ref', 'asset'].includes(f.kind), f.kind)
    if (f.kind === 'ref') assert(kinds.has(f.to), f.to)
  }
  assert.equal(kindOf({tilesets: {}, spawnLists: {}, structures: []}), undefined)
  assert.equal(kindOf(null), undefined)
})

test('recent games: newest first, one line each, only those that open', () => {
  const file = path.join(scratch, 'player/recent.json'), list = recents(file)
  assert.deepEqual(list.list(), [])
  const a = openProject(copy()), b = openProject(copy(d => edit(path.join(d, 'static-void.json'), m => { m.name = 'Other' })))
  list.add(a); list.add(b); list.add(a)
  assert.deepEqual(list.list().map(p => p.path), [a.root, b.root])
  fs.renameSync(b.root, b.root + ' away')
  assert.deepEqual(list.list().map(p => p.path), [a.root])
  fs.renameSync(b.root + ' away', b.root)
  assert.deepEqual(list.list().map(p => p.name), ['Pocket Yard', 'Other'])
  list.remove(a.root)
  assert.deepEqual(list.list().map(p => p.path), [b.root])
  for (let i = 0; i < 20; i++) list.add({root: '/gone/' + i, name: 'x'})
  assert.equal(JSON.parse(fs.readFileSync(file)).projects.length, 12)
  fs.writeFileSync(file, 'nonsense')
  assert.deepEqual(list.list(), [])
})

test('the engine takes the small game, and says what is wrong with a spoiled one', () => {
  const good = check(openProject(yard))
  assert.equal(good.problem, undefined)
  assert.equal(good.hash, createHash('sha256').update(fs.readFileSync(path.join(yard, 'data/tiles.json'))).digest('hex'))
  const spoiled = (file, change) => check(openProject(copy(d => edit(path.join(d, file), change)))).problem
  assert.match(spoiled('data/world.json', w => { w.structures[1].object = 99 }), /99|object/)
  assert.match(spoiled('data/tiles.json', t => { t.definitions[0].shape = 'ball' }), /Invalid catalog shape 1/)
  // An edit is checked before it is saved: the game's own file stays as it is.
  const dir = copy(), before = print(dir), next = path.join(scratch, 'edited.json')
  fs.writeFileSync(next, JSON.stringify({format: 2, definitions: [{id: 1, halfX: 0, halfZ: 0, solidHeight: 1, shape: 'beam'}]}))
  assert.equal(check(openProject(dir), {tiles: next}).ok, false)
  assert.equal(print(dir), before)
})

for (const other of process.argv.slice(2)) test('another game: ' + path.basename(other), () => {
  const before = print(other), {project, rows, uncovered} = inventory(other)
  assert.deepEqual(uncovered, [])
  assert.deepEqual(project.problems, [])
  for (const r of rows) assert.deepEqual(r.unknown, [], r.label)
  assert.deepEqual(check(project).problem, undefined)
  assert.equal(print(other), before, 'it was changed')
})
