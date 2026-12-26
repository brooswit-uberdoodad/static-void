'use strict'
// Each way that a game's desktop app is put together starts with what is in its
// own folder: project/play.cjs, for any game's directory, and build.sh, for a
// game that is released. Needs typescript, as play.cjs does, and tar:
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node packaging/desktop/layout.test.cjs
// The builds, the downloads and Electron are stand-ins. No network.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {spawnSync} = require('node:child_process')
const {test, after} = require('node:test')
const {openProject} = require('../../project/open.cjs')
const {rulesOf} = require('../../project/check.cjs')
const {playable} = require('../../project/play.cjs')
const {pretend} = require('../../tools/authoring/pretend.cjs')

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sv-layout-')))
after(() => fs.rmSync(scratch, {recursive: true, force: true}))

/** Starts an app folder, with none of this process's settings or modules. */
function starts(app, env = {}) {
  const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(NODE_|STATIC_VOID_)/.test(name)))
  const {status, stdout, stderr} = spawnSync(process.execPath, [path.join(__dirname, 'start-check.cjs'), app], {cwd: os.tmpdir(), encoding: 'utf8', env: {...own, ...env}})
  assert.equal(status, 0, stderr)
  return {...JSON.parse(stdout), stderr}
}
function right(app) {
  // Off, and what isn't clear is off: it starts, hears of nothing and reaches nothing.
  assert.deepEqual(starts(app), {arguments: [], url: 'staticvoid://app/', reaches: false, stderr: ''})
  const unclear = starts(app, {STATIC_VOID_TELEMETRY: 'personal'})
  assert.deepEqual([unclear.arguments, unclear.reaches], [[], false])
  assert.match(unclear.stderr, /Telemetry stays off/)
  const on = starts(app, {STATIC_VOID_TELEMETRY: 'local'})
  assert.equal(on.reaches, true)
  assert.match(decodeURIComponent(on.arguments[0]), /^--static-void-telemetry=\{"mode":"local","endpoint":"http:\/\/127\.0\.0\.1:4318\/v1\/metrics"\}$/)
}

test('an app that project/play.cjs makes of a game\'s directory', () => {
  const folder = path.join(scratch, 'play'), out = path.join(folder, 'app')
  fs.mkdirSync(folder)
  const project = openProject(path.join(__dirname, '../../project/examples/pocket-yard'))
  playable(project, {...pretend(folder), out, trust: rulesOf(project).hash})
  right(out)
})

test('an app that build.sh packages', () => {
  const folder = path.join(scratch, 'build'), bin = path.join(folder, 'bin'), web = path.join(folder, 'web'), out = path.join(folder, 'a-game-linux-x64.tar.gz')
  fs.mkdirSync(bin, {recursive: true}); fs.mkdirSync(path.join(web, 'game'), {recursive: true})
  fs.writeFileSync(path.join(web, 'game/index.html'), 'a page'); fs.writeFileSync(path.join(folder, 'bundle.js'), 'a module')
  const stand = (name, text) => fs.writeFileSync(path.join(bin, name), '#!/usr/bin/env bash\nset -euo pipefail\n' + text, {mode: 0o755})
  // curl -fsSL --retry 3 -o FILE URL, and npx --yes @electron/packager@20 APP TITLE … --out DIR …
  stand('curl', 'd=$(mktemp -d); touch "$d/spacetimedb-standalone" "$d/spacetimedb-cli"; tar czf "$5" -C "$d" .; rm -r "$d"\n')
  stand('npx', 'app=$3; while [[ $1 != --out ]]; do shift; done; mkdir -p "$2/packed/resources"; cp -R "$app" "$2/packed/resources/app"\n')
  const run = (command, args) => { const {status, stderr} = spawnSync(command, args, {encoding: 'utf8', env: {...process.env, PATH: bin + path.delimiter + process.env.PATH}}); assert.equal(status, 0, stderr) }
  run('bash', [path.join(__dirname, 'build.sh'), 'linux', 'x64', web, path.join(folder, 'bundle.js'), out])
  run('tar', ['xzf', out, '-C', folder])
  right(path.join(folder, 'packed/resources/app'))
})
