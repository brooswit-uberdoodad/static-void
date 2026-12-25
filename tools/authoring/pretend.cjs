'use strict'
// What project/play.cjs makes, without what it needs a server's build and Unity
// for: a stand-in for the built player, and for the two steps that build the
// server and its client. All else is as it is, the last step too, which puts
// the page together.
//   node tools/authoring/pretend.cjs GAME COMMAND...   gives COMMAND the page of a copy of it, and its tiles (PlayCheck.cs)
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {spawn, spawnSync} = require('node:child_process')

const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text) }

/** What playable (play.cjs) wants besides a game, in a folder that is there. seen gets what each step was given. */
function pretend(folder, seen = []) {
  const player = path.join(folder, 'player'), spacetime = path.join(folder, 'spacetime')
  const assets = fs.readFileSync(path.join(__dirname, '../assemble-browser.mjs'), 'utf8').match(/const paths=(\[[^\]]*\])/)[1]
  for (const file of JSON.parse(assets)) if (!file.includes('StaticVoidNetwork/')) write(path.join(player, file), 'the ' + file)
  write(path.join(player, 'index.html'), '<body><script>\nvar script = document.createElement("script");\n</script></body>')
  for (const name of ['spacetimedb-standalone', 'spacetimedb-cli']) write(path.join(spacetime, name), 'the ' + name)
  const step = (command, args, env = {}) => {
    const [script, ...rest] = args, name = path.basename(script)
    seen.push(name)
    if (name === 'build.sh') {
      const {STATIC_VOID_RULES: rules, STATIC_VOID_WORLD: world, STATIC_VOID_CATALOG: tiles} = env
      for (const file of [rules, world, tiles]) if (!path.isAbsolute(file) || fs.realpathSync(file) !== file || !fs.lstatSync(file).isFile()) throw Error('the build takes plain files only: ' + file)
      write(path.join(rest[0], 'dist/bundle.js'), JSON.stringify([rules, world, tiles].map(digest)))
    } else if (name === 'build-network-overlay.mjs') {
      const client = ['network/client/index.js', 'network/client/unity-bridge-adapter.js']
      for (const file of [...client, 'StaticVoidNetworkLoader.mjs', ...['base64-js', 'index.browser', 'safe-stable-stringify'].map(f => `vendor/spacetimedb-2.8.3/${f}.mjs`)]) write(path.join(rest[1], file), 'the ' + file)
      write(path.join(rest[1], 'StaticVoidNetworkOverlay.json'), JSON.stringify({client}))
    } else {
      const {status, stderr} = spawnSync(command, args, {encoding: 'utf8'})
      if (status) throw Error(stderr)
    }
  }
  return {player, spacetime, step}
}
module.exports = {pretend, digest}

if (require.main === module) {
  const {openProject} = require('../../project/open.cjs')
  const {rulesOf} = require('../../project/check.cjs')
  const {copyProject} = require('../../project/save.cjs')
  const {playable} = require('../../project/play.cjs')
  const [game, command, ...args] = process.argv.slice(2), scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-pretend-')))
  let server
  const end = code => { server?.close(); fs.rmSync(scratch, {recursive: true, force: true}); process.exitCode = code }
  try {
    const project = copyProject(openProject(game), path.join(scratch, 'copy'))
    const {app} = playable(project, {...pretend(scratch), out: path.join(scratch, 'app'), trust: rulesOf(project).hash})
    const web = path.join(app, 'web')
    server = http.createServer((request, response) => {
      const file = path.join(web, new URL(request.url, 'http://x').pathname)
      if (!fs.existsSync(file)) { response.writeHead(404); return response.end('not here') }
      response.end(fs.readFileSync(file))
    }).listen(0, '127.0.0.1', () => spawn(command, [...args, `http://127.0.0.1:${server.address().port}/index.html`, project.paths.tiles], {stdio: 'inherit'}).on('exit', end))
  } catch (error) { console.error(error); end(1) }
}
