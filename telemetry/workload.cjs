'use strict'
// A walk through a real game's ground and towns, by the engine's own code: what the
// hooks measure, what they cost, and that they send nothing while telemetry is off.
//
//   node telemetry/workload.cjs [--compiler CSC.dll] [--rules F --world F --catalog F]
//     [--mode compare|off|local] [--rounds 4] [--out DIR] [--write-only]
//
// Without a game it walks the engine's own sample. The game's files are only read.
// The server's ground and buildings come from its own world code, run here; the client
// side is the shipped C#, on Mono with the stand-ins for Unity in WorkloadStubs.cs.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {spawn, execFileSync} = require('node:child_process')
const {collector} = require('./collector.cjs')
const root = path.join(__dirname, '..'), runtime = path.join(root, 'Packages/com.brooswit.staticvoid/Runtime')
const world = path.join(root, 'network/world')
const FILES = ['StreamedWorld', 'StreamedTowns', 'OwnedMesh', 'FarMesh', 'GroundCut', 'TileShapes', 'TownBlocks', 'Telemetry',
  'TelemetryHost', 'StaticVoidWalk', 'StaticVoidAim', 'GridReplay', 'StaticVoidSessionContracts']
const EAST = 24, NORTH = 16 // chunks

function typescript() {
  try { return require(path.join(world, 'node_modules/typescript')) } catch { return require('typescript') }
}

/** The windows and town frames a client gets on a walk through the first town, or from the middle of a world without any. */
function walk(out, game) {
  const {stage} = require(path.join(world, 'stage.cjs')), ts = typescript()
  stage(out, game)
  fs.mkdirSync(out + '/check', {recursive:true})
  for (const f of fs.readdirSync(out + '/src')) if (f.endsWith('.ts') && f !== 'index.ts')
    fs.writeFileSync(out + '/check/' + f.slice(0, -2) + 'js', ts.transpileModule(fs.readFileSync(out + '/src/' + f, 'utf8'),
      {compilerOptions:{target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS}}).outputText)
  const survey = require(out + '/check/survey.js')
  const roomId = survey.rooms[0], seed = survey.seeds[0], size = survey.size
  const works = []
  for (const town of survey.towns ? survey.townsOf(seed) : []) {
    const {blockOf} = require(out + '/check/towns.js'), {packBlocks, SECTION} = require(out + '/check/masonry.js')
    town.plan.works.forEach(({name}, index) => {
      const cubes = survey.raisedAt(town, index)?.cubes ?? []
      if (!cubes.length) return
      const full = cubes.map(c => blockOf(survey.towns, town.index, c.id).hits.toString(36)).join(''), key = [roomId, town.name, index].join('/')
      const of = axis => cubes.reduce(([a, b], c) => [Math.min(a, c[axis]), Math.max(b, c[axis])], [Infinity, -Infinity])
      const state = []
      for (let s = 0; s * SECTION < cubes.length; s++) state.push({work:key, section:s, state:full.slice(s * SECTION, (s + 1) * SECTION)})
      works.push({x:of('x'), z:of('z'), state, count:cubes.length, row:{key, town:town.name, name, index, full, blocks:JSON.parse(packBlocks(cubes))}})
    })
  }
  const home = survey.towns ? survey.townsOf(seed)[0].site : {x:0, z:0, size:0}
  const mid = {x:Math.floor((home.x + home.size / 2) / size), z:Math.floor((home.z + home.size / 2) / size)}
  const steps = []
  for (let i = 0; i < EAST; i++) steps.push([mid.x - 8 + i, mid.z])
  for (let i = 1; i <= NORTH; i++) steps.push([mid.x - 9 + EAST, mid.z + i])
  for (let i = 1; i < EAST; i++) steps.push([mid.x - 9 + EAST - i, mid.z + NORTH - Math.min(NORTH, i)])
  const lines = [], sent = new Set(), seen = {windows:0, chunks:0, works:0, blocks:0}
  let before = new Set()
  for (const [cx, cz] of steps) {
    const at = {roomId, x:cx * size + 16, z:cz * size + 16}, rows = survey.windowFor(at)
    lines.push('W' + JSON.stringify({roomId, x:at.x, z:at.z}).slice(0, -1) + ',"chunks":[' +
      rows.map(r => survey.materialize(roomId, seed, r.cx, r.cz)).join() + ']}')
    seen.windows++; seen.chunks += rows.filter(r => !before.has(r.key)).length; before = new Set(rows.map(r => r.key))
    if (!survey.towns) continue
    const x0 = (cx - 1) * size, x1 = (cx + 2) * size - 1, z0 = (cz - 1) * size, z1 = (cz + 2) * size - 1
    const near = works.filter(w => w.x[0] <= x1 && w.x[1] >= x0 && w.z[0] <= z1 && w.z[1] >= z0), keys = near.map(w => w.row.key)
    for (const key of [...sent]) if (!keys.includes(key)) sent.delete(key)
    const fresh = near.filter(w => !sent.has(w.row.key))
    for (const w of fresh) { sent.add(w.row.key); seen.works++; seen.blocks += w.count }
    lines.push('T' + JSON.stringify({keys, add:fresh.map(w => w.row), masonry:fresh.flatMap(w => w.state), stumps:[], towns:[]}))
  }
  fs.writeFileSync(out + '/walk.txt', lines.join('\n') + '\n')
  return seen
}

