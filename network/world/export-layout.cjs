// Prints a dungeon floor as a TypeScript module, the format network/hosted reads
// as src/layout.ts. Replaces the old Mono ExportGrid step with identical output.
// Usage: node export-layout.cjs COMPILED_DUNGEON_JS SEED WIDTH HEIGHT ROOM_COUNT
'use strict'
const [dungeonJs, ...args] = process.argv.slice(2)
if (!dungeonJs || args.length !== 4) throw Error('Expected compiled dungeon.js seed width height roomCount')
const read = (text, min, max) => {
  const value = /^[0-9]+$/.test(text) ? Number(text) : NaN
  if (!(value >= min && value <= max)) throw Error('Invalid dungeon parameter')
  return value
}
const seed = read(args[0], 0, 2147483647)
const {rows} = require(dungeonJs).generate(seed, read(args[1], 3, 1024), read(args[2], 3, 1024), read(args[3], 1, 1024))
process.stdout.write(`export const seed = ${seed};\nexport const rows = [\n${rows.map(r => `  '${r}',\n`).join('')}];\n`)
