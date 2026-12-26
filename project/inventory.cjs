'use strict'
// What data a game has, by kind: how many of each there are, which the editor
// has a form for, and anything that no kind covers yet, so that nothing in a
// game's data goes unseen. As a table for people:
//   node project/inventory.cjs DIRECTORY
const fs = require('node:fs')
const path = require('node:path')
const {openProject} = require('./open.cjs')
const {ownership} = require('./ownership.cjs')

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
/** The values at a path, where '*' is every entry of a list or a map. */
function valuesAt(data, at) {
  let now = [data]
  for (const step of at) now = now.flatMap(v => step === '*' ? (v && typeof v === 'object' ? Object.values(v) : [])
    : isObject(v) && Object.hasOwn(v, step) ? [v[step]] : [])
  return now
}
/** The records of a kind in a document, each with the key it goes by. Where a kind
 * is in the records of another (tilesets/x/tiles), also place, which of those that
 * is, and home, that record: only there is a key for one alone. */
function keyedRecordsOf(type, data) {
  let homes = [[[], data]]
  const at = type.at.slice(), last = type.shape === 'record' ? [] : [at.pop()]
  for (const step of at) homes = homes.flatMap(([place, v]) => step === '*' ? (v && typeof v === 'object' ? Object.entries(v).map(([k, e]) => [[...place, k], e]) : [])
    : isObject(v) && Object.hasOwn(v, step) ? [[place, v[step]]] : [])
  return homes.flatMap(([place, home]) => valuesAt(home, last).flatMap(v =>
    type.shape === 'list' ? (Array.isArray(v) ? v.map((record, i) => ({key: type.key ? record?.[type.key] : i, record})) : [])
      : type.shape === 'map' ? (isObject(v) ? Object.entries(v).map(([key, record]) => ({key, record})) : [])
        : isObject(v) && type.keys.some(k => Object.hasOwn(v, k)) ? [{key: '', record: v}] : [])
    .map(r => place.length ? {...r, place: JSON.stringify(place), home} : r))
}
const recordsOf = (type, data) => keyedRecordsOf(type, data).map(r => r.record)

/** How many of some records each owner has, by what the game says (ownership.cjs). */
function ownersOf(whose, file, type, keyed) {
  const all = new Map(), add = o => { const k = JSON.stringify(o); all.set(k, (all.get(k) ?? 0) + 1) }
  for (const {key} of keyed) {
    const {owner, by, from, fields} = whose(file, type.id, key)
    add({owner, by, from})
    for (const f of fields) add({owner: 'script', by: f.by, from: f.from, fields: f.names})
  }
  return [...all].map(([k, records]) => ({...JSON.parse(k), records}))
}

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
  const project = openProject(directory), whose = ownership(project), rows = [], uncovered = [], stale = []
  for (const {document, file} of project.documents) {
    const data = JSON.parse(fs.readFileSync(path.join(project.root, file), 'utf8').replace(/^\uFEFF/, ''))
    const types = project.types.types.filter(t => t.document === document), kind = project.types.documents.find(d => d.id === document)
    for (const type of types) {
      const keyed = keyedRecordsOf(type, data), records = keyed.map(r => r.record), keys = new Set(keyed.map(r => String(r.key)))
      for (const g of project.generated) if (g.file === file && g.type === type.id) stale.push(...(g.keys ?? []).filter(k => !keys.has(String(k))).map(key => ({file, type: type.id, key, by: g.by})))
      if (!records.length) continue
      const known = type.fields && !type.body && new Set(type.fields.map(f => f.key))
      const undescribed = of => known ? [...new Set(of.flatMap(r => isObject(r) ? Object.keys(r) : []))]
        .filter(k => !known.has(k) && !(type.shape === 'record' && !type.keys.includes(k))) : []
      // A script may write more into its records than a form has: nobody edits those by hand.
      const unknown = undescribed(records), byHand = undescribed(keyed.filter(r => whose(file, type.id, r.key).owner !== 'script').map(r => r.record))
      rows.push({type: type.id, label: type.label, file, records: records.length,
        form: kind.readOnly ? 'read only' : type.fields ? 'described' : 'plain', view: type.view ?? '', saves: type.saves, unknown, byHand, owners: ownersOf(whose, file, type, keyed)})
    }
    uncovered.push(...strays(types, data).map(at => ({file, at})))
  }
  return {project, rows, uncovered, stale, unknown: neighbours(project)}
}

/** Data files that lie with the ones that were recognized, but are of no kind the engine or the game describes. */
function neighbours({root, documents, manifest, files, types}) {
  const taken = new Set([manifest, ...documents.map(d => d.file)])
  const folders = new Set(documents.filter(d => d.file !== files.world).map(d => path.posix.dirname(d.file)).filter(f => f !== '.'))
  return [...folders].flatMap(f => fs.readdirSync(path.join(root, f)).filter(n => n.toLowerCase().endsWith('.json')).map(n => `${f}/${n}`))
    .filter(f => !taken.has(f)).sort()
}

const spoken = o => ({people: 'by hand', unknown: 'not said, so read only', elsewhere: 'read only'}[o.owner] ?? `${o.fields ? o.fields.join(', ') + ' ' : ''}by ${o.by}${o.from ? ` from ${o.from}` : ''}`) + ` (${o.records})`

module.exports = {inventory, recordsOf, keyedRecordsOf, valuesAt}

if (require.main === module) {
  if (process.argv.length !== 3) { console.error('Usage: node project/inventory.cjs DIRECTORY'); process.exit(2) }
  try {
    const {project, rows, uncovered, stale, unknown} = inventory(process.argv[2])
    console.log(`${project.name}: ${rows.reduce((n, r) => n + r.records, 0)} records of ${new Set(rows.map(r => r.type)).size} kinds in ${project.documents.length} files\n`)
    console.log('| Kind | Records | File | Form | Can be saved | Whose |\n| --- | --- | --- | --- | --- | --- |')
    for (const r of rows) console.log(`| ${r.label} | ${r.records} | ${r.file} | ${r.form}${r.view ? ', with a picture' : ''}${r.unknown.length ? `; not described: ${r.unknown.join(', ')}` : ''} | ${r.saves ? 'where it is by hand' : 'no'} | ${r.owners.map(spoken).join('; ')} |`)
    console.log(`| Rules | code | ${project.files.rules} | not data | no | |`)
    for (const u of uncovered) console.log(`\nNo kind covers ${u.at} in ${u.file}`)
    for (const u of unknown) console.log(`\nNo kind describes ${u}`)
    for (const s of stale) console.log(`\n${project.manifest} says ${s.by} makes ${s.type} ${s.key} in ${s.file}, and there is none`)
    for (const p of project.problems) console.log(`\n${p.file} ${p.problem}`)
    process.exitCode = uncovered.length || unknown.length || stale.length ? 1 : 0
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
