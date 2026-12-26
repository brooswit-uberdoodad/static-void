'use strict'
// Opens the directory of a Static Void game: finds its manifest, resolves the
// files it names and lists its other data by what is in it. It only reads, and
// runs nothing of the game's. Whatever opens a game does it through
// this file: README.md has what does.
const fs = require('node:fs')
const path = require('node:path')

const described = require('./resource-types.json')
const {saves} = require('./validate.cjs')
// The first is for new games. The second is the pin file that games made
// before it already have, at their root or one folder down.
const MANIFEST = 'static-void.json', PIN = 'static-void-package.lock.json'
const roles = ['tiles', 'rules', 'world']
const skipped = new Set(['node_modules', 'library', 'temp', 'obj', 'logs', 'usersettings', 'build', 'builds'])
const largest = 32 << 20
/** Fields as they are to be read: a name in place of a record's fields, among them, or of what a list is of, is one of the parts that several kinds share. */
const part = it => typeof it !== 'string' ? it : described.parts[it] ?? fail('bad-types', `There is no part called ${it}.`)
const wholeFields = list => part(list).flatMap(part).map(whole)
const whole = f => ({...f, ...f.fields && {fields: wholeFields(f.fields)}, ...f.of && {of: whole(part(f.of))}})
// One whose records are all of one sort of thing under names of their own (body) has no fields that everyone knows.
const wholeTypes = types => types.map(t => t.body ? {...t, fields: [], body: whole(t.body)} : t.fields ? {...t, fields: wholeFields(t.fields)} : t)
const registry = {documents: described.documents, types: wholeTypes(described.types)}
// What Unity takes as a sound, and what of that a game can be played with here: Unity
// only has the others in a build that was made with them.
const audio = /\.(wav|mp3|ogg|aiff?|flac|mod|it|s3m|xm)$/i, played = /\.(wav|mp3|ogg)$/i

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

/** The pin file of a game made before the manifest, if it has one. */
function pinOf(root) {
  if (stat(path.join(root, PIN))?.isFile()) return path.join(root, PIN)
  const below = fs.readdirSync(root, {withFileTypes: true})
    .filter(d => d.isDirectory() && !d.name.startsWith('.') && !skipped.has(d.name.toLowerCase()))
    .map(d => path.join(root, d.name, PIN)).filter(f => stat(f)?.isFile())
  if (below.length > 1) fail('ambiguous', `This folder has several games in it: ${below.map(f => show(root, path.dirname(f))).join(', ')}. Pick one of them.`)
  return below[0]
}
function manifestOf(root) {
  const own = path.join(root, MANIFEST)
  return stat(own)?.isFile() ? own : pinOf(root) ?? fail('not-a-game', `This isn't a Static Void game: it has no ${MANIFEST} or ${PIN}.`)
}

/** The tiles, rules and world a game is made of. A manifest beside a pin file
 * may leave them to it, so that they are said in one place. */
function rolesOf(root, manifestFile, manifest) {
  let from = manifest
  if (path.basename(manifestFile) === MANIFEST && !roles.some(r => r in manifest)) {
    const file = pinOf(root)
    if (!file) fail('bad-manifest', `${MANIFEST} must name the game's ${roles.join(', ')}.`)
    from = readJson(file, show(root, file))
    if (!isObject(from)) fail('bad-manifest', `${show(root, file)} must be a JSON object.`)
  }
  return Object.fromEntries(roles.map(r => [r, show(root, inside(root, from[r], r))]))
}

/** What the manifest says of who makes the data (ownership.cjs), checked against the data there is. */
function ownersOf(root, manifestFile, manifest, documents, types) {
  const kinds = new Map(documents.map(d => [d.file, d.document]))
  const {authored = [], generated = []} = manifest, texts = l => Array.isArray(l) && l.length > 0 && l.every(k => typeof k === 'string')
  if (!Array.isArray(authored)) fail('bad-manifest', `"authored" in ${show(root, manifestFile)} must be a list of files.`)
  for (const file of authored) if (!kinds.has(file)) fail('bad-manifest', `"authored" in ${show(root, manifestFile)} names ${JSON.stringify(file)}, which isn't data of this game.`)
  if (!Array.isArray(generated)) fail('bad-manifest', `"generated" in ${show(root, manifestFile)} must be a list.`)
  for (const g of generated) {
    const no = problem => fail('bad-manifest', `"generated" in ${show(root, manifestFile)}: ${JSON.stringify(g).slice(0, 80)} ${problem}`)
    if (!isObject(g) || !kinds.has(g.file)) no('must name a data file of this game.')
    if (typeof g.by !== 'string' || !g.by.trim()) no('must say what makes it ("by").')
    if (g.from !== undefined && typeof g.from !== 'string') no('must name what it is made from as a path ("from").')
    if (g.type !== undefined && !types.types.some(t => t.id === g.type && t.document === kinds.get(g.file))) no('has a type that isn\'t in that file.')
    if (g.keys !== undefined && (g.type === undefined || !Array.isArray(g.keys) || !g.keys.length || !g.keys.every(k => typeof k === 'string' || Number.isInteger(k)))) no('must have a type and a list of keys.')
    if (g.fields !== undefined && (g.type === undefined || !texts(g.fields))) no('must have a type and a list of fields.')
    const stray = Object.keys(g).find(k => !['file', 'type', 'keys', 'fields', 'by', 'from'].includes(k))
    if (stray) no(`has a "${stray}" that nothing reads.`)
  }
  return {authored, generated}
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
  return {...all, types: [...registry.types, ...wholeTypes(own.types ?? [])]}
}

