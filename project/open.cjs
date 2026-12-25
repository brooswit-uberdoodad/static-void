'use strict'
// Opens the directory of a Static Void game: finds its manifest, resolves the
// files it names and lists its other data by what is in it. The game, the
// editor, the module build and the checks all open a game through this file, so
// a directory that works in one works in all of them. See README.md.
const fs = require('node:fs')
const path = require('node:path')

const registry = require('./resource-types.json')
// The first is for new games. The second is the pin file that games made
// before it already have, at their root or one folder down.
const MANIFEST = 'static-void.json', PIN = 'static-void-package.lock.json'
const roles = ['tiles', 'rules', 'world']
const skipped = new Set(['node_modules', 'library', 'temp', 'obj', 'logs', 'usersettings', 'build', 'builds'])
const largest = 32 << 20

/** What went wrong in words for whoever picked the directory, and a code for programs. */
class ProjectError extends Error {
  constructor(code, message) { super(message); this.name = 'ProjectError'; this.code = code }
}
const fail = (code, message) => { throw new ProjectError(code, message) }

const stat = file => { try { return fs.statSync(file) } catch { return undefined } }
const show = (root, file) => path.relative(root, file).split(path.sep).join('/')

function readJson(file, name) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch { fail('unreadable', `${name} can't be read.`) }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) } catch (error) { fail('bad-json', `${name} isn't valid JSON: ${error.message}`) }
}

function manifestOf(root) {
  for (const name of [MANIFEST, PIN]) if (stat(path.join(root, name))?.isFile()) return path.join(root, name)
  const below = fs.readdirSync(root, {withFileTypes: true})
    .filter(d => d.isDirectory() && !d.name.startsWith('.') && !skipped.has(d.name.toLowerCase()))
    .map(d => path.join(root, d.name, PIN)).filter(f => stat(f)?.isFile())
  if (below.length > 1) fail('ambiguous', `This folder has several games in it: ${below.map(f => show(root, path.dirname(f))).join(', ')}. Pick one of them.`)
  return below[0] ?? fail('not-a-game', `This isn't a Static Void game: it has no ${MANIFEST} or ${PIN}.`)
}

