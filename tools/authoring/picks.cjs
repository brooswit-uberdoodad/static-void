'use strict'
// The host as a desktop app has it, for EditorCheck.cs: with a window to pick a
// folder in, and started with a game that isn't there. Whoever uses that window
// closes it the first time and picks GAME after that. It loads games, but not
// the first one.
//   node tools/authoring/picks.cjs GAME
const {games} = require('../../project/games.cjs')
const {host} = require('../../project/host.cjs')
const {openProject, ProjectError} = require('../../project/open.cjs')

let started, times = 0, loads = 0
try { openProject(process.argv[2] + ' that was moved') } catch (error) { started = error.message }
host(games(), {started, pick: async () => times++ ? process.argv[2] : undefined,
  load: async () => { if (!loads++) throw new ProjectError('no', "It can't be played today.") }}).then(({address, key, close}) => {
  console.log(JSON.stringify({address, key, root: null}))
  process.stdin.on('end', close).resume()
})
