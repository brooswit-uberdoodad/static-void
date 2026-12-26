'use strict'
// Puts everything that the desktop app runs in one new folder, which
// needs nothing else but Electron: no engine checkout, Node, npm or SDK.
//   node packaging/static-void/lay-out.cjs EDITOR_BUILD TYPESCRIPT OUT
//   EDITOR_BUILD: what tools/build-editor.sh built (…/unity/out); TYPESCRIPT: the unpacked package
const fs = require('node:fs')
const path = require('node:path')
const {sources} = require('../../network/world/stage.cjs')

const root = path.join(__dirname, '../..')
const wanted = require('../../network/world/package.json')

/** The files of the engine, by where they are in it and in the app. */
function engineFiles() {
  const project = fs.readdirSync(path.join(root, 'project')).filter(f => f.endsWith('.cjs') && !['test.cjs', 'play.cjs'].includes(f))
  return [...[...project, 'resource-types.json', 'app/index.html', 'app/page.js'].map(f => 'project/' + f),
    // What the check of a save makes a server of. The rules are the game's own.
    ...[...sources.filter(f => f !== 'rules').map(f => f + '.ts'), 'stage.cjs', 'test-module.cjs'].map(f => 'network/world/' + f)]
}

function layOut(out, {build, typescript, version = wanted.dependencies.typescript}) {
  const module = JSON.parse(fs.readFileSync(path.join(typescript, 'package.json'), 'utf8'))
  if (module.name !== 'typescript' || module.version !== version) throw Error(`Static Void needs typescript ${version}, as the world server does, and ${typescript} is ${module.name} ${module.version}.`)
  const files = [
    ...['main.cjs', 'windows.cjs', 'begin.cjs', 'files.cjs'].map(f => [path.join(__dirname, 'app', f), f]),
    ...engineFiles().map(f => [path.join(root, f), f]),
    ...['out.loader.js', 'out.framework.js', 'out.data', 'out.wasm'].map(f => [path.join(build, 'Build', f), 'editor/Build/' + f]),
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
  const [build, typescript, out, more] = process.argv.slice(2)
  if (!out || more) { console.error('Usage: node packaging/static-void/lay-out.cjs EDITOR_BUILD TYPESCRIPT OUT'); process.exitCode = 2 }
  else try { layOut(path.resolve(out), {build: path.resolve(build), typescript: path.resolve(typescript)}) } catch (error) { console.error(error.message); process.exitCode = 1 }
}
