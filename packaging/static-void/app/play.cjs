'use strict'
// Plays a game's directory on this computer: the world server that is built once
// for every game, with this one's rules, world and tiles in front of it
// (network/world/any-game.cjs), and what the player's page reads of the game.
// Before that the engine checks the game, as it does for a save. That runs the
// rules, a program that can do anything the user can, so it takes the user's word,
// for exactly these rules (project/check.cjs), however the game was picked. Rules
// that the engine doesn't take are said, and nothing is played in their place.
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const {openProject, ProjectError} = require('./project/open.cjs')
const {snapshot} = require('./project/snapshot.cjs')
const {gameText} = require('./network/world/any-game.cjs')
const {localServer} = require('./server.cjs')

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const {port} = s.address(); s.close(() => resolve(port)) })
})

/** worlds: the folder to keep worlds in. One is kept for each game as it is, so
 * one that was changed starts anew. trusts: asks the user whether the rules may
 * run, by {name, file, path}. tools: for localServer. */
function player(worlds, trusts, tools = {}) {
  const trusted = new Set() // the rules that may run, by their hash, for as long as this window is there
  let now // {server, work}
  /** Ends what is played. What it started is told so at once, also if this isn't waited for. */
  async function stop() {
    const was = now
    now = undefined
    if (!was) return
    await was.server?.stop()
    fs.rmSync(was.work, {recursive: true, force: true, maxRetries: 3})
  }
  /** {port, database, folder}: folder has the game's data, in project/. */
  async function load(root) {
    await stop()
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-play-')), mine = now = {work}
    try {
      const project = openProject(root), taken = snapshot(project, work), module = path.join(work, 'module.js')
      fs.writeFileSync(module, gameText({rules: fs.readFileSync(taken.rules), world: fs.readFileSync(taken.world), catalog: fs.readFileSync(taken.tiles)}).text)
      fs.appendFileSync(module, fs.readFileSync(path.join(__dirname, 'module.js')))
      if (!trusted.has(taken.rulesHash)) {
        const yes = await trusts({name: project.name, file: project.files.rules, path: project.paths.rules})
        if (now !== mine) throw Error('It was stopped.')
        if (!yes) throw new ProjectError('untrusted', `${project.name} isn’t played, because that runs its rules (${project.files.rules}), a program that can do anything you can on this computer. It only runs once you say so.`)
        trusted.add(taken.rulesHash)
      }
      taken.checked(taken.rulesHash)
      const port = await freePort()
      if (now !== mine) throw Error('It was stopped.')
      mine.server = localServer({bin: path.join(__dirname, 'spacetime'), module, worlds, database: 'game', ...tools})
      try { await mine.server.start('127.0.0.1', port) } catch (error) {
        throw Error(error.message === 'The local server stopped while starting' ? 'Its world can’t be opened. It may be playing in another window: a game plays in one window at a time.' : error.message)
      }
      return {port, database: 'game', folder: work}
    } catch (error) {
      if (now === mine) await stop()
      throw error
    }
  }
  return {load, stop}
}

module.exports = {player}
