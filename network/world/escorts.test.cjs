// Who an escort looks after, and where it stands for it (escorts.ts), and the
// jobs that go with it (jobs.ts): nothing but arithmetic, with no town.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/escorts.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'escorts-'))
const program = ts.createProgram(['ledger', 'jobs', 'escorts'].map(f => path.join(__dirname, f + '.ts')),
  {strict: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out})
assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
program.emit()
const {CLOSE, BY, beside, wardOf} = require(out + '/escorts.js'), {ROLES, escorts, fights, holds, inArms, isRole, marches, mounted} = require(out + '/jobs.js')

// ---- The jobs ----
for (const role of ['rider', 'pilot', 'escort']) { assert.ok(isRole(role) && inArms(role) && fights(role) && !holds(role), role); assert.equal(ROLES[role].purse, 'war') }
assert.deepEqual(Object.keys(ROLES).filter(marches).sort(), ['pilot', 'rider', 'soldier'], 'who a raid is made of')
assert.deepEqual(Object.keys(ROLES).filter(escorts), ['escort']); assert.deepEqual(Object.keys(ROLES).filter(mounted).sort(), ['pilot', 'rider'])

// ---- Whom ----
const who = (key, marches = false, out = false) => ({key, marches, out})
assert.equal(wardOf('e', ['e'], []), undefined, 'nobody there')
assert.equal(wardOf('e', ['e'], [who('w'), who('p', true)]), 'p', 'who goes out comes before who works there')
assert.equal(wardOf('e', ['e'], [who('a', true), who('b', true, true), who('w')]), 'b', 'who is out on a raid before who only could be')
assert.equal(wardOf('e', ['e'], [who('a', true), who('h', false, true)]), 'h', 'whatever their job')
assert.equal(wardOf('e', ['e'], [who('a', true), who('b', true, true), who('w')], key => key === 'b'), 'a')
assert.deepEqual(['e', 'f'].map(e => wardOf(e, ['e', 'f'], [who('a', true), who('b', true, true), who('c', true, true)])), ['b', 'c'])
assert.equal(wardOf('e', ['e'], [who('w'), who('p', true)], key => key === 'p'), 'w', 'no way to one: another')
assert.equal(wardOf('e', ['e'], [who('p', true)], () => true), undefined)
assert.equal(wardOf('e', ['e'], [who('a', true), who('b', true)], undefined, key => key === 'a'), 'b', 'not one who has somebody with them already'); assert.equal(wardOf('e', ['e'], [who('a', true)], undefined, () => true), 'a', 'but better than nobody')
// One each while there are enough, and all of them looked after while there are escorts to spare, in whatever order they are read.
for (let n = 1; n <= 4; n++) for (let m = 1; m <= 4; m++) {
  const es = Array.from({length: n}, (_, i) => 'e' + i), ws = Array.from({length: m}, (_, i) => who('w' + i, true))
  const all = es.map(e => wardOf(e, es, ws)), back = es.map(e => wardOf(e, [...es].reverse(), [...ws].reverse()))
  assert.deepEqual(all, back); assert.equal(new Set(all).size, Math.min(n, m))
}

// ---- Where ----
const at = {x: 5, z: -3}
assert.ok(!beside(at, at) && !beside({x: 6, z: -3}, at), 'not under their feet'); assert.ok(beside({x: 5 + CLOSE, z: -3}, at) && beside({x: 5, z: -3 - BY}, at)); assert.ok(!beside({x: 5 + BY + 1, z: -3}, at))
assert.ok(!beside({x: 8, z: -3}, at, {x: 1, z: 0}), 'not before what they do') ; assert.ok(beside({x: 2, z: -3}, at, {x: 1, z: 0}) && beside({x: 5, z: 0}, at, {x: 1, z: 0}))
console.log('An escort minds somebody at its own building, one each, from beside or behind')
fs.rmSync(out, {recursive: true, force: true})
