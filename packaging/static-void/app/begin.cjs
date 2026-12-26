'use strict'
// How Static Void begins: which game's directory, and whether to load it or to
// edit it. The command line says it, or a file beside the program, so that a
// game can be handed out with the very same program beside it:
//   "Static Void.exe" [DIRECTORY] [--load | --edit | --edit-copy]
//   static-void.start.json: {"directory": "my game", "mode": "load"}
// What the command line says goes before what the file says. Unless there is both
// a directory and a mode, and nothing wrong with them, the start screen asks.
const fs = require('node:fs')
const path = require('node:path')

const FILE = 'static-void.start.json', modes = ['load', 'edit', 'edit-copy']

/** The folder that the program is in, for whoever looks at it: on a Mac the .app is the program. */
function besides(program, platform = process.platform) {
  const folder = (platform === 'win32' ? path.win32 : path).dirname(program)
  return platform === 'darwin' ? folder.replace(/\/[^/]+\.app\/Contents\/MacOS$/, '') || '/' : folder
}

/** {directory, mode} as far as a command line has them. args: what follows the app's own name; from: where it was typed. */
function asked(args, from, platform) {
  // Windows takes the \" that ends "C:\my game\" for a quote in the name, and what follows for more of it.
  if (platform === 'win32') args = args.flatMap(a => { const [name, ...rest] = a.split('"'); return [name, ...rest.join(' ').split(' ')] })
  const given = args.find(a => a !== '' && !a.startsWith('-'))
  // The last one counts, as is usual. Electron has options of its own, so others aren't wrong.
  const mode = args.filter(a => modes.includes(a.replace(/^--/, '')) && a.startsWith('--')).at(-1)?.slice(2)
  return {...given && {directory: (platform === 'win32' ? path.win32 : path).resolve(from, given)}, ...mode && {mode}}
}

/** The same out of the text of the file in a folder. Throws what is wrong with it. */
function written(text, folder, platform) {
  let it
  try { it = JSON.parse(text.replace(/^\uFEFF/, '')) } catch {
    throw Error(`${FILE} isn't JSON.` + (/[^\\]\\[^\\"/]/.test(text) ? ' A \\ in a path is written as \\\\ there, or as /.' : ''))
  }
  if (it === null || typeof it !== 'object' || Array.isArray(it)) throw Error(`${FILE} has to be {"directory": …, "mode": …}.`)
  const other = Object.keys(it).find(name => !['directory', 'mode'].includes(name))
  if (other !== undefined) throw Error(`${FILE} has "${other}", which means nothing there. It can have "directory" and "mode".`)
  const {directory, mode} = it
  if (directory !== undefined && (typeof directory !== 'string' || directory.trim() === '')) throw Error(`"directory" in ${FILE} has to be the path of a folder.`)
  if (mode !== undefined && !modes.includes(mode)) throw Error(`"mode" in ${FILE} has to be ${modes.slice(0, -1).map(m => `"${m}"`).join(', ')} or "${modes.at(-1)}".`)
  return {...directory && {directory: (platform === 'win32' ? path.win32 : path).resolve(folder, directory)}, ...mode && {mode}}
}

/** {directory, mode, problem}, each only if there is one. beside: the folder that the program is in. */
function begin(args, {beside, from = process.cwd(), platform = process.platform}) {
  const line = asked(args, from, platform)
  if (line.directory && line.mode) return line
  let text
  try { text = fs.readFileSync(path.join(beside, FILE), 'utf8') } catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes(error.code)) return {...line, problem: `${FILE} can't be read.`}
  }
  let both
  try { both = {...text !== undefined && written(text, beside, platform), ...line} } catch (error) {
    // Nothing is guessed from the rest of it. What the command line names is still there to go on with.
    return {...line, problem: error.message}
  }
  return both.mode && !both.directory ? {...both, problem: 'It wasn\'t said which game. Pick its folder.'} : both
}

module.exports = {begin, besides, FILE}
