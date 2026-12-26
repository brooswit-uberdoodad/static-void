'use strict'
// The host as a desktop app has it, for EditorCheck.cs: with a window to pick a
// folder in, and started with a game that isn't there. Whoever uses that window
// closes it the first time and picks GAME after that. It loads games, but not
// the first one.
// With a second argument it was started with GAME, and not told what to do with it.
//   node tools/authoring/picks.cjs GAME [only]
const {games} = require('../../project/games.cjs')
const {host} = require('../../project/host.cjs')
const {openProject, ProjectError} = require('../../project/open.cjs')

let started, times = 0, loads = 0
const only = process.argv[3] !== undefined
if (!only) try { openProject(process.argv[2] + ' that was moved') } catch (error) { started = error.message }
host(games(), {started, at: only ? process.argv[2] : undefined, pick: async () => times++ ? process.argv[2] : undefined,
  load: async () => { if (!loads++) throw new ProjectError('no', "It can't be played today.") }}).then(({address, key, close}) => {
  console.log(JSON.stringify({address, key, root: null}))
  process.stdin.on('end', close).resume()
})
