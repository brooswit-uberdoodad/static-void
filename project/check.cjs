'use strict'
// Whether the engine takes a game as it stands: its data and rules are put
// through what the world server itself does with them as it starts, by the same
// code, with no server or build. The error is the server's own, but for two things
// that the server says nothing of (fitting, buildable).
//
// THIS RUNS THE GAME'S RULES. They are a program, and as they load they can do
// whatever whoever runs the check can: read and write files, use the network.
// The process of its own that they run in keeps their mess out of this one and
// gets none of its environment, but it is no protection. So a check needs the
// trust of whoever asks for it, in exactly the rules that would run.
//   node project/check.cjs DIRECTORY --trust-rules   (needs typescript, as the server's tests do)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const {openProject, ProjectError} = require('./open.cjs')
const {decides, stays, townsAs, lossOf} = require('./standing.cjs')

const server = path.join(__dirname, '../network/world')

// The towns that rooms may have of the last few games that were checked, by what those were: it takes seconds to find out.
const rowsBy = new Map()
const remember = (of, rows) => { rowsBy.delete(of); rowsBy.set(of, rows); if (rowsBy.size > 8) rowsBy.delete(rowsBy.keys().next().value) }
const hashOf = text => createHash('sha256').update(text).digest('hex')

// The engine's own files are the same in every check, and turning them into JavaScript takes a good part of one.
const compiled = new Map()
/** source as JavaScript. name: the file it is, of which only the newest text is kept. */
function javascript(name, source) {
  if (compiled.get(name)?.source !== source) {
    const ts = require('typescript')
    compiled.set(name, {source, js: ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}}).outputText})
  }
  return compiled.get(name).js
}

/** Writes the server for a game into an empty folder: src as a build has it, check as JavaScript. */
function prepare(out, paths) {
  const {stage} = require(path.join(server, 'stage.cjs'))
  const {hash} = stage(out, {rules: paths.rules, world: paths.world, catalog: paths.tiles})
  const src = path.join(out, 'src'), js = path.join(out, 'check')
  fs.mkdirSync(js)
  fs.writeFileSync(path.join(js, 'package.json'), '{"type":"commonjs"}\n')
  for (const name of fs.readdirSync(src)) if (name !== 'index.ts')
    fs.writeFileSync(path.join(js, name.replace(/\.ts$/, '.js')), javascript(name, fs.readFileSync(path.join(src, name), 'utf8')))
  return hash
}

/** A game's rules as they are now, to show to whoever is asked to trust them.
 * hash stands for exactly these: it is what check wants as trust. */
function rulesOf(project) {
  const bytes = fs.readFileSync(project.paths.rules)
  return {file: project.files.rules, bytes, hash: createHash('sha256').update(bytes).digest('hex')}
}

// What the rules' process gets of this one's environment: where typescript is, and what Windows can't start without.
const environment = () => ({
  NODE_PATH: path.join(path.dirname(require.resolve('typescript/package.json')), '..'), ELECTRON_RUN_AS_NODE: '1',
  ...process.platform === 'win32' ? {SystemRoot: process.env.SystemRoot} : {}})

/** What decides which items go in which places (goesIn), as text: the rules, the
 * items that the world has, and the engine's own word on it. No rules run for this. */
const engineSays = ['items', 'usables'].map(name => fs.readFileSync(path.join(server, name + '.ts')))
const placing = (rules, pack) => hashOf(JSON.stringify([rules, engineSays.map(hashOf), pack?.usables ?? null]))
/** That of a game as it is now, or undefined where it can't be read. */
function placingOf(project) {
  try { return placing(rulesOf(project).hash, JSON.parse(fs.readFileSync(project.paths.world, 'utf8'))) } catch { return undefined }
}

/** Checks an opened game, which runs its rules. trust: the hash of the rules
 * (rulesOf) that the user has said may run. With another or none it runs
 * nothing and throws 'untrusted'. instead: other files in place of its own
 * tiles or world, to check an edit before it is saved. {ok, problem?, hash, loses?, goes?}:
 * hash is the one the server and the game compare their tiles by. loses, with
 * instead: {text, hash}, what rooms that were saved would or may lose by it, for
 * people, and what stands for exactly that. goes: {by, places}, what goes where
 * (goesIn), and what that was decided by (placingOf). */