/** A file the game names, which must be a plain file inside its directory. */
function inside(root, name, what) {
  if (typeof name !== 'string' || !name || path.isAbsolute(name) || /^[a-z]:|\\/i.test(name))
    fail('bad-path', `The game's ${what} must be a path inside its folder, with forward slashes.`)
  const full = path.resolve(root, name)
  if (!full.startsWith(root + path.sep)) fail('outside', `The game's ${what} (${name}) is outside its folder.`)
  if (!stat(full)?.isFile()) fail('missing-file', `The game's ${what} is missing: ${name}`)
  const real = fs.realpathSync(full)
  if (!real.startsWith(root + path.sep)) fail('outside', `The game's ${what} (${name}) is a link to a file outside its folder.`)
  return full
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
/** Which kind of document some JSON is, by the keys it has (resource-types.json). */
function kindOf(data, documents = registry.documents) {
  for (const d of documents) {
    const s = d.looks
    if (!s) continue
    if (s.list) {
      if (Array.isArray(data) && data.length && data.every(r => isObject(r) && s.list.every(k => k in r))) return d.id
      continue
    }
    if (!isObject(data) || !s.keys.every(k => k in data)) continue
    if (!s.rows) return d.id
    const rows = data[s.rows.at]
    if (Array.isArray(rows) && rows.length && rows.every(r => isObject(r) && s.rows.keys.every(k => k in r))) return d.id
  }
  return undefined
}

/** The engine's kinds of data and the game's own, from the file its manifest names under "types". */
function typesOf(root, manifest) {
  if (manifest.types === undefined) return registry
  const file = inside(root, manifest.types, 'types'), own = readJson(file, manifest.types)
  if (!isObject(own) || ![own.documents ?? [], own.types ?? []].every(l => Array.isArray(l) && l.every(t => isObject(t) && typeof t.id === 'string' && typeof t.label === 'string')))
    fail('bad-types', `${manifest.types} must have "documents" and "types", each with an id and a label.`)
  const all = {documents: [...registry.documents, ...own.documents ?? []], types: [...registry.types, ...own.types ?? []]}
  for (const list of [all.documents, all.types]) {
    const twice = list.find((t, i) => list.findIndex(o => o.id === t.id) !== i)
    if (twice) fail('bad-types', `${manifest.types} has a kind that is there already: ${twice.id}`)
  }
  for (const t of all.types) if (!all.documents.some(d => d.id === t.document) || !Array.isArray(t.at) || !['list', 'map', 'record'].includes(t.shape))
    fail('bad-types', `${manifest.types}: ${t.id} must say which document it is in, at what path and in what shape.`)
  return all
}

function* jsonFiles(root, folder = root, depth = 0) {
  if (depth > 12) return
  for (const d of fs.readdirSync(folder, {withFileTypes: true}).sort((a, b) => a.name < b.name ? -1 : 1)) {
    if (d.name.startsWith('.') || d.name.endsWith('~')) continue
    const full = path.join(folder, d.name)
    if (d.isDirectory()) { if (!skipped.has(d.name.toLowerCase())) yield* jsonFiles(root, full, depth + 1) }
    else if (d.isFile() && d.name.toLowerCase().endsWith('.json') && fs.statSync(full).size <= largest) yield full
  }
}

function titleOf(root, manifest) {
  if (typeof manifest.name === 'string' && manifest.name.trim()) return manifest.name.trim()
  try {
    const line = /^\s*productName: (.+)$/m.exec(fs.readFileSync(path.join(root, 'ProjectSettings/ProjectSettings.asset'), 'utf8'))
    if (line) return line[1].trim()
  } catch {}
  return path.basename(root)
}

/** Opens a game's directory, or throws a ProjectError that says what is wrong with it.
 * Reads only. Files are given both as they stand in the game and in full. */
function openProject(directory) {
  if (typeof directory !== 'string' || !directory.trim()) fail('no-path', 'Pick the folder of a Static Void game.')
  const asked = path.resolve(directory)
  const there = stat(asked)
  if (!there) fail('missing', `There is no folder at ${asked}.`)
  if (!there.isDirectory()) fail('not-a-folder', `${asked} is a file. Pick the folder the game is in.`)
  const root = fs.realpathSync(asked)
  let manifestFile
  try { manifestFile = manifestOf(root) }
  catch (error) { if (error instanceof ProjectError) throw error; fail('unreadable', `${asked} can't be read.`) }
  const manifest = readJson(manifestFile, show(root, manifestFile))
  if (!isObject(manifest)) fail('bad-manifest', `${show(root, manifestFile)} must be a JSON object.`)
  const files = {}
  for (const role of roles) files[role] = show(root, inside(root, manifest[role], role))

  const types = typesOf(root, manifest), {documents} = types
  // The two that are named, then whatever else looks like data the engine knows.
  const found = [{document: 'tiles', file: files.tiles}, {document: 'world', file: files.world}]
  const taken = new Set(found.map(r => r.file)), problems = []
  const named = manifest.data ?? {}
  if (!isObject(named)) fail('bad-manifest', `"data" in ${show(root, manifestFile)} must name files by kind.`)
  for (const [document, list] of Object.entries(named)) {
    if (!documents.some(d => d.id === document)) fail('bad-manifest', `"data" in ${show(root, manifestFile)} has an unknown kind: ${document}`)
    for (const name of [list].flat()) {
      const file = show(root, inside(root, name, document))
      if (!taken.has(file)) { taken.add(file); found.push({document, file}) }
    }
  }
  for (const full of jsonFiles(root)) {
    const file = show(root, full)
    if (taken.has(file) || full === manifestFile || file === manifest.types) continue
    let data
    try { data = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '')) }
    catch (error) { problems.push({file, problem: `isn't valid JSON: ${error.message}`}); continue }
    const document = kindOf(data, documents)
    if (document) found.push({document, file})
  }
  const generated = manifest.generated ?? []
  if (!Array.isArray(generated) || !generated.every(g => isObject(g) && typeof g.file === 'string' && typeof g.by === 'string'))
    fail('bad-manifest', `"generated" in ${show(root, manifestFile)} must list files, each with what makes it ("by").`)
  return {root, name: titleOf(root, manifest), manifest: show(root, manifestFile), files,
    paths: Object.fromEntries(roles.map(r => [r, path.join(root, files[r])])), documents: found, types, generated, problems}
}

module.exports = {openProject, ProjectError, kindOf, MANIFEST, PIN}
