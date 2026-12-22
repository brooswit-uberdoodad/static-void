// The floor of a town building's ground storey (towns.ts ground): real slabs on
// every cell a building covers, sent with its blocks and laid as it goes up,
// and nothing else changed by them. The same world runs with and without them:
// every saved row is the same, so a town saved before has them as well.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-floor.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const GROUND = 705, TIDE = 702, SECTION = 128
const show = value => JSON.stringify(value, (k, v) => typeof v === 'bigint' ? v + 'n' : v)
function start(ground, change = () => {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-floor-'))
  require('./fixtures/towns.cjs')(out, pack => {
    pack.towns.start.built = 6
    pack.towns.towns[1].paint = {[GROUND]: TIDE}
    if (ground) pack.towns.ground = ground
    change(pack)
  })
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  const {api, client, timer, db} = require('./test-module.cjs')(out), survey = require(out + '/check/survey.js')
  const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
  let clock = 1_000_000n, ticks = 0
  a.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
  const run = seconds => { for (let i = 0; i < seconds * 20; i++) {
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
  } }
  const sites = survey.townsOf(survey.seedFor('alpha', 0))
  const stand = (x, z) => { db.player.identity.update({...db.player.identity.find(a.sender), x, z}); db.motion.identity.update({...db.motion.identity.find(a.sender), x, z})
    db.explorer.identity.update({...db.explorer.identity.find(a.sender), x, z}) }
  const rows = () => show(['town', 'townWork', 'townPlan', 'townSite', 'townBlocks', 'folk', 'npcBody', 'training', 'felling', 'route'].map(t => [...db[t].iter()]))
  // Every work of a town, looked at from beside each of them.
  const look = () => {
    const works = new Map(), masonry = new Map()
    for (const s of [...db.townSite.iter()]) {
      stand(s.minX, s.minZ)
      for (const w of api.worksInMyWindow(a)) { if (works.has(w.key)) assert.deepEqual(w, works.get(w.key)); works.set(w.key, w) }
      for (const m of api.masonryInMyWindow(a)) masonry.set(m.key, m)
    }
    return {works, stateOf: key => { let text = ''; const own = [...masonry.values()].filter(m => m.work === key)
      for (const m of own) assert.ok(m.state && m.state.length <= SECTION && m.key === key + '/' + m.section)
      for (const m of own.sort((p, q) => p.section - q.section)) text = text.padEnd(m.section * SECTION, '0') + m.state
      return text } }
  }
  return {db, run, sites, rows, look, out}
}

assert.throws(() => start(700), /ground must be a floor object/)
assert.throws(() => start(9999), /ground must be a floor object/)

const bare = start(), laid = start(GROUND)
let halfway = 0, wholes = 0, cells = 0, roads = 0
const compare = () => {
  assert.equal(laid.rows(), bare.rows(), 'what is saved, stands and is paid is the same')
  const was = bare.look(), now = laid.look()
  assert.deepEqual([...now.works.keys()], [...was.works.keys()])
  assert.ok(now.works.size > 8)
  for (const [key, w] of now.works) {
    const old = was.works.get(key), before = was.stateOf(key), state = now.stateOf(key)
    const row = laid.db.townWork.key.find(key), site = laid.db.townSite.key.find(key)
    if (w.name === 'road') { assert.deepEqual([w, state], [old, before]); roads++; continue }
    const blocks = JSON.parse(w.blocks), own = JSON.parse(old.blocks), floor = blocks.slice(own.length), n = floor.length / 5
    assert.deepEqual(blocks.slice(0, own.length), own); assert.equal(w.full, old.full + '0'.repeat(n))
    assert.equal(old.full.length, row.total)
    const here = laid.sites.find(t => t.name === w.town), seen = new Set()
    for (let i = 0; i < floor.length; i += 5) {
      const [id, x, y, z, turns] = floor.slice(i, i + 5)
      assert.deepEqual([id, y, turns], [w.town === 'tide' ? TIDE : GROUND, here.site.base + 0, 0], 'level with the ground')
      seen.add(x + ',' + z)
    }
    assert.equal(seen.size, n)
    for (let i = 0; i < own.length; i += 5) assert.ok(seen.has(own[i + 1] + ',' + own[i + 3]), 'under every block')
    assert.equal(n, (site.maxX - site.minX + 1) * (site.maxZ - site.minZ + 1))
    // Its own blocks as they were, then as much of the floor as stands of it.
    assert.equal(state.slice(0, row.total).replace(/0+$/, ''), before.replace(/0+$/, ''))
    const down = state.slice(row.total)
    assert.match(down, /^1*$/)
    const placed = row.total - row.missing
    assert.equal(down.length, row.finished ? n : Math.min(n, Math.floor(4 * n * placed / row.total)), w.name)
    if (down.length === n) wholes++; else if (down.length) halfway++
    cells += n
  }
}
bare.run(5); laid.run(5)
compare()
for (let i = 0; i < 24; i++) { bare.run(5); laid.run(5); compare() }
assert.ok(wholes && halfway && roads, [wholes, halfway, roads].join())

// A blow, a breach and a building knocked flat leave the floor of a finished one.
{
  const {db} = laid, w = [...db.townWork.iter()].find(w => w.name === 'farm' && w.finished)
  for (const s of [...db.townBlocks.iter()]) if (s.work === w.key) db.townBlocks.key.update({...s, state: '0'.repeat(s.state.length)})
  db.townWork.key.update({...w, missing: w.total})
  const text = laid.look().stateOf(w.key)
  assert.match(text.slice(0, w.total), /^0+$/); assert.match(text.slice(w.total), /^1+$/)
  assert.equal(text.length, laid.look().works.get(w.key).full.length)
}
for (const {out} of [bare, laid]) fs.rmSync(out, {recursive: true, force: true})
console.log('PASS floors: ' + cells + ' cells of floor, ' + wholes + ' buildings with all of theirs and ' + halfway + ' with some, over 25 looks at two towns; nothing saved differs')
