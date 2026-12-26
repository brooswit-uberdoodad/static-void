'use strict'
// What project/play.cjs makes, without what it needs a server's build and Unity
// for: a stand-in for the built player, and for the two steps that build the
// server and its client. All else is as it is, the last step too, which puts
// the page together.
//   node tools/authoring/pretend.cjs GAME COMMAND...   gives COMMAND the page of a copy of it with an
//     edited goal and an edited sound, its tiles, the list, the goal and how many lists there are, and the
//     file of that sound and the first clip that it names, with where that is (PlayCheck.cs)
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {spawn, spawnSync} = require('node:child_process')

const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text) }

/** What playable (play.cjs) wants besides a game, in a folder that is there. seen gets what each step was given. */
function pretend(folder, seen = []) {
  const player = path.join(folder, 'player'), spacetime = path.join(folder, 'spacetime')
  const assets = fs.readFileSync(path.join(__dirname, '../assemble-browser.mjs'), 'utf8').match(/const paths=(\[[^\]]*\])/)[1]
  for (const file of JSON.parse(assets)) if (!file.includes('StaticVoidNetwork/')) write(path.join(player, file), 'the ' + file)
  write(path.join(player, 'index.html'), '<body><script>\nvar script = document.createElement("script");\n</script></body>')
  for (const name of ['spacetimedb-standalone', 'spacetimedb-cli']) write(path.join(spacetime, name), 'the ' + name)
  const step = (command, args, env = {}) => {
    const [script, ...rest] = args, name = path.basename(script)
    seen.push(name)
    if (name === 'build.sh') {
      const {STATIC_VOID_RULES: rules, STATIC_VOID_WORLD: world, STATIC_VOID_CATALOG: tiles} = env
      for (const file of [rules, world, tiles]) if (!path.isAbsolute(file) || fs.realpathSync(file) !== file || !fs.lstatSync(file).isFile()) throw Error('the build takes plain files only: ' + file)
      write(path.join(rest[0], 'dist/bundle.js'), JSON.stringify([rules, world, tiles].map(digest)))
    } else if (name === 'build-network-overlay.mjs') {
      const client = ['network/client/index.js', 'network/client/unity-bridge-adapter.js']
      for (const file of [...client, 'StaticVoidNetworkLoader.mjs', ...['base64-js', 'index.browser', 'safe-stable-stringify'].map(f => `vendor/spacetimedb-2.8.3/${f}.mjs`)]) write(path.join(rest[1], file), 'the ' + file)
      write(path.join(rest[1], 'StaticVoidNetworkOverlay.json'), JSON.stringify({client}))
    } else {
      const {status, stderr} = spawnSync(command, args, {encoding: 'utf8'})
      if (status) throw Error(stderr)
    }
  }
  return {player, spacetime, step}
}
module.exports = {pretend, digest}

