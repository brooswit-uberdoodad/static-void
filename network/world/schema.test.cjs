// The tables a published database already has stay as they are, so a publish
// over it needs neither --delete-data nor a disconnect of everybody there: a
// changed table does, even for one more private column with a default. New state
// goes in a table of its own, keyed like the row it belongs to.
// fixtures/saved-schema.json has them as the last merged server does, column by
// column in order. Once a change with new tables is merged, --write adds those.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/schema.test.cjs [--write]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-')), file = path.join(__dirname, 'fixtures/saved-schema.json')
require('./stage.cjs').stage(out, {rules: path.join(__dirname, 'fixtures/item-rules.ts')})
// The module itself, with a server that only writes down how each table is declared.
const said = v => typeof v === 'function' ? v.said ?? 'function' : Array.isArray(v) ? '[' + v.map(said) + ']'
  : v && typeof v === 'object' ? '{' + Object.entries(v).map(([k, x]) => k + ':' + said(x)) + '}' : typeof v === 'bigint' ? v + 'n' : JSON.stringify(v)
const type = text => new Proxy(() => {}, {get: (_, name) => name === 'said' ? text : (...args) => type(text + '.' + String(name) + '(' + args.map(said) + ')')})
const tables = {}
const server = {
  t: type('t'), SenderError: Error, ScheduleAt: {interval: () => ({})},
  table(options, columns) {
    assert.ok(!(options.name in tables), options.name)
    tables[options.name] = {options: said(options), columns: Object.entries(columns).map(([name, of]) => name + ' ' + said(of).slice(2))}
    return {}
  },
  schema: () => new Proxy({}, {get: () => () => ({})})
}
const loaded = {}
const load = id => {
  if (id === 'spacetimedb/server') return server
  if (!loaded[id]) {
    loaded[id] = {}
    new Function('require', 'exports', ts.transpileModule(fs.readFileSync(path.join(out, 'src', id.slice(2) + '.ts'), 'utf8'),
      {compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}}).outputText)(load, loaded[id])
  }
  return loaded[id]
}
load('./index')
fs.rmSync(out, {recursive: true, force: true})
assert.ok(Object.keys(tables).length > 30)

if (process.argv[2] === '--write') fs.writeFileSync(file, JSON.stringify(tables, null, 1) + '\n')
const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
for (const [name, was] of Object.entries(saved)) assert.deepEqual(tables[name], was, name + ' is in every published database already: keep it, and give new state a table of its own')
const fresh = Object.keys(tables).filter(name => !(name in saved))
console.log('schema: ' + Object.keys(saved).length + ' published tables unchanged' + (fresh.length ? '; new: ' + fresh.join(', ') : ''))
