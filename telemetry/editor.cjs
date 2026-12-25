'use strict'
// Times what the editor has today, on real games, with the hook it is to call:
// opening a game's directory (mount), reading its records (load) and the engine's
// own check of it (validate). Nothing here writes to a game.
//
//   node telemetry/editor.cjs [--rounds 5] [--trust-rules] DIRECTORY…
//
// The check RUNS THE GAME'S RULES (see project/check.cjs), so it is left out unless
// you say that you trust them; it needs typescript. The figures go to a collector in
// this process, over a real local connection, and nowhere else.
const {createHash} = require('node:crypto')
const fs = require('node:fs'), path = require('node:path')
const {openProject} = require('../project/open.cjs')
const {inventory} = require('../project/inventory.cjs')
const {check, rulesOf} = require('../project/check.cjs')
const {collector, show} = require('./collector.cjs')
const {probes} = require('./probe.cjs')

const contents = project => {
  const hash = createHash('sha256')
  for (const file of [...new Set([...Object.values(project.files), ...project.documents.map(d => d.file)])].sort()) hash.update(file).update(fs.readFileSync(path.join(project.root, file)))
  return hash.digest('hex')
}

async function main(args) {
  const o = {rounds: 5, trust: false}, directories = []
  for (let i = 0; i < args.length; i++) args[i] === '--trust-rules' ? o.trust = true : args[i] === '--rounds' ? o.rounds = +args[++i] : directories.push(args[i])
  if (!directories.length || !(o.rounds > 0)) throw Error('Usage: node telemetry/editor.cjs [--rounds 5] [--trust-rules] DIRECTORY…')
  for (const directory of directories) {
    const got = collector(), port = await got.listen(0)
    try {
      const hooks = probes({mode: 'local', endpoint: `http://127.0.0.1:${port}/v1/metrics`})
      const before = contents(openProject(directory))
      let project, records
      for (let i = 0; i < o.rounds; i++) {
        project = hooks.time('sv.editor.mount', () => openProject(directory))
        records = hooks.time('sv.editor.load', () => inventory(directory)).rows.reduce((n, r) => n + r.records, 0)
        if (!o.trust) continue
        const {ok, problem} = hooks.time('sv.editor.validate', () => check(project, {trust: rulesOf(project).hash}))
        if (!ok) throw Error(`${project.name}: ${problem}`)
      }
      await hooks.stop()
      if (contents(openProject(directory)) !== before) throw Error(`${project.name} changed on disk meanwhile`)
      await got.close()
      const about = got.about()
      if (about.batches !== 1 || JSON.stringify(about).includes(path.basename(project.root))) throw Error('the figures did not arrive, or a name came with them')
      console.log(`${project.name}: ${records} records in ${project.documents.length} files, ${o.rounds} times, its files as they were${o.trust ? '' : '; not checked, since its rules are not trusted'}`)
      console.log(show(about))
    } finally { await got.close() }
  }
}
module.exports = {main}
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