if (require.main === module) {
  const {openProject, soundsOf} = require('../../project/open.cjs')
  const {rulesOf} = require('../../project/check.cjs')
  const {copyProject, readDocument, saveProject} = require('../../project/save.cjs')
  const {playable} = require('../../project/play.cjs')
  const [game, command, ...args] = process.argv.slice(2), scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-pretend-')))
  // As the start screen's Edit does it: a goal of the copy has to be met twice and a blow is
  // quieter, that is saved, and the copy is opened again. A game without goals gets two lists
  // of the engine's sample, and one without the sounds of a fight a blow.
  const edited = copy => {
    const lists = () => copy.documents.filter(d => d.document === 'goals').map(d => d.file)
    if (!lists().length) {
      const sample = JSON.parse(fs.readFileSync(path.join(__dirname, '../../Packages/com.brooswit.staticvoid/Samples~/WorldSurvey/PlaytestGoals.json'))), manifest = path.join(copy.root, 'static-void.json')
      const own = JSON.parse(fs.readFileSync(manifest)), files = ['data/first errands.json', 'data/later.json']
      files.forEach((file, i) => write(path.join(copy.root, file), JSON.stringify({...sample, milestone: 'errands-' + i, title: 'Errands ' + (i + 1)}, null, 2)))
      write(manifest, JSON.stringify({...own, authored: [...own.authored, ...files]}))
      copy = openProject(copy.root)
    }
    const blows = () => copy.documents.find(d => d.document === 'combat-sounds')?.file
    if (!blows()) {
      const manifest = path.join(copy.root, 'static-void.json'), own = JSON.parse(fs.readFileSync(manifest))
      write(path.join(copy.root, 'data/blows.json'), JSON.stringify({format: 1, sounds: [{event: 'swing', weapon: '', clips: ['Fights/a blow, quite hard'], volume: .5, near: 1, far: 20}]}))
      write(path.join(copy.root, 'sounds/Resources/Fights/a blow, quite hard.wav'), 'RIFF of a blow')
      write(manifest, JSON.stringify({...own, authored: [...own.authored, 'data/blows.json']}))
      copy = openProject(copy.root)
    }
    // The last list that has one, so that it isn't the one that is there before anybody picks.
    const file = lists().filter(f => JSON.parse(readDocument(copy, f)).goals.some(g => g.kind === 'event' && !(g.count > 1))).at(-1)
    const was = readDocument(copy, file), list = JSON.parse(was), goal = list.goals.find(g => g.kind === 'event' && !(g.count > 1))
    goal.count = 2
    const heard = blows(), loud = readDocument(copy, heard), quiet = JSON.parse(loud), [clip] = quiet.sounds[0].clips
    quiet.sounds[0].volume = .25
    const {problems} = saveProject(copy, [{file, was, text: JSON.stringify(list, null, 2) + '\n'}, {file: heard, was: loud, text: JSON.stringify(quiet, null, 2) + '\n'}], {trust: rulesOf(copy).hash})
    if (problems?.length) throw Error(problems.join('\n'))
    return {project: openProject(copy.root), args: [list.title, goal.title, String(lists().length), path.join(copy.root, heard), clip, path.join(copy.root, soundsOf(copy).get(clip).file)]}
  }
  let server
  const end = code => { server?.close(); fs.rmSync(scratch, {recursive: true, force: true}); process.exitCode = code }
  try {
    const {project, args: goal} = edited(copyProject(openProject(game), path.join(scratch, 'copy')))
    const {app} = playable(project, {...pretend(scratch), out: path.join(scratch, 'app'), trust: rulesOf(project).hash})
    const web = path.join(app, 'web')
    server = http.createServer((request, response) => {
      // And the same page of a game without goals and sounds, of one with a list and two clips that aren't there, and of one that was edited since.
      const [, , other, name] = new URL(request.url, 'http://x').pathname.match(/^(\/(bare|gone|later))?(\/.*)$/), file = path.join(web, name)
      if (!fs.existsSync(file)) { response.writeHead(404); return response.end('not here') }
      if (!other || !name.endsWith('/game.json')) return response.end(fs.readFileSync(file))
      const {goals, ...listing} = JSON.parse(fs.readFileSync(file)), {clips, movementSounds, combatSounds, gearSounds, useSounds, ...bare} = listing
      response.end(JSON.stringify({bare, gone: {...listing, goals: [...goals, 'nowhere.json'], clips: [{name: 'none', file: 'sounds/none.wav'}, {name: 'Old/no sound', file: 'tiles.json'}, {name: 'never'}, {name: 'nowhere', file: ''}, ...clips]}, later: {...listing, goals, version: 'later'}}[other]))
    }).listen(0, '127.0.0.1', () => spawn(command, [...args, `http://127.0.0.1:${server.address().port}/index.html`, project.paths.tiles, ...goal], {stdio: 'inherit'}).on('exit', end))
  } catch (error) { console.error(error); end(1) }
}