function* dataFiles(root, folder = root, depth = 0) {
  if (depth > 12) return
  for (const d of fs.readdirSync(folder, {withFileTypes: true}).sort((a, b) => a.name < b.name ? -1 : 1)) {
    if (d.name.startsWith('.') || d.name.endsWith('~')) continue
    const full = path.join(folder, d.name)
    // What is in a folder called Resources is the game's, whatever its folders are called.
    if (d.isDirectory()) { if (!skipped.has(d.name.toLowerCase()) || show(root, folder).split('/').includes('Resources')) yield* dataFiles(root, full, depth + 1) }
    else if (d.isFile() && (audio.test(d.name) || d.name.toLowerCase().endsWith('.json') && fs.statSync(full).size <= largest)) yield full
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

/** The folder that a path leads to, and a word to whoever gave it if there is none. */
function folderAt(directory) {
  if (typeof directory !== 'string' || !directory.trim()) fail('no-path', 'Pick the folder of a Static Void game.')
  const asked = path.resolve(directory)
  const there = stat(asked)
  if (!there) fail('missing', `There is no folder at ${asked}.`)
  if (!there.isDirectory()) fail('not-a-folder', `${asked} is a file. Pick the folder the game is in.`)
  return fs.realpathSync(asked)
}
/** Whether a folder says that it is a game. Whether that opens is another question. */
function isGame(folder) { try { return Boolean(manifestOf(folder)) } catch { return false } }

/** What Resources.Load calls a file: from the last folder of that name on, without how it ends. */
const resource = file => /^(?:.*\/)?Resources\/(.+)\.[^.]+$/.exec(file)?.[1]
/** Of a game's files, the sounds by what its data calls them: {file, not}, where not is why
 * nothing should name it, or undefined. */
function clipsIn(files) {
  const all = new Map(), alike = new Map()
  for (const file of files) {
    const name = audio.test(file) && resource(file)
    if (!name) continue
    // Unity makes no difference between large and small letters here.
    const one = name.toLowerCase()
    alike.set(one, [...alike.get(one) ?? [], file])
    if (!all.has(name)) all.set(name, {file})
  }
  for (const [name, clip] of all) {
    const files = alike.get(name.toLowerCase())
    if (files.length > 1) clip.not = `The game has ${files.length} sounds called ${name}, and any of them could be the one that is heard: ${files.join(', ')}. Give all but one of them another name.`
    else if (!played.test(clip.file)) clip.not = `Static Void can't play ${clip.file}. Make it a .wav, .ogg or .mp3 file.`
  }
  return all
}
/** The name that the game's own files have it by, of one that data says: Unity finds
 * `Feet/tap` as `feet/TAP` as well. Undefined if there is none; one of them if several are alike,
 * which none of them can be used for then. */
const alike = (names, said) => { const all = [...names], one = said.toLowerCase(); return all.includes(said) ? said : all.find(name => name.toLowerCase() === one) }
/** The sounds of an opened game, as `clipsIn` has them. */
const soundsOf = project => clipsIn([...dataFiles(project.root)].map(full => show(project.root, full)))

/** Opens a game's directory, or throws a ProjectError that says what is wrong with it.
 * Reads only. Files are given both as they stand in the game and in full. */
function openProject(directory) {
  const root = folderAt(directory)
  let manifestFile
  try { manifestFile = manifestOf(root) }
  catch (error) { if (error instanceof ProjectError) throw error; fail('unreadable', `${root} can't be read.`) }
  const manifest = readJson(manifestFile, show(root, manifestFile))
  if (!isObject(manifest)) fail('bad-manifest', `${show(root, manifestFile)} must be a JSON object.`)
  const files = rolesOf(root, manifestFile, manifest)

  // Which kinds can be saved is for the engine to say, not for a game.
  const {documents, types: kinds} = typesOf(root, manifest), types = {documents, types: kinds.map(t => ({...t, saves: saves(t.id)}))}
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
  const sounds = []
  for (const full of dataFiles(root)) {
    const file = show(root, full)
    if (audio.test(file)) { sounds.push(file); continue }
    if (taken.has(file) || full === manifestFile || file === manifest.types) continue
    let data
    try { data = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '')) }
    catch (error) { problems.push({file, problem: `isn't valid JSON: ${error.message}`}); continue }
    const document = kindOf(data, documents)
    if (document) found.push({document, file})
  }
  // What a record can name, and by name why not what else there is.
  const clips = [...clipsIn(sounds)], assets = {sound: clips.filter(([, c]) => !c.not).map(([name]) => name)}
  const unusable = {sound: Object.fromEntries(clips.filter(([, c]) => c.not).map(([name, c]) => [name, c.not]))}
  const {authored, generated} = ownersOf(root, manifestFile, manifest, found, types)
  return {root, name: titleOf(root, manifest), manifest: show(root, manifestFile), files,
    paths: Object.fromEntries(roles.map(r => [r, path.join(root, files[r])])), documents: found, types, assets, unusable, authored, generated, problems}
}

module.exports = {registry, openProject, soundsOf, alike, folderAt, isGame, ProjectError, kindOf, MANIFEST, PIN}
