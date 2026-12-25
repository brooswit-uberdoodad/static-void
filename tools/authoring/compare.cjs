'use strict'
// What the editor wrote (ProjectDataCheck Edited) goes through the rest of the
// way and is looked at by another reader: a copy of the game is made, the edit is
// saved in it, and it is opened and checked again. Two values of one tile are new
// and everything else is as it was: that file's other lines, the other files, and
// the game the copy was made of.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path')
const {openProject} = require('../../project/open.cjs'), {check, rulesOf} = require('../../project/check.cjs')
const {copyProject, readDocument, saveProject} = require('../../project/save.cjs')
const [from, out] = process.argv.slice(2), [file, index] = fs.readFileSync(path.join(out, 'tile.txt'), 'utf8').split('\n')
const files = dir => new Map(fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(d => d.isFile()).map(d => path.join(d.parentPath, d.name))
  .map(f => [path.relative(dir, f), fs.readFileSync(f)]).filter(([f]) => !f.startsWith('.git' + path.sep)))
const other = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(f => !a.get(f)?.equals(b.get(f) ?? Buffer.from('gone')))

// Runs the rules of the games it is given.
const checked = p => check(p, {trust: rulesOf(p).hash})
const original = files(from), folder = fs.mkdtempSync(path.join(out, 'copy-'))
const game = copyProject(openProject(from), folder), before = files(folder)
const was = readDocument(game, file), text = fs.readFileSync(path.join(out, 'tiles.json'), 'utf8')
const saved = saveProject(game, [{file, was, text}], {trust: rulesOf(game).hash})
assert.equal(saved.problem, undefined)
const again = openProject(folder), now = readDocument(again, file)
assert.equal(now, text)
assert.deepEqual(other(before, files(folder)), [path.normalize(file)])
assert.deepEqual(other(original, files(from)), [], 'the game itself was changed')
assert.deepEqual(checked(again), saved)
assert.notEqual(saved.hash, checked(openProject(from)).hash)

const a = JSON.parse(was), b = JSON.parse(now), tile = b.definitions[index], box = tile.boxes[0], old = a.definitions[index].boxes[0]
assert.deepEqual([box.rgb, box.height], [16711935, 1.25])
box.rgb = old.rgb; box.height = old.height
assert.equal(JSON.stringify(b), JSON.stringify(a))
const x = was.split('\n'), y = now.split('\n')
assert.equal(x.length, y.length)
assert.equal(x.filter((l, i) => l !== y[i]).length, 1)
console.log(`PASS copied, edited, saved, reopened and checked: ${game.name}, tile ${tile.id}, one line of ${x.length} in one file of ${before.size}`)