function check(project, {trust, instead = {}} = {}) {
  const rules = rulesOf(project)
  if (trust !== rules.hash) throw new ProjectError('untrusted', `Checking ${project.name} runs its rules (${rules.file}), a program that can do anything you can on this computer. ` +
    (trust ? 'They have changed since you trusted them.' : 'It only runs once you say that you trust them.'))
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-check-'))
  try {
    // The very rules that were trusted, not whatever the file holds by now.
    const trusted = path.join(out, 'trusted-rules.ts')
    fs.writeFileSync(trusted, rules.bytes)
    const before = {tiles: project.paths.tiles, world: project.paths.world, rules: trusted}, after = {...before, ...instead}
    const packs = [before, after].map(({world}) => { try { return JSON.parse(fs.readFileSync(world, 'utf8')) } catch { return undefined } })
    const said = packs.map(pack => { try { return hashOf(decides(pack)) } catch { return undefined } }), [was, now] = said
    let hash
    try { hash = prepare(out, after) } catch (error) { return {ok: false, problem: error.message} }
    // Only what is known to have no towns has none to lose. One that can't be read, made or laid out is no such game: its rooms may be from before it was so.
    if (Object.keys(instead).length && (!was || was !== now) && !(packs[0] && !packs[0].towns)) {
      const old = {sure: false, labels: Object.fromEntries([packs[1], packs[0]].flatMap(pack => Array.isArray(pack?.towns?.towns) ? pack.towns.towns.map(t => [t?.name, t?.label ?? t?.name]) : []))}
      try { old.sure = stays(...packs) } catch { /* Then nobody can say so. */ }
      if (rowsBy.has(was)) old.rows = rowsBy.get(was)
      else try { fs.mkdirSync(path.join(out, 'was')); prepare(path.join(out, 'was'), before) } catch (error) { old.unknown = error.message }
      fs.writeFileSync(path.join(out, 'was.json'), JSON.stringify({...old, said}))
    }
    const run = spawnSync(process.execPath, [__filename, '--load', out], {encoding: 'utf8', maxBuffer: 64 << 20, timeout: 120_000, cwd: out, stdio: ['ignore', 'pipe', 'pipe'], env: environment()})
    const last = (run.stdout ?? '').trim().split('\n').at(-1)
    try {
      const {rows, places, ...result} = JSON.parse(last)
      if (rows?.was) remember(was, rows.was)
      if (rows?.now) remember(now, rows.now)
      return {...result, hash, ...places && packs[1] && {goes: {by: placing(rules.hash, packs[1]), places}}}
    } catch { return {ok: false, problem: run.error?.message ?? (run.stderr.trim().split('\n').at(-1) || 'The check stopped.')} }
  } finally { fs.rmSync(out, {recursive: true, force: true}) }
}

/** The game's items, as the server has them, where they go, and whether a set of
 * them, [place, item] each, can be worn. Nothing for a game whose rules have none. */
function dressing(out) {
  const js = name => require(path.join(out, 'check', name + '.js'))
  const {gameRules: rules} = js('game'), {usables, conjurable, callings} = js('survey')
  if (!rules.items) return
  const {checkUsables, withUsables} = js('usables'), {validLayout} = js('items')
  const armour = rules.equipmentSlots ?? [], backpack = rules.backpackSize ?? 24
  const defs = withUsables(rules.items, checkUsables(usables ?? [], armour, !!conjurable, callings.map(c => c.kind)))
  return {defs, armour, fits: worn => validLayout(defs, worn.map(([slot, def], i) => ({id: BigInt(i), def, slot})), armour, backpack)}
}

/** Which items go in which places, [{places, items}], for the editor to offer
 * those first. The backpack isn't there: it takes everything. */
function goesIn(out) {
  const {defs, armour, fits} = dressing(out) ?? {}
  if (!defs) return
  const {kitSlot, kitCount, quickSlot, quickCount} = require(path.join(out, 'check', 'items.js')), alike = new Map()
  const several = (many, of) => Array.from({length: many}, (_, i) => of(i)).flat()
  for (const place of [...armour, ...several(kitCount, kit => ['mainHand', 'offHand'].map(hand => kitSlot(kit, hand))), ...several(quickCount, quickSlot)]) {
    const items = Object.keys(defs).filter(def => fits([[place, def]])), by = JSON.stringify(items)
    if (alike.has(by)) alike.get(by).places.push(place)
    else alike.set(by, {places: [place], items})
  }
  return [...alike.values()]
}

/** Gear that a town's units get where it doesn't go, such as boots on a head.
 * The server refuses that of camps (index.ts), and gives a unit of a town what
 * it says without a word: it stands there half dressed, or holds nothing. Only
 * for a game whose rules have items: without them, nobody gets any gear. */
function fitting(out) {
  const {towns} = require(path.join(out, 'check', 'survey.js')), {fits} = dressing(out) ?? {}
  if (!fits || !towns) return
  for (const town of towns.towns) for (const unit of town.units) for (const set of [...unit.gear ?? [], ...unit.kit ?? []]) {
    const worn = Object.entries(set)
    if (fits(worn)) continue
    // What can't go in its place, or else the two that no pair of hands holds together.
    const alone = worn.filter(one => !fits([one])), wrong = alone.length ? alone : worn.filter(([slot]) => slot.includes('Hand'))
    const where = slot => ({'kit0.mainHand': 'the main hand', 'kit0.offHand': 'the off hand'})[slot] ?? slot
    throw Error(`Town unit ${town.name}/${unit.creature} has gear that doesn't fit: ${wrong.map(([slot, def]) => `${def} in ${where(slot)}`).join(', ')}`)
  }
}

