// A rival with too few soldiers left is let be (towns.ts raid.spares): nobody
// sets out against it until it has that many again. Those already there stay
// their time, those it called up are no soldiers of its own, and without the
// number in the data every rival is fair game.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-spares.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

function room(spares) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-spares-'))
  require('./fixtures/towns.cjs')(out, pack => {
    const t = pack.towns
    t.order = ['hall', 'farm', 'barracks']; t.start = {gold: 3000, wood: 3000, built: 6, workers: 4}; t.workers = 4
    t.raid = {size: 2, first: 36_000, for: 60, ...spares && {spares}}
    const [, [worker, fighter]] = t.towns.map(o => o.units)
    t.towns[1].units = [worker, {...fighter, calls: {creature: 'tide-shade', most: 1}}]
    t.towns[1].called = [{creature: 'tide-shade', equipment: 'sword', health: 2, stays: 600}]
  })
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  const {checkTowns} = require(out + '/check/towns.js'), {shapeOf} = require(out + '/check/survey.js'), packed = require(out + '/check/worlddata.js').world.towns
  const check = n => checkTowns({...packed, raid: {...packed.raid, spares: n}}, () => true, shapeOf, () => true)
  check(1); check(30); check(undefined)
  for (const bad of [0, -1, 1.5, 31, NaN, '2', null]) assert.throws(() => check(bad), /raid.spares/, String(bad))

  const {api, client, timer, db} = require('./test-module.cjs')(out)
  const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }}); let clock = 1_000_000n
  a.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
  const row = n => db.town.key.find('alpha/' + n), folk = (n, kind) => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && f.unit === n + '-' + kind)
  const turn = () => { clock += 100_000n; a.timestamp.microsSinceUnixEpoch = clock; api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')}) }
  const grown = () => folk('ember', 'fighter').length >= 2 && folk('tide', 'fighter').length >= 2
  for (let i = 0; i < 6000 && !grown(); i++) {
    if (i % 100 === 99) for (const n of ['ember', 'tide']) db.town.key.update({...row(n), warGold: 900, warWood: 300})
    turn()
  }
  assert.ok(grown(), 'two soldiers each')
  const pattern = folk('tide', 'fighter')[0], body = db.npcBody.key.find(pattern.key), npc = db.npc.key.find(pattern.key)
  const save = (n, change) => db.town.key.update({...row(n), ...change})
  // Tidewatch with this many of its own, and this many called up; it trains nobody meanwhile.
  const tide = (own, called = 0) => {
    for (const f of [...folk('tide', 'fighter'), ...folk('tide', 'shade')]) for (const t of ['folk', 'npc', 'npcBody', 'route']) if (db[t].key.find(f.key)) db[t].key.delete(f.key)
    for (const r of [...db.training.iter()]) if (r.town === 'alpha/tide') db.training.key.delete(r.key)
    for (let i = 0; i < own + called; i++) {
      const key = pattern.key + '-' + i, unit = i < own ? 'tide-fighter' : 'tide-shade'
      db.npc.insert({...npc, key, spawn: key.slice(6), creature: unit, health: 4}); db.npcBody.insert({...body, key}); db.folk.insert({...pattern, key, unit, raid: false, nextAt: clock + 900_000_000n})
    }
    save('tide', {gold: 0, wood: 0, warGold: 0, warWood: 0, nextAt: clock + 900_000_000n})
  }
  const look = () => { save('ember', {nextAt: clock}); turn(); return !!row('ember').raidUntil }
  // Does Emberhold set out, with its hour come?
  const sets = (own, called) => {
    for (const f of folk('ember', 'fighter')) db.folk.key.update({...f, raid: false})
    tide(own, called); save('ember', {raidUntil: 0n, raidAt: clock}); return look()
  }
  return {sets, tide, look, row, folk, done: () => fs.rmSync(out, {recursive: true, force: true})}
}

{ // ---- Without the number: as ever ----
  const r = room()
  assert.ok(r.sets(0), 'a town with nobody to defend it is raided'); assert.ok(r.sets(2), 'as is one with soldiers'); r.done()
}
{ // ---- With it ----
  const r = room(2)
  assert.ok(!r.sets(0), 'nobody sets out against a town with no soldiers'); assert.ok(!r.sets(1), 'or one too few')
  assert.ok(!r.sets(1, 1), 'one it called up is none of them')
  const {raids, raidAt} = r.row('ember')
  r.tide(2); assert.ok(r.look(), 'they set out as soon as it has enough again, with no new wait')
  assert.equal(r.row('ember').raids, raids + 1); assert.equal(r.row('ember').raidAt, raidAt)
  assert.ok(r.folk('ember', 'fighter').every(f => f.raid), 'all of them')
  const until = r.row('ember').raidUntil
  r.tide(0); assert.ok(r.look(), 'once there, they stay when the last of its soldiers falls'); assert.equal(r.row('ember').raidUntil, until, 'for their time and no longer')
  assert.ok(r.folk('ember', 'fighter').every(f => f.raid)); r.done()
}
console.log('PASS nobody sets out against a town with too few soldiers of its own, those already there stay their time, and without the number nothing changes')
