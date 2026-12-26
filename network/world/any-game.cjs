// Puts a game into the world server that is built once for all of them
// (STATIC_VOID_ANY_GAME=1 build.sh): makes the text that goes in front of its
// bundle.js, out of the game's rules, world and tiles. That takes typescript
// and nothing else, so a game can be loaded where no server can be built.
// Nothing of the game runs here. Its rules run in SpacetimeDB, as ever.
//   node network/world/any-game.cjs [--rules F] [--world F] [--catalog F]
'use strict'
const fs = require('node:fs')
const {createHash} = require('node:crypto')

/** rules, world and catalog: their files' text or bytes. {hash, text}: hash is the
 * one that server and player compare their tiles by. Throws what can't be read. */
function gameText({rules, world, catalog}) {
  const ts = require('typescript')
  const json = (name, bytes) => {
    let value
    try { value = JSON.parse(bytes.toString()) } catch (error) { throw Error(`${name} JSON: ${error.message}`) }
    // As a text in the text: a data file is read far sooner that way, and "__proto__" is a name like any other.
    return `JSON.parse(${JSON.stringify(JSON.stringify(value))})`
  }
  const {outputText, diagnostics} = ts.transpileModule(rules.toString(), {reportDiagnostics: true,
    compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}})
  if (diagnostics.length) {
    const {file, start, messageText} = diagnostics[0]
    throw Error(`The rules can't be read: ${ts.flattenDiagnosticMessageText(messageText, ' ')}${file && start !== undefined ? ` (line ${file.getLineAndCharacterOfPosition(start).line + 1})` : ''}`)
  }
  // Imports of types alone are gone by now.
  const [other] = ts.preProcessFile(outputText, true, true).importedFiles
  if (other) throw Error(`The rules import ${other.fileName}, and rules have to be one file to be loaded.`)
  const hash = createHash('sha256').update(catalog).digest('hex')
  return {hash, text: `const STATIC_VOID_GAME={hash:${JSON.stringify(hash)},catalog:${json("The tiles aren't", catalog)},world:${json("The world isn't", world)},` +
    `rules:(exports=>{${outputText}\nreturn exports})({})};\n`}
}

module.exports = {gameText}

if (require.main === module) {
  const {defaults} = require('./stage.cjs'), files = {...defaults}, rest = process.argv.slice(2)
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i].replace(/^--/, '')
    if (!(key in defaults) || !rest[i + 1]) throw Error('Usage: any-game.cjs [--rules F] [--world F] [--catalog F]')
    files[key] = rest[i + 1]
  }
  process.stdout.write(gameText(Object.fromEntries(Object.entries(files).map(([name, file]) => [name, fs.readFileSync(file)]))).text)
}
