'use strict'
// What one window reaches a game's files through: project/host.cjs,
// in a process of its own, so that a save that takes long doesn't hold up the
// window. It runs in the app's own Electron as Node, so nothing has to be
// installed for it, and ends with its window, after what it was saving.
// Its argument is how to begin, as begin.cjs has it. It sends {link} or {failed},
// and {pick} for the computer's own window to pick a folder in, answered by {picked}.
const path = require('node:path')

const editor = path.join(__dirname, 'editor')
let picked
const pick = () => new Promise(resolve => { picked?.(); picked = resolve; process.send({pick: true}) })
process.on('message', message => { if ('picked' in message) { picked?.(message.picked); picked = undefined } })
process.on('disconnect', () => process.exit())

;(async () => {
  const {games} = require('./project/games.cjs'), {host} = require('./project/host.cjs')
  const all = games(), {directory, mode, problem} = JSON.parse(process.argv[2])
  // What can't be done is said by the start screen. It has a directory in place only if that is one to go on with.
  let started = problem, at = directory
  if (directory && mode && !problem) try {
    if (mode === 'load') throw Error('Static Void can\u2019t load games yet. It can edit them.')
    at = undefined
    all.open(directory, {copy: mode === 'edit-copy'})
  } catch (error) { started = error.message }
  const {link} = await host(all, {app: editor, pick, started, at})
  process.send({link})
})().catch(error => process.send({failed: error.message}, () => process.exit(1)))
