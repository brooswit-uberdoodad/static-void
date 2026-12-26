'use strict'
// Opening a game's directory, the recent ones, what data a game has, and the
// engine's own check of it. Needs typescript, as the server's tests do:
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node project/test.cjs [--trust-rules] [ANOTHER_GAME...]
// Another game's directory is only read. Its rules run, in the check, only with --trust-rules.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createHash} = require('node:crypto')
const http = require('node:http')
const {spawn, spawnSync} = require('node:child_process')
const {test, after} = require('node:test')
const {registry, openProject, soundsOf, kindOf, ProjectError} = require('./open.cjs')
const {recents} = require('./recents.cjs')
const {inventory, valuesAt} = require('./inventory.cjs')
const {check, prepare, rulesOf} = require('./check.cjs')
const standing = require('./standing.cjs')
const {ownership} = require('./ownership.cjs')
const {copyProject, readDocument, saveProject} = require('./save.cjs')
const {areLike} = require('./validate.cjs')
const {games} = require('./games.cjs')
const {host, KEY} = require('./host.cjs')
const {playable} = require('./play.cjs')
const {snapshot} = require('./snapshot.cjs')
const {pretend, digest} = require('../tools/authoring/pretend.cjs')

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-project-')))
// Nothing here goes into the folder of whoever runs it.
process.env.STATIC_VOID_HOME = path.join(scratch, 'own')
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
  // Or one that says a part of it is like others, by a name that nothing has.
  refused(dir({...own, types: [{...own.types[0], fields: [{key: 'cost', kind: 'record', fields: 'prize'}]}]}), 'bad-types', /no part called prize/)
})

test('who makes a record is known only where the game says so', () => {
  const manifest = m => copy(d => edit(path.join(d, 'static-void.json'), () => m)), roles = {tiles: 'data/tiles.json', world: 'data/world.json', rules: 'rules.ts'}
  // Nothing said, as in every game made before this: nothing may be changed.
  const old = openProject(manifest(roles)), oldRow = inventory(old.root).rows
  for (const file of ['data/tiles.json', 'data/world.json']) {
    const o = ownership(old)(file, 'tile', 1)
    assert.deepEqual([o.owner, o.editable], ['unknown', false])
    assert.match(o.why, /only be looked at/)
  }
  assert(oldRow.length > 2 && oldRow.every(r => r.owners.length === 1 && r.owners[0].owner === 'unknown' && r.owners[0].records === r.records))
  // Said for a script's records alone: the others are still unknown.
  const generated = [{file: 'data/tiles.json', type: 'tile', keys: [1], by: 'tools/tiles.py', from: 'art/tiles'}, {file: 'data/tiles.json', type: 'tile', keys: [2], fields: ['boxes'], by: 'tools/boxes.py'}]
  const some = openProject(manifest({...roles, generated})), of = ownership(some)
  assert.deepEqual([1, 2, 3].map(k => of('data/tiles.json', 'tile', k).owner), ['script', 'unknown', 'unknown'])
  assert.match(of('data/tiles.json', 'tile', '1').why, /Made by tools\/tiles.py from art\/tiles/)
  // All said: by hand is what is in an authored file and no script's.
  const all = openProject(manifest({...roles, generated, authored: ['data/tiles.json']})), whose = ownership(all)
  assert.deepEqual([1, 2, 3].map(k => whose('data/tiles.json', 'tile', k).editable), [false, true, true])
  assert.deepEqual(whose('data/tiles.json', 'tile', 2).fields, [{names: ['boxes'], by: 'tools/boxes.py', from: undefined}])
  assert.deepEqual(whose('data/tiles.json', 'tile', 3).fields, [])
  assert.equal(whose('data/world.json', 'structure', 'x').editable, false)
  assert.deepEqual(inventory(all.root).rows.find(r => r.type === 'tile').owners, [{owner: 'script', by: 'tools/tiles.py', from: 'art/tiles', records: 1},
    {owner: 'people', records: 4}, {owner: 'script', by: 'tools/boxes.py', fields: ['boxes'], records: 1}])
  // What it says must fit the data there is.
  const gone = inventory(manifest({...roles, generated: [{...generated[0], keys: [1, 77]}]})).stale
  assert.deepEqual(gone, [{file: 'data/tiles.json', type: 'tile', key: 77, by: 'tools/tiles.py'}])
  for (const [m, words] of [[{authored: ['data/tile.json']}, /isn't data of this game/], [{authored: 'data/tiles.json'}, /list of files/], [{generated: {}}, /must be a list/],
    ...[[{by: undefined}, /what makes it/], [{file: 'x.json'}, /data file of this game/], [{type: 'structure'}, /isn't in that file/], [{type: undefined}, /a type and a list of keys/],
      [{keys: []}, /list of keys/], [{fields: []}, /list of fields/], [{feilds: ['a']}, /nothing reads/]].map(([g, w]) => [{generated: [{...generated[0], ...g}]}, w])])
    refused(manifest({...roles, ...m}), 'bad-manifest', words)
})

test('a manifest beside a pin file leaves the tiles, world and rules to it', () => {
  const pin = {tiles: 'data/tiles.json', world: 'data/world.json', rules: 'rules.ts'}
  const dir = (m, p) => copy(d => { fs.writeFileSync(path.join(d, 'static-void.json'), JSON.stringify(m)); if (p) { fs.mkdirSync(path.join(d, 'staging')); fs.writeFileSync(path.join(d, 'staging/static-void-package.lock.json'), JSON.stringify(p)) } })
  const p = openProject(dir({name: 'Both', authored: ['data/world.json']}, pin))
  assert.deepEqual([p.name, p.manifest, p.files, p.authored], ['Both', 'static-void.json', {tiles: pin.tiles, rules: pin.rules, world: pin.world}, ['data/world.json']])
  refused(dir({name: 'None'}), 'bad-manifest', /must name the game's/)
  refused(dir({tiles: pin.tiles}, pin), 'bad-path', /rules/)
})

test('opening and listing a game never runs its rules, and a check only once they are trusted', () => {
  // Rules that leave a mark and tell what they were given.
  const mark = path.join(scratch, 'the rules ran'), rules = `;(globalThis as any).process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(mark)}, JSON.stringify((globalThis as any).process.env));\n`
  const dir = copy(d => fs.appendFileSync(path.join(d, 'rules.ts'), rules)), before = print(dir), p = openProject(dir)
  const quiet = () => assert(!fs.existsSync(mark), 'the rules ran')
  const no = (trust, words) => { assert.throws(() => check(p, {trust}), e => { assert.equal(e.code, 'untrusted'); assert.match(e.message, words); return true }); quiet() }
  inventory(dir); quiet()
  const list = recents(path.join(scratch, 'player/quiet.json')); list.add(p); assert.equal(list.list().length, 1); quiet()
  const cli = (file, ...rest) => spawnSync(process.execPath, [path.join(__dirname, file), dir, ...rest], {encoding: 'utf8'})
  assert.equal(cli('inventory.cjs').status, 0); quiet()
  const plain = cli('check.cjs')
  assert.equal(plain.status, 1); assert.match(plain.stderr, /can do anything you can/); quiet()
  no(undefined, /only runs once you say/); no(true, /changed/); no('0'.repeat(64), /changed/)
  // Trust is in the rules as they were read, not in whatever is there later.
  const {hash} = rulesOf(p)
  fs.appendFileSync(path.join(dir, 'rules.ts'), '\n'); no(hash, /changed/)
  fs.writeFileSync(path.join(dir, 'rules.ts'), fs.readFileSync(path.join(dir, 'rules.ts'), 'utf8').slice(0, -1))
  assert.equal(print(dir), before)
  // Trusted, they run, without what this process has in its environment.
  process.env.STATIC_VOID_TEST_SECRET = 'not for a game'
  try { assert.equal(check(p, {trust: hash}).problem, undefined) } finally { delete process.env.STATIC_VOID_TEST_SECRET }
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(mark))).filter(k => !['NODE_PATH', 'ELECTRON_RUN_AS_NODE', 'SystemRoot'].includes(k) && !k.startsWith('__CF')), [])
  fs.rmSync(mark)
})

test('records that something else makes say what does', () => {
  const dir = copy(d => edit(path.join(d, 'static-void.json'), m => { m.generated = [{file: 'data/tiles.json', type: 'tile', keys: [1, 3], by: 'tools/tiles.py'}] }))
  assert.deepEqual(inventory(dir).rows.find(r => r.type === 'tile').owners.filter(o => o.owner === 'script'), [{owner: 'script', by: 'tools/tiles.py', records: 2}])
  refused(copy(d => edit(path.join(d, 'static-void.json'), m => { m.generated = [{file: 'data/tiles.json'}] })), 'bad-manifest', /what makes it/)
})

