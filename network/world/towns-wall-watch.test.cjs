// The watch on a town's wall (towns.ts ring.watch): archers with nothing else
// to do climb it by its own stairs, spirals and ladders, a step at a time, one
// over each gate first; shoot at foes outside, come down to one inside, march
// with the rest, find another place when a block of theirs is lost and another
// piece when theirs is in ruins. And with every place
// over the only gate they mind gone, but nearly all of it standing, the other gate has them.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-wall-watch.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const names = ['ember', 'tide'], climbed = {}
for (const [WATCH, seeds] of [[5, [7, 11, 13]], [5, [29, 31, 37]], [1, [7, 11, 13]]]) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-wall-watch-'))
  const {towns: def} = require('./fixtures/towns.cjs')(out, pack => {
    const t = pack.towns
    pack.seeds = seeds
    t.ring.watch = WATCH
    t.start = {gold: 9000, wood: 9000, built: 60, workers: 4}
    t.workers = 4; t.raid = {size: 5, first: 3600, for: 120}
    for (const o of t.towns) o.units = o.units.filter(u => !u.creature.endsWith('-fighter')).map(u => ({...u, seconds: 4}))
  }, source => source.replace('speed:20, range:12', 'speed:24, range:18'))
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns', 'mason'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  const {checkTowns, wallWatch} = require(out + '/check/towns.js'), {shapeOf, townsOf} = require(out + '/check/survey.js'), {blueprint} = require(out + '/check/mason.js')

  // ---- The data ----
  for (const ring of [{watch: 0}, {watch: 9}, {watch: 1.5}, {gate: 'wall'}])
    assert.throws(() => checkTowns({...def, ring: {...def.ring, ...ring}}, () => true, shapeOf, () => true), /watch must be/)

  const {api, client, timer, db} = require('./test-module.cjs')(out)
  const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
  let clock = 1_000_000n, ticks = 0
  a.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
  const here = Object.fromEntries(townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).map(t => [t.name, t]))
  const tile = def.tilesets.town.tileSize

  // ---- Which pieces, and in what order ----
  for (const n of names) {
    const {plan} = here[n], ring = plan.works.flatMap((w, i) => w.ring ? [i] : []), kind = p => plan.works[p.work].structure
    const all = wallWatch(def, plan, () => true), gates = ring.filter(i => plan.works[i].structure === 'gate')
    assert.deepEqual(all.slice(0, 2).map(p => p.work), gates, 'over the gates first')
    assert.equal(all.length, ring.filter(i => ['gate', 'bastion'].includes(plan.works[i].structure)).length, 'then the others with a way up')
    for (const p of all) { // out is away from the middle
      const w = plan.works[p.work], x = (w.tx + 1) * tile - plan.size / 2, z = (w.tz + 1) * tile - plan.size / 2
      assert.ok(x * p.out.x + z * p.out.z > plan.size / 4, kind(p) + ' looks out')
    }
    assert.deepEqual(wallWatch(def, plan, i => !gates.includes(i)), [], 'nothing without a gate to go up through')
    assert.deepEqual(wallWatch(def, plan, i => i === gates[0] || i === all[all.length - 1].work).map(p => p.work), [gates[0]], 'nor what stands apart')
  }

  // ---- The rooms, with nobody near ----
  const row = n => db.town.key.find('alpha/' + n), body = f => db.npcBody.key.find(f.key)
  const folk = n => [...db.folk.iter()].filter(f => f.town === 'alpha/' + n && db.npc.key.find(f.key)?.health)
  const archers = n => folk(n).filter(f => f.unit === n + '-archer')
  const works = n => [...db.townWork.iter()].filter(w => w.town === 'alpha/' + n)
  const pieces = Object.fromEntries(names.map(n => {
    const {plan, site} = here[n]
    return [n, plan.works.flatMap((w, i) => {
      if (!w.ring) return []
      const s = def.structures[w.structure], odd = w.turns & 1, x0 = site.x + w.tx * tile, z0 = site.z + w.tz * tile
      const b = blueprint(def.tilesets.town, s, w.seed, shapeOf)
      return [{work: i, structure: w.structure, walk: site.base + Math.max(...b.spots.map(p => p.y)), kind: b.ways[0]?.kind,
        x0, z0, x1: x0 + (odd ? s.depth : s.width) * tile - 1, z1: z0 + (odd ? s.width : s.depth) * tile - 1}]
    })]
  }))
  const pieceAt = (n, b) => pieces[n].find(p => b.x >= p.x0 - 0.5 && b.x <= p.x1 + 0.5 && b.z >= p.z0 - 0.5 && b.z <= p.z1 + 0.5)
  const over = (n, f) => { const b = body(f), p = pieceAt(n, b); return p && b.y >= p.walk - 0.1 ? p : undefined }
  const posted = n => archers(n).filter(f => f.job === 'watch' && over(n, f) && !(db.route.key.find(f.key) && f.leg < JSON.parse(db.route.key.find(f.key).legs).length / 4))
  let bodies = new Map(), held = ''
  const low = new Map() // the piece each was last at the foot of
  const watch = () => {
    const now = new Map([...db.npcBody.iter()].map(b => [b.key, b]))
    for (const [key, b] of now) {
      const was = bodies.get(key), f = db.folk.key.find(key)
      if (!f || key === held) continue
      if (was) assert.ok(Math.hypot(b.x - was.x, b.z - was.z) <= 4.01 && b.y - was.y <= 4.5, 'walked every step: ' + [key, Math.hypot(b.x - was.x, b.z - was.z), b.y - was.y])
      const n = f.town.split('/')[1], p = pieceAt(n, b)
      if (p && b.y < here[n].site.base + 0.6) low.set(key, p)
      else if (p && b.y >= p.walk - 0.1 && low.has(key)) { const q = low.get(key); if (q === p && p.kind) climbed[p.kind] = (climbed[p.kind] ?? 0) + 1; low.delete(key) }
    }
    bodies = now
  }
  const run = (seconds, each) => {
    for (let i = 0; i < seconds * 20; i++) {
      clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
      const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) { api.campTurn(timer(clock), {clock: camp}); watch(); each?.() }
      const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
      const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
    }
  }
  const until = (done, seconds, what, each) => { let s = 0; for (; s < seconds && !done(); s++) run(1, each); assert.ok(done(), what + ' within ' + seconds + ' s'); return s }

  // ---- Up there ----
  let s = until(() => names.every(n => posted(n).length === WATCH), 400, WATCH + ' of each on the wall')
  for (const n of names) {
    const up = posted(n), at = up.map(f => over(n, f)), want = wallWatch(def, here[n].plan, () => true).slice(0, WATCH).map(p => p.work)
    assert.deepEqual(new Set(at.map(p => p.work)), new Set(want), 'one on each piece, the gates first')
    for (const f of up) { // by the parapet, on the outer side
      const p = over(n, f), b = body(f), {out: o} = wallWatch(def, here[n].plan, () => true).find(q => q.work === p.work)
      const deep = o.x > 0 ? p.x1 - b.x : o.x < 0 ? b.x - p.x0 : o.z > 0 ? p.z1 - b.z : b.z - p.z0
      assert.ok(deep < 1.6, 'at the outer edge: ' + deep)
    }
  }
  console.log('seeds', seeds.join(), '- on the wall after', s, 's; so far up by', JSON.stringify(climbed))
  if (WATCH === 1) { // ---- Every place over the only gate they mind is gone, and little else: the next piece has them ----
    const {Fabric, outlooks, unpackBlocks, SECTION} = require(out + '/check/masonry.js'), {spanOf} = require(out + '/check/survey.js')
    const [first, second] = wallWatch(def, here.ember.plan, () => true), w = works('ember').find(w => w.index === first.work), base = here.ember.site.base
    const plan = db.townPlan.key.find(w.key), blocks = unpackBlocks(plan.blocks), f = new Fabric(blocks, Uint8Array.from(blocks, () => 1), spanOf), had = [...db.townBlocks.iter()].filter(r => r.work === w.key)
    const places = outlooks(f, spanOf, JSON.parse(plan.spots).find(s => s.y > base), base, require(out + '/check/arrow.js').EYE, 8, first.out)
    const gone = new Set(places.map(p => blocks.findIndex(c => c.x === p.x && c.z === p.z && Math.abs(c.y + (shapeOf(c.id).shape === 'floor' ? 0 : shapeOf(c.id).height) - p.y) < 0.1)))
    assert.ok(places.length > 2 && !gone.has(-1) && gone.size * 10 < blocks.length, 'a few blocks: ' + gone.size + ' of ' + blocks.length)
    const at = () => posted('ember').map(f => over('ember', f).work)
    assert.deepEqual(at(), [first.work])
    for (const r of had) db.townBlocks.key.update({...r, state: [...r.state].map((c, i) => gone.has(r.section * SECTION + i) ? '0' : c).join('')})
    db.townWork.key.update({...db.townWork.key.find(w.key), missing: gone.size, stamp: clock + 1n})
    const idle = () => { for (const f of folk('ember')) if (f.unit === 'ember-worker') db.npc.key.update({...db.npc.key.find(f.key), health: 0}) } // nobody mends it
    s = until(() => at()[0] === second.work, 180, 'over the other gate', idle)
    run(30, idle); assert.deepEqual(at(), [second.work], 'and stays there')
    for (const r of had) db.townBlocks.key.update(r)
    db.townWork.key.update({...db.townWork.key.find(w.key), missing: 0, stamp: clock + 2n})
    const back = until(() => at()[0] === first.work, 180, 'back over the first once it is mended')
    console.log(gone.size, 'of', blocks.length, 'blocks gone, every place over the first gate with them: over the other one after', s, 's, back', back, 's after the repair')
    continue
  }
  if (seeds[0] !== 7) continue

  // ---- One outside is shot at; one inside brings them down ----
  const {sceneOf} = api.inside, base = here.ember.site.base
  const foe = archers('tide')[0], front = wallWatch(def, here.ember.plan, () => true)[0], gate = pieces.ember.find(p => p.work === front.work)
  const guard = posted('ember').find(f => over('ember', f) === gate)
  const others = keep => { for (const f of [...db.folk.iter()]) if (!keep.has(f.key)) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) }
  const place = at => { db.npcBody.key.update({...body(foe), ...at, vy: 0, crouch: false, grip: 0}); db.npc.key.update({...db.npc.key.find(foe.key), x: at.x, z: at.z, health: 40}) }
  const openAt = (from, dir) => {
    const world = sceneOf(a, 'alpha', true).world
    for (const d of [8, 9, 7, 10]) for (const side of [0, 1, -1, 2, -2, 3, -3]) {
      const x = Math.round(from.x + dir.x * d + dir.z * side), z = Math.round(from.z + dir.z * d + dir.x * side)
      let open = true
      for (let y = 0.3; y < 5 && open; y += 0.5) open = !world.solid(x, base + y, z)
      if (open) return {x, z, y: base}
    }
  }
  held = foe.key
  const outside = openAt({x: (gate.x0 + gate.x1) / 2 + front.out.x * (gate.x1 - gate.x0) / 2, z: (gate.z0 + gate.z1) / 2 + front.out.z * (gate.z1 - gate.z0) / 2}, front.out)
  assert.ok(outside, 'somewhere open outside')
  const shots = new Set()
  let down = 0
  s = until(() => down >= 3, 60, 'shot at from the wall', () => {
    place(outside); others(new Set([foe.key, guard.key])); db.npc.key.update({...db.npc.key.find(guard.key), health: 40})
    for (const p of db.projectile.iter()) if (!shots.has(p.id)) { shots.add(p.id); if (p.y > gate.walk + 1 && p.owner !== foe.key) down++ }
  })
  assert.ok(over('ember', db.folk.key.find(guard.key)), 'and stayed up there')
  const within = {x: here.ember.site.x + here.ember.plan.muster.x, z: here.ember.site.z + here.ember.plan.muster.z, y: base}
  const wounds = () => 40 - db.npc.key.find(foe.key).health
  let hits = 0
  s = until(() => hits >= 2, 90, 'one inside is hit', () => {
    others(new Set([foe.key, guard.key])); db.npc.key.update({...db.npc.key.find(guard.key), health: 40}); hits += wounds() > 0; place(within)
  })
  console.log('three shots from the wall; one inside hit after', s, 's')
  db.npc.key.update({...db.npc.key.find(foe.key), health: 0}); held = ''

  // ---- A block of the place, and then the whole piece ----
  until(() => posted('ember').some(f => over('ember', f) === gate), 200, 'back over the gate')
  const one = posted('ember').find(f => over('ember', f) === gate), was = one.at
  const w = works('ember').find(w => w.index === gate.work), {SECTION} = require(out + '/check/masonry.js'), b = body(one)
  const blocks = require(out + '/check/masonry.js').unpackBlocks(db.townPlan.key.find(w.key).blocks)
  const under = blocks.findIndex(c => c.x === Math.round(b.x) && c.z === Math.round(b.z) && Math.abs(c.y + shapeOf(c.id).height - b.y) < 0.2)
  assert.ok(under >= 0, 'a block they stand on')
  const part = [...db.townBlocks.iter()].find(r => r.work === w.key && r.key.endsWith('#' + Math.floor(under / SECTION)) || r.work === w.key && r.section === Math.floor(under / SECTION))
  assert.ok(part, 'its row')
  for (const f of folk('ember')) if (f.unit === 'ember-worker') db.npc.key.update({...db.npc.key.find(f.key), health: 0}) // nobody mends it at once
  db.townBlocks.key.update({...part, state: part.state.slice(0, under % SECTION) + '0' + part.state.slice(under % SECTION + 1)})
  db.townWork.key.update({...db.townWork.key.find(w.key), missing: 1, stamp: clock + 1n})
  until(() => posted('ember').some(f => over('ember', f) === gate && f.at !== was), 60, 'another place on the same piece')
  const apart = () => { const at = posted('ember').map(f => f.at); assert.equal(new Set(at).size, at.length, 'a place each: ' + at) }
  apart()

  // ---- The way up is lost, with the places still there: whoever is on the way turns to another piece, and stays ----
  others(new Set(folk('ember').filter(f => over('ember', f) !== gate).map(f => f.key).concat(folk('tide').map(f => f.key))))
  const bound = () => archers('ember').find(f => f.job === 'watch' && f.at.startsWith(w.key) && !over('ember', f))
  until(bound, 200, 'another on the way to the gate')
  // All of it above the ground but the outer edge of the walk, and that not as far as the pieces beside it.
  const away = c => Math.min(front.out.x ? c.z - gate.z0 : c.x - gate.x0, front.out.x ? gate.z1 - c.z : gate.x1 - c.x)
  const deep = c => front.out.x > 0 ? gate.x1 - c.x : front.out.x < 0 ? c.x - gate.x0 : front.out.z > 0 ? gate.z1 - c.z : c.z - gate.z0
  const topAt = c => c.y + (shapeOf(c.id).shape === 'floor' ? 0 : shapeOf(c.id).height)
  const keep = i => { const c = blocks[i]; return topAt(c) <= base + 0.5 || Math.abs(topAt(c) - gate.walk) < 0.2 && deep(c) < 2 && away(c) >= 3 }
  const cut = (stamp, state) => {
    for (const r of [...db.townBlocks.iter()]) if (r.work === w.key) db.townBlocks.key.update({...r, state: [...r.state].map((c, i) => state(r.section * SECTION + i) ? c : '0').join('')})
    db.townWork.key.update({...db.townWork.key.find(w.key), missing: 1, stamp})
  }
  cut(clock + 2n, keep)
  s = until(() => posted('ember').length >= Math.min(WATCH, archers('ember').length) - 1 && !archers('ember').some(f => f.at.startsWith(w.key)), 200, 'all of them elsewhere')
  apart()
  const shuns = () => archers('ember').map(f => f.shun)
  assert.ok(shuns().some(s => s.includes(w.key)), 'somebody found no way up: ' + shuns())
  let tried = 0
  run(60, () => { if (archers('ember').some(f => f.at.startsWith(w.key))) tried++ })
  assert.equal(tried, 0, 'and nobody tries again while the wall is as it was')
  console.log('turned to another piece after', s, 's')
  for (const r of [...db.townBlocks.iter()]) if (r.work === w.key) db.townBlocks.key.update({...r, state: r.state.replace(/./g, '0')})
  db.townWork.key.update({...db.townWork.key.find(w.key), missing: w.total, hurt: 0, stamp: clock + 2n})
  s = until(() => posted('ember').some(f => over('ember', f) !== gate) && !archers('ember').some(f => f.at.startsWith(w.key)), 200, 'on another piece, with the gate in ruins')

  // ---- They march with the rest ----
  until(() => archers('tide').length >= def.raid.size, 200, 'enough for a raid')
  db.town.key.update({...row('tide'), raidAt: clock})
  until(() => row('tide').raids, 60, 'the march')
  assert.ok(archers('tide').filter(f => f.raid).length >= def.raid.size, 'everybody goes: ' + archers('tide').map(f => f.raid))
  assert.ok(archers('tide').every(f => !(f.raid && f.job === 'watch')), 'nobody on both')
  console.log('another piece after', s, 's; and off with the march')
}
assert.deepEqual(Object.keys(climbed).sort(), ['ladder', 'spiral', 'stairs'], 'each kind of way up was really climbed: ' + JSON.stringify(climbed))
console.log('PASS archers climb the town wall by stairs, spirals and ladders, shoot from it, come down when needed and march with the rest;', JSON.stringify(climbed))
