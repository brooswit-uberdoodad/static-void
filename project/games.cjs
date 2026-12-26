'use strict'
// Which game the editor works on: those opened lately, the folders to look for
// another in, and the ones that are open. What it remembers is in a folder of
// the user's own (~/.static-void, or STATIC_VOID_HOME) and never in a game's:
//   recents.json    the games opened lately
//   copies/         copies to work on, by the game's name and when they were made
//   backups/        files as they were before a save to a game itself
//   goes.json       which items go in which places, as the check of the last few games found it (check.cjs)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {openProject, folderAt, isGame, ProjectError} = require('./open.cjs')
const {placingOf, rulesOf} = require('./check.cjs')
const {copyProject, readDocument, saveProject} = require('./save.cjs')
const {recents} = require('./recents.cjs')

const ownFolder = () => process.env.STATIC_VOID_HOME || path.join(os.homedir(), '.static-void')
const mostFolders = 1000
const fail = (code, message) => { throw new ProjectError(code, message) }

/** What somebody typed or pasted as a path, as a whole one. */
function whole(asked) {
  let at = String(asked ?? '').trim().replace(/^(["'])(.*)\1$/, '$2')
  if (at === '') fail('no-path', 'Pick the folder of a Static Void game.')
  if (/^~(?=$|[\\/])/.test(at)) at = os.homedir() + at.slice(1)
  if (!path.isAbsolute(at)) fail('not-whole', `Give the whole path of the folder, such as ${os.homedir()}.`)
  return path.resolve(at)
}

/** A game as the editor gets it, as it is now: what openProject says and its files' text.
 * goes: which items go in which places, where that is known. */
function given(project, copy, goes) {
  const files = {}
  // One that can't be shown as it is doesn't keep the rest from being opened.
  const documents = project.documents.filter(({file}) => {
    try { files[file] = readDocument(project, file); return true } catch (error) { project.problems.push({file, problem: error.message}); return false }
  })
  return {project: {...project, documents}, files, copy, ...goes && {goes}}
}

/** What went where in the last few games that were checked. It takes running their
 * rules to find out, so it is kept, by what decides it (placingOf): once any of
 * that is another, nothing is known until the next check. */
function places(file, most = 12) {
  const read = () => {
    try { const {format, known} = JSON.parse(fs.readFileSync(file, 'utf8')); return format === 1 && Array.isArray(known) ? known : [] } catch { return [] }
  }
  return {
    of(project) { const by = placingOf(project); return by && read().find(k => k?.by === by)?.places },
    keep({by, places}) {
      const known = read()
      if (known[0]?.by === by) return
      fs.mkdirSync(path.dirname(file), {recursive: true})
      fs.writeFileSync(file + '.new', JSON.stringify({format: 1, known: [{by, places}, ...known.filter(k => k?.by !== by)].slice(0, most)}) + '\n')
      fs.renameSync(file + '.new', file)
    },
  }
}

/** What became of the editor's {trust, agree, changes}. keep: gets what goes where. Never throws for what a user can do something about. */
function save(root, {trust, agree, changes}, backup, keep) {
  if (!Array.isArray(changes) || !changes.length || changes.some(c => ['file', 'was', 'text'].some(k => typeof c?.[k] !== 'string'))) fail('bad-request', 'There is nothing to save.')
  try {
    const {hash, goes, ...answer} = saveProject(openProject(root), changes, {trust, agree, backup})
    if (!goes) return answer
    // Not being able to write it down is no reason to call a save anything else.
    try { keep(goes) } catch { /* it isn't known the next time */ }
    return {...answer, goes: goes.places}
  } catch (error) {
    if (!(error instanceof ProjectError)) throw error
    const answer = {ok: false, code: error.code, problem: error.message}
    if (error.code !== 'untrusted') return answer
    // To be read by the user before they say yes to exactly these.
    const {file, bytes, hash} = rulesOf(openProject(root))
    return {...answer, rules: {file, text: bytes.toString('utf8'), hash}}
  }
}

function games({home = ownFolder(), now = () => new Date()} = {}) {
  const lately = recents(path.join(home, 'recents.json'), {now: () => now().toISOString()}), copies = path.join(home, 'copies'), goes = places(path.join(home, 'goes.json'))
  // By where they are: what it is called, and whether it is a copy. A window saves to the game that it
  // shows, also when another was opened since.
  const open = new Map()
  let last
  /** A new folder of our own, by the game's name and the time. */
  const newFolder = (kind, name) =>
    path.join(home, kind, `${name.replace(/[^\p{L}\p{N} _-]+/gu, '_').trim().slice(0, 60) || 'game'} ${now().toISOString().replace(/[:.]/g, '-')}`)
  const madeHere = root => { try { return path.dirname(root) === fs.realpathSync(copies) } catch { return false } }
  // Not being able to write it down is no reason not to open a game.
  const remember = (project, copy) => { try { lately.add(project, copy) } catch { /* it isn't listed next time */ } }

  return {
    /** Opens a game: as it is, or a new copy of it, in a folder of our own or in the new one named. */
    open(asked, {copy = false, to} = {}) {
      let project = openProject(whole(asked)), isCopy = madeHere(project.root) || lately.isCopy(project.root)
      if (copy) {
        remember(project, isCopy)
        const folder = to ?? newFolder('copies', project.name)
        try { project = copyProject(project, folder) }
        catch (error) {
          // Half a copy is of no use. This one was made just now, for this.
          if (to === undefined && error.code !== 'not-empty') fs.rmSync(folder, {recursive: true, force: true})
          throw error instanceof ProjectError ? error : new ProjectError('no-copy', `The copy couldn't be made: ${error.message}`)
        }
        isCopy = true
      }
      remember(project, isCopy)
      open.set(project.root, {copy: isCopy, name: project.name})
      last = project.root
      return given(project, isCopy, goes.of(project))
    },
    /** Where a game is that is to be played. It counts as opened lately, and is gone back to if it is open. */
    look(asked) {
      const project = openProject(whole(asked))
      remember(project, madeHere(project.root) || lately.isCopy(project.root))
      last = open.has(project.root) ? project.root : undefined
      return project.root
    },
    /** Where the game is that was opened last, if one was. */
    now: () => last,
    /** From here on none was, until another is. */
    leave() { last = undefined },
    /** One that is open, as it is now. Without a name the one opened last, or null. */
    again(root = last) {
      if (root === undefined) return null
      if (!open.has(root)) fail('not-open', 'That game isn\'t open here any more. Open it again.')
      const project = openProject(root)
      return given(project, open.get(root).copy, goes.of(project))
    },
    save(root, body) {
      if (!open.has(root)) fail('not-open', 'That game isn\'t open here any more. Open it again.')
      const {copy, name} = open.get(root)
      return save(root, body, copy ? undefined : newFolder('backups', name), goes.keep)
    },
    /** Those that still open, newest first, each with how many days ago that was. */
    recents() {
      const day = when => new Date(when.getFullYear(), when.getMonth(), when.getDate())
      return lately.list().map(({path, name, copy = false, opened}) =>
        ({path, name, copy, days: Math.max(0, Math.round((day(now()) - day(new Date(opened))) / 864e5)) || 0}))
    },
    forget(root) { lately.remove(root) },
    /** What to go on to from a folder, and whether it is a game itself. Without a path, the user's own folder. */
    folder(asked) {
      const at = folderAt(asked ? whole(asked) : os.homedir()), up = path.dirname(at)
      let found
      try { found = fs.readdirSync(at) } catch { fail('unreadable', `${at} can't be read.`) }
      const folders = found.filter(name => !name.startsWith('.')).map(name => ({name, path: path.join(at, name)}))
        .filter(f => { try { return fs.statSync(f.path).isDirectory() } catch { return false } })
        .sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true}))
      let game = null
      if (isGame(at)) {
        try { game = {name: openProject(at).name, copy: madeHere(at) || lately.isCopy(at)} }
        catch (error) { if (!(error instanceof ProjectError)) throw error; game = {name: path.basename(at), problem: error.message} }
      }
      return {path: at, up: up === at ? null : up, game, more: Math.max(0, folders.length - mostFolders),
        folders: folders.slice(0, mostFolders).map(f => ({...f, game: isGame(f.path)}))}
    },
  }
}

module.exports = {games}