test('kinds are told apart, each by its own and no other', () => {
  const ids = [...registry.documents, ...registry.types].map(t => t.id)
  assert.equal(new Set(registry.types.map(t => t.id)).size, registry.types.length)
  assert.equal(new Set(ids).size, ids.length, 'an id is used twice')
  const kinds = new Set(registry.types.map(t => t.id))
  const fields = list => list.flatMap(f => [f, ...fields(f.fields ?? []), ...f.of ? fields([f.of]) : []])
  for (const f of fields(registry.types.flatMap(t => t.fields ?? []))) {
    assert(['int', 'number', 'text', 'bool', 'choice', 'colour', 'list', 'record', 'records', 'signs', 'ref', 'asset'].includes(f.kind), f.kind)
    if (f.kind === 'ref' || f.kind === 'records') for (const to of [f.to, ...f.or ?? []]) assert(kinds.has(to), to)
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
  // The engine's own sample and copies of it.
  const checked = (dir, instead) => { const p = openProject(dir); return check(p, {trust: rulesOf(p).hash, instead}) }
  const good = checked(yard)
  assert.equal(good.problem, undefined)
  assert.equal(good.hash, createHash('sha256').update(fs.readFileSync(path.join(yard, 'data/tiles.json'))).digest('hex'))
  const spoiled = (file, change) => checked(copy(d => edit(path.join(d, file), change))).problem
  assert.match(spoiled('data/world.json', w => { w.structures[1].object = 99 }), /99|object/)
  assert.match(spoiled('data/tiles.json', t => { t.definitions[0].shape = 'ball' }), /Invalid catalog shape 1/)
  // An edit is checked before it is saved: the game's own file stays as it is.
  const dir = copy(), before = print(dir), next = path.join(scratch, 'edited.json')
  fs.writeFileSync(next, JSON.stringify({format: 2, definitions: [{id: 1, halfX: 0, halfZ: 0, solidHeight: 1, shape: 'beam'}]}))
  assert.equal(checked(dir, {tiles: next}).ok, false)
  assert.equal(print(dir), before)
})

test('a copy to work on is whole and apart from the game', () => {
  const dir = copy(d => {
    for (const f of ['.git/HEAD', 'Library/cache', 'Assets/Library/cache', '.gitignore', 'Assets/art.bin']) {
      fs.mkdirSync(path.dirname(path.join(d, f)), {recursive: true})
      fs.writeFileSync(path.join(d, f), f)
    }
  }), before = print(dir), game = openProject(dir), to = path.join(scratch, 'copies/one'), other = copyProject(game, to)
  assert.equal(print(other.root), before.split('\n').filter(l => !/cache|HEAD/.test(l)).join('\n'))
  assert.equal(print(dir), before)
  const no = (to, code) => assert.throws(() => copyProject(game, to), {code})
  no(to, 'not-empty'); no(path.join(dir, 'copy'), 'inside'); no(path.join(dir, 'rules.ts'), 'not-empty')
  assert.equal(print(dir), before)
  // A link back to the game would write into it.
  const linked = copy(d => { fs.renameSync(path.join(d, 'data/tiles.json'), path.join(d, 'real.json')); fs.symlinkSync(path.join(d, 'real.json'), path.join(d, 'data/tiles.json')) })
  assert.throws(() => copyProject(openProject(linked), path.join(scratch, 'copies/two')), {code: 'outside'})
})

const kept = require('./validate.cjs')
/** Tries to save data that a change makes of a file, and gives what the save says. */
const save = (p, file, change, as = JSON.stringify) => { const was = readDocument(p, file), data = JSON.parse(was); change(data); return saveProject(p, [{file, was, text: as(data)}], {trust: rulesOf(p).hash}) }

test('saving: what was changed and no more, all of it or nothing', () => {
  const dir = copy(d => fs.chmodSync(path.join(d, 'data/world.json'), 0o640)), before = print(dir), p = openProject(dir), backup = path.join(scratch, 'kept'), trust = rulesOf(p).hash
  const tiles = readDocument(p, 'data/tiles.json'), world = readDocument(p, 'data/world.json')
  const change = (file, was, a, b) => { assert(was.includes(a)); return {file, was, text: was.replace(a, b)} }
  const rgb = /"rgb": \d+/.exec(tiles)[0], better = change('data/tiles.json', tiles, rgb, '"rgb": 16711935')
  const spaced = {file: 'data/world.json', was: world, text: world + '\n'}
  const refused = (changes, code) => { assert.throws(() => saveProject(p, changes, {trust}), {code}); assert.equal(print(dir), before) }
  refused([{...better, was: tiles + ' '}], 'changed')
  refused([better, {...spaced, text: '{'}], 'bad-json')
  refused([{...better, text: tiles.replace(rgb, rgb + ', "rgb": 1')}], 'bad-json')
  refused([better, better], 'twice')
  refused([{file: 'static-void.json', was: '', text: '{}'}], 'not-data')
  refused([{file: '../kept', was: '', text: '{}'}], 'not-data')
  // One file that can be saved doesn't take another along that can't, nor does it go alone.
  refused([better, change('data/world.json', world, '"tilesets": {}', '"tilesets": {}, "hut": 1')], 'no-validator')
  assert.throws(() => saveProject(p, [better]), {code: 'untrusted'})
  // Nor one that is right another that is wrong, by the description or by the engine.
  for (const [a, b, problem] of [['"object": 1', '"object": 99', 'Structure 2, object: There is no tile 99.'], ['"object": 1', '"object": 4', /World pack: post places cube object 4/]]) {
    const wrong = saveProject(p, [better, change('data/world.json', world, a, b)], {trust})
    assert.equal(wrong.ok, false)
    if (problem.test) assert.match(wrong.problem, problem); else assert.equal(wrong.problem, problem)
    assert.equal(print(dir), before)
  }
  assert.equal(saveProject(p, [spaced, better], {trust, backup}).problem, undefined)
  assert.equal(readDocument(p, 'data/tiles.json'), better.text)
  assert.equal(readDocument(p, 'data/world.json'), spaced.text)
  assert.equal(fs.statSync(path.join(dir, 'data/world.json')).mode & 0o777, 0o640)
  assert.equal(fs.readFileSync(path.join(backup, 'data/tiles.json'), 'utf8'), tiles)
  const differ = (a, b) => a.split('\n').filter(l => !b.split('\n').includes(l)).map(l => l.split(' ')[0])
  assert.deepEqual(differ(print(dir), before), ['data/tiles.json', 'data/world.json'])
  fs.writeFileSync(path.join(dir, 'data/tiles.json'), Buffer.from([0x7b, 0xff, 0x7d]))
  assert.throws(() => readDocument(p, 'data/tiles.json'), {code: 'not-text'})
})

test('saving leaves alone what a script makes and what nobody says is made by hand', () => {
  const game = m => { const dir = copy(d => edit(path.join(d, 'static-void.json'), x => { Object.assign(x, m) })); return [dir, openProject(dir), print(dir)] }
  const tiles = ([, p], change) => save(p, 'data/tiles.json', d => change(d.definitions))
  const no = (g, change, code, words) => { assert.throws(() => tiles(g, change), e => { assert.equal(e.code, code); assert.match(e.message, words); return true }); assert.equal(print(g[0]), g[2]) }
  no(game({authored: undefined}), t => { t[0].solidHeight = 2 }, 'unknown-owner', /doesn't say/)
  const some = game({generated: [{file: 'data/tiles.json', type: 'tile', keys: [1], by: 'tools/tiles.py'}, {file: 'data/tiles.json', type: 'tile', keys: [2], fields: ['boxes'], by: 'tools/boxes.py'}]})
  no(some, t => { t.find(x => x.id === 1).solidHeight = 2 }, 'generated', /tools\/tiles.py/)
  no(some, t => { t.splice(t.findIndex(x => x.id === 1), 1) }, 'generated', /tools\/tiles.py/)
  no(some, t => { t.find(x => x.id === 2).boxes = [{x: 0, y: 0, z: 0, width: 1, height: 1, depth: 1, rgb: 1}] }, 'generated', /tools\/boxes.py/)
  assert.equal(tiles(some, t => { t.find(x => x.id === 2).solidHeight = 2; t.find(x => x.id === 3).solidHeight = 1 }).problem, undefined)
  no(game({generated: [{file: 'data/tiles.json', by: 'tools/all.py'}]}), t => { t[0].solidHeight = 2 }, 'read-only', /tools\/all.py/)
})

// A record of every kind that there is, in files a game says are made by hand:
// what stands between them and a save is only that nothing can check them.
function everyKind(dir) {
  const put = (data, type, record) => {
    let at = data
    const steps = type.at.map(s => s === '*' ? 'some' : s)
    if (type.shape === 'record') { for (const s of steps) at = at[s] ??= {}; at[type.keys[0]] ??= 1; return }
    steps.forEach((s, i) => { at = Array.isArray(at) ? (at[0] ??= {}) : (at[s] ??= i === steps.length - 1 ? type.shape === 'list' ? [] : {} : {}) })
    if (Array.isArray(at)) { if (!at.length) at.push(record); else Object.assign(at[0], record) } else at.some = {...at.some, ...record}
  }
  const fill = (data, id) => { for (const t of registry.types) if (t.document === id) put(data, t, {[t.key || 'name']: 'one'}) }, names = {}
  edit(path.join(dir, 'data/world.json'), w => fill(w, 'world'))
  for (const {id} of registry.documents) if (!['tiles', 'world'].includes(id)) {
    const data = {}
    fill(data, id)
    fs.writeFileSync(path.join(dir, names[id] = `data/${id}.json`), JSON.stringify(data))
  }
  edit(path.join(dir, 'static-void.json'), m => { m.data = names; m.authored.push(...Object.values(names)) })
}

test('a kind that nothing can check is not saved, and its file stays as it is', () => {
  const dir = copy(d => {
    everyKind(d)
    fs.writeFileSync(path.join(d, 'types.json'), JSON.stringify({documents: [{id: 'banners', label: 'Banners', looks: {keys: ['banners']}}],
      types: [{id: 'banner', label: 'Banner', document: 'banners', shape: 'list', at: ['banners'], key: 'id', saves: true, fields: [{key: 'id', kind: 'text', label: 'Name'}]},
        {id: 'mood', label: 'Mood', document: 'tiles', shape: 'list', at: ['moods'], key: 'id', saves: true}]}))
    fs.writeFileSync(path.join(d, 'data/banners.json'), '{"banners": [{"id": "a"}]}')
    edit(path.join(d, 'static-void.json'), m => { m.types = 'types.json'; m.authored.push('data/banners.json') })
    edit(path.join(d, 'data/tiles.json'), t => { t.moods = [{id: 'calm'}] })
  }), p = openProject(dir), before = print(dir)
  const no = (file, change, words, as) => { assert.throws(() => save(p, file, change, as), e => { assert.equal(e.code, 'no-validator', e.message); assert.match(e.message, words); return true }, file); assert.equal(print(dir), before) }
  // As the editor is told, by the engine's own word and not the game's.
  const can = ['tile', 'goal-list', 'goal', 'movement-sound', 'movement-sound-settings', 'combat-sound', 'gear-sound', 'use-sound', 'item', 'equipment-slot', 'condition', 'gathering-spot', 'trader', 'field-look', 'key-binding', 'inventory-settings', 'world-settings', 'spawn-list', 'structure', 'ridable', 'placed-ridable', 'camp', 'calling', 'town-unit', 'called-unit', 'study', 'town-rules', 'town', 'town-building', 'deposit', 'town-structure', 'town-block', 'tileset', 'tileset-tile', 'town-tileset', 'town-tile', 'town-wall-pattern', 'town-link']
  assert.deepEqual(p.types.types.filter(t => t.saves).map(t => t.id).sort(), [...can].sort())
  assert.deepEqual(Object.keys(kept.validators), can)
  const tried = new Set(can)
  for (const {document, file} of p.documents) for (const type of p.types.types.filter(t => t.document === document && !can.includes(t.id))) {
    const readOnly = p.types.documents.find(d => d.id === document).readOnly
    const change = data => { const [r] = valuesAt(data, type.at); assert(r, type.id)
      if (type.shape === 'record') r[type.keys[0]] = 'other'; else { const one = Array.isArray(r) ? r[0] : Object.values(r)[0]; assert(one, type.id); one.different = true } }
    if (readOnly) { assert.throws(() => save(p, file, change), {code: 'read-only'}); assert.equal(print(dir), before) }
    else no(file, change, document === 'tiles' ? /Mood data/ : /only be looked at/)
    tried.add(type.id)
  }
  assert.deepEqual(p.types.types.filter(t => !tried.has(t.id)).map(t => t.id), [])
  // Not by a change of only spaces, nor through a file that has some that can be saved.
  no('data/characters.json', () => {}, /Characters/i, d => JSON.stringify(d, null, 1))
  no('data/tiles.json', t => { t.format = 3 }, /besides its records/)
  no('data/tiles.json', t => { t.more = 1 }, /besides its records/)
  no('data/tiles.json', t => { t.definitions = {} }, /besides its records/)
  no('data/tiles.json', t => { t.definitions[0].solidHeight = 2; t.moods.push({id: 'angry'}) }, /Mood data/)
})

test('a tile is saved only if every field of it is right', () => {
  const {good, bad} = require('./cases/tile.json'), dir = copy(d => edit(path.join(d, 'data/tiles.json'), t => { t.definitions[0].mine = {a: 1}; t.definitions[1].boxes[0].mine = 1 }))
  const p = openProject(dir), before = print(dir), tiles = change => save(p, 'data/tiles.json', d => change(d.definitions))
  const no = (change, says, key) => { const r = tiles(change); assert.equal(r.ok, false); if (says) assert(r.problems.some(x => x.path.join('/') + ': ' + x.text === says && (key === undefined || x.key === key)), JSON.stringify([says, r])); else assert.equal(r.problems, undefined, r.problem); assert.equal(print(dir), before) }
  const covered = new Set()
  for (const c of bad) {
    const tile = structuredClone(good[c.tile])
    if ('value' in c) tile[c.field] = c.value; else delete tile[c.field]
    covered.add(c.field)
    no(t => { t.push(...Object.values(good).filter(x => x !== good[c.tile]), tile) }, c.server ? undefined : `${c.at ?? c.field}: ${c.says}`)
  }
  assert.deepEqual(registry.types.find(t => t.id === 'tile').fields.map(f => f.key).filter(k => !covered.has(k)), [])
  no(t => { t.push({...good.ledged, ledge: {...good.ledged.ledge, corner: 77}}) }, 'ledge/corner: There is no tile 77.', '904')
  no(t => { t.push({...good.flat, id: 1}) }, 'id: Another tile has this too.', '1')
  no(t => { t.pop() }, ": It can't be taken out or get another id: nothing here can tell what still needs it.", '5')
  no(t => { t[2].id = 6 }, ": It can't be taken out or get another id: nothing here can tell what still needs it.", '3')
  // What nobody described is kept, wherever it is, and isn't touched.
  for (const [change, at] of [[t => { t[0].mine.a = 2 }, 'mine'], [t => { t[2].colour = 'red' }, 'colour'], [t => { t[1].boxes[0].mine = 2 }, 'boxes/0/mine'], [t => { t[0].boxes[0].y = 1 }, 'boxes/0/y']])
    no(change, at + ': Nothing can check this field, so it has to stay as it was.')
  assert.equal(tiles(t => { t[0].solidHeight = 1.5; t[1].boxes[0].width = 2; t.push(...Object.values(good)) }).problem, undefined)
  assert.deepEqual(openProject(dir).problems, [])
})

test('a playtest goal is saved only if the game would take the whole list', () => {
  for (const {kind, document, good, bad} of [require('./cases/goal.json'), require('./cases/goal-list.json')]) {
    const type = registry.types.find(t => t.id === kind), one = type.shape === 'record', file = 'data/goals.json', covered = new Set()
    const whole = records => one ? {...document, ...records[0]} : {...document, [type.at[0]]: records}
    const dir = copy(d => { fs.writeFileSync(path.join(d, file), JSON.stringify(whole(Object.values(good)), null, 1) + '\n'); edit(path.join(d, 'static-void.json'), m => { m.authored.push(file) }) })
    const p = openProject(dir), before = print(dir), was = readDocument(p, file), trust = rulesOf(p).hash
    assert.deepEqual(p.documents.at(-1), {document: 'goals', file})
    const to = text => saveProject(p, [{file, was, text}], {trust}), now = records => to(JSON.stringify(whole(records)))
    const no = (records, says, words) => { const r = now(records); assert.equal(r.ok, false, says); assert(r.problems.some(x => x.type === kind && x.path.join('/') + ': ' + x.text === says), JSON.stringify([says, r])); if (words) assert.equal(r.problem, words); assert.equal(print(dir), before) }
    for (const c of bad) {
      const record = structuredClone(good[c[kind]])
      if ('value' in c) record[c.field] = c.value; else delete record[c.field]
      covered.add(c.field)
      // One of the others is as it was. The one with another id is a new one.
      no(Object.values(good).map(g => g === good[c[kind]] ? record : g), `${c.at ?? c.field}: ${c.says}`)
    }
    assert.deepEqual(type.fields.map(f => f.key).filter(k => !covered.has(k)), [])
    const stays = (change, words) => { const data = JSON.parse(was); change(data); assert.throws(() => to(JSON.stringify(data)), e => { assert.equal(e.code, 'no-validator'); assert.match(e.message, words); return true }); assert.equal(print(dir), before) }
    stays(d => { d.format = 2 }, /besides its records/)
    stays(d => { d.also = 1 }, /besides its records/)
    if (one) {
      no([{...good.list, version: 0}], 'version: This must be 1 or more.', 'Goal list, version: This must be 1 or more.')
      assert.equal(now([{...good.list, version: 2}]).problem, undefined)
      assert.deepEqual(JSON.parse(readDocument(p, file)), whole([{...good.list, version: 2}]))
      continue
    }
    const all = Object.values(good), more = n => Array.from({length: n}, (_, i) => ({...good.seen, id: 'more' + i}))
    // A game's code may go by the goals there are.
    no(all.slice(1), ": It can't be taken out or get another id: nothing here can tell what still needs it.")
    no([...all, ...more(62)], ': There can be at most 64 of these.')
    assert.equal(now([...more(1), ...all.slice(1), {...good.seen, title: 'See the clouds'}, ...more(61).slice(1)]).problem, undefined)
    assert.equal(JSON.parse(readDocument(p, file)).goals.length, 64)
  }
  // One that was wrong already counts as well, as the game would take none of them. It can be put right.
  const seen = {id: 'good', title: 'Good', kind: 'observation'}, list = {format: 1, milestone: 'First walk', version: 1}
  const lying = (data, by = JSON.stringify) => { const dir = copy(d => { fs.writeFileSync(path.join(d, 'data/goals.json'), by(data)); edit(path.join(d, 'static-void.json'), m => { m.authored.push('data/goals.json') }) }); return openProject(dir) }
  const change = (p, by) => save(p, 'data/goals.json', by), title = d => { d.goals[0].title = 'Better' }
  const stuck = (data, by, words) => { const p = lying(data), before = print(p.root), r = change(p, by); assert.equal(r.ok, false, words); assert.equal(r.problem, words); assert.equal(print(p.root), before) }
  const put = (data, by) => { const p = lying(data), r = change(p, by); assert.equal(r.problem, undefined); assert.equal(r.ok, true); return JSON.parse(readDocument(p, 'data/goals.json')) }
  const bad = {id: 'bad', title: 'Bad', kind: 'event', mine: {a: [1]}}, two = {...list, goals: [seen, bad]}
  stuck(two, title, 'Playtest goal bad, event: This is needed.')
  assert.deepEqual(put(two, d => { title(d); d.goals[1].event = 'door' }), {...list, goals: [{...seen, title: 'Better'}, {...bad, event: 'door'}]})
  stuck({...two, goals: [seen, {...bad, title: 5, event: 'door'}]}, title, 'Playtest goal bad, title: This must be text.')
  stuck({...list, version: 0, goals: [seen]}, title, 'Goal list, version: This must be 1 or more.')
  stuck({...list, milestone: '', goals: [seen]}, title, "Goal list, milestone: This can't be empty.")
  assert.equal(put({...list, version: 0, goals: [seen]}, d => { title(d); d.version = 1 }).version, 1)
  stuck({...list, goals: []}, d => { d.version = 2 }, 'Playtest goal: There must be at least 1 of these.')
  stuck({...list, goals: {}}, d => { d.version = 2 }, 'Playtest goal: There must be a list of these.')
  // Those with the same id or none are told apart by where they stand, and lose nothing that nobody described.
  const same = {...list, goals: [seen, {...seen, mine: 1}]}, none = {...list, goals: [seen, {...seen, id: undefined, mine: 1}]}
  stuck(same, title, 'Playtest goal good, id: Another playtest goal has this too.')
  stuck(none, title, 'Playtest goal, id: This is needed.')
  for (const data of [same, none]) {
    assert.deepEqual(put(data, d => { d.goals[1].id = 'other' }).goals, [seen, {...seen, id: 'other', mine: 1}])
    stuck(data, d => { d.goals[1] = {...seen, id: 'other'} }, 'Playtest goal other, mine: Nothing can check this field, so it has to stay as it was.')
    stuck(data, d => { d.goals.pop() }, "Playtest goal" + (data === same ? ' good' : '') + ": It can't be taken out or get another id: nothing here can tell what still needs it.")
  }
  // Another format than the one these rules are for.
  const dir = copy(d => { fs.writeFileSync(path.join(d, 'data/goals.json'), '{"format": 2, "milestone": "a", "version": 1, "goals": []}'); edit(path.join(d, 'static-void.json'), m => { m.authored.push('data/goals.json') }) }), before = print(dir)
  assert.throws(() => save(openProject(dir), 'data/goals.json', d => { d.version = 2 }), e => { assert.equal(e.code, 'no-validator'); assert.match(e.message, /isn't in format 1/); return true })
  assert.equal(print(dir), before)
})

/** A game with these sounds in its Resources, these items, and one more file by hand. */
const heard = (file, data, {items, sounds, others} = require('./cases/sounds.json')) => {
  const dir = copy(d => {
    for (const s of [...sounds.map(s => s + '.wav'), ...others]) { const to = path.join(d, 'Assets/Resources', s); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.writeFileSync(to, '') }
    fs.writeFileSync(path.join(d, 'data/items.json'), JSON.stringify({items, equipmentSlots: []}))
    fs.writeFileSync(path.join(d, file), JSON.stringify(data, null, 1) + '\n')
    edit(path.join(d, 'static-void.json'), m => { m.authored.push(file) })
  })
  return openProject(dir)
}

test('a sound is saved only if the game would play it as it is written', () => {
  for (const {kind, document, good, bad} of require('./cases/sounds.json').kinds) {
    const type = registry.types.find(t => t.id === kind), one = type.shape === 'record', file = 'data/sounds.json', covered = new Set(), all = Object.values(good)
    const whole = records => one ? {...document, ...records[0]} : {...document, sounds: records}
    const p = heard(file, whole(all)), before = print(p.root), was = readDocument(p, file), trust = rulesOf(p).hash
    assert.deepEqual(p.documents.at(-1), {document: type.document, file})
    const now = records => saveProject(p, [{file, was, text: JSON.stringify(whole(records))}], {trust})
    for (const c of bad) {
      const record = structuredClone(good[c[kind]]), says = `${c.at ?? c.field}: ${c.says}`, at = all.indexOf(good[c[kind]])
      if ('value' in c) record[c.field] = c.value; else delete record[c.field]
      covered.add(c.field)
      const r = now(all.map((g, i) => i === at ? record : g))
      assert.equal(r.ok, false, says)
      // Several have the same key, so it says which of them it is.
      assert(r.problems.some(x => x.type === kind && x.at === (one ? undefined : at) && x.path.join('/') + ': ' + x.text === says), JSON.stringify([says, r]))
      assert.equal(print(p.root), before)
    }
    assert.deepEqual(type.fields.map(f => f.key).filter(k => !covered.has(k)), [])
    for (const change of [d => { d.format = 2 }, d => { d.also = 1 }]) { assert.throws(() => save(p, file, change), {code: 'no-validator'}); assert.equal(print(p.root), before) }
  }
  // What the game has of sounds: the files that the engine could load by their name, and those that nothing should name.
  const cases = require('./cases/sounds.json')
  const all = heard('data/sounds.json', {format: 1, sounds: [require('./cases/sounds.json').kinds.find(k => k.kind === 'gear-sound').good.any]})
  assert.deepEqual([all.assets.sound, all.unusable.sound], [cases.sounds, cases.unusable])
  const p = openProject(copy(d => { for (const f of ['Assets/Resources/a/b.WAV', 'Packages/x/Resources/build/c.d.ogg', 'Assets/Sounds/e.wav', 'Resources/f.txt', 'Assets/Build/Resources/g.wav']) { fs.mkdirSync(path.dirname(path.join(d, f)), {recursive: true}); fs.writeFileSync(path.join(d, f), '') } }))
  assert.deepEqual(p.assets, {sound: ['a/b', 'build/c.d']})
})

/** A game with these records of a kind in its items file, and the other files of the cases. */
const shown = (type, document, records, more) => {
  const {beside} = require('./cases/items.json'), file = 'data/items.json', whole = r => type.shape === 'record' ? {...document, ...r[0]} : {...document, [type.at[0]]: r}
  // The keys that such a file is known by.
  const text = r => JSON.stringify({items: [], equipmentSlots: [], ...whole(r)}, null, 1) + '\n'
  const p = openProject(copy(d => {
    fs.writeFileSync(path.join(d, file), text(records))
    fs.writeFileSync(path.join(d, 'data/characters.json'), JSON.stringify(beside.characters))
    more?.(d)
    edit(path.join(d, 'static-void.json'), m => { m.authored.push(file) })
  }))
  const was = readDocument(p, file), trust = rulesOf(p).hash
  return {p, file, now: r => saveProject(p, [{file, was, text: text(r)}], {trust})}
}

test('what players see of items is saved only if the game would show it as it is written', () => {
  for (const {kind, document, good, bad} of require('./cases/items.json').kinds) {
    const type = registry.types.find(t => t.id === kind), one = type.shape === 'record', covered = new Set(), all = Object.values(good)
    const {p, now} = shown(type, document, all), before = print(p.root)
    for (const c of bad) {
      const record = structuredClone(good[c[kind]]), says = `${c.at ?? c.field}: ${c.says}`, at = all.indexOf(good[c[kind]])
      if ('value' in c) record[c.field] = c.value; else delete record[c.field]
      covered.add(c.field)
      const r = now(all.map((g, i) => i === at ? record : g))
      assert.equal(r.ok, false, says)
      assert(r.problems.some(x => x.type === kind && (!type.many || x.at === at) && x.path.join('/') + ': ' + x.text === says), JSON.stringify([kind, says, r]))
      assert.equal(print(p.root), before)
    }
    assert.deepEqual(type.fields.map(f => f.key).filter(k => !covered.has(k)), [], kind)
    // The rules and saved worlds go by its name.
    if (type.spare) assert.equal(now([]).problem, undefined)
    else if (!one && !type.many) assert.match(now(all.slice(1)).problem, /can't be taken out/)
  }
})

/** What a world has at the place of a kind, set to something else. */
const placed = (world, type, value) => {
  const all = structuredClone(world)
  if (type.shape === 'record') { const own = type.at.reduce((at, k) => at[k], all); for (const k of type.keys) delete own[k]; Object.assign(own, value); return all }
  type.at.slice(0, -1).reduce((at, k) => at[k] ??= {}, all)[type.at.at(-1)] = value
  return all
}

// What a world is made of is saved only if the server could make it.
const makes = (...names) => () => {
  const file = 'data/world.json'
  for (const {kind, good, bad, fine = [], in: home, document, beside, rules} of names.map(n => require(`./cases/${n}.json`)).flatMap(({kinds, ...rest}) => kinds.map(k => ({...rest, ...k})))) {
    const type = registry.types.find(t => t.id === kind), of = {...type, at: type.at.map(k => k === '*' ? home : k)}, covered = new Set(), one = type.shape === 'record'
    // As the file has them: its one record, each by its name, or in a row.
    const whole = records => placed(document, of, one ? Object.values(records)[0] : type.shape === 'map' ? records : Object.values(records))
    const p = openProject(copy(d => {
      fs.writeFileSync(path.join(d, file), JSON.stringify(whole(good), null, 1) + '\n')
      fs.writeFileSync(path.join(d, 'data/items.json'), JSON.stringify(beside.items))
      fs.appendFileSync(path.join(d, 'rules.ts'), "export const equipmentSlots: string[] = [], backpackSize = 4, items = {ram: {hand: 'two', worth: 1}};\n" + (rules ?? ''))
      edit(path.join(d, 'data/tiles.json'), t => { t.definitions.push(...beside.tiles.definitions.slice(5)) })
    })), before = print(p.root), was = readDocument(p, file), trust = rulesOf(p).hash
    const now = data => saveProject(p, [{file, was, text: JSON.stringify(data, null, 1) + '\n'}], {trust})
    for (const c of bad) {
      const record = structuredClone(good[c[kind]]), says = c.server ?? `${c.at ?? c.field}: ${c.says}`
      if ('value' in c) record[c.field] = c.value; else delete record[c.field]
      covered.add(c.field)
      const r = now(whole({...good, [c[kind]]: record}))
      assert.equal(r.ok, false, says)
      if (c.server) { assert.equal(r.problems, undefined, JSON.stringify([says, r])); assert(r.problem.includes(says), JSON.stringify([says, r])) }
      else assert(r.problems?.some(x => x.type === (c.kindOf ?? kind) && x.path.join('/') + ': ' + x.text === says), JSON.stringify([kind, says, r]))
      assert.equal(print(p.root), before)
    }
    for (const f of type.fields.filter(f => f.fixed)) {
      covered.add(f.key)
      const other = whole(good); delete type.at.reduce((v, k) => v[k], other)[f.key]
      assert.deepEqual(now(other).problems.map(x => [x.path, x.text]), [[[f.key], f.fixed]])
      assert.equal(print(p.root), before)
    }
    assert.deepEqual(type.fields.map(f => f.key).filter(k => !covered.has(k)), [], kind)
    // What else is in the record that these are in stays, as nothing can check it.
    if (kind === 'called-unit') {
      const other = whole(good), rum = structuredClone(other)
      assert.throws(() => now({...other, usables: [{id: 'dell'}]}), e => e.code === 'no-validator' && e.message.includes('Usable'))
      // Where no items are listed, only the game's rules say which there are, and any name will do.
      rum.towns.towns[0].called[0].equipment = 'rum'
      fs.writeFileSync(path.join(p.root, 'data/items.json'), JSON.stringify({...beside.items, items: []}))
      assert.equal(now(rum).problem, undefined)
      continue
    }
    // Each town knows its own by their names, whatever the other calls its own.
    if (kind === 'study') {
      const two = whole(good), [march, boots] = Object.values(good), stays = "study march  It can't be taken out or get another name: nothing here can tell what still needs it.", again = 'study march name Another study has this too.'
      two.towns.towns.push({...structuredClone(two.towns.towns[0]), name: 'tide'})
      const says = (held, change) => {
        const then = structuredClone(held), text = JSON.stringify(held, null, 1) + '\n'
        change(then.towns.towns[1].studies, then)
        fs.writeFileSync(path.join(p.root, file), text)
        return (saveProject(p, [{file, was: text, text: JSON.stringify(then, null, 1) + '\n'}], {trust}).problems ?? []).filter(x => x.type === kind).map(x => [x.type, x.key, x.path.join('/'), x.text].join(' '))
      }
      assert.deepEqual(says(two, s => { s[0].name = 'walk'; delete s[1].after }), [stays])
      // A new one by the same name frees neither: the one that was there still has to be there.
      assert.deepEqual(says(two, s => { s.push({...march, seconds: 9}) }), [again])
      assert.deepEqual(says(two, s => { s.push({...march, name: 'walk', seconds: 9}) }), [])
      // Two that had one name when they were saved can be told apart again.
      const twice = structuredClone(two)
      twice.towns.towns[1].studies = [march, {...march, label: boots.label}]
      assert.deepEqual(says(twice, s => { s[1].name = 'walk' }), [])
      fs.writeFileSync(path.join(p.root, file), was)
    }
    if (kind === 'town') {
      const {ember, tide} = good, more = names => whole({...good, ...Object.fromEntries(names.map(name => [name, {...tide, name}]))})
      const says = data => now(data).problems.map(x => [x.type, x.key, x.path.join('/'), x.text].join(' '))
      assert.deepEqual(says(more(['dusk', 'briar', 'moss'])), ['town moss  There can be at most 4 of these.'])
      for (const towns of [[], undefined]) assert(says({...whole({}), towns: {...whole({}).towns, towns}}).includes('town   There must be at least 1 of these.'), String(towns))
      assert.deepEqual(says(whole({ember})).filter(x => x.startsWith('town tide')), ["town tide  It can't be taken out or get another name: nothing here can tell what still needs it."])
      // What nobody described stays as it is: it can't be put in, changed or lost.
      assert.match(says(whole({ember, tide: {...tide, mood: 3}})).join(), /^town tide mood /)
      const next = more(['dusk'])
      assert.equal(now(next).problem, undefined)
      // Now that a game has it, a saved town may be it.
      const gone = saveProject(p, [{file, was: readDocument(p, file), text: JSON.stringify(whole(good), null, 1) + '\n'}], {trust})
      assert.deepEqual(gone.problems.map(x => x.type + ' ' + x.key), ['town dusk', 'town-unit hand'])
      fs.writeFileSync(path.join(p.root, file), JSON.stringify(whole(good), null, 1) + '\n')
    }
    // The engine takes all of the good ones, which the file had already.
    assert.equal(now({...whole(good), spawn: {clear: 2}}).problem, undefined, kind)
    for (const c of fine) {
      const record = structuredClone(good[c[kind]])
      if ('value' in c) record[c.field] = c.value; else delete record[c.field]
      const text = JSON.stringify(whole({...good, [c[kind]]: record}), null, 1) + '\n'
      assert.equal(saveProject(p, [{file, was: readDocument(p, file), text}], {trust}).problem, undefined, JSON.stringify(c))
      assert.equal(readDocument(p, file), text)
    }
  }
}
test('a world and who lives in it are saved only if the server could make them', makes('world', 'town', 'folk'))
test('camps and called creatures are saved only if the server could make them', makes('camps'))
test('the plans of buildings and what they are made of are saved only if the server could make them', makes('plans', 'town-tiles', 'wall-patterns'))
test('towns are saved only if the server could make them', makes('towns'))
test('the rules of towns are saved only if the server could make them', makes('town-rules'))

// A game with towns, each kind of thing that they go by, and two orders from before.
const withTowns = change => {
  const file = 'data/world.json', c = require('./cases/town-rules.json'), [{kind, good}] = c.kinds
  const world = placed(c.document, registry.types.find(t => t.id === kind), structuredClone(Object.values(good)[0]))
  change?.(world)
  return openProject(copy(d => {
    fs.writeFileSync(path.join(d, file), JSON.stringify(world, null, 1) + '\n')
    fs.writeFileSync(path.join(d, 'data/items.json'), JSON.stringify(c.beside.items))
    fs.appendFileSync(path.join(d, 'rules.ts'), "export const equipmentSlots: string[] = [], backpackSize = 4, items = {ram: {hand: 'two', worth: 1}};\n")
    edit(path.join(d, 'data/tiles.json'), t => { t.definitions.push(...c.beside.tiles.definitions.slice(5)) })
  }))
}
/** Saves a change to its world, as the editor's host does it. */
const changing = p => {
  const file = 'data/world.json', trust = rulesOf(p).hash, {all} = mine()
  all.open(p.root)
  return (change, agree) => { const was = readDocument(p, file), data = JSON.parse(was); change(data); const {goes, ...answer} = all.save(p.root, {trust, agree, changes: [{file, was, text: JSON.stringify(data, null, 1) + '\n'}]}); return answer }
}
/** The server's own code for a game, as a check has it. */
const served = p => {
  const out = path.join(scratch, 'served ' + ++made)
  fs.mkdirSync(out)
  prepare(out, p.paths)
  return name => require(path.join(out, 'check', name + '.js'))
}
const further = d => { d.towns.distance.min += 20; d.towns.distance.max += 20 }

test('a save says which items go in which places, and that is known again until something that decides it is another', () => {
  const items = `{helmet: {slots: ['head']}, ring: {slots: ['left', 'right']}, sword: {hand: 'one', dual: true}, axe: {hand: 'two'}, shield: {hand: 'off'}, gold: {resource: 'gold', stack: 9}}`
  const {home, all} = mine(), file = 'data/world.json', rules = "export const equipmentSlots: string[] = ['head', 'left', 'right', 'feet'], backpackSize = 4, items = " + items + ';\n'
  const p = openProject(copy(d => fs.appendFileSync(path.join(d, 'rules.ts'), rules)))
  const save = change => { const was = readDocument(p, file), data = JSON.parse(was); change?.(data); return all.save(p.root, {trust: rulesOf(p).hash, changes: [{file, was, text: JSON.stringify(data, null, 1) + '\n'}]}) }
  const right = [{places: ['head'], items: ['helmet']}, {places: ['left', 'right'], items: ['ring']}, {places: ['feet', 'quick:0', 'quick:1', 'quick:2', 'quick:3'], items: []},
    {places: ['kit0.mainHand', 'kit1.mainHand'], items: ['sword', 'axe']}, {places: ['kit0.offHand', 'kit1.offHand'], items: ['sword', 'shield']}]
  // Finding out runs the rules, so opening a game doesn't.
  assert.equal(all.open(p.root).goes, undefined)
  assert.deepEqual(save(), {ok: true, goes: right})
  assert.deepEqual(all.again(p.root).goes, right)
  // Kept with the user's own things, so it is there the next time, and for a copy.
  const next = () => games({home}).open(p.root)
  assert.deepEqual(next().goes, right)
  assert.deepEqual(games({home}).open(p.root, {copy: true}).goes, right)
  // Another tile changes nothing of it.
  save(d => { d.sight = {...d.sight} })
  assert.deepEqual(next().goes, right)
  // Other rules may say anything.
  const was = fs.readFileSync(p.paths.rules)
  fs.appendFileSync(p.paths.rules, '\n')
  assert.equal(next().goes, undefined)
  fs.writeFileSync(p.paths.rules, was)
  assert.deepEqual(next().goes, right)
  // So may items of the world's own.
  const world = fs.readFileSync(p.paths.world)
  edit(p.paths.world, d => { d.usables = [{id: 'potion'}] })
  assert.equal(next().goes, undefined)
  fs.writeFileSync(p.paths.world, world)
  // Losing the file, or half of one, loses only that.
  for (const text of ['{', '[]', '{"format":1,"known":[null]}']) { fs.writeFileSync(path.join(home, 'goes.json'), text); assert.equal(next().goes, undefined, text) }
  assert.deepEqual(save().goes, right)
  assert.deepEqual(next().goes, right)
  // Without items in its rules, a game has nothing to say of it.
  const q = openProject(copy()), text = readDocument(q, file)
  all.open(q.root)
  const plain = all.save(q.root, {trust: rulesOf(q).hash, changes: [{file, was: text, text: text + '\n'}]})
  assert.deepEqual([plain.ok, 'goes' in plain, all.again(q.root).goes], [true, false, undefined])
})

test('a save that would found the towns of saved rooms anew is made only by who says that they may go', () => {
  const p = withTowns(), now = changing(p), before = print(p.root), asked = now(further)
  assert.deepEqual([asked.ok, asked.code], [false, 'loses'])
  // That is all it had, so there is no more to say.
  assert.match(asked.problem, /^With this, ember doesn't lie as before\. In rooms that were saved it is founded anew, and loses its buildings, people, stock and training\. Trees that were cut there stand again\.$/)
  for (const agree of [null, '', true, asked.agree.slice(1), '0'.repeat(64)]) assert.equal(now(further, agree).code, 'loses', String(agree))
  assert.equal(print(p.root), before)
  assert.deepEqual(now(further, asked.agree), {ok: true})
  const {distance} = JSON.parse(readDocument(p, 'data/world.json')).towns
  assert.deepEqual(distance, {min: 165, max: 205})
  // What moves no town is nobody's loss, nor is what the server refuses anyway.
  assert.deepEqual(now(d => { d.towns.wood.each++ }), {ok: true})
  const refused = now(d => { further(d); d.towns.wood.stump = 1 })
  assert.deepEqual([refused.ok, refused.agree], [false, undefined])
})

test('a save asks as well where nobody can tell whether towns of saved rooms stay', () => {
  const p = withTowns(), now = changing(p), before = print(p.root)
  // Only a town that went over from one order to another as it was built goes by this, and none of those is looked at.
  const needs = d => { delete d.towns.buildings.camp.needs }, asked = now(needs)
  assert.deepEqual([asked.ok, asked.code], [false, 'loses'])
  assert.match(asked.problem, /^It can't be told for certain whether the towns of saved rooms stay: this changes what towns are laid out by, and a room may have one from an older version of the game\. A town that doesn't lie as before is founded anew, and loses /)
  assert.equal(print(p.root), before)
  // A yes is for that change alone.
  assert.equal(now(d => { needs(d); d.towns.buildings.camp.watch = true }, asked.agree).ok, false)
  assert.equal(print(p.root), before)
  assert.deepEqual(now(needs, asked.agree), {ok: true})
  // The order from before goes to the others, so whoever has it goes on by it.
  assert.deepEqual(now(d => { d.towns.former.push(d.towns.order); d.towns.order = [...d.towns.order, 'farm'] }), {ok: true})
})

test('a game that nobody can look through as it was may have rooms with towns', () => {
  const none = d => { delete d.towns; delete d.deposits }, has = /^It can't be told for certain whether the towns of saved rooms stay: the game as it was can't be looked through \((.+)\)\. A town that doesn't lie as before is founded anew/
  const file = d => path.join(d.root, 'data/world.json')
  // The server takes this one, and then can't lay out its wall: no piece fits beside the gate.
  const p = withTowns(d => { d.towns.structures.long = {...d.towns.structures.works, width: 4}; d.towns.ring.runs = ['long'] }), now = changing(p), before = print(p.root)
  const mend = d => { d.towns.ring.runs = ['hut'] }
  assert.equal(check(p, {trust: rulesOf(p).hash}).ok, true)
  const asked = now(mend)
  assert.equal(asked.code, 'loses', JSON.stringify(asked))
  assert.match(asked.problem.match(has)?.[1] ?? '', /^World pack towns: no room for every building/, asked.problem)
  assert.equal(print(p.root), before)
  // The same again, as nothing is taken for known by then.
  assert.deepEqual(now(mend), asked)
  // What leaves it as it is moves none of them.
  assert.deepEqual(now(d => { d.towns.wood.each++ }), {ok: true})
  assert.deepEqual(now(mend, asked.agree), {ok: true})
  // One that the server doesn't take may have been another before somebody spoiled it.
  const q = withTowns(d => { d.towns.wood.stump = 1; d.towns.distance.min++ }), then = changing(q), spoiled = print(q.root)
  const mended = then(d => { d.towns.wood.stump = 4; further(d) })
  assert.equal(mended.code, 'loses')
  assert.match(mended.problem, has)
  assert.equal(print(q.root), spoiled)
  // To mend it moves none of them, whatever they are.
  assert.deepEqual(then(d => { d.towns.wood.stump = 4 }), {ok: true})
  // One that isn't even JSON says nothing at all. It can't be saved from the editor, so this is what a check of another file says.
  const r = withTowns(), whole = path.join(scratch, `whole ${++made}.json`)
  fs.copyFileSync(file(r), whole)
  fs.writeFileSync(file(r), '{')
  assert.match(check(r, {trust: rulesOf(r).hash, instead: {world: whole}}).loses.text, has)
  // And one without towns has none to lose.
  const s = withTowns(none), text = fs.readFileSync(whole, 'utf8')
  assert.equal(check(s, {trust: rulesOf(s).hash, instead: {world: whole}}).loses, undefined)
  assert.equal(fs.readFileSync(whole, 'utf8'), text)
})

test('an order from before is looked at in every world that had it', () => {
  // Two worlds, and a server that lays out the second otherwise by the first order alone.
  const server = moved => {
    const seeds = [1, 2], plan = (seed, order) => `${seed}:${moved && seed === 2 && order === 'OLD' ? 'MOVED' : order}`
    const town = (seed, order) => ({index: 0, name: 'ember', order, plan: {works: [1, 2]}, seed})
    return name => ({
      survey: {towns: {towns: [{name: 'ember'}], former: [['hall']]}, seeds, seedFor: (_, i) => seeds[i % 2], formerSeedFor: (_, i) => seeds[i % 2], numberOf: s => s,
        townsOf: seed => [town(seed, 'NOW')], townSince: (seed, here, past) => town(seed, past.length ? 'OLD' : 'NOW')},
      townsfolk: {footing: (seed, here) => plan(seed, here.order), laidAs: (seed, today, row) => ['NOW', 'OLD'].map(o => town(seed, o)).find(t => plan(seed, t.order) === row.plan)}
    })[name]
  }
  const {rows} = standing.townsAs(server(false), [], true)
  assert.deepEqual(rows.map(r => r.plan), ['1:NOW', '1:OLD', '2:NOW', '2:OLD'])
  const {lost} = standing.townsAs(server(true), rows)
  assert.deepEqual(lost.map(r => r.plan), ['2:OLD'])
  assert.match(standing.lossOf({rows, lost, labels: {ember: 'Ember'}, sure: false}), /^With this, Ember doesn't lie as before in 1 of 2 worlds\. .* Whether the other towns stay can't be told for certain\.$/)
  // And by the server's own code: both of the worlds that rooms had, each with both orders from before.
  const own = standing.townsAs(served(withTowns(d => { d.seeds = [7, 11, 13]; d.formerSeeds = [7, 13] })), [], true)
  for (const seed of [7, 13]) assert.deepEqual(own.rows.filter(r => r.seed === seed).map(r => r.plan.split(':')[2]), [undefined, '0@Infinity', '1@Infinity'], String(seed))
})

test('what says that every town stays goes by all that the server lays them out by', () => {
  // Only what is held to be the same is there to read. Whoever reads another field finds out here.
  const strict = (o, whole, at = 'towns') => o === null || typeof o !== 'object' ? o : new Proxy(o, {get(t, k) {
    if (typeof k === 'string' && !Object.hasOwn(t, k) && whole && Object.hasOwn(whole, k)) assert.fail(`${at}.${k} is read, and standing.cjs doesn't go by it`)
    return typeof k === 'string' && Object.hasOwn(t, k) ? strict(t[k], whole?.[k], `${at}.${k}`) : t[k]
  }})
  const each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]))
  for (const p of [withTowns(), ...process.argv.slice(2).filter(a => !a.startsWith('--')).map(openProject)]) {
    const js = served(p), {towns: whole} = js('survey'), {townSites, planTown, legacyLayout} = js('towns'), pack = JSON.parse(fs.readFileSync(p.paths.world, 'utf8'))
    const b = standing.bearing(pack), {tile, radius, legacy, ...rest} = b.towns, [set] = Object.keys(whole.tilesets)
    const little = JSON.parse(JSON.stringify({...rest, legacyStructures: legacy, tilesets: {[set]: {tileSize: tile}}, wood: {radius}, towns: b.names.map(name => ({name})), order: b.order, former: b.former,
      structures: each(b.structures, s => ({width: s.width, depth: s.depth, openings: [{at: s.door}]})),
      buildings: each(b.buildings, ({takes, ...x}) => ({...x, ...takes && {takes: [takes]}, watch: x.watch || undefined}))}))
    const lands = [{height: (x, z) => Math.sin(x / 40) * 3 + Math.cos(z / 30) * 3, buildable: () => true}, {height: (x, z) => x / 20, buildable: x => x > -100, sea: -2}]
    for (let seed = 1; seed <= 6; seed++) {
      for (const land of lands) assert.deepEqual(townSites(strict(little, whole), seed, land), townSites(whole, seed, land))
      for (const [few, all] of [[little, whole], [legacyLayout(little), legacyLayout(whole)]])
        for (const past of [[], ...b.former.flatMap((_, order) => [3, 9].map(until => [{order, until}]))]) {
          const by = {wood: {x: -30, z: 5}, gold: {x: 5, z: 90}}
          const plan = def => { try { return planTown(def, seed, seed & 3, by, past) } catch (error) { if (error instanceof assert.AssertionError) throw error; return error.message } }
          assert.deepEqual(plan(strict(few, all)), plan(all))
        }
    }
  }
})

test('no town moves by a change that says so, whatever order it was begun by', () => {
  const p = withTowns(d => { d.seeds = [7]; d.formerSeeds = [7]; delete d.towns.natural; delete d.towns.ring.land }), pack = JSON.parse(fs.readFileSync(p.paths.world, 'utf8'))
  const was = served(p), {townsOf, townSince} = was('survey'), {footing} = was('townsfolk'), [here] = townsOf(7), rows = []
  // Begun by one order, gone on by the next and by a third, at every point that it can have come to.
  const add = past => { const t = townSince(7, here, past); for (let next = past.at(-1)?.until ?? 0; next <= t.plan.works.length; next++) rows.push({name: here.name, index: here.index, next, plan: footing(7, t, next)}) }
  add([])
  for (let until = 0; until <= 12; until++) { add([{order: 0, until}]); add([{order: 1, until}]); for (let then = until; then <= 12; then += 3) add([{order: 0, until}, {order: 1, until: then}]) }
  assert.ok(rows.length > 500)
  const kept = change => {
    const next = structuredClone(pack)
    change(next.towns, next)
    const dir = withTowns(() => {})
    fs.writeFileSync(dir.paths.world, JSON.stringify(next))
    const js = served(openProject(dir.root)), [today] = js('survey').townsOf(7)
    return [standing.stays(pack, next), rows.every(r => js('townsfolk').laidAs(7, today, r))]
  }
  const goes = (t, order) => { t.former.push(t.order); t.order = order }
  for (const change of [t => { t.wood.each++; t.gold.each++; t.load++; t.raid.size++ }, t => goes(t, ['hall', 'farm', 'camp', 'ring']), t => { goes(t, ['hall', 'ring', 'shed']); goes(t, ['hall', 'shed']) },
    t => { t.structures.long = {...t.structures.works, width: 3}; t.buildings.long = {structure: 'long'}; goes(t, [...t.order, 'long']) }, (t, w) => { w.seeds.push(5); w.terrain.steep = 2 }]) assert.deepEqual(kept(change), [true, true], String(change))
  for (const change of [t => { t.order = ['hall', 'farm', 'camp', 'ring'] }, t => { t.former.shift() }, t => { t.former.reverse() }, t => { t.size++ }, t => { t.structures.hut.width = 2 }, t => { t.wood.radius++ }]) assert.equal(standing.stays(pack, (n => { change(n.towns); return n })(structuredClone(pack))), false, String(change))
  assert.deepEqual(kept(t => { t.order = ['hall', 'farm', 'camp', 'ring'] }), [false, false])
})

test('the first of what a file had no place for is saved in one of its own, under a name that will do', () => {
  const file = 'data/world.json', p = openProject(copy()), trust = rulesOf(p).hash, was = readDocument(p, file)
  const mount = {pace: 1, seat: 1, tall: 2, health: 3, rider: 50}
  const now = change => { const text = readDocument(p, file), data = JSON.parse(text); change(data); return saveProject(p, [{file, was: text, text: JSON.stringify(data, null, 1) + '\n'}], {trust}) }
  for (const [id, put] of [['ridable', (d, name) => { d.ridables = {kinds: {[name]: mount}} }], ['spawn-list', (d, name) => { d.spawnLists = {[name]: {entries: [{creature: 'hare', weight: 1, stance: 'friendly'}]}} }]]) {
    const {name} = registry.types.find(t => t.id === id)
    const wrong = now(d => put(d, id === 'ridable' ? 'Pony' : ''))
    assert.equal(wrong.ok, false)
    assert.deepEqual(wrong.problems.map(x => x.text), [`Name: ${name.says ?? "This can't be empty."}`])
    assert.equal(readDocument(p, file), was)
    // What else is in that new place isn't let in with it.
    assert.throws(() => now(d => { put(d, 'pony'); (d.ridables ?? d).other = 1 }), e => e.code === 'no-validator' || e.code === 'unknown-field', id)
    assert.equal(readDocument(p, file), was)
  }
  assert.equal(now(d => { d.ridables = {kinds: {pony: mount}, placed: [{kind: 'pony', x: 2, z: 2}]} }).problem, undefined)
  // One that stands somewhere can go. A kind can't, as nothing here can tell what goes by it.
  assert.equal(now(d => { delete d.ridables.placed }).problem, undefined)
  const kept = readDocument(p, file)
  for (const change of [d => { delete d.ridables }, d => { d.ridables.kinds = {horse: mount} }])
    assert.equal(now(change).problem, "Mount pony: It can't be taken out or get another name: nothing here can tell what still needs it.")
  assert.equal(readDocument(p, file), kept)
})

test('one that was wrong before is only wrong for itself, and two in one place are told', () => {
  const slot = (slot, column, row) => ({slot, column, row}), type = registry.types.find(t => t.id === 'equipment-slot')
  const old = [slot('head', 0, 0), slot('neck', 0, 0), slot('ring', 1, 0)], game = () => shown(type, {items: []}, old)
  const right = [old[0], old[1], slot('ring', 2, 0)]
  let g = game()
  assert.equal(g.now(right).problem, undefined)
  assert.deepEqual(JSON.parse(readDocument(g.p, g.file)).equipmentSlots, right)
  // Which is what Load's player installs.
  const folder = fs.mkdtempSync(path.join(scratch, 'taken '))
  assert.deepEqual(snapshot(openProject(g.p.root), folder).left, [])
  assert.equal(fs.readFileSync(path.join(folder, 'project', JSON.parse(fs.readFileSync(path.join(folder, 'project/game.json'))).items), 'utf8'), readDocument(g.p, g.file))
  g = game()
  assert.deepEqual(g.now([old[0], old[1], slot('ring', 0, 0)]).problems.map(x => [x.key, x.path, x.text]), [['ring', ['column'], type.once.says]])
  assert.deepEqual(g.now([...old, {slot: 'cape'}]).problems.map(x => x.key), ['cape'])
  // Spots and traders have no names of their own, and can go.
  const spots = registry.types.find(t => t.id === 'gathering-spot'), a = {item: 'wood', objects: [1]}, b = {item: 'wood', objects: [2]}
  g = shown(spots, {items: [{id: 'wood'}]}, [a, b])
  assert.equal(g.now([b]).problem, undefined)
  assert.deepEqual(JSON.parse(readDocument(g.p, g.file)).nodes, [b])
})

test('no two actions of an inventory get one key, whoever gave it to them', () => {
  const type = registry.types.find(t => t.id === 'key-binding'), row = (action, key, more) => ({action, key, ...more})
  const own = name => `"${name}" has this key already. It is the engine's own for it, as long as it has none here.`, two = type.once.says
  const four = ['quick:0', 'quick:1', 'quick:2', 'quick:3']
  // From one list of keys to another, each with as many quick slots as it says.
  const go = (old, next, slots = four, then = slots) => {
    const {p, file} = shown(type, {items: [], quickSlots: slots}, old), was = readDocument(p, file), d = JSON.parse(was), before = print(p.root)
    Object.assign(d, {keys: next, quickSlots: then})
    const r = saveProject(p, [{file, was, text: JSON.stringify(d, null, 1) + '\n'}], {trust: rulesOf(p).hash})
    assert.equal(r.ok, print(p.root) !== before)
    return r.ok ? [] : r.problems.map(x => [x.key, x.path.join('/'), x.text])
  }
  // The first one, in a list that was empty.
  assert.deepEqual(go([], [row('pickUp', 'X')]), [['pickUp', 'key', own('Drop')]])
  assert.deepEqual(go([], [row('pickUp', 'X'), row('drop', 'G')]), [])
  assert.deepEqual(go([], [row('pickUp', 'X'), row('drop', 'X')]), [['pickUp', 'key', two], ['drop', 'key', two]])
  assert.deepEqual(go([], [row('pickUp', 'F')]), [])
  // Two that trade theirs.
  assert.deepEqual(go([], [row('pickUp', 'X'), row('drop', 'E')]), [])
  // One that goes leaves the engine's own, which nobody else may have by then.
  assert.deepEqual(go([row('pickUp', 'X'), row('drop', 'G')], [row('pickUp', 'X')]), [['pickUp', 'key', own('Drop')]])
  assert.deepEqual(go([row('pickUp', 'X'), row('drop', 'G')], [row('drop', 'G')]), [])
  // A quick slot counts once the game has it.
  assert.deepEqual(go([], [row('grip', 'Alpha3')], four.slice(0, 2)), [])
  assert.deepEqual(go([], [row('grip', 'Alpha3')]), [['grip', 'key', own('Quick slot 3')]])
  assert.deepEqual(go([row('grip', 'Alpha3')], [row('grip', 'Alpha3')], four.slice(0, 2), four), [['grip', 'key', own('Quick slot 3')]])
  assert.deepEqual(go([row('grip', 'F'), row('quick3', 'F')], [row('grip', 'F'), row('quick3', 'F')], four.slice(0, 2), four), [['grip', 'key', two], ['quick3', 'key', two]])
  // What was wrong before is only wrong for itself.
  const wrong = [row('pickUp', 'X'), row('grip', 'V')]
  assert.deepEqual(go(wrong, [wrong[0], row('grip', 'B')]), [])
  assert.deepEqual(go(wrong, [wrong[0], row('grip', 'X')]), [['pickUp', 'key', two], ['grip', 'key', two], ['grip', 'key', own('Drop')]])
  assert.deepEqual(go(wrong, [row('pickUp', 'Q'), wrong[1]]), [['pickUp', 'key', own('Swap kit')]])
  assert.deepEqual(go(wrong, [row('pickUp', 'E'), wrong[1]]), [])
})

test('no default key is one that the engine itself has a use for in that game', () => {
  const type = registry.types.find(t => t.id === 'key-binding'), row = (action, key) => ({action, key})
  const has = (by, ...free) => `"${by}" has this key already, and can't get another. Free are ${free.join(', ')} and more.`
  const goals = d => fs.writeFileSync(path.join(d, 'data/goals.json'), '{"format": 1, "milestone": "One", "version": 1, "goals": []}\n')
  const far = max => d => edit(path.join(d, 'data/world.json'), w => { w.terrain.profile = {name: 'coast-to-summit', version: 1, view: {default: 0, max}} })
  const go = (old, next, more) => {
    const {p, file} = shown(type, {items: [], quickSlots: []}, old, more), was = readDocument(p, file), before = print(p.root), d = JSON.parse(was)
    d.keys = next
    const r = saveProject(p, [{file, was, text: JSON.stringify(d, null, 1) + '\n'}], {trust: rulesOf(p).hash})
    assert.equal(r.ok, print(p.root) !== before)
    return r.ok ? [] : r.problems.map(x => [x.key, x.path.join('/'), x.text])
  }
  // Walking, jumping, crouching and sprinting are in every game.
  for (const [by, ...keys] of [['Walking forward', 'W', 'UpArrow'], ['Walking back', 'S', 'DownArrow'], ['Walking left', 'A', 'LeftArrow'], ['Walking right', 'D', 'RightArrow'],
    ['Jumping', 'Space'], ['Crouching', 'LeftControl', 'C'], ['Sprinting', 'LeftShift', 'RightShift']])
    for (const key of keys) assert.deepEqual(go([], [row('inventory', key)]), [['inventory', 'key', has(by, 'B', 'F', 'G', 'H', 'I')]])
  // The engine reads its names in any letters, and so does this. One that is written so is wrong besides.
  assert(go([], [row('inventory', 'w')]).some(p => p[2] === has('Walking forward', 'B', 'F', 'G', 'H', 'I')))
  // Those of the goals and of the view only where the game has some.
  assert.deepEqual(go([], [row('drop', 'G')]), [])
  assert.deepEqual(go([], [row('drop', 'G')], goals), [['drop', 'key', has('Opening the playtest goals', 'B', 'F', 'H', 'J', 'K')]])
  for (const more of [undefined, far(0)]) assert.deepEqual(go([], [row('drop', 'O'), row('grip', 'P')], more), [])
  assert.deepEqual(go([], [row('drop', 'O')], far(256)), [['drop', 'key', has('Showing the view distance', 'B', 'F', 'G', 'H', 'J')]])
  // What was there before stops nobody else, and can only change to a free one.
  const old = [row('inventory', 'W'), row('drop', 'G')]
  assert.deepEqual(go(old, [...old, row('grip', 'B')], goals), [])
  assert.deepEqual(go(old, [old[0], row('drop', 'S')], goals), [['drop', 'key', has('Walking back', 'B', 'F', 'H', 'I', 'J')]])
  assert.deepEqual(go(old, [row('inventory', 'I'), old[1]], goals), [])
})

test('a change to one file is held against the others as the same save leaves them', () => {
  const type = registry.types.find(t => t.id === 'key-binding'), world = 'data/world.json', sounds = 'data/combat-sounds.json'
  const profile = max => ({name: 'coast-to-summit', version: 1, view: {default: 0, max}})
  // A game with these keys, and saves to several of its files at once.
  const start = (keys, max) => {
    const {p, file} = shown(type, {items: [], quickSlots: []}, keys, d => {
      edit(path.join(d, world), w => { if (max !== undefined) w.terrain.profile = profile(max) })
      fs.writeFileSync(path.join(d, sounds), JSON.stringify({format: 1, sounds: [{event: 'swing', weapon: '', clips: [], volume: 1, near: 1, far: 2}]}))
      edit(path.join(d, 'static-void.json'), m => { m.authored = [...m.authored ?? [], sounds] })
    })
    const trust = rulesOf(p).hash
    return {p, file, save: changes => {
      const before = print(p.root), files = Object.entries(changes).map(([name, change]) => {
        const at = name === 'items' ? file : name, was = readDocument(p, at), d = JSON.parse(was)
        change(d)
        return {file: at, was, text: JSON.stringify(d, null, 1) + '\n'}
      }), r = saveProject(p, files, {trust})
      assert.equal(r.ok, print(p.root) !== before)
      return r.ok ? [] : r.problems ? r.problems.map(x => [x.file, x.key, x.path.join('/'), x.text.split(' Free ')[0]]) : r.problem
    }}
  }
  const see = max => w => { w.terrain.profile = profile(max) }, key = (...all) => d => { d.keys = all.map(([action, key]) => ({action, key})) }
  const clash = (file, action, by) => [file, action, 'key', `"${by}" has this key already, and can't get another.`]

  // Tayne's: O is free as long as the game has no view distance, and then it hasn't.
  const g = start([])
  assert.deepEqual(g.save({items: key(['inventory', 'O'])}), [])
  assert.deepEqual(g.save({[world]: see(256)}), [clash(g.file, 'inventory', 'Showing the view distance')])
  // Without one that can be turned on, it stays free.
  assert.deepEqual(g.save({[world]: see(0)}), [])
  // Together with another key for it that is free then, but not with one that isn't.
  assert.deepEqual(g.save({[world]: see(256), items: key(['inventory', 'P'])}), [clash(g.file, 'inventory', 'Measuring the view distance')])
  assert.deepEqual(g.save({items: key(['inventory', 'I']), [world]: see(256)}), [])
  // And back, in whichever order the files are.
  assert.deepEqual(g.save({items: key(['inventory', 'O'])}), [clash(g.file, 'inventory', 'Showing the view distance')])
  assert.deepEqual(g.save({items: key(['inventory', 'O']), [world]: see(0)}), [])

  // One that was so before stops nobody who doesn't touch it.
  const old = start([['inventory', 'O'], ['drop', 'G']].map(([action, key]) => ({action, key})), 256)
  assert.deepEqual(old.save({[world]: see(128)}), [])
  assert.deepEqual(old.save({[world]: see(384), items: key(['inventory', 'O'], ['drop', 'H'])}), [])
  assert.deepEqual(old.save({items: key(['inventory', 'O'], ['drop', 'P'])}), [clash(old.file, 'drop', 'Measuring the view distance')])

  // What another file only has from the same save on is there.
  const sound = d => { d.sounds.push({...d.sounds[0], weapon: 'club'}) }, item = d => { d.items.push({id: 'club', name: 'Club', color: '#a0c040', length: 1, width: 0.1}) }
  assert.deepEqual(old.save({[sounds]: sound}), [[sounds, 'swing', 'weapon', 'There is no item club.']])
  assert.deepEqual(old.save({[sounds]: sound, items: item}), [])
})

test('a tile and the structure that shows it are saved together, and not without the tile', () => {
  const p = openProject(copy()), trust = rulesOf(p).hash, tiles = 'data/tiles.json', world = 'data/world.json', untouched = print(p.root)
  const save = changes => saveProject(p, Object.entries(changes).map(([file, change]) => {
    const was = readDocument(p, file), d = JSON.parse(was)
    change(d)
    return {file, was, text: JSON.stringify(d, null, 1) + '\n'}
  }), {trust})
  const tile = id => t => { t.definitions.push({...t.definitions.find(d => d.id === 1), id}) }, shows = id => w => { w.structures.find(s => s.id === 2).object = id }
  const missing = [[world, 'structure', '2', 'object', 'There is no tile 99.']], said = r => r.problems?.map(x => [x.file, x.type, x.key, x.path.join('/'), x.text])
  // By itself, or beside another tile than the one it needs: neither file changes.
  for (const changes of [{[world]: shows(99)}, {[tiles]: tile(98), [world]: shows(99)}, {[world]: shows(99), [tiles]: tile(98)}]) {
    assert.deepEqual(said(save(changes)), missing)
    assert.equal(print(p.root), untouched)
  }
  // With it, in whichever order the files are.
  assert.equal(save({[world]: shows(99), [tiles]: tile(99)}).ok, true)
  assert.equal(save({[tiles]: tile(100), [world]: shows(100)}).ok, true)
  assert.equal(JSON.parse(readDocument(p, world)).structures.find(s => s.id === 2).object, 100)
  // One that was there for the last save is held against what this one leaves.
  const now = print(p.root), gone = save({[tiles]: t => { t.definitions = t.definitions.filter(d => d.id !== 100) }})
  assert.equal(gone.ok, false)
  assert.equal(print(p.root), now)
})

test('there are as many places for equipment as its screen has room for', () => {
  const source = fs.readFileSync(path.join(__dirname, '../Packages/com.brooswit.staticvoid/Runtime/StaticVoidInventory.cs'), 'utf8')
  const all = what => { const m = what.exec(source); assert(m, what); return m.slice(1).map(Number) }
  const [cell, gap] = all(/const float Cell = (\d+), Gap = (\d+);/), [wide] = all(/BeginVertical\(GUILayout\.Width\((\d+)\)\);\s*Armour\(\);/)
  const [high] = all(/var height = Mathf\.Min\((\d+), Screen\.height/), [less] = all(/area\.width - 24, area\.height - (\d+)\)\);/), [name] = all(/s\.row \* \(Cell \+ Gap \+ (\d+)\)/)
  const {fields} = registry.types.find(t => t.id === 'equipment-slot'), most = key => fields.find(f => f.key === key).max + 1
  // The backpack is right of it, and a line of text above.
  assert.equal(most('column'), Math.floor(wide / (cell + gap)))
  assert.equal(most('row'), Math.floor((high - less - 20) / (cell + gap + name)))
  // One that is out there already is only wrong for itself.
  const type = registry.types.find(t => t.id === 'equipment-slot'), far = {slot: 'cape', column: 100000, row: 100000}, head = {slot: 'head', column: 1, row: 0}
  const {now} = shown(type, {items: []}, [far, head])
  assert.equal(now([far, {...head, row: 4}]).problem, undefined)
  const {now: next} = shown(type, {items: []}, [far, head])
  assert.deepEqual(next([{...far, row: 0}, {...head, row: 100000, column: 100000}]).problems.map(p => [p.key, p.path[0], p.text]), [['cape', 'column'], ['head', 'column'], ['head', 'row']].map(x => [...x, 'This must be 4 or less.']))
})

test('a list of items can start empty or not at all, and gets there again', () => {
  const file = 'data/items.json', gold = {id: 'gold', name: 'Gold', color: '#e0b23c', length: 0.3, width: 0.2}, by = {file, by: 'tools/items.mjs'}
  // As Prototype Night has it: some of the items by hand and some by a script, all conditions by a script, no keys and nothing about areas.
  const data = {items: [gold, {id: 'potion', name: 'Potion'}], nodes: [{objects: [1], item: 'gold'}], equipmentSlots: [{slot: 'head', column: 0, row: 0}], conditions: [{id: 'burning'}], backpackSize: 24, quickSlots: [], keys: []}
  const text = d => JSON.stringify(d, null, 2) + '\n'
  const p = openProject(copy(d => {
    fs.writeFileSync(path.join(d, file), text(data))
    edit(path.join(d, 'static-void.json'), m => { m.authored.push(file); m.generated = [{...by, type: 'item', keys: ['potion', 'scroll']}, {...by, type: 'condition'}, {...by, type: 'inventory-settings', fields: ['quickSlots']}] })
  })), was = text(data), trust = rulesOf(p).hash
  const now = (change, from = readDocument(p, file)) => { const d = JSON.parse(from); change(d); return saveProject(p, [{file, was: from, text: text(d)}], {trust}) }
  const good = change => { const r = now(change); assert.equal(r.problem, undefined); return readDocument(p, file) }
  const stuck = (change, says) => { const before = print(p.root); let r; try { r = now(change) } catch (e) { assert.equal(e.name, 'ProjectError'); r = {ok: false, problem: e.message} } assert.equal(r.ok, false); assert.match(r.problem, says); assert.equal(print(p.root), before) }
  // The first and the last, and a list that wasn't there.
  good(d => { d.keys.push({action: 'inventory', key: 'I'}) })
  assert.equal(good(d => { d.keys.pop() }), was)
  good(d => { d.fields = [{kind: 'spot', color: ''}] })
  good(d => { d.fields = []; d.traders = [] })
  assert.equal(good(d => { delete d.fields; delete d.traders }), was)
  // Which is all that may be new in it.
  stuck(d => { d.fields = {} }, /something besides its records/)
  stuck(d => { delete d.keys; d.mine = [] }, /something besides its records/)
  // What nobody described still stays, also in one that can go.
  good(d => { d.keys.push({action: 'inventory', key: 'I'}) })
  const mine = text({...data, keys: [{action: 'inventory', key: 'I', mine: 1}]})
  fs.writeFileSync(path.join(p.root, file), mine)
  stuck(d => { d.keys = [] }, /mine: .*nothing can check|Nothing can check/i)
  fs.writeFileSync(path.join(p.root, file), was)
  // References: to items by hand and by a script alike, and to no others.
  good(d => { d.nodes.push({objects: [2], item: 'potion'}); d.money = 'potion' })
  good(d => { d.nodes[1].item = 'gold'; d.money = 'gold' })
  stuck(d => { d.nodes[1].item = 'scroll' }, /item: There is no item scroll/)
  stuck(d => { d.money = 'head' }, /money: There is no item head/)
  // What scripts write is only looked at: those that are there, and those that would be.
  stuck(d => { d.items[1].name = 'Mine' }, /tools\/items\.mjs/)
  stuck(d => { d.items.push({id: 'scroll', name: 'Mine'}) }, /tools\/items\.mjs/)
  stuck(d => { d.conditions.push({id: 'wet'}) }, /tools\/items\.mjs/)
  stuck(d => { d.conditions = [] }, /tools\/items\.mjs/)
  stuck(d => { d.quickSlots = ['quick:0'] }, /tools\/items\.mjs/)
  // And by hand one name and one colour are two lines.
  const before = readDocument(p, file).split('\n'), after = good(d => { Object.assign(d.items[0], {name: 'Coins', color: '#ffcc33'}) }).split('\n')
  assert.deepEqual(after.filter((l, i) => l !== before[i]).map(l => l.trim()), ['"name": "Coins",', '"color": "#ffcc33",'])
  assert.equal(after.length, before.length)
})

test('sounds have no names: they are added, moved and taken out, and lose nothing that nobody described', () => {
  const sound = (event, item, more) => ({event, item, clips: ['sounds/hit'], volume: 1, near: 1, far: 9, ...more})
  const any = sound('draw', ''), sword = sound('draw', 'sword'), mine = sound('stow', '', {mine: 1.5}), wrong = sound('stow', 'spoon'), file = 'data/sounds.json'
  const p = () => heard(file, {format: 1, sounds: [any, sword, mine, wrong]})
  const put = change => { const g = p(), r = save(g, file, d => { d.sounds = change(d.sounds) }); assert.equal(r.problem, undefined); return JSON.parse(readDocument(g, file)).sounds }
  const stuck = (change, says, at) => { const g = p(), before = print(g.root), r = save(g, file, d => { d.sounds = change(d.sounds) }); assert.equal(r.ok, false); assert.deepEqual([r.problem, r.problems[0].at], [says, at]); assert.equal(print(g.root), before) }
  // One that was wrong before is only wrong for itself: the game takes the others.
  const loud = {...any, volume: .5}
  assert.deepEqual(put(([, ...rest]) => [loud, ...rest]), [loud, sword, mine, wrong])
  assert.deepEqual(put(([a, , m, w]) => [m, w, a]), [mine, wrong, any])
  assert.deepEqual(put(l => [sound('move', 'sword'), ...l]), [sound('move', 'sword'), any, sword, mine, wrong])
  assert.deepEqual(put(([a, s, m]) => [a, s, {...m, volume: .5}]), [any, sword, {...mine, volume: .5}])
  stuck(l => l.with(3, {...wrong, volume: .5}), 'Gear sound stow, item: There is no item spoon.', 3)
  stuck(l => [...l, any], 'Gear sound draw, event: Another gear sound is for the same event and item. Only one of them is heard.', 4)
  stuck(l => l.with(2, sound('stow', '')), 'Gear sound stow, mine: Nothing can check this field, so it has to stay as it was.', 2)
  stuck(([a, s, , w]) => [a, s, w], 'Gear sound: #3 has to stay, as nothing can check "mine" in it.', undefined)
  stuck(l => [...l, sound('move', '', {mine: 2})], 'Gear sound move, mine: Nothing can check this field, so it has to stay as it was.', 4)
  stuck(([a]) => [], 'Gear sound: There must be at least 1 of these.', undefined)
  // So is one that names a clip which can't be played, or a name that two files have, and nothing of it is lost.
  const old = {...any, clips: ['sounds/old']}, two = {...sword, clips: ['sounds/two', 'sounds/hit']}
  const dumb = () => heard(file, {format: 1, sounds: [old, two, mine]}), put2 = change => { const g = dumb(), r = save(g, file, d => { d.sounds = change(d.sounds) }); return r.problem ?? JSON.parse(readDocument(g, file)).sounds }
  assert.deepEqual(put2(([o, t, m]) => [o, t, {...m, volume: .5}]), [old, two, {...mine, volume: .5}])
  assert.deepEqual(put2(([, ...rest]) => [any, ...rest]), [any, two, mine])
  assert.match(put2(([o, ...rest]) => [{...o, volume: .5}, ...rest]), /^Gear sound draw, clips 0: Static Void can't play Assets\/Resources\/sounds\/old\.aiff\. Make it a \.wav, \.ogg or \.mp3 file\.$/)
  assert.match(put2(([o, t, m]) => [o, {...t, volume: .5}, m]), /, clips 0: The game has 2 sounds called sounds\/two, .*two\.ogg, .*two\.wav\. Give all but one/)
  // Two that are the same in all: one of them goes.
  const twice = heard(file, {format: 1, sounds: [any, any]})
  assert.equal(save(twice, file, d => { d.sounds.pop() }).problem, undefined)
  assert.deepEqual(JSON.parse(readDocument(twice, file)).sounds, [any])
})

test("a town's own look has only tiles that the engine takes for the ones they are in place of", () => {
  // The engine's own answer, from its own files.
  const ts = require('typescript'), loaded = new Map(), engine = name => {
    if (!loaded.has(name)) {
      const module = {exports: {}}
      loaded.set(name, module.exports)
      const {outputText} = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../network/world', name + '.ts'), 'utf8'), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}})
      new Function('exports', 'require', 'module', outputText)(module.exports, from => engine(path.basename(from)), module)
    }
    return loaded.get(name)
  }
  const {tiles, alike} = require('./cases/like.json'), {alike: same, badShape} = engine('tower'), type = registry.types.find(t => t.id === 'town')
  const {fields} = registry.types.find(t => t.id === 'tile'), {like, fits} = type.fields.find(f => f.key === 'paint').of
  // As survey.ts has them from the file.
  const info = ({shape, height, climb, ledge, beam, capRgb}) => ({shape, height: shape === 'block' ? height : 1, climb, ...ledge && {ledge}, ...beam && {beam}, ...capRgb && {capRgb}})
  assert.deepEqual(alike.flat().sort((a, b) => a - b), tiles.map(t => t.id))
  for (const a of tiles) {
    assert.equal(badShape(a, id => tiles.find(t => t.id === id)), undefined, `tile ${a.id}`)
    for (const b of tiles) {
      const together = alike.some(g => g.includes(a.id) && g.includes(b.id))
      assert.deepEqual([same(info(a), info(b)), areLike(fields, a, b, like)], [together, together], `${a.id} as ${b.id}`)
    }
  }

  // In a game: what it refuses leaves every file, and what it takes is there when the game is opened again.
  const {document, beside} = require('./cases/towns.json'), file = 'data/world.json', at = id => id + 100
  const dir = copy(d => {
    fs.writeFileSync(path.join(d, file), JSON.stringify(document, null, 1) + '\n')
    fs.writeFileSync(path.join(d, 'data/items.json'), JSON.stringify(beside.items))
    fs.appendFileSync(path.join(d, 'rules.ts'), "export const equipmentSlots: string[] = [], backpackSize = 4, items = {ram: {hand: 'two', worth: 1}};\n")
    edit(path.join(d, 'data/tiles.json'), t => { t.definitions.push(beside.tiles.definitions.at(-1), ...tiles.map(o => ({...o, id: at(o.id), ...o.ledge?.corner && {ledge: {...o.ledge, corner: at(o.ledge.corner)}}}))) })
  }), before = print(dir), paint = (from, to) => save(openProject(dir), file, d => { d.towns.towns[0].paint[at(from)] = at(to) }, d => JSON.stringify(d, null, 1) + '\n')
  for (const [from, to] of [[6, 8], [8, 6], [6, 10], [6, 11], [11, 12], [21, 23], [21, 24], [21, 25], [4, 1], [1, 3]]) {
    const {ok, problem} = paint(from, to)
    assert.deepEqual([ok, problem.includes(`${at(from)}: ${fits}`), print(dir) === before], [false, true, true], `${from} as ${to}: ${problem}`)
  }
  for (const [from, to] of [[6, 7], [8, 9], [4, 5], [17, 18], [22, 21], [27, 26]]) assert.equal(paint(from, to).problem, undefined, `${from} as ${to}`)
  assert.deepEqual(JSON.parse(readDocument(openProject(dir), file)).towns.towns[0].paint, {4: 4, 6: 6, 104: 105, 106: 107, 108: 109, 117: 118, 122: 121, 127: 126})
})

test('no save loses, changes or adds what nobody described', () => {
  // Numbers stay as they are written in the cases.
  const {tile, cases} = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases/untouched.json'), 'utf8'), (k, v, {source}) => typeof v === 'number' ? JSON.rawJSON(source) : v)
  const own = path.join(copy(), 'data/tiles.json'), text = fs.readFileSync(own, 'utf8'), end = text.lastIndexOf(']'), dir = path.dirname(path.dirname(own)), p = openProject(dir), trust = rulesOf(p).hash
  const holding = fields => text.slice(0, end).trimEnd() + ',\n' + JSON.stringify({...tile, ...fields}) + '\n' + text.slice(end)
  for (const c of cases) {
    const was = holding(c.before)
    fs.writeFileSync(own, was)
    const before = print(dir), r = saveProject(p, [{file: 'data/tiles.json', was, text: holding(c.after)}], {trust})
    assert.deepEqual((r.problems ?? []).map(x => `${x.path.join('/')}: ${x.text}`), c.says ?? [], c.it)
    assert.equal(r.ok, !c.says, `${c.it}: ${r.problem}`)
    if (c.says) assert.equal(print(dir), before, c.it)
    else assert.equal(fs.readFileSync(own, 'utf8'), holding(c.after), c.it)
  }
})
test('a save of one number leaves every other byte, also of what nobody described', () => {
  const dir = copy(), own = path.join(dir, 'data/tiles.json'), p = openProject(dir), trust = rulesOf(p).hash
  const was = fs.readFileSync(own, 'utf8').replace(/("boxes":\s*\[\s*\{)/, '$1"futureMaterial": "keep this too",  "odd" : [1.50,1e2, 12345678901234567890, "\\u00e9"], ').replace(/("id": 1,)/, '$1 "futureMetadata": {"note": "keep this field"},')
  assert(was.includes('futureMaterial') && was.includes('futureMetadata'))
  fs.writeFileSync(own, was)
  const before = print(dir), save = text => { assert.notEqual(text, was); return saveProject(p, [{file: 'data/tiles.json', was, text}], {trust}) }
  const no = (text, ...says) => { assert.deepEqual(save(text).problems.map(x => x.path.join('/')), says); assert.equal(print(dir), before) }
  // Read, taken out and written again, as a program would.
  const less = JSON.parse(was), first = less.definitions.find(t => t.boxes?.[0].futureMaterial)
  for (const t of less.definitions) delete t.futureMetadata
  delete first.boxes[0].futureMaterial
  const plain = JSON.stringify(less, null, 2)
  assert.equal(save(plain).ok, false)
  assert.equal(print(dir), before)
  no(was.replace(' "futureMetadata": {"note": "keep this field"},', ''), 'futureMetadata')
  no(was.replace('"futureMaterial": "keep this too", ', ''), 'boxes/0/futureMaterial')
  no(was.replace('1.50', '1.5'), 'boxes/0/odd')
  no(was.replace('12345678901234567890', '12345678901234567891'), 'boxes/0/odd')
  const rgb = /"rgb": \d+/.exec(was)[0], text = was.replace(rgb, '"rgb": 16711935')
  assert.equal(save(text).problem, undefined)
  assert.equal(fs.readFileSync(own, 'utf8'), text)
  // A name that is twice in a file says one thing here and is lost there.
  const twice = text.replace('"note": "keep', '"note": "one", "note": "keep')
  fs.writeFileSync(own, twice)
  assert.throws(() => saveProject(p, [{file: 'data/tiles.json', was: twice, text}], {trust}), {code: 'bad-json'})
  assert.equal(fs.readFileSync(own, 'utf8'), twice)
})

/** As a program that has the key asks, or one that hasn't. */
const ask = (to, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const request = http.request(to.address + url, {method, headers: {[KEY]: to.key, ...headers}}, response => {
    const parts = []
    response.on('data', d => parts.push(d)).on('end', () => resolve({status: response.statusCode, headers: response.headers, body: JSON.parse(Buffer.concat(parts))}))
  }).on('error', reject)
  request.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
})

/** games.cjs with a folder of its own, at a time that can be changed. */
const mine = () => {
  const home = path.join(scratch, 'home ' + ++made), clock = {now: new Date(2026, 4, 10, 9)}
  return {home, clock, all: games({home, now: () => clock.now})}
}
const no = (run, code, words) => assert.throws(run, e => { assert.equal(e.name, 'ProjectError', e.stack); assert.equal(e.code, code); assert.match(e.message, words); return true })

test('games: a copy to work on is listed as one, and the game that it is of stays as it is', () => {
  const dir = copy(), before = print(dir), {home, clock, all} = mine()
  assert.deepEqual([all.again(), all.recents()], [null, []])
  assert(!fs.existsSync(home), 'nothing is kept before anything is opened')
  const made = all.open(dir, {copy: true})
  assert.equal(made.copy, true)
  assert.equal(path.dirname(made.project.root), path.join(home, 'copies'))
  assert.match(path.basename(made.project.root), /^Pocket Yard 2026-05-/)
  assert.deepEqual(all.recents(), [{path: made.project.root, name: 'Pocket Yard', copy: true, days: 0}, {path: dir, name: 'Pocket Yard', copy: false, days: 0}])
  assert.deepEqual(all.again(), all.again(made.project.root))
  clock.now = new Date(2026, 4, 11, 0, 5)
  assert.deepEqual(all.recents().map(g => g.days), [1, 1])
  // Opened again it is still a copy, also when it isn't listed any more.
  assert.equal(all.open(made.project.root).copy, true)
  assert.deepEqual(all.recents().map(g => [g.path, g.days]), [[made.project.root, 0], [dir, 1]])
  all.forget(made.project.root)
  assert.deepEqual(all.recents().map(g => g.path), [dir])
  assert.equal(all.open(made.project.root).copy, true)
  // One in another folder is known by the list, by a later start as well.
  const to = path.join(scratch, 'copy elsewhere ' + home.slice(-2))
  all.open(dir, {copy: true, to})
  assert.equal(games({home}).open(to).copy, true)
  no(() => all.open(dir, {copy: true, to}), 'not-empty', /./)
  assert(fs.existsSync(path.join(to, 'static-void.json')), 'what was there stays')
  assert.equal(print(dir), before)
})

test('games: each save goes to the game that it is for, and one to a game itself keeps what it was', () => {
  const a = copy(), b = copy(), {home, all} = mine(), file = 'data/tiles.json'
  const trust = rulesOf(openProject(a)).hash, was = fs.readFileSync(path.join(a, file), 'utf8'), text = was.replace(/"rgb": \d+/, '"rgb": 16711935')
  no(() => all.save(a, {trust, changes: [{file, was, text}]}), 'not-open', /Open it again/)
  no(() => all.again(a), 'not-open', /Open it again/)
  assert.equal(all.open(a).copy, false)
  all.open(b)
  assert.equal(all.again().project.root, b)
  assert.equal(all.save(a, {trust, changes: [{file, was, text}]}).ok, true)
  assert.deepEqual([a, b].map(dir => fs.readFileSync(path.join(dir, file), 'utf8')), [text, was])
  const [kept] = fs.readdirSync(path.join(home, 'backups'))
  assert.match(kept, /^Pocket Yard 2026-/)
  assert.equal(fs.readFileSync(path.join(home, 'backups', kept, file), 'utf8'), was)
  const {project} = all.open(b, {copy: true})
  assert.equal(all.save(project.root, {trust, changes: [{file, was, text}]}).ok, true)
  assert.equal(fs.readdirSync(path.join(home, 'backups')).length, 1, 'a copy needs none')
  // A game's name is only a name.
  edit(path.join(b, 'static-void.json'), m => { m.name = '../../A/b: c' })
  assert.equal(path.dirname(all.open(b, {copy: true}).project.root), path.join(home, 'copies'))
})

test('games: a path that leads nowhere says why, and going through folders finds the ones that are games', () => {
  const {home, all} = mine(), top = path.join(scratch, 'shelf ' + made)
  for (const name of ['part 10', 'part 9', '.hidden']) fs.mkdirSync(path.join(top, name), {recursive: true})
  fs.cpSync(yard, path.join(top, 'a game'), {recursive: true})
  fs.cpSync(yard, path.join(top, 'spoiled'), {recursive: true})
  fs.rmSync(path.join(top, 'spoiled/data/tiles.json'))
  fs.writeFileSync(path.join(top, 'a file'), 'x')
  fs.symlinkSync(path.join(top, 'gone'), path.join(top, 'to nothing'))
  for (const ask of [all.open, all.folder]) {
    no(() => ask('games/mine'), 'not-whole', /whole path/)
    no(() => ask(path.join(top, 'gone')), 'missing', /There is no folder at/)
    no(() => ask(path.join(top, 'a file')), 'not-a-folder', /is a file/)
  }
  no(() => all.open(''), 'no-path', /Pick the folder/)
  no(() => all.open(undefined), 'no-path', /Pick the folder/)
  no(() => all.open(path.join(top, 'part 9')), 'not-a-game', /./)
  no(() => all.open(path.join(top, 'spoiled'), {copy: true}), 'missing-file', /./)
  assert(!fs.existsSync(home), 'nothing of those is kept')

  const at = all.folder(top)
  assert.deepEqual([at.path, at.up, at.game, at.more], [top, scratch, null, 0])
  assert.deepEqual(at.folders, [['a game', true], ['part 9', false], ['part 10', false], ['spoiled', true]].map(([name, game]) => ({name, path: path.join(top, name), game})))
  assert.deepEqual(all.folder(path.join(top, 'a game')).game, {name: 'Pocket Yard', copy: false})
  const bad = all.folder(path.join(top, 'spoiled')).game
  assert.equal(bad.name, 'spoiled')
  assert.match(bad.problem, /tiles\.json/)
  // As people paste them, and the user's own folder to begin with.
  for (const way of [` ${top}/ `, `"${top}"`, `'${top}/part 9/..'`]) assert.equal(all.folder(way).path, top)
  assert.equal(all.folder().path, fs.realpathSync(os.homedir()))
  assert.equal(all.folder('~').path, all.folder('').path)
  assert.equal(all.folder(path.parse(top).root).up, null)
})

test('the host: games, to who has the key', async () => {
  const dir = copy(), before = print(dir), {home, all} = mine(), h = await host(all)
  try {
    assert.deepEqual((await ask(h, 'GET', '/game')).body, {none: true})
    const taken = await ask(h, 'POST', '/open', {path: dir})
    assert.equal(taken.status, 200)
    const game = await ask(h, 'GET', '/game')
    assert.equal(game.status, 200)
    assert.equal(game.headers['access-control-allow-origin'], undefined)
    assert.deepEqual(game.body, taken.body)
    assert.deepEqual((await ask(h, 'POST', '/game', {root: dir})).body, taken.body)
    assert.equal(game.body.copy, false)
    const lately = [{path: dir, name: 'Pocket Yard', copy: false, days: 0}]
    assert.deepEqual((await ask(h, 'GET', '/recents')).body, {recents: lately, picks: false, loads: false})
    assert.deepEqual((await ask(h, 'POST', '/folder', {path: dir})).body.game, {name: 'Pocket Yard', copy: false})
    const nowhere = await ask(h, 'POST', '/open', {path: path.join(dir, 'gone'), copy: true})
    assert.deepEqual([nowhere.status, Object.keys(nowhere.body)], [409, ['problem']])
    assert.deepEqual(game.body.project, JSON.parse(JSON.stringify(openProject(dir))))
    for (const [file, text] of Object.entries(game.body.files)) assert.equal(text, fs.readFileSync(path.join(dir, file), 'utf8'))
    assert(game.body.files['data/tiles.json'])

    // Neither without the key, nor by another name that leads here, as a page's own can be made to.
    for (const headers of [{[KEY]: ''}, {[KEY]: h.key.slice(1)}, {[KEY]: h.key.slice(1) + (h.key[0] === '0' ? '1' : '0')}, {host: 'game.example:' + new URL(h.address).port}, {host: 'localhost:' + new URL(h.address).port}])
      for (const [method, url] of [['GET', '/game'], ['GET', '/recents'], ['POST', '/save'], ['POST', '/open'], ['POST', '/folder'], ['POST', '/forget'], ['POST', '/pick'], ['POST', '/load'], ['POST', '/game']]) {
        const no = await ask(h, method, url, method === 'POST' ? {} : undefined, headers)
        assert.equal(no.status, 403)
        assert.deepEqual(Object.keys(no.body), ['problem'])
      }
    for (const [method, url] of [['GET', '/'], ['GET', '/save'], ['GET', '/open'], ['POST', '/recents'], ['GET', '/../static-void.json'], ['GET', '/game?x']]) assert.equal((await ask(h, method, url)).status, 404, method + url)
    for (const body of ['', '{', '[]', 'null', {changes: []}, {changes: [{file: 'data/tiles.json'}]}, {changes: [null]}, {root: dir}, {root: dir, changes: [null]}, {root: dir + ' other', changes: []}]) assert.equal((await ask(h, 'POST', '/save', body)).status, 409)

    // First what would run, then, on that hash, the save.
    const was = game.body.files['data/tiles.json'], text = was.replace(/"rgb": \d+/, '"rgb": 16711935'), changes = [{file: 'data/tiles.json', was, text}]
    const first = (await ask(h, 'POST', '/save', {root: dir, trust: null, changes})).body, rules = rulesOf(openProject(dir))
    assert.deepEqual([first.ok, first.code, first.rules], [false, 'untrusted', {file: 'rules.ts', text: rules.bytes.toString('utf8'), hash: rules.hash}])
    assert.equal(print(dir), before)
    const wrong = (await ask(h, 'POST', '/save', {root: dir, trust: rules.hash, changes: [{file: 'data/tiles.json', was, text: was.replace(/"rgb": \d+/, '"rgb": -1')}]})).body
    assert.equal(wrong.ok, false)
    assert(wrong.problem)
    assert.equal(print(dir), before)
    const saved = (await ask(h, 'POST', '/save', {root: dir, trust: rules.hash, changes})).body
    assert.deepEqual([saved.ok, saved.problem], [true, undefined])
    assert.equal(fs.readFileSync(path.join(dir, 'data/tiles.json'), 'utf8'), text)
    assert.equal(fs.readFileSync(path.join(home, 'backups', fs.readdirSync(path.join(home, 'backups'))[0], 'data/tiles.json'), 'utf8'), was)
    assert.equal((await ask(h, 'POST', '/save', {root: dir, trust: rules.hash, changes})).body.code, 'changed')

    // A file that isn't text is said, and the rest still opens.
    fs.writeFileSync(path.join(dir, 'data/world.json'), Buffer.concat([fs.readFileSync(path.join(dir, 'data/world.json')), Buffer.from([0xff])]))
    const some = await ask(h, 'GET', '/game')
    assert.deepEqual([some.status, Object.keys(some.body.files), some.body.project.problems.map(x => x.file)], [200, ['data/tiles.json'], ['data/world.json']])
    assert.deepEqual((await ask(h, 'POST', '/forget', {path: dir})).body, {recents: [], picks: false, loads: false})
    const unasked = await ask(h, 'POST', '/pick', {})
    assert.equal(unasked.status, 409)
    assert.match(unasked.body.problem, /no window/)
    const unplayed = await ask(h, 'POST', '/load', {path: dir})
    assert.deepEqual([unplayed.status, unplayed.body.problem], [409, "Games can't be loaded from here."])
    assert.deepEqual(all.recents(), [], 'and it isn\'t listed as opened')
  } finally { await h.close() }
  await assert.rejects(ask(h, 'GET', '/game'))
})

test('the host in a desktop app: a window to pick a folder in, and why what it was started with isn\'t open', async () => {
  const dir = copy(), {all} = mine(), answers = [undefined, dir], h = await host(all, {pick: async () => answers.shift(), started: 'There is no folder at C:/gone.', at: dir})
  try {
    assert.deepEqual((await ask(h, 'GET', '/recents')).body, {recents: [], picks: true, loads: false, started: 'There is no folder at C:/gone.', at: dir})
    assert.deepEqual((await ask(h, 'POST', '/pick', {})).body, {path: ''})
    assert.deepEqual((await ask(h, 'POST', '/pick', {})).body, {path: dir})
    assert.equal((await ask(h, 'POST', '/open', {path: dir + ' other'})).status, 409)
    assert('started' in (await ask(h, 'GET', '/recents')).body)
    assert.equal((await ask(h, 'POST', '/open', {path: dir})).status, 200)
    assert.deepEqual(Object.keys((await ask(h, 'GET', '/recents')).body), ['recents', 'picks', 'loads'], 'it is over once a game is open')
  } finally { await h.close() }
})

test('the host where games can be played: loads what is a game, and lists it', async () => {
  const dir = copy(), {all} = mine(), played = [], h = await host(all, {started: 'There is no folder at C:/gone.', load: async at => { if (played.push(at) === 1) throw new ProjectError('no', 'Not today.') }})
  try {
    assert.equal((await ask(h, 'GET', '/recents')).body.loads, true)
    const before = print(dir)
    for (const wrong of [path.join(dir, 'gone'), path.dirname(dir), 'games/mine', undefined]) {
      const no = await ask(h, 'POST', '/load', {path: wrong})
      assert.deepEqual([no.status, Object.keys(no.body)], [409, ['problem']], String(wrong))
    }
    assert.deepEqual(played, [])
    const no = await ask(h, 'POST', '/load', {path: dir})
    assert.deepEqual([no.status, no.body.problem], [409, 'Not today.'])
    assert('started' in (await ask(h, 'GET', '/recents')).body)
    assert.deepEqual((await ask(h, 'POST', '/load', {path: `"${dir}"`})).body, {})
    assert.deepEqual(played, [dir, dir])
    const now = (await ask(h, 'GET', '/recents')).body
    assert.deepEqual([now.recents.map(g => [g.path, g.copy]), 'started' in now, now.at], [[[dir, false]], false, dir], 'whoever comes back finds it in place')
    assert.deepEqual(print(dir), before, 'its folder is as it was')
    assert.deepEqual((await ask(h, 'GET', '/game')).body, {none: true}, 'and it isn\'t open to edit')
    // As the menu of the app has it: the game that was opened last, or why there is none.
    await assert.rejects(h.load(), /Pick a game first/)
    assert.match((await ask(h, 'GET', '/recents')).body.started, /Pick a game first/)
    const other = copy()
    all.open(other)
    await h.load()
    assert.deepEqual([played.at(-1), (await ask(h, 'GET', '/recents')).body.at, all.now()], [other, undefined, other])
    // Another one that isn't open is what counts from then on, and leave has it ask again.
    await h.load(dir)
    assert.deepEqual([all.now(), (await ask(h, 'GET', '/recents')).body.at], [undefined, dir])
    h.leave()
    const left = (await ask(h, 'GET', '/recents')).body
    assert.deepEqual(['at' in left, 'started' in left], [false, false])
  } finally { await h.close() }
})

/** A folder with the names that a build of the editor has. */
const built = () => {
  const folder = fs.mkdtempSync(path.join(scratch, 'build '))
  fs.mkdirSync(path.join(folder, 'Build'))
  for (const name of ['out.loader.js', 'out.framework.js', 'out.data', 'out.wasm']) fs.writeFileSync(path.join(folder, 'Build', name), 'the ' + name)
  fs.writeFileSync(path.join(folder, 'index.html'), "Unity's own page")
  return folder
}

test("the host with the editor's build: its page without the key, a game only with it", async () => {
  const dir = copy(), app = built(), {all} = mine()
  all.open(dir)
  const h = await host(all, {app})
  const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    // As it is: path and all, which a browser would tidy up.
    const {hostname, port} = new URL(h.address)
    http.request({hostname, port, path: url, method, headers}, response => {
      const parts = []
      response.on('data', d => parts.push(d)).on('end', () => resolve({status: response.statusCode, headers: response.headers, text: Buffer.concat(parts).toString()}))
    }).on('error', reject).end()
  })
  try {
    assert.equal(h.link, `${h.address}/#${h.key}`)
    const page = await get('/')
    assert.equal(page.status, 200)
    assert.equal(page.headers['content-type'], 'text/html; charset=utf-8')
    assert(page.text.includes('<canvas') && !page.text.includes(h.key))
    for (const rule of ["default-src 'none'", "frame-ancestors 'none'", "connect-src 'self'"]) assert(page.headers['content-security-policy'].includes(rule), rule)
    // All that the page names is there, and nothing in it is from elsewhere.
    const script = await get('/page.js')
    for (const [, url] of (page.text + script.text).matchAll(/(?:src="|Url: ')([^"']+)/g)) assert.equal((await get('/' + url)).status, 200, url)
    assert(!/https?:/.test(page.text + script.text))
    assert.equal((await get('/Build/out.wasm')).headers['content-type'], 'application/wasm')
    assert.equal((await get('/Build/out.data')).text, 'the out.data')
    for (const url of ['/index.html', '/Build', '/Build/', '/Build/../index.html', '/Build/%2e%2e/index.html', '/../host.cjs', '/constructor', '/__proto__', '/?x', '/game']) assert.equal((await get(url)).status, 403, url)
    assert.equal((await get('/', {host: 'game.example:1'})).status, 403)
    assert.equal((await get('/', {}, 'POST')).status, 403)
    assert.equal((await ask(h, 'GET', '/game')).body.project.root, dir)
  } finally { await h.close() }
  fs.rmSync(path.join(app, 'Build/out.wasm'))
  assert.throws(() => host(all, {app}), {code: 'no-app'})
})

test('the host from a shell: a copy, the game itself, or none, until its input ends', async () => {
  const dir = copy(), before = print(dir), to = path.join(scratch, 'a new copy')
  const run = (...args) => spawnSync(process.execPath, [path.join(__dirname, 'host.cjs'), ...args], {encoding: 'utf8', input: ''})
  for (const args of [[''], ['--here'], ['--copy', to], [dir, '--copy'], [dir, '--here', 'x'], [dir, 'x'], [dir, '--here', '--app'], ['--app']]) assert.equal(run(...args).status, 2, args.join(' '))
  assert.equal(run(dir, '--copy', dir).status, 1)
  assert.equal(run(dir, '--copy', to, '--app', scratch).status, 1)
  assert(!fs.existsSync(to), 'a copy for nothing')
  const app = run(dir, '--here', '--app', built()), {address, key, link} = JSON.parse(app.stdout)
  assert.deepEqual([app.status, link], [0, address + '/#' + key])
  for (const args of [[dir], [dir, '--here'], ['--app', built(), dir]]) {
    const {status, stdout} = run(...args), {root, copy} = JSON.parse(stdout)
    assert.deepEqual([status, root, copy], [0, dir, false])
  }
  const none = JSON.parse(run().stdout)
  assert.deepEqual([none.root, none.copy], [null, false])
  const child = spawn(process.execPath, [path.join(__dirname, 'host.cjs'), dir, '--copy', to], {stdio: ['pipe', 'pipe', 'inherit']})
  const over = new Promise(done => child.on('exit', done))
  const said = JSON.parse(await new Promise(done => child.stdout.once('data', d => done(String(d)))))
  assert.deepEqual([said.root, said.copy, /^http:\/\/127\.0\.0\.1:\d+$/.test(said.address)], [to, true, true])
  assert.equal((await ask(said, 'GET', '/game')).body.project.root, to)
  child.stdin.end()
  assert.equal(await over, 0)
  assert.equal(print(dir), before)
  assert.deepEqual(games().recents().slice(0, 2).map(g => [g.path, g.copy]), [[to, true], [dir, false]])
})

/** Saves another colour for the first tile that has one, and gives the text that has it. */
function recolour(project) {
  const file = project.files.tiles, was = readDocument(project, file), text = was.replace(/("rgb":\s*)(\d+)/, (_, name, n) => name + (Number(n) ^ 0xff00ff))
  assert.notEqual(text, was)
  assert.deepEqual(saveProject(project, [{file, was, text}], {trust: rulesOf(project).hash}).problems ?? [], [])
  return text
}
/** An edited copy of a game is made playable, by pretence where that takes a build. */
function plays(dir) {
  const before = print(dir), folder = fs.mkdtempSync(path.join(scratch, 'play ')), seen = [], pretence = pretend(folder, seen)
  const project = copyProject(openProject(dir), path.join(folder, 'copy')), old = digest(project.paths.tiles), text = recolour(project)
  const edited = print(project.root), out = path.join(folder, 'app'), trust = rulesOf(project).hash
  const {hash, left, app} = playable(openProject(project.root), {...pretence, out, trust}), at = name => path.join(out, name)
  assert.deepEqual([app, left, seen], [out, [], ['build.sh', 'build-network-overlay.mjs', 'assemble-browser.mjs']])
  // The page and the server have the edited tiles, to the byte.
  assert.equal(fs.readFileSync(at('web/project/tiles.json'), 'utf8'), text)
  assert.notEqual(hash, old)
  assert.deepEqual(JSON.parse(fs.readFileSync(at('module.js'))), [trust, digest(project.paths.world), hash])
  const listing = JSON.parse(fs.readFileSync(at('web/project/game.json')))
  assert.equal(listing.format, 1)
  // Every list of playtest goals there is, by whatever name.
  const lists = project.documents.filter(d => d.document === 'goals').map(d => d.file)
  assert.deepEqual(listing.goals, lists.length ? lists.map((_, i) => `goals-${i + 1}.json`) : undefined)
  lists.forEach((file, i) => assert.equal(digest(at('web/project/' + listing.goals[i])), digest(path.join(project.root, file))))
  const hears = {'movement-sounds': 'movementSounds', 'combat-sounds': 'combatSounds', 'gear-sounds': 'gearSounds', 'use-sounds': 'useSounds'}
  // Every clip that its sounds name, each as it is in the game's own folder.
  const clips = new Set(project.documents.filter(d => hears[d.document]).flatMap(d => JSON.parse(readDocument(project, d.file)).sounds.flatMap(s => s.clips ?? [])))
  assert.deepEqual(listing.clips?.map(c => c.name).sort(), clips.size ? [...clips].sort() : undefined)
  for (const {name, file} of listing.clips ?? []) assert.equal(digest(at('web/project/' + file)), digest(path.join(project.root, soundsOf(project).get(name).file)))
  for (const kind of ['tiles', 'characters', 'items', ...Object.keys(hears)]) {
    const its = project.documents.find(d => d.document === kind)
    assert.equal(listing[hears[kind] ?? kind], its && kind + '.json')
    if (its) assert.equal(digest(at('web/project/' + kind + '.json')), digest(path.join(project.root, its.file)))
  }
  // It is the desktop app as it is, with worlds of its own.
  for (const name of fs.readdirSync(path.join(__dirname, '../packaging/desktop/app'))) assert.equal(digest(at(name)), digest(path.join(__dirname, '../packaging/desktop/app', name)))
  assert.match(fs.readFileSync(at('web/index.html'), 'utf8'), /StaticVoidNetworkReady/)
  assert(fs.statSync(at('spacetime/spacetimedb-standalone')).mode & 0o100)
  const {name, main, productName} = JSON.parse(fs.readFileSync(at('package.json')))
  assert.deepEqual([name, main, productName], ['static-void-play', 'main.cjs', 'Static Void plays ' + project.name])
  assert.equal(print(project.root), edited, 'the copy was changed')
  assert.equal(print(dir), before, 'the game was changed')
  assert.deepEqual(fs.readdirSync(folder).sort(), ['app', 'copy', 'player', 'spacetime'])
}
test('an edited copy is made playable, with its own tiles in the page and the server', () => plays(copy()))

test('an edited goal is in what is played, and that is another game than before', () => {
  const list = {format: 1, milestone: 'a', version: 1, goals: [{id: 'door', title: 'Open a door', kind: 'event', event: 'door', mine: [1]}]}, files = ['data/any name.json', 'data/zz.json']
  const project = openProject(copy(d => {
    files.forEach((f, i) => fs.writeFileSync(path.join(d, f), JSON.stringify({...list, milestone: 'a' + i}, null, 1)))
    edit(path.join(d, 'static-void.json'), m => { m.authored.push(...files) })
  }))
  const taken = () => {
    const folder = fs.mkdtempSync(path.join(scratch, 'taken ')), read = name => fs.readFileSync(path.join(folder, 'project', name), 'utf8')
    snapshot(openProject(project.root), folder)
    const {version, ...listing} = JSON.parse(read('game.json'))
    assert.deepEqual(listing, {format: 1, tiles: 'tiles.json', goals: ['goals-1.json', 'goals-2.json']})
    assert.deepEqual(listing.goals.map(read), files.map(f => fs.readFileSync(path.join(project.root, f), 'utf8')))
    return {version, second: JSON.parse(read('goals-2.json'))}
  }
  const old = taken()
  assert.equal(taken().version, old.version)
  const was = readDocument(project, files[1]), text = was.replace('"event": "door",', '"event": "door", "count": 2,')
  assert.deepEqual(saveProject(project, [{file: files[1], was, text}], {trust: rulesOf(project).hash}).problems ?? [], [])
  const now = taken()
  assert.notEqual(now.version, old.version)
  assert.deepEqual(now.second.goals, [{...list.goals[0], count: 2}])
})

test('an edited sound is in what is played, with the clips it names', () => {
  const file = 'data/steps.json', step = {event: 'step', clips: ['Feet/one'], volume: .5, near: 1, far: 9, mine: 1}
  const put = (d, name, text) => { fs.mkdirSync(path.dirname(path.join(d, name)), {recursive: true}); fs.writeFileSync(path.join(d, name), text) }
  const project = openProject(copy(d => {
    put(d, file, JSON.stringify({format: 1, stride: 1, sounds: [step]}, null, 1))
    for (const name of ['Feet/one.wav', 'Feet/Two & ü.MP3', 'Feet/old.aiff', 'Feet/unused.wav', 'Feet/Twice.wav', 'Feet/twice.ogg']) put(d, 'art/Resources/' + name, 'RIFF ' + name)
    edit(path.join(d, 'static-void.json'), m => { m.authored.push(file) })
  }))
  const taken = () => {
    const folder = fs.mkdtempSync(path.join(scratch, 'taken ')), read = name => fs.readFileSync(path.join(folder, 'project', name), 'utf8')
    const {left} = snapshot(openProject(project.root), folder), {version, clips, ...listing} = JSON.parse(read('game.json'))
    assert.deepEqual(listing, {format: 1, tiles: 'tiles.json', movementSounds: 'movement-sounds.json'})
    assert.equal(read('movement-sounds.json'), readDocument(project, file))
    return {version, left, clips: clips.map(c => c.file ? [c.name, c.file, read(c.file)] : [c.name])}
  }
  const save = clips => {
    const was = readDocument(project, file), text = JSON.stringify({...JSON.parse(was), sounds: [{...step, clips}]}, null, 1)
    return saveProject(project, [{file, was, text}], {trust: rulesOf(project).hash}).problems ?? []
  }
  const old = taken()
  assert.deepEqual([old.left, old.clips], [[], [['Feet/one', 'sounds/1.wav', 'RIFF Feet/one.wav']]])
  assert.match(save(['Feet/old'])[0].text, /can't play art/)
  assert.match(save(['Feet/twice'])[0].text, /2 sounds called Feet\/twice/)
  assert.match(save(['feet/TWICE'])[0].text, /2 sounds called Feet\/twice/i)
  assert.match(save(['feet/OLD'])[0].text, /can't play art/)
  assert.deepEqual(save(['feet/ONE']), [])
  assert.deepEqual(save(['Feet/Two & ü', 'Feet/one']), [])
  // Those that a file named before are left out by the player, which is told of them.
  const was = JSON.parse(readDocument(project, file))
  fs.writeFileSync(path.join(project.root, file), JSON.stringify({...was, sounds: [{...was.sounds[0], clips: ['Feet/Two & ü', 'Feet/one', 'Feet/old', 'Feet/twice', 'feet/ONE', 'feet/TWICE']}]}, null, 1))
  const now = taken()
  assert.notEqual(now.version, old.version)
  assert.deepEqual(now.clips, [['Feet/Two & ü', 'sounds/1.mp3', 'RIFF Feet/Two & ü.MP3'], ['Feet/one', 'sounds/2.wav', 'RIFF Feet/one.wav'], ['Feet/old'], ['Feet/twice'], ['feet/ONE', 'sounds/5.wav', 'RIFF Feet/one.wav'], ['feet/TWICE']])
  // Named in other letters than its file is, as Unity finds it too, it is there under the name that the data has.
  const twice = 'The game has 2 sounds called Feet/twice, and any of them could be the one that is heard: art/Resources/Feet/Twice.wav, art/Resources/Feet/twice.ogg. Give all but one of them another name.'
  assert.deepEqual(now.left, ["the clip Feet/old: Static Void can't play art/Resources/Feet/old.aiff. Make it a .wav, .ogg or .mp3 file.",
    'the clip Feet/twice: ' + twice, 'the clip feet/TWICE: ' + twice.replace('Feet/twice,', 'Feet/Twice,')])
  // Another clip by the same name is another game too, and one that went since is said.
  fs.writeFileSync(path.join(project.root, 'art/Resources/Feet/one.wav'), 'RIFF louder')
  assert.notEqual(taken().version, now.version)
  fs.rmSync(path.join(project.root, 'art/Resources/Feet/one.wav'))
  assert.equal(taken().left[0], 'the clip Feet/one: There is no such file.')
})

test('what is not made playable says why, and leaves nothing', () => {
  const dir = copy(), folder = fs.mkdtempSync(path.join(scratch, 'play ')), seen = [], pretence = pretend(folder, seen), out = path.join(folder, 'app')
  const no = (project, code, words, more) => assert.throws(() => playable(project, {...pretence, out, trust: rulesOf(project).hash, ...more}), e => {
    assert.deepEqual([e.name, e.code], ['ProjectError', code]); assert.match(e.message, words); return true
  })
  const project = openProject(dir), ran = path.join(scratch, 'ran by playing')
  no(project, 'untrusted', /runs its rules/, {trust: undefined})
  no(project, 'untrusted', /changed since/, {trust: 'x'})
  no(project, 'no-player', /build-player/, {player: scratch})
  no(project, 'no-server', /SPACETIMEDB_283/, {spacetime: ''})
  no(project, 'not-new', /already/, {out: folder})
  no(project, 'inside', /own folder/, {out: path.join(dir, 'app')})
  const spoiled = copy(d => { edit(path.join(d, 'data/tiles.json'), t => { t.definitions[0].shape = 'sphere' }); fs.appendFileSync(path.join(d, 'rules.ts'), `\nrequire('node:fs').writeFileSync(${JSON.stringify(ran)}, '')\n`) })
  no(openProject(spoiled), 'refused', /doesn't take/)
  no(openProject(copy(d => { const f = path.join(d, 'data/tiles.json'); fs.writeFileSync(f, '\uFEFF' + fs.readFileSync(f)) })), 'not-text', /byte order mark/)
  assert.deepEqual(seen, [])
  no(project, 'build', /build\.sh stopped/, {step: () => { throw Object.assign(new Error('build.sh stopped'), {name: 'ProjectError', code: 'build'}) }})
  assert.deepEqual(fs.readdirSync(folder).sort(), ['player', 'spacetime'])
  // Two files of what the player takes one of: it plays without, and says so.
  const twice = openProject(dir)
  twice.documents.push({document: 'items', file: 'data/tiles.json'}, {document: 'items', file: 'data/world.json'})
  assert.match(playable(twice, {...pretence, out, trust: rulesOf(twice).hash}).left[0], /^items: data\/tiles\.json, data\/world\.json/)
  const {version, ...listing} = JSON.parse(fs.readFileSync(path.join(out, 'web/project/game.json')))
  assert.match(version, /^[0-9a-f]{12}$/)
  assert.deepEqual(listing, {format: 1, tiles: 'tiles.json'})

  const run = (...args) => spawnSync(process.execPath, [path.join(__dirname, 'play.cjs'), ...args], {encoding: 'utf8', env: {...process.env, SPACETIMEDB_283: pretence.spacetime}})
  for (const args of [[], [dir], [dir, '--player', 'x'], [dir, '--player', 'x', '--out'], [dir, '--player', 'x', '--out', 'y', 'z']]) assert.equal(run(...args).status, 2)
  const asked = run(dir, '--player', pretence.player, '--out', path.join(folder, 'other'))
  assert.deepEqual([asked.status, asked.stdout], [1, ''])
  assert.match(asked.stderr, /only runs once you say that you trust them/)
  assert.deepEqual(fs.readdirSync(folder).sort(), ['app', 'player', 'spacetime'])
})

const trusted = process.argv.includes('--trust-rules')
for (const other of process.argv.slice(2).filter(a => a !== '--trust-rules')) test('another game: ' + path.basename(other), () => {
  const before = print(other), {project, rows, uncovered, stale} = inventory(other)
  assert.deepEqual(uncovered, [])
  assert.deepEqual(stale, [])
  assert.deepEqual(project.problems, [])
  // All that a kind which can be saved has is described, but for what is a kind of its own.
  for (const r of rows) assert.deepEqual(r.byHand, [], r.label)
  if (trusted) {
    assert.deepEqual(check(project, {trust: rulesOf(project).hash}).problem, undefined)
    plays(other)
  }
  assert.equal(print(other), before, 'it was changed')
})
