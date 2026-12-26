'use strict'
// Puts everything that the desktop app runs in one new folder, which
// needs nothing else but Electron: no engine checkout, Node, npm or SDK.
//   node packaging/static-void/lay-out.cjs EDITOR_BUILD PLAYER_WEB SERVER TYPESCRIPT OUT
//   EDITOR_BUILD, PLAYER_WEB and SERVER: as for build.sh; TYPESCRIPT: the unpacked package
// SpacetimeDB, which is another one for each system, build.sh puts there.
const fs = require('node:fs')
const path = require('node:path')
const {sources} = require('../../network/world/stage.cjs')
const {needs} = require('../../telemetry/editing.cjs')

const root = path.join(__dirname, '../..')
const wanted = require('../../network/world/package.json')

/** The files of the engine, by where they are in it and in the app. */
function engineFiles() {
  const project = fs.readdirSync(path.join(root, 'project')).filter(f => f.endsWith('.cjs') && !['test.cjs', 'play.cjs'].includes(f))
  return [...[...project, 'resource-types.json', 'app/index.html', 'app/page.js'].map(f => 'project/' + f),
    // What the check of a save makes a server of, and what plays a game with the one that is built. The rules are the game's own.
    ...[...sources.filter(f => f !== 'rules').map(f => f + '.ts'), 'stage.cjs', 'test-module.cjs', 'any-game.cjs'].map(f => 'network/world/' + f), ...needs]
}

/** What is in a folder, as paths in it. */
const within = dir => fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(d => d.isFile()).map(d => path.relative(dir, path.join(d.parentPath, d.name)))
const read = file => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }

function layOut(out, {build, web, server, typescript, version = wanted.dependencies.typescript}) {
  const module = JSON.parse(fs.readFileSync(path.join(typescript, 'package.json'), 'utf8'))
  if (module.name !== 'typescript' || module.version !== version) throw Error(`Static Void needs typescript ${version}, as the world server does, and ${typescript} is ${module.name} ${module.version}.`)
  // Either could be a game's own, which would play that one whatever was opened.
  const player = path.join(web, 'game'), bundle = path.join(server, 'dist/bundle.js')
  if (!read(path.join(player, 'index.html')).includes('StaticVoidNetworkReady')) throw Error(`${web} isn't what tools/assemble-browser.mjs made of the player.`)
  if (fs.existsSync(path.join(player, 'project'))) throw Error(`The player in ${web} has a game in it.`)
  if (!read(bundle).includes('STATIC_VOID_GAME')) throw Error(`${server} isn't the world server for any game (STATIC_VOID_ANY_GAME=1 network/world/build.sh).`)
  const files = [
    ...['main.cjs', 'windows.cjs', 'begin.cjs', 'files.cjs', 'play.cjs', 'wait.html'].map(f => [path.join(__dirname, 'app', f), f]),
    ...['server.cjs', 'address.cjs', 'pages.cjs', 'telemetry.cjs', 'preload.cjs'].map(f => [path.join(__dirname, '../desktop/app', f), f]),
    ...engineFiles().map(f => [path.join(root, f), f]),
    ...['out.loader.js', 'out.framework.js', 'out.data', 'out.wasm'].map(f => [path.join(build, 'Build', f), 'editor/Build/' + f]),
    ...within(player).map(f => [path.join(player, f), path.join('player', f)]), [bundle, 'module.js'],
    ...['package.json', 'lib/typescript.js', 'LICENSE.txt', 'ThirdPartyNoticeText.txt'].map(f => [path.join(typescript, f), 'node_modules/typescript/' + f]),
  ]
  const missing = files.map(([from]) => from).filter(f => !fs.existsSync(f))
  if (missing.length) throw Error('Missing ' + missing.join(', '))
  fs.mkdirSync(out) // a new one, so nothing else gets into the app
  for (const [from, to] of files) { fs.mkdirSync(path.dirname(path.join(out, to)), {recursive: true}); fs.copyFileSync(from, path.join(out, to)) }
  const engine = JSON.parse(fs.readFileSync(path.join(root, 'Packages/com.brooswit.staticvoid/package.json'), 'utf8'))
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({name: 'static-void', productName: 'Static Void', version: engine.version,
    main: 'main.cjs', private: true, dependencies: {typescript: version}}, null, 2) + '\n')
}

module.exports = {layOut}

if (require.main === module) {
  const [build, web, server, typescript, out, more] = process.argv.slice(2).map(p => path.resolve(p))
  if (!out || more) { console.error('Usage: node packaging/static-void/lay-out.cjs EDITOR_BUILD PLAYER_WEB SERVER TYPESCRIPT OUT'); process.exitCode = 2 }
  else try { layOut(out, {build, web, server, typescript}) } catch (error) { console.error(error.message); process.exitCode = 1 }
}
