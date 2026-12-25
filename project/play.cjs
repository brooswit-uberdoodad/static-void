'use strict'
// Makes any game's directory into a desktop app to play it, an edited copy just
// as well: the world server from its rules, world and tiles, and the one player
// that is built once for all games (tools/build-player.sh) with the game's data
// beside its page. Nothing is written in the game's directory.
//   node project/play.cjs DIRECTORY --player PLAYER --out NEWFOLDER --trust-rules
//   npx electron@45.8.2 NEWFOLDER        and then Play solo
// THIS RUNS THE GAME'S RULES, here and in the server that it makes (check.cjs).
// Needs what the server's build does (network/world/README.md): Linux with
// bwrap, SPACETIMEDB_283 and STATIC_VOID_SDK_ROOT, and typescript for the check.
const fs = require('node:fs')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const {openProject, ProjectError} = require('./open.cjs')
const {check, rulesOf} = require('./check.cjs')
const {readDocument} = require('./save.cjs')

const engine = path.join(__dirname, '..'), electron = 'electron@45.8.2'
const fail = (code, message) => { throw new ProjectError(code, message) }
// What the player installs besides the tiles (GamePlayer.cs), where a game has one file of it.
const besides = ['characters', 'items']

function run(command, args, env) {
  const {status, error} = spawnSync(command, args, {env: {...process.env, ...env}, stdio: ['ignore', 2, 2]})
  if (error || status) fail('build', `${path.basename(args[0])} stopped: ${error?.message ?? 'see above'}.`)
}

/** Makes an opened game playable in a folder that isn't there yet. trust: as for
 * check. player: what tools/build-player.sh made. {hash, left}: the hash is the one
 * that server and player compare their tiles by, left says what isn't in it. */
function playable(project, {player, out, trust, spacetime = process.env.SPACETIMEDB_283, step = run}) {
  if (project.problems.length) fail('problems', `${project.problems[0].file}: ${project.problems[0].problem}`)
  if (!fs.existsSync(path.join(player, 'index.html'))) fail('no-player', `There is no player in ${player}. tools/build-player.sh makes one, once for all games.`)
  if (!spacetime) fail('no-server', 'Set SPACETIMEDB_283 to the folder with SpacetimeDB 2.8.3.')
  const target = path.resolve(out)
  if (fs.existsSync(target)) fail('not-new', `${target} is there already. Pick a new folder.`)
  const parent = fs.realpathSync(path.dirname(target)), app = path.join(parent, path.basename(target))
  if ((app + path.sep).startsWith(project.root + path.sep)) fail('inside', "It can't be inside the game's own folder.")

  // Everything goes by the files as they are now, whatever happens to them while it builds.
  const work = fs.mkdtempSync(path.join(parent, '.static-void-play-'))
  try {
    const taken = name => path.join(work, name), data = {}, left = []
    const take = (name, file) => {
      const text = readDocument(project, file)
      // The page would leave it out, and have other tiles than the server.
      if (text.startsWith('\uFEFF')) fail('not-text', `${file} starts with a byte order mark.`)
      fs.writeFileSync(taken(name + '.json'), text)
    }
    take('tiles', project.files.tiles)
    take('world', project.files.world)
    fs.writeFileSync(taken('rules.ts'), rulesOf(project).bytes)
    for (const kind of besides) {
      const files = project.documents.filter(d => d.document === kind).map(d => d.file)
      if (files.length === 1) take(data[kind] = kind, files[0])
      else if (files.length) left.push(`${kind}: ${files.join(', ')} (it takes one file)`)
    }

    const {ok, problem, hash} = check({...project, paths: {...project.paths, rules: taken('rules.ts')}}, {trust, instead: {tiles: taken('tiles.json'), world: taken('world.json')}})
    if (!ok) fail('refused', `The engine doesn't take ${project.name}: ${problem}`)
    if (hash !== createHash('sha256').update(fs.readFileSync(taken('tiles.json'))).digest('hex')) fail('build', 'The server would have other tiles than the game.')

    step('bash', [path.join(engine, 'network/world/build.sh'), taken('server')],
      {SPACETIMEDB_283: spacetime, STATIC_VOID_RULES: taken('rules.ts'), STATIC_VOID_WORLD: taken('world.json'), STATIC_VOID_CATALOG: taken('tiles.json')})
    step(process.execPath, [path.join(engine, 'tools/build-network-overlay.mjs'), taken('server'), taken('overlay')])
    step(process.execPath, [path.join(engine, 'tools/assemble-browser.mjs'), fs.realpathSync(player), taken('overlay'), taken('web')])

    // As packaging/desktop/build.sh lays an app out, to be started without packing it.
    const made = taken('app'), beside = path.join(made, 'web/project')
    fs.cpSync(path.join(engine, 'packaging/desktop/app'), made, {recursive: true})
    fs.cpSync(taken('web/game'), path.join(made, 'web'), {recursive: true})
    fs.copyFileSync(taken('server/dist/bundle.js'), path.join(made, 'module.js'))
    fs.mkdirSync(path.join(made, 'spacetime'))
    for (const name of ['spacetimedb-standalone', 'spacetimedb-cli']) {
      fs.copyFileSync(path.join(spacetime, name), path.join(made, 'spacetime', name))
      fs.chmodSync(path.join(made, 'spacetime', name), 0o755)
    }
    fs.mkdirSync(beside)
    for (const name of ['tiles', ...Object.keys(data)]) fs.copyFileSync(taken(name + '.json'), path.join(beside, name + '.json'))
    fs.writeFileSync(path.join(beside, 'game.json'), JSON.stringify({format: 1, tiles: 'tiles.json', ...Object.fromEntries(Object.keys(data).map(k => [k, k + '.json']))}) + '\n')
    // Its saved worlds go by this name, so they are never those of the game as it was released.
    fs.writeFileSync(path.join(made, 'package.json'), JSON.stringify({name: 'static-void-play', version: '1.0.0', private: true, main: 'main.cjs',
      productName: `Static Void plays ${project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'a game'}`}, null, 2) + '\n')
    fs.renameSync(made, app)
    return {hash, left, app}
  } finally { fs.rmSync(work, {recursive: true, force: true}) }
}

module.exports = {playable}

if (require.main === module) {
  const [dir, ...rest] = process.argv.slice(2), said = {}
  for (let i = 0; i < rest.length; i++) if (rest[i] === '--trust-rules') said.trust = true
    else if (['--player', '--out'].includes(rest[i]) && rest[i + 1]) said[rest[i].slice(2)] = rest[++i]
    else said.wrong = true
  if (!dir || said.wrong || !said.player || !said.out) {
    console.error("Usage: node project/play.cjs DIRECTORY --player PLAYER --out NEWFOLDER --trust-rules\nThis runs the game's rules, a program that can do anything you can on this computer.")
    process.exitCode = 2
  } else try {
    const project = openProject(dir), {hash, left, app} = playable(project, {...said, trust: said.trust && rulesOf(project).hash})
    for (const what of left) console.log(`Not in it, ${what}`)
    console.log(`${project.name}, with tiles ${hash}. To play it:\n  npx ${electron} ${JSON.stringify(app)}`)
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
