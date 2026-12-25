'use strict'
// Copies a game to work on, and saves what the editor changed: only data that
// the game says people make (ownership.cjs), only if nobody else changed it
// since it was read, only once the engine takes the game with it, and all of
// it or none. The engine's check runs the game's rules (check.cjs), so a save
// needs the user's trust in them as a check does. Copying and reading don't.
const fs = require('node:fs')
const path = require('node:path')
const {openProject, ProjectError} = require('./open.cjs')
const {check} = require('./check.cjs')
const {ownership} = require('./ownership.cjs')
const {keyedRecordsOf} = require('./inventory.cjs')

const fail = (code, message) => { throw new ProjectError(code, message) }
// What tools make again, and the history, which a copy to try things in has no use for.
const left = new Set(['.git', 'node_modules', 'Library', 'Temp', 'Obj', 'obj', 'Logs', 'UserSettings', 'Build', 'Builds'])

/** A copy of an opened game in a folder that is empty or not there yet, opened. */
function copyProject(project, to) {
  const target = path.resolve(to)
  if (fs.existsSync(target) && (!fs.statSync(target).isDirectory() || fs.readdirSync(target).length)) fail('not-empty', `${target} isn't empty. Pick a new folder for the copy.`)
  fs.mkdirSync(target, {recursive: true})
  const real = fs.realpathSync(target)
  if ((real + path.sep).startsWith(project.root + path.sep)) { fs.rmdirSync(target); fail('inside', `The copy can't be inside the game's own folder.`) }
  // Links stay as they are. One to a file outside is refused when the copy opens,
  // so nothing saved in a copy can end up in the game it was made from.
  for (const name of fs.readdirSync(project.root)) if (!left.has(name))
    fs.cpSync(path.join(project.root, name), path.join(real, name), {recursive: true, verbatimSymlinks: true, filter: from => !left.has(path.basename(from))})
  return openProject(real)
}

/** The text of one of a game's files as the editor gets it. A file it couldn't write back the same is refused. */
function readDocument(project, file) {
  if (!project.documents.some(d => d.file === file)) fail('not-data', `${file} isn't data of this game.`)
  const bytes = fs.readFileSync(path.join(project.root, file)), text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes)) fail('not-text', `${file} isn't UTF-8 text.`)
  return text
}

/** Refuses a new text for a file that isn't by hand, or that differs in what a script makes in it. */
function ours(project, whose, file, was, now) {
  const whole = whose(file)
  if (!whole.editable) fail(whole.owner === 'unknown' ? 'unknown-owner' : 'read-only', `${file} can't be saved from here. ${whole.why}`)
  const made = (type, data) => {
    const all = {}
    for (const {key, record} of keyedRecordsOf(type, data)) {
      const {owner, by, fields} = whose(file, type.id, key), add = (by, what) => { (all[by] ??= []).push([String(key), what]) }
      if (owner === 'script') add(by, record)
      for (const f of fields) add(f.by, f.names.map(n => record?.[n] ?? null))
    }
    return all
  }
  const document = project.documents.find(d => d.file === file).document
  for (const type of project.types.types) if (type.document === document) {
    const before = made(type, was), after = made(type, now)
    for (const by of new Set([...Object.keys(before), ...Object.keys(after)])) if (JSON.stringify(before[by]) !== JSON.stringify(after[by]))
      fail('generated', `${file} can't be saved: ${type.label} data that ${by} makes is different in it, and it would write over that.`)
  }
}

/** Saves changes, [{file, was, text}]: was is what the file held when it was read.
 * trust: as check wants it. Without it nothing is saved ('untrusted').
 * backup: a folder outside the game that gets the files as they were.
 * {ok: true, hash} or, with nothing written, {ok: false, problem}. */
function saveProject(project, changes, {trust, backup} = {}) {
  // Opened again: the folder may be another by now.
  const now = openProject(project.root), whose = ownership(now), parse = text => JSON.parse(text.replace(/^\uFEFF/, ''))
  if (new Set(changes.map(c => c.file)).size !== changes.length) fail('twice', 'A file is there twice.')
  for (const c of changes) {
    if (readDocument(now, c.file) !== c.was) fail('changed', `${c.file} was changed by something else since you opened it. Nothing was saved.`)
    let next
    try { next = parse(c.text) } catch (error) { fail('bad-json', `${c.file} wouldn't be valid JSON: ${error.message}`) }
    ours(now, whose, c.file, parse(c.was), next)
  }
  const files = changes.map(c => {
    // Through a link, to what it leads to: the link stays.
    const full = fs.realpathSync(path.join(now.root, c.file))
    return {...c, full, next: `${full}.${process.pid}.saving~`, mode: fs.statSync(full).mode}
  })
  const done = []
  try {
    for (const f of files) fs.writeFileSync(f.next, f.text, {mode: f.mode, flag: 'wx', flush: true})
    const instead = Object.fromEntries(['tiles', 'world'].flatMap(role => files.filter(f => f.file === now.files[role]).map(f => [role, f.next])))
    const result = check(now, {trust, instead})
    if (!result.ok) return result
    if (backup) for (const f of files) {
      const to = path.join(backup, f.file)
      fs.mkdirSync(path.dirname(to), {recursive: true})
      fs.copyFileSync(f.full, to)
    }
    for (const f of files) {
      if (fs.readFileSync(f.full, 'utf8') !== f.was) fail('changed', `${f.file} was changed by something else just now. Nothing was saved.`)
      fs.renameSync(f.next, f.full)
      done.push(f)
    }
    return result
  } catch (error) {
    for (const f of done) fs.writeFileSync(f.full, f.was)
    throw error
  } finally { for (const f of files) fs.rmSync(f.next, {force: true}) }
}

module.exports = {copyProject, readDocument, saveProject}
