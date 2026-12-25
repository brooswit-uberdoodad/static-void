'use strict'
// What data a game has, by kind: how many of each there are, which the editor
// has a form for, and anything that no kind covers yet, so that nothing in a
// game's data goes unseen. As a table for people:
//   node project/inventory.cjs DIRECTORY
const fs = require('node:fs')
const path = require('node:path')
const {openProject} = require('./open.cjs')

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
/** The values at a path, where '*' is every entry of a list or a map. */
function valuesAt(data, at) {
  let now = [data]
  for (const step of at) now = now.flatMap(v => step === '*' ? (v && typeof v === 'object' ? Object.values(v) : [])
    : isObject(v) && Object.hasOwn(v, step) ? [v[step]] : [])
  return now
}
/** The records of a kind in a document. */
const recordsOf = (type, data) => valuesAt(data, type.at).flatMap(v =>
  type.shape === 'list' ? (Array.isArray(v) ? v : []) : type.shape === 'map' ? (isObject(v) ? Object.values(v) : [])
    : isObject(v) && type.keys.some(k => Object.hasOwn(v, k)) ? [v] : [])

/** Keys of a document that no kind reaches. */
function strays(types, data) {
  const holders = new Map([['[]', {at: [], keys: new Set(['format'])}]]) // every document may say its format
  const holder = at => { const k = JSON.stringify(at); if (!holders.has(k)) holders.set(k, {at, keys: new Set()}); return holders.get(k).keys }
  for (const t of types) {
    for (let i = 0; i < t.at.length && !t.at.slice(0, i).includes('*'); i++) if (t.at[i] !== '*') holder(t.at.slice(0, i)).add(t.at[i])
    if (t.shape === 'record') for (const k of t.keys) holder(t.at).add(k)
  }
  // A path that goes on inside a kind's own records is that kind's to show.
  return [...holders.values()].filter(h => !types.some(t => t.shape === 'map' && t.at.length < h.at.length && t.at.every((s, i) => s === h.at[i])))
    .flatMap(h => valuesAt(data, h.at).filter(isObject).flatMap(v => Object.keys(v).filter(k => !h.keys.has(k)).map(k => [...h.at, k].join('.'))))
}

function inventory(directory) {
  const project = openProject(directory), rows = [], uncovered = []
  for (const {document, file} of project.documents) {
    const data = JSON.parse(fs.readFileSync(path.join(project.root, file), 'utf8').replace(/^\uFEFF/, ''))
    const types = project.types.types.filter(t => t.document === document), kind = project.types.documents.find(d => d.id === document)
    for (const type of types) {
      const records = recordsOf(type, data)
      if (!records.length) continue
      const known = type.fields && new Set(type.fields.map(f => f.key))
      const unknown = known ? [...new Set(records.flatMap(r => isObject(r) ? Object.keys(r) : []))]
        .filter(k => !known.has(k) && !(type.shape === 'record' && !type.keys.includes(k))) : []
      rows.push({type: type.id, label: type.label, file, records: records.length,
        form: kind.readOnly ? 'read only' : type.fields ? 'described' : 'plain', view: type.view ?? '', unknown,
        generated: project.generated.filter(g => g.file === file && (!g.type || g.type === type.id))
          .map(g => ({by: g.by, records: g.keys ? records.filter(r => g.keys.includes(r[type.key])).length : records.length}))})
    }
    uncovered.push(...strays(types, data).map(at => ({file, at})))
  }
  return {project, rows, uncovered, unknown: neighbours(project)}
}

/** Data files that lie with the ones that were recognized, but are of no kind the engine or the game describes. */
function neighbours({root, documents, manifest, files, types}) {
  const taken = new Set([manifest, ...documents.map(d => d.file)])
  const folders = new Set(documents.filter(d => d.file !== files.world).map(d => path.posix.dirname(d.file)).filter(f => f !== '.'))
  return [...folders].flatMap(f => fs.readdirSync(path.join(root, f)).filter(n => n.toLowerCase().endsWith('.json')).map(n => `${f}/${n}`))
    .filter(f => !taken.has(f)).sort()
}

module.exports = {inventory, recordsOf, valuesAt}

if (require.main === module) {
  if (process.argv.length !== 3) { console.error('Usage: node project/inventory.cjs DIRECTORY'); process.exit(2) }
  try {
    const {project, rows, uncovered, unknown} = inventory(process.argv[2])
    console.log(`${project.name}: ${rows.reduce((n, r) => n + r.records, 0)} records of ${new Set(rows.map(r => r.type)).size} kinds in ${project.documents.length} files\n`)
    console.log('| Kind | Records | File | Form | Made by |\n| --- | --- | --- | --- | --- |')
    for (const r of rows) console.log(`| ${r.label} | ${r.records} | ${r.file} | ${r.form}${r.view ? ', with a picture' : ''}${r.unknown.length ? `; not described: ${r.unknown.join(', ')}` : ''} | ${r.generated.map(g => `${g.by} (${g.records})`).join(', ')} |`)
    console.log(`| Rules | code | ${project.files.rules} | not data | |`)
    for (const u of uncovered) console.log(`\nNo kind covers ${u.at} in ${u.file}`)
    for (const u of unknown) console.log(`\nNo kind describes ${u}`)
    for (const p of project.problems) console.log(`\n${p.file} ${p.problem}`)
    process.exitCode = uncovered.length || unknown.length ? 1 : 0
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
