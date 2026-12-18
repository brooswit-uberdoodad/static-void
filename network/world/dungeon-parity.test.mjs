// Checks the TypeScript dungeon generator against the C# one that Unity runs.
// Node 22.18+ loads dungeon.ts directly. Needs Mono: set UNITY_MONO to Unity's MonoBleedingEdge folder, or have mcs
// and mono on PATH. Run from the repo root: node network/world/dungeon-parity.test.mjs
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {generate} from './dungeon.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'dungeon-parity-'))

const mono = process.env.UNITY_MONO
const [mcs, run] = mono
  ? [[join(mono, 'bin/mono'), join(mono, 'lib/mono/4.5/mcs.exe')], [join(mono, 'bin/mono')]]
  : [['mcs'], ['mono']]
writeFileSync(join(scratch, 'Dump.cs'), `using System; using StaticVoid;
class Dump { static void Main(string[] a) {
  for (int i = 0; i < a.Length; i += 4) {
    var m = SeededDungeonGenerator.Generate(int.Parse(a[i]), int.Parse(a[i+1]), int.Parse(a[i+2]), int.Parse(a[i+3]));
    for (int y = 0; y < m.Height; y++) { var row = new char[m.Width];
      for (int x = 0; x < m.Width; x++) row[x] = m.IsWalkable(x, y) ? '.' : '#';
      Console.WriteLine(new string(row)); }
    Console.WriteLine("--"); } } }`)
execFileSync(mcs[0], [...mcs.slice(1), '-out:' + join(scratch, 'dump.exe'),
  join(root, 'Packages/com.brooswit.staticvoid/Runtime/SeededDungeonGenerator.cs'), join(scratch, 'Dump.cs')])

const cases = []
for (const seed of [0, 1, 2, 3, 17, 351, 783, 2147483647, 123456789])
  for (const [w, h, r] of [[15, 15, 5], [3, 3, 1], [7, 5, 2], [48, 32, 12], [101, 9, 30]])
    cases.push([seed, w, h, r])
for (let i = 0; i < 300; i++)
  cases.push([(i * 2654435761) % 2147483647, 3 + i % 60, 3 + (i * 7) % 60, 1 + i % 25])
const out = execFileSync(run[0], [...run.slice(1), join(scratch, 'dump.exe'), ...cases.flat().map(String)],
  {encoding:'utf8', maxBuffer:1 << 26}).split('--\n')
for (const [i, [seed, w, h, r]] of cases.entries())
  assert.equal(generate(seed, w, h, r).rows.join('\n') + '\n', out[i], `seed ${seed} ${w}x${h} rooms ${r}`)
console.log(`dungeon parity: ${cases.length} grids match`)
