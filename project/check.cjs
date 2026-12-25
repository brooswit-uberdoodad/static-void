'use strict'
// Whether the engine takes a game as it stands: its data and rules are put
// through what the world server itself does with them as it starts, by the same
// code, with no server, build or network. The error is the server's own.
//   node project/check.cjs DIRECTORY        (needs typescript, as the server's tests do)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {openProject} = require('./open.cjs')

const server = path.join(__dirname, '../network/world')

/** Writes the server for a game into an empty folder: src as a build has it, check as JavaScript. */
function prepare(out, paths) {
  const ts = require('typescript')
  const {stage} = require(path.join(server, 'stage.cjs'))
  const {hash} = stage(out, {rules: paths.rules, world: paths.world, catalog: paths.tiles})
  const src = path.join(out, 'src'), js = path.join(out, 'check')
  fs.mkdirSync(js)
  fs.writeFileSync(path.join(js, 'package.json'), '{"type":"commonjs"}\n')
  for (const name of fs.readdirSync(src)) if (name !== 'index.ts')
    fs.writeFileSync(path.join(js, name.replace(/\.ts$/, '.js')), ts.transpileModule(fs.readFileSync(path.join(src, name), 'utf8'),
      {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}}).outputText)
  return hash
}

/** Checks an opened game. instead: other files in place of its own tiles, world
 * or rules, to check an edit before it is saved. {ok, problem?, hash}: hash is the
 * one the server and the game compare their tiles by. */
function check(project, instead = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'static-void-check-'))
  try {
    // In a process of its own: a game's rules are code, and none of it is to stay.
    const run = spawnSync(process.execPath, [__filename, '--load', out], {encoding: 'utf8', maxBuffer: 16 << 20, timeout: 120_000,
      input: JSON.stringify({...project.paths, ...instead}), env: {...process.env, ELECTRON_RUN_AS_NODE: '1'}})
    const last = (run.stdout ?? '').trim().split('\n').at(-1)
    try { return JSON.parse(last) } catch { return {ok: false, problem: run.error?.message ?? (run.stderr.trim().split('\n').at(-1) || 'The check stopped.')} }
  } finally { fs.rmSync(out, {recursive: true, force: true}) }
}

module.exports = {check, prepare}

if (require.main === module) {
  if (process.argv[2] === '--load') {
    const out = process.argv[3], answer = result => console.log('\n' + JSON.stringify(result))
    try {
      const hash = prepare(out, JSON.parse(fs.readFileSync(0, 'utf8')))
      require(path.join(server, 'test-module.cjs'))(out)
      answer({ok: true, hash})
    } catch (error) { answer({ok: false, problem: error.message}) }
  } else if (process.argv.length !== 3) { console.error('Usage: node project/check.cjs DIRECTORY'); process.exitCode = 2 }
  else try {
    const project = openProject(process.argv[2]), result = check(project)
    console.log(result.ok ? `${project.name}: the engine takes it. Tiles ${result.hash}` : `${project.name}: ${result.problem}`)
    process.exitCode = result.ok ? 0 : 1
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
