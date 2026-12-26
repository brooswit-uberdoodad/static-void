'use strict'
// How long a save takes: saves a copy of a game three times, as the editor's
// host does it, and says how long each took. Each changes a tile's colour and
// has the whole world file in it too, with a line break more, as that is the
// file that takes longest. The first one also gets the engine's own code ready,
// which the later ones find done.
//   node tools/authoring/save-time.cjs GAME --trust-rules   (needs typescript, as project/check.cjs does)
// It runs the game's rules (project/check.cjs). The game itself stays as it is.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {openProject} = require('../../project/open.cjs')
const {rulesOf} = require('../../project/check.cjs')
const {copyProject, readDocument, saveProject} = require('../../project/save.cjs')

const [from, yes, ...more] = process.argv.slice(2)
if (!from || yes !== '--trust-rules' || more.length) { console.error('Usage: node tools/authoring/save-time.cjs GAME --trust-rules'); process.exit(2) }
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-save-time-'))
try {
  const game = copyProject(openProject(from), path.join(folder, 'copy')), trust = rulesOf(game).hash, {tiles, world} = game.files
  const took = [1, 2, 3].map(i => {
    const was = readDocument(game, tiles), text = was.replace(/"rgb": *\d+/, `"rgb": ${i}`), whole = readDocument(game, world)
    if (text === was) throw Error('No tile has a colour to change.')
    const began = performance.now()
    const {ok, problem} = saveProject(game, [{file: tiles, was, text}, {file: world, was: whole, text: whole + '\n'}], {trust})
    if (!ok) throw Error(problem)
    return ((performance.now() - began) / 1000).toFixed(1) + ' s'
  })
  console.log(`${game.name}: the first save took ${took[0]}, the next ones ${took.slice(1).join(' and ')}. ${os.cpus().length} processors, ${os.loadavg()[0].toFixed(1)} busy.`)
} finally { fs.rmSync(folder, {recursive: true, force: true}) }