/** Plans of buildings that nobody could ever put up. The server lays one out
 * only once a town wants it, and one that can't be laid out, or that would fall
 * in as it is built, just never comes. Here each is laid out as the server does
 * it (seekingRaise in towns.ts), with a few seeds: one that works will do. */
function buildable(out, seeds = 4, most = 60_000) {
  const js = name => require(path.join(out, 'check', name + '.js'))
  const {towns: def, shapeOf} = js('survey')
  if (!def) return
  const {seekingBlueprint} = js('mason'), {supportsBlueprint, cellarFloorCaps, weighty} = js('towns')
  const began = Date.now()
  for (const [name, whole] of Object.entries(def.structures)) for (const plan of whole.basement ? [{...whole, basement: undefined}, whole] : [whole]) {
    const falls = b => weighty(def) ? def.towns.findIndex((_, town) => !supportsBlueprint(def, town, cellarFloorCaps(def, plan, b), shapeOf)) : -1
    const what = `Town structure ${name}${plan.basement ? ', with its cellar,' : ''}`
    let stands = false, weak
    for (let seed = 1; seed <= seeds && !stands; seed++) {
      // It gives its work bit by bit, so an enormous plan is given up on in time to say so.
      const work = seekingBlueprint(def.tilesets[plan.tileset], plan, seed, shapeOf, 64, b => {
        const town = falls(b)
        if (town >= 0) weak = def.towns[town]
        return town < 0
      })
      let step
      do {
        step = work.next()
        if (Date.now() - began > most) throw Error(`${what} is too large to lay out: it takes longer than a minute.`)
      } while (!step.done)
      stands = !!step.value
    }
    if (stands) continue
    if (weak) throw Error(`${what} would fall in as ${weak.label ?? weak.name} builds it: some of its blocks have nothing near enough under them that is strong enough.`)
    throw Error(`${what} can't be laid out: no way was found to fit its doors, stairs and rooms together. It may need more tiles, fewer rooms, or other groups, sockets or stairs.`)
  }
}

/** What rooms saved with the game as it was would or may lose with it as it is in
 * out. out/was.json is what is known of that one: whether all its towns stay
 * (sure), and the towns that it has (rows), or why nobody can say (unknown), or
 * else out/was has it. rows: those of both to go by the next time, where all of
 * them could be found. */
function losing(out) {
  const of = folder => name => require(path.join(folder, 'check', name + '.js')), file = path.join(out, 'was.json')
  if (!fs.existsSync(file)) return {}
  const {sure, labels, said, ...old} = JSON.parse(fs.readFileSync(file, 'utf8'))
  let {rows = [], unknown} = old, whole = !!old.rows
  if (!whole && !unknown) try {
    const was = townsAs(of(path.join(out, 'was')), [], true)
    ;({rows, failed: [unknown]} = was)
    whole = !unknown
  } catch (error) { unknown = error.message }
  const {rows: now, lost, failed} = townsAs(of(out), rows), text = lossOf({rows, lost, labels, sure, unknown})
  return {rows: {was: whole ? rows : undefined, now: failed.length ? undefined : now}, ...text && {loses: {text, hash: hashOf(JSON.stringify([text, lost, said]))}}}
}

module.exports = {check, placingOf, prepare, rulesOf}

if (require.main === module) {
  if (process.argv[2] === '--load') {
    const out = process.argv[3], answer = result => console.log('\n' + JSON.stringify(result))
    try {
      require(path.join(server, 'test-module.cjs'))(out)
      fitting(out)
      buildable(out)
      answer({ok: true, ...losing(out), places: goesIn(out)})
    } catch (error) { answer({ok: false, problem: error.message}) }
  } else if (process.argv.length < 3 || process.argv.length > 4 || (process.argv[3] ?? '--trust-rules') !== '--trust-rules') {
    console.error("Usage: node project/check.cjs DIRECTORY --trust-rules\nThis runs the game's rules, a program that can do anything you can on this computer."); process.exitCode = 2
  } else try {
    const project = openProject(process.argv[2]), result = check(project, {trust: process.argv[3] && rulesOf(project).hash})
    console.log(result.ok ? `${project.name}: the engine takes it. Tiles ${result.hash}` : `${project.name}: ${result.problem}`)
    process.exitCode = result.ok ? 0 : 1
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
