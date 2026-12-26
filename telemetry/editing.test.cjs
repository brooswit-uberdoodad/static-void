'use strict'
// The editor's timings as the Static Void app is to take them (editing.cjs): the
// app laid out as it is packaged, with what editing.cjs says it needs, and run from
// there with nothing of this checkout and no NODE_PATH. It opens a copy of the
// engine's small game, saves an edit to it and loads it, over the editor's own
// address. Needs typescript, as saving does:
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node telemetry/editing.test.cjs
// The window and the player are stand-ins. Talks to 127.0.0.1 only.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {spawn} = require('node:child_process')
const {test, after} = require('node:test')
const {layOut} = require('../packaging/static-void/lay-out.cjs')
const {collector} = require('./collector.cjs')
const {needs} = require('./editing.cjs')

/** What the process beside a window does (packaging/static-void/app/files.cjs), asked as the window's page asks. */
async function beside(app, yard) {
  const at = file => require(require('node:path').join(app, file)), fs = require('node:fs'), path = require('node:path')
  const {editing} = at('telemetry/editing.cjs'), {games} = at('project/games.cjs'), {host} = at('project/host.cjs')
  const its = editing({version: '1.4.2'}), wait = ms => new Promise(done => setTimeout(done, ms))
  const answers = [false, true], asks = async () => { await wait(400); return answers.shift() }, trusts = its.asks(asks), all = games(), timed = its.games(all), played = []
  const load = async root => { if (!await trusts()) throw Error('It isn’t played.'); await wait(30); played.push(path.basename(path.dirname(root))) }, play = its.load(load)
  const {address, key, close} = await host(timed, {load: play})
  const ask = async (url, body) => (await fetch(address + url, {method: body ? 'POST' : 'GET', headers: {'x-static-void-key': key}, body: body && JSON.stringify(body)})).json()
  const said = {on: its.on, same: timed === all && play === load && trusts === asks, none: await ask('/game')}
  const {project: {root, files: {tiles}}, files} = await ask('/open', {path: yard, copy: true})
  const was = files[tiles], text = was.replace(/"rgb": \d+/, '"rgb": 16711935'), changes = [{file: tiles, was, text}]
  const first = await ask('/save', {root, trust: null, changes}), second = await ask('/save', {root, trust: first.rules.hash, changes})
  Object.assign(said, {refused: first.code, saved: second.ok, again: (await ask('/game', {root})).files[tiles] === text,
    wrote: text !== was && fs.readFileSync(path.join(root, tiles), 'utf8') === text, no: (await ask('/load', {path: root})).problem !== undefined, loaded: await ask('/load', {path: root}), played,
    missing: (await ask('/open', {path: path.join(root, 'nowhere')})).problem !== undefined})
  await close()
  const began = performance.now()
  await its.stop()
  console.log(JSON.stringify({...said, quick: performance.now() - began < 1500}))
  process.exit()
}

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sv-editing-')))
after(() => fs.rmSync(scratch, {recursive: true, force: true}))
const root = path.join(__dirname, '..'), yard = path.join(root, 'project/examples/pocket-yard'), app = path.join(scratch, 'app')
const typescript = path.dirname(require.resolve('typescript/package.json')), build = path.join(scratch, 'out')
fs.mkdirSync(path.join(build, 'Build'), {recursive: true})
for (const f of ['out.loader.js', 'out.framework.js', 'out.data', 'out.wasm']) fs.writeFileSync(path.join(build, 'Build', f), '')
layOut(app, {build, typescript, version: require('typescript/package.json').version})
for (const f of needs) { fs.mkdirSync(path.dirname(path.join(app, f)), {recursive: true}); fs.copyFileSync(path.join(root, f), path.join(app, f)) }

let homes = 0
async function run(env) {
  const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(NODE_|STATIC_VOID_)/.test(name)))
  const child = spawn(process.execPath, ['-e', `(${beside})(${JSON.stringify(app)}, ${JSON.stringify(yard)}).catch(e => { console.error(e); process.exit(1) })`],
    {cwd: scratch, env: {...own, STATIC_VOID_HOME: path.join(scratch, 'home ' + ++homes), ...env}, stdio: ['ignore', 'pipe', 'inherit']})
  let text = ''
  child.stdout.on('data', d => { text += d })
  assert.equal(await new Promise(done => child.on('close', done)), 0)
  return JSON.parse(text)
}
const did = {none: {none: true}, refused: 'untrusted', saved: true, again: true, wrote: true, no: true, loaded: {}, played: ['copies'], missing: true, quick: true}

test('off: the editor has its own games and its own load, and nothing arrives', async () => {
  const c = collector(), port = await c.listen(0)
  try {
    assert.deepEqual(await run({STATIC_VOID_TELEMETRY_ENDPOINT: `http://127.0.0.1:${port}/v1/metrics`}), {on: false, same: true, ...did})
    const {windows, batches} = c.about()
    assert.deepEqual([windows, batches], [[], 0])
  } finally { await c.close() }
})

test('local: opening, reading, saving and loading are each timed, do the same, and tell nothing else', async () => {
  const c = collector({versions: ['1.4.2']}), port = await c.listen(0)
  try {
    assert.deepEqual(await run({STATIC_VOID_TELEMETRY: 'local', STATIC_VOID_TELEMETRY_ENDPOINT: `http://127.0.0.1:${port}/v1/metrics`}), {on: true, same: false, ...did})
    await c.turn()
    const about = c.about(), [{groups: [group, ...more]}] = about.windows
    assert.deepEqual([about.batches, more, group.surface, group.version], [1, [], 'editor', '1.4.2'])
    // A game that isn't there and a save that is refused are timed as well; asking whether a game is open isn't.
    assert.deepEqual(Object.fromEntries(group.series.map(s => [s.name, s.count])), {'sv.editor.mount': 2, 'sv.editor.load': 1, 'sv.editor.save': 2, 'sv.editor.preview': 1})
    // Not the 400 ms that the user took to say yes, nor the time when the answer was no.
    const {max} = group.series.find(s => s.name === 'sv.editor.preview')
    assert(max >= 29 && max < 300, `${max} ms`)
    const text = JSON.stringify(about)
    for (const word of ['yard', 'Yard', 'copies', 'tiles', 'rgb', path.basename(scratch), os.homedir()]) assert(!text.includes(word), word)
  } finally { await c.close() }
})

test('local with nobody there: the editor does the same, and ends in time', async () => {
  assert.deepEqual(await run({STATIC_VOID_TELEMETRY: 'local', STATIC_VOID_TELEMETRY_ENDPOINT: 'http://127.0.0.1:9/v1/metrics'}), {on: true, same: false, ...did})
})
