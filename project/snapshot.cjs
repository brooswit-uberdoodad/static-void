'use strict'
// A game's data as it is now, taken once: for playing it, whatever happens to
// its files meanwhile. The player (Packages/com.brooswit.staticvoid.player) reads
// it beside its page, in project/; the world server is made of the same.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {ProjectError, soundsOf, alike} = require('./open.cjs')
const {check, rulesOf} = require('./check.cjs')
const {readDocument} = require('./save.cjs')

const fail = (code, message) => { throw new ProjectError(code, message) }
// What the player installs besides the tiles (GamePlayer.cs), where a game has one file of it. In
// the listing each is named as a field of C# can be.
const sounds = ['movement-sounds', 'combat-sounds', 'gear-sounds', 'use-sounds']
const besides = ['characters', 'items', ...sounds]
// And those of which it takes any number: the lists of playtest goals, to pick from.
const several = ['goals']

/** The clips that a file of sounds names, as far as it is one. */
function clipsIn(text) {
  const rows = JSON.parse(text).sounds
  return (Array.isArray(rows) ? rows : []).flatMap(row => Array.isArray(row?.clips) ? row.clips : []).filter(name => typeof name === 'string' && name)
}

/** Takes an opened game into a folder that is there and empty: rules.ts and
 * world.json, which with the tiles make its server, and in project/ what its
 * player reads. Gives where rules, world and tiles are in it, rulesHash, left
 * (what the player doesn't get), and checked(trust), which runs the rules. */
function snapshot(project, folder) {
  if (project.problems.length) fail('problems', `${project.problems[0].file}: ${project.problems[0].problem}`)
  const read = file => {
    const text = readDocument(project, file)
    // The page would leave it out, and have other tiles than the server.
    if (text.startsWith('\uFEFF')) fail('not-text', `${file} starts with a byte order mark.`)
    return text
  }
  const own = rulesOf(project), at = name => path.join(folder, name), paths = {rules: at('rules.ts'), world: at('world.json'), tiles: at('project/tiles.json')}
  const world = read(project.files.world), shown = {tiles: read(project.files.tiles)}, left = []
  const listing = {tiles: 'tiles.json'}
  for (const kind of besides) {
    const files = project.documents.filter(d => d.document === kind).map(d => d.file)
    if (files.length === 1) { shown[kind] = read(files[0]); listing[kind.replace('-s', 'S')] = kind + '.json' }
    else if (files.length) left.push(`${kind}: ${files.join(', ')} (it takes one file)`)
  }
  for (const kind of several) project.documents.filter(d => d.document === kind).forEach(({file}, i) => {
    shown[`${kind}-${i + 1}`] = read(file)
    listing[kind] = [...listing[kind] ?? [], `${kind}-${i + 1}.json`]
  })
  // The clips that its sounds name, each under a name that can be asked for whatever its own is.
  // One that can't be played is in the listing without a file: the player says so.
  const clips = [], named = new Set(sounds.filter(kind => shown[kind]).flatMap(kind => clipsIn(shown[kind])))
  const files = named.size ? soundsOf(project) : new Map()
  for (const name of named) {
    // Under the name that the data says, which the engine asks for.
    const {file, not = file ? undefined : 'There is no such file.'} = files.get(alike(files.keys(), name)) ?? {}
    if (!not) clips.push({name, file: `sounds/${clips.length + 1}${path.extname(file).toLowerCase()}`, bytes: fs.readFileSync(path.join(project.root, file))})
    else { left.push(`the clip ${name}: ${not}`); clips.push({name}) }
  }
  if (clips.length) listing.clips = clips.map(({name, file}) => ({name, file}))
  // Which game this is, as it is: another as soon as anything of it is.
  const version = createHash('sha256').update(JSON.stringify([own.hash, world, listing, shown, clips.map(c => c.bytes && createHash('sha256').update(c.bytes).digest('hex'))])).digest('hex').slice(0, 12)
  fs.writeFileSync(paths.rules, own.bytes)
  fs.writeFileSync(paths.world, world)
  fs.mkdirSync(at('project'))
  for (const [kind, text] of Object.entries(shown)) fs.writeFileSync(at(`project/${kind}.json`), text)
  if (clips.length) fs.mkdirSync(at('project/sounds'))
  for (const {file, bytes} of clips) if (file) fs.writeFileSync(at('project/' + file), bytes)
  fs.writeFileSync(at('project/game.json'), JSON.stringify({format: 1, version, ...listing}) + '\n')
  return {
    ...paths, left, rulesHash: own.hash,
    /** Throws unless the engine takes the game as it was taken. trust: as for check. The hash is the
     * one that server and player compare their tiles by. */
    checked(trust) {
      const {ok, problem, hash} = check({...project, paths: {...project.paths, ...paths}}, {trust})
      if (!ok) fail('refused', `The engine doesn't take ${project.name}: ${problem}`)
      if (hash !== createHash('sha256').update(shown.tiles).digest('hex')) fail('build', 'The server would have other tiles than the game.')
      return hash
    },
  }
}

module.exports = {snapshot}