function compile(out, compiler) {
  const data = process.env.UNITY_DATA, unity = data && data + '/MonoBleedingEdge'
  const mono = unity ? unity + '/bin/mono' : 'mono', lib = unity ? unity + '/lib/mono/4.5' : '/usr/lib/mono/4.5'
  const csc = compiler ?? (data && data + '/DotNetSdkRoslyn/csc.dll')
  if (!csc) throw Error('Set UNITY_DATA, or give --compiler: the streamed world is newer C# than Mono\'s own compiler reads.')
  execFileSync(data ? data + '/NetCoreRuntime/dotnet' : 'dotnet', [csc, '-noconfig', '-nologo', '-nostdlib', '-optimize+', '-langversion:9.0', '-nowarn:0067,0169,0414,0649',
    ...['mscorlib', 'System', 'System.Core', 'System.Web.Extensions'].map(r => '-r:' + lib + '/' + r + '.dll'), '-out:' + out + '/Workload.exe',
    path.join(__dirname, 'Workload.cs'), path.join(__dirname, 'WorkloadStubs.cs'), ...FILES.map(f => path.join(runtime, f + '.cs'))], {stdio:'inherit'})
  return mono
}

const middle = list => { const s = [...list].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2 }

async function main(args) {
  const o = {mode:'compare', rounds:'4', out:fs.mkdtempSync(path.join(os.tmpdir(), 'sv-workload-'))}
  for (let i = 0; i < args.length; i++) args[i] === '--write-only' ? o.writeOnly = true : o[args[i].replace(/^--/, '')] = args[++i]
  const {defaults} = require(path.join(world, 'stage.cjs'))
  const game = {rules:o.rules, world:o.world, catalog:o.catalog}
  const seen = walk(o.out, game)
  console.log(`walk: ${seen.windows} windows, ${seen.chunks} chunks placed, ${seen.works} town works with ${seen.blocks} blocks`)
  const mono = compile(o.out, o.compiler)
  const command = [o.out + '/Workload.exe', o.out + '/walk.txt', path.resolve(o.catalog ?? defaults.catalog)]
  if (o.writeOnly) return console.log(mono, command.join(' '), 'off|local|compare PORT ROUNDS')
  const got = collector(), port = o.mode === 'off' ? 4318 : await got.listen(0), rounds = []
  try {
    await new Promise((done, fail) => {
      const run = spawn(mono, [...command, o.mode, String(port), o.rounds], {stdio:['ignore', 'pipe', 'inherit']})
      let said = ''
      run.stdout.on('data', d => { said += d })
      run.on('error', fail)
      run.on('close', code => {
        if (code) return fail(Error('the walk ended with ' + code))
        for (const line of said.split('\n')) if (line.startsWith('ROUND ')) rounds.push(JSON.parse(line.slice(6)))
        done()
      })
    })
  } finally { if (o.mode !== 'off') await got.close() }
  const what = r => [r.frames, r.meshes, r.corners, r.sum].join()
  if (new Set(rounds.map(what)).size !== 1) throw Error('telemetry changed the world that was built')
  console.log(`PASS the same ${rounds[0].meshes} meshes with ${rounds[0].corners} corners in ${rounds.length} walks of ${rounds[0].frames} frames`)
  const per = (mode, k) => { const all = rounds.filter(r => r.mode === mode).map(r => r[k]); return all.length ? middle(all) : undefined }
  const about = o.mode === 'off' ? undefined : got.about()
  const result = {seen, rounds, off:{cpu:per('off', 'cpu'), wall:per('off', 'wall')}, local:{cpu:per('local', 'cpu'), wall:per('local', 'wall')}, about}
  const best = mode => Math.min(...rounds.filter(r => r.mode === mode).map(r => r.cpu)).toFixed(3)
  if (o.mode === 'compare') console.log(`a walk's processor time, middle of ${rounds.length / 2}: ${result.off.cpu.toFixed(3)} s off, ${result.local.cpu.toFixed(3)} s on; the fastest ${best('off')} s and ${best('local')} s; clock ${result.off.wall.toFixed(3)} s and ${result.local.wall.toFixed(3)} s`)
  fs.writeFileSync(o.out + '/result.json', JSON.stringify(result, null, 1))
  if (about) console.log(require('./collector.cjs').show(about))
  console.log('all of it: ' + o.out + '/result.json')
  return result
}
module.exports = {walk, compile, main}
if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1 })
