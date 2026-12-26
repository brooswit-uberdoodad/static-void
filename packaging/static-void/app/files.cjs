'use strict'
// What one window reaches a game's files through: project/host.cjs, and what it
// plays a game with: play.cjs. That is in a process of its own, so that a save that
// takes long doesn't hold up the window. It runs in the app's own Electron as Node,
// so nothing has to be installed for it, and ends with its window, after what it was saving.
// Its argument is how to begin, as begin.cjs has it. It sends
//   {link}      once, where the editor is and its key, or {failed}
//   {pick}      for the computer's own window to pick a folder in, answered by {picked}
//   {trust}     to ask the user whether a game's rules may run, by {name, file, path}, answered by {trusted}
//   {show}      what the window is to show: 'editor', or 'player' with {port, database, folder}.
//               {problem} says why it isn't what was asked for.
// and is asked {go} for that: 'play' for the game that was opened last, 'edit' for
// back to the editor, 'leave' for back to the start screen, and 'stay' if the window
// went on with the editor after all, so nothing is played.
const os = require('node:os')
const path = require('node:path')

const editor = path.join(__dirname, 'editor'), home = process.env.STATIC_VOID_HOME || path.join(os.homedir(), '.static-void')
const waits = {} // by the name of the answer
/** What the window says to a question. A new one of the same kind is in place of the last. */
const ask = (question, answer) => new Promise(resolve => { waits[answer]?.(); waits[answer] = resolve; process.send(question) })
const pick = () => ask({pick: true}, 'picked'), trusts = trust => ask({trust}, 'trusted')

;(async () => {
  const {games} = require('./project/games.cjs'), {host} = require('./project/host.cjs'), {player} = require('./play.cjs')
  // Off, which it is unless the environment says otherwise, it gives back what it is given.
  const its = require('./telemetry/editing.cjs').editing({version: require('./package.json').version})
  const all = its.games(games()), playing = player(path.join(home, 'worlds'), its.asks(trusts)), {directory, mode, problem} = JSON.parse(process.argv[2])
  // The world server is a process of its own, and would stay.
  process.on('exit', () => { playing.stop().catch(() => {}) })
  process.on('disconnect', () => playing.stop().catch(() => {}).then(() => its.stop()).finally(() => process.exit()))

  // What can't be done is said by the start screen. It has a directory in place only if that is one to go on with.
  let started = problem, at = directory
  if (directory && mode?.startsWith('edit') && !problem) try {
    at = undefined
    all.open(directory, {copy: mode === 'edit-copy'})
  } catch (error) { started = error.message }
  const load = its.load(async root => process.send({show: 'player', ...await playing.load(root)}))
  const it = await host(all, {app: editor, pick, load, started, at})

  // The start screen says itself what went wrong, but not an open game. A user's own no is nothing to tell them.
  const play = root => it.load(root).catch(error => process.send({show: 'editor', ...all.now() !== undefined && error.code !== 'untrusted' && {problem: error.message}}))
  process.on('message', async ({go, ...answers}) => {
    for (const [name, answer] of Object.entries(answers)) { waits[name]?.(answer); delete waits[name] }
    if (go === 'play') await play()
    else if (go) {
      await playing.stop()
      if (go === 'leave') it.leave()
      if (go !== 'stay') process.send({show: 'editor'})
    }
  })
  process.send({link: it.link})
  if (directory && mode === 'load' && !problem) await play(directory)
  else process.send({show: 'editor'})
})().catch(error => process.send({failed: error.message}, () => process.exit(1)))
