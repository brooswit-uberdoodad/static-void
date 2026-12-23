// What a published database already has stays as it is, so a publish over it
// needs neither --delete-data nor --break-clients, which disconnects everybody
// there: a changed table does, even for one more private column with a default,
// and so does a view or a reducer that gives or takes something else. New state
// goes in a table of its own, keyed like the row it belongs to, and what clients
// are told of it in a view of its own.
// fixtures/saved-schema.json has every table, column by column in order, and
// fixtures/saved-calls.json every view and reducer, as the last merged server
// has them. A change with new ones adds them, and only them, with --write.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/schema.test.cjs [--write]
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-')), fixture = name => path.join(__dirname, 'fixtures/' + name + '.json')
require('./stage.cjs').stage(out, {rules: path.join(__dirname, 'fixtures/item-rules.ts')})
// The module itself, with a server that only writes down how each table, view and reducer is declared.
const said = v => typeof v === 'function' ? v.said ?? 'function' : Array.isArray(v) ? '[' + v.map(said) + ']'
  : v && typeof v === 'object' ? '{' + Object.entries(v).map(([k, x]) => k + ':' + said(x)) + '}' : typeof v === 'bigint' ? v + 'n' : JSON.stringify(v)
const type = text => new Proxy(() => {}, {get: (_, name) => name === 'said' ? text : (...args) => type(text + '.' + String(name) + '(' + args.map(said) + ')')})
const tables = {}, calls = {}
const declared = (kind, ...args) => ({kind, said: args.map(said).join(' ')})
const server = {
  t: type('t'), SenderError: Error, ScheduleAt: {interval: () => ({})},
  table(options, columns) {
    assert.ok(!(options.name in tables), options.name)
    tables[options.name] = {options: said(options), columns: Object.entries(columns).map(([name, of]) => name + ' ' + said(of).slice(2))}
    return {}
  },
  // Everything declared on it is called with what it takes and gives, and last what it does.
  schema: () => new Proxy({}, {get: (_, kind) => (...args) => declared(kind, ...args.slice(0, -1))})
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
for (const [name, of] of Object.entries(loaded['./index'])) if (typeof of?.kind === 'string') calls[name] = of.kind + ' ' + of.said
assert.ok(Object.keys(tables).length > 60 && Object.keys(calls).length > 60 && /my_sprint/.test(calls.mySprint) && /pace:t\.u32\(\)/.test(calls.mySprint))

const counts = []
for (const [file, what, now] of [['saved-schema', 'tables', tables], ['saved-calls', 'views and reducers', calls]]) {
  const saved = JSON.parse(fs.readFileSync(fixture(file), 'utf8'))
  for (const [name, was] of Object.entries(saved)) assert.deepEqual(now[name], was, name + ' is in every published database already: keep it, and give new state a table and a view of its own')
  const fresh = Object.keys(now).filter(name => !(name in saved))
  if (process.argv[2] === '--write') fs.writeFileSync(fixture(file), JSON.stringify({...saved, ...Object.fromEntries(fresh.map(name => [name, now[name]]))}, null, 1) + '\n')
  else assert.deepEqual(fresh, [], 'new ' + what + ': add them with --write, so that they are kept from here on')
  counts.push(Object.keys(saved).length + ' published ' + what + ' unchanged' + (fresh.length ? ', added ' + fresh.join(', ') : ''))
}
console.log('schema: ' + counts.join('; '))
