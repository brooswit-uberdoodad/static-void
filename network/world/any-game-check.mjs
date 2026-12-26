// The one world server for every game, for real: puts two games in front of the
// built bundle, publishes each into a SpacetimeDB of its own the way the desktop
// app does, and joins each as a player's client would. Then two whose rules
// can't run, which have to be refused and leave nothing behind.
//   node network/world/any-game-check.mjs BUILD OVERLAY
// BUILD: what `STATIC_VOID_ANY_GAME=1 network/world/build.sh BUILD` made.
// OVERLAY: what `node tools/build-network-overlay.mjs BUILD OVERLAY` made of it.
// SPACETIMEDB_283 and STATIC_VOID_SDK_ROOT as for build.sh. It runs the rules
// of the example game, and needs no Unity and nothing from the network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath, pathToFileURL} from 'node:url'

const [build, overlay] = process.argv.slice(2).map(p => path.resolve(p))
const {SPACETIMEDB_283: bin, STATIC_VOID_SDK_ROOT: sdk} = process.env
if (!build || !overlay || !bin || !sdk) throw Error('Usage: SPACETIMEDB_283=… STATIC_VOID_SDK_ROOT=… node network/world/any-game-check.mjs BUILD OVERLAY')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), load = createRequire(import.meta.url)
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'any-game-check-'))
// any-game.cjs finds typescript where its caller does, as in the app.
const {gameText} = (() => { process.env.NODE_PATH = sdk; load('node:module').Module._initPaths(); return load('./any-game.cjs') })()
const {openProject} = load(path.join(root, 'project/open.cjs')), {localServer} = load(path.join(root, 'packaging/desktop/app/server.cjs'))
const client = name => import(pathToFileURL(path.join(overlay, 'network/client', name + '.js')))
const {DbConnection} = await client('index'), {observeV1} = await client('observeV1')
const bundle = fs.readFileSync(path.join(build, 'dist/bundle.js'), 'utf8')

const freePort = () => new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const {port} = s.address(); s.close(() => resolve(port)) }) })
const taken = port => new Promise(resolve => { const s = net.createServer().once('error', () => resolve(true)).listen(port, '127.0.0.1', () => s.close(() => resolve(false))) })
const soon = (what, promise, seconds = 60) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(Error(`${what}: not within ${seconds} s`)), seconds * 1000).unref())])

/** Publishes a game's directory and gives what its first player sees on joining. */
async function played(name, dir, port) {
  const {paths} = openProject(dir), {hash, text} = gameText({rules: fs.readFileSync(paths.rules), world: fs.readFileSync(paths.world), catalog: fs.readFileSync(paths.tiles)})
  const module = path.join(scratch, name + '.js'), said = []
  fs.writeFileSync(module, text + bundle)
  const server = localServer({bin, module, worlds: path.join(scratch, 'worlds'), database: 'a-game', log: (...words) => said.push(words.join(' '))})
  port ??= await freePort()
  try {
    // One that doesn't start leaves nothing behind, before anybody stops it.
    await server.start('127.0.0.1', port).catch(async error => { assert.deepEqual([server.bind, await taken(port)], [undefined, false], error.message); throw error })
    let connection
    try {
      const frame = await soon('the ground around the player', new Promise((resolve, reject) => {
        connection = DbConnection.builder().withUri(`ws://127.0.0.1:${port}`).withDatabaseName('a-game')
          .onConnectError((_, error) => reject(error)).onDisconnect((_, error) => reject(error ?? Error('Disconnected')))
          .onConnect(async made => {
            try {
              await made.reducers.joinRoomV1({roomId: 'alpha', intent: 'host'})
              observeV1(made, 'alpha', text => resolve(JSON.parse(text)), () => reject(Error('The player was let go')))
            } catch (error) { reject(error) }
          }).build()
      }))
      const players = await soon('the player', new Promise((resolve, reject) => {
        const seen = () => { const all = [...connection.db.playersInMyRoom.iter()]; if (all.length) resolve(all) }
        connection.db.playersInMyRoom.onInsert(seen)
        connection.subscriptionBuilder().onApplied(seen).onError(() => reject(Error('The players can\'t be seen'))).subscribe(['SELECT * FROM players_in_my_room'])
      }))
      return {hash, frame, health: players.map(p => p.health)}
    } finally { connection?.disconnect() }
  } catch (error) { throw Error(`${name}: ${error.message}\n${said.join('\n')}`, {cause: error}) } finally { await server.stop() }
}

try {
  const yard = path.join(root, 'project/examples/pocket-yard'), other = path.join(scratch, 'other yard')
  fs.cpSync(yard, other, {recursive: true})
  // Other rules than the first: what a player can take is theirs to say.
  const rules = (dir, was, now) => {
    const at = openProject(dir).paths.rules, text = fs.readFileSync(at, 'utf8')
    assert(text.includes(was))
    fs.writeFileSync(at, text.replace(was, now))
  }
  rules(other, 'initialPlayerHealth = 3', 'initialPlayerHealth = 7')
  const broken = [['throws', 'export const turnMicros', 'throw Error("not today");\nexport const turnMicros', /not today/],
    ['lacks', 'export function entityStep', 'function entityStep', /entityStep has to be a function/]]
  const change = (file, edit) => { const at = path.join(other, 'data', file), it = JSON.parse(fs.readFileSync(at)); edit(it); fs.writeFileSync(at, JSON.stringify(it, null, 2)) }
  change('world.json', world => { world.seeds = [23, 29]; world.terrain.amplitude = 5 })
  change('tiles.json', tiles => { tiles.definitions[0].rgb = 0x123456 })
  const [a, b] = await Promise.all([played('pocket-yard', yard), played('other-yard', other)])
  for (const {hash, frame} of [a, b]) {
    assert.equal(frame.chunks.length, 9)
    // The player refuses ground that was made of other tiles than it has.
    for (const chunk of frame.chunks) assert.equal(chunk.catalog, hash)
  }
  assert.notEqual(a.hash, b.hash)
  const ground = ({frame}) => JSON.stringify(frame.chunks.map(({catalog, seed, roomId, ...rest}) => rest).sort((p, q) => p.cx - q.cx || p.cz - q.cz))
  assert.notEqual(ground(a), ground(b))
  assert.deepEqual([a.health, b.health], [[3], [7]])
  console.log('PASS one server build plays two games, each on its own ground and tiles and by its own rules')
  await Promise.all(broken.map(async ([name, was, now, why], i) => {
    const dir = path.join(scratch, name)
    fs.cpSync(yard, dir, {recursive: true})
    rules(dir, was, now)
    const port = await freePort()
    await assert.rejects(played(name, dir, port), error => { console.log(error.message.split('\n').slice(0, 8).join('\n')); return why.test(error.message) && /Could not set up the local world/.test(error.message) })
    // Once they are right the game plays, on the same port.
    rules(dir, now, was)
    rules(dir, 'initialPlayerHealth = 3', `initialPlayerHealth = ${4 + i}`)
    assert.deepEqual((await played(name, dir, port)).health, [4 + i])
  }))
  console.log('PASS rules that can\'t run are refused, it says why and leaves no server, and once they are right the game plays')
} finally { fs.rmSync(scratch, {recursive: true, force: true}) }
process.exit()
