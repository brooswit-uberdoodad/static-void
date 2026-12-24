// Somebody of a town's with a skill, on ways that take it (leaps.ts), through the
// module's own turns: what they plan is what they then do, tick by tick, by walk.ts.
// On a course of stone blocks in place of a town's hall, with a foe at the far end:
//   1. every kind of leap, by whoever has the skill; whoever has none never sets out;
//   2. their weapon away while they are on it, and in hand and used after;
//      with more leaps about than one look may try, they look again;
//   3. somebody in the way, or no place left to land: they stay up and go on to something else,
//      looking no more than they may, and go as soon as they can.
//   4. nobody stops in the middle of a jump, whatever comes up while they are in the air;
//   5. by the hands (handholds.ts), by whoever goes so: along a ledge and round its corner, under a beam,
//      down a shaft from one ledge to the next; and nobody hangs on for nothing. In a world where falls hurt.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-leaps.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const said = [], SECONDS = 4, HANDS = process.argv[2] === 'hands' // 5 has a world of its own, and a run

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-leaps-'))
require('./fixtures/towns.cjs')(out, (pack, catalog) => {
  const t = pack.towns
  t.order = ['hall', 'farm', 'barracks']
  t.start = {gold: 9000, wood: 9000, built: 9, workers: 2}; t.workers = 2; t.raid = {size: 20, first: 3600, for: 60}
  for (const town of t.towns) for (const u of town.units) { u.health = 40; if (u.role === 'soldier') { u.cost = {gold: 1}; u.seconds = 1 } }
  // One with a skill, one with another, and otherwise the same as the one without.
  for (const town of t.towns) { const [, plain] = town.units; town.units[2] = {...plain, creature: town.name + '-archer', share: 1, skills: {wallrun: SECONDS}, hands: false}
    town.units.push({...plain, creature: town.name + '-light', share: 1, skills: {feather: SECONDS}, hands: false}, {...plain, creature: town.name + '-climber', share: 1, hands: true}) }
  for (const o of JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ledges-and-beams.json'), 'utf8')).objects) if (!catalog.definitions.some(d => d.id === o.id)) { catalog.definitions.push(o); t.blocks[o.id] = {wood: 1, hits: 3} }
}, rules => rules + '\nexport const wallrun = {walljump: {}};\n' + (HANDS ? 'export const fall = {safe: 10, full: 20, damage: 3, curve: 1};\n' : ''))
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'leaps', 'masonry', 'towns', 'bodies'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {api, client, timer, db} = require('./test-module.cjs')(out), {packBlocks, unpackBlocks, SECTION} = require(out + '/check/masonry.js')
const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
let clock = 1_000_000n, ticks = 0
const stamp = () => { a.timestamp.microsSinceUnixEpoch = clock }
stamp(); api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
const npc = f => db.npc.key.find(f.key), body = f => db.npcBody.key.find(f.key), folkOf = f => db.folk.key.find(f.key)
const folk = (n, kind) => [...db.folk.iter()].filter(f => f.unit === n + '-' + kind && npc(f)?.health)
const run = (seconds, done = () => false) => {
  let i = 0
  for (; i < seconds * 20 && !done(); i++) {
    clock += 50_000n; stamp()
    if (++ticks % 2 === 0) api.campTurn(timer(clock), {clock: db.campClock.roomId.find('alpha')})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
  }
  return i / 20
}
const stand = at => {
  const x = Math.round(at.x), z = Math.round(at.z)
  db.player.identity.update({...db.player.identity.find(a.sender), x, z}); db.explorer.identity.update({...db.explorer.identity.find(a.sender), x, z})
  db.motion.identity.update({...db.motion.identity.find(a.sender), y: 0, vy: 0, crouch: false, grip: 0, ...at})
}
run(1)
db.town.key.update({...db.town.key.find('alpha/ember'), warGold: 9000, warWood: 9000})
for (let i = 0; i < 90 && !(folk('ember', 'fighter').length && folk('ember', 'archer').length && folk('ember', 'light').length && folk('ember', 'climber').length && folk('tide', 'worker').length); i++) run(1)
const [plain] = folk('ember', 'fighter'), [skilled] = folk('ember', 'archer'), [light] = folk('ember', 'light'), [climber] = folk('ember', 'climber'), [foe] = folk('tide', 'worker')
assert.ok(plain && skilled && light && climber && foe, 'one of each: ' + [...db.folk.iter()].map(f => f.unit))
const hall = [...db.townWork.iter()].find(w => w.town === 'alpha/ember' && w.name === 'hall'), plan = db.townPlan.key.find(hall.key)
const was = unpackBlocks(plan.blocks), base = Math.min(...was.map(b => b.y)), X = Math.min(...was.map(b => b.x)), Z = Math.min(...was.map(b => b.z))

const NEVER = 9_000_000_000_000n, at = (i, j, y) => ({x: X + i, z: Z + j, y: base + y})
for (const t of [...db.town.iter()]) db.town.key.update({...t, nextAt: NEVER, raidAt: NEVER})
const freeze = () => { for (const f of [...db.folk.iter()]) { if (db.route.key.find(f.key)) db.route.key.delete(f.key); db.folk.key.update({...f, nextAt: NEVER, job: '', at: '', foe: '', shun: '', leg: 0, climbing: false}) } }
const put = (f, p, change = {}) => {
  db.npcBody.key.update({...body(f), ...p, vy: 0, crouch: false, grip: 0, downUntil: 0n, readyAt: 0n, wallran: 0, pace: 0, way: 0})
  db.npc.key.update({...npc(f), x: Math.round(p.x), z: Math.round(p.z), health: 40})
  db.folk.key.update({...folkOf(f), tries: 0, legAt: clock, ...change})
}
// The hall's ground, laid out anew: rows from the far side (+z) to the near one, a digit how many
// blocks stand in that cell, L one with rungs up its near side, T those with a wall on top of them that
// nobody gets over, N such a wall with a gap in it too low to stand in, and nothing else about.
// more: blocks there besides, or in place of those: [id, i, j, y, turns].
let laid = 0
function course(text, more = []) {
  const rows = text.trim().split('\n').map(r => r.trim()).reverse(), blocks = []
  rows.forEach((r, j) => [...r].forEach((c, i) => {
    const high = c === 'L' ? 9 : c === 'T' || c === 'N' ? 24 : parseInt(c, 36)
    for (let y = 0; y < high; y++) if (c !== 'N' || y !== 10) blocks.push({id: c === 'L' || c === 'T' && y < 9 ? 704 : 700, ...at(i, j, y), turns: 0})
  }))
  for (const [id, i, j, y, turns = 0] of more) {
    const b = {id, ...at(i, j, y), turns}, k = blocks.findIndex(o => o.x === b.x && o.y === b.y && o.z === b.z)
    if (k < 0) blocks.push(b); else blocks[k] = b
  }
  const row = db.townWork.key.find(hall.key), full = blocks.map(() => '3').join('')
  for (const b of [...db.townBlocks.iter()]) if (b.work === hall.key) db.townBlocks.key.delete(b.key)
  for (let s = 0; s * SECTION < blocks.length; s++) db.townBlocks.insert({key: hall.key + '/' + s, roomId: 'alpha', work: hall.key, section: s, state: full.slice(s * SECTION, (s + 1) * SECTION)})
  db.townPlan.key.update({...db.townPlan.key.find(hall.key), blocks: packBlocks(blocks), full})
  db.townWork.key.update({...row, total: blocks.length, missing: 0, hurt: 0, stamp: row.stamp + 1_000_000_000n + BigInt(++laid)})
  freeze()
}
const show = o => JSON.stringify(o, (_, v) => typeof v === 'bigint' ? '' + v : v)
/** From one place at a foe on another, until they have hit them: what they did on the way.
 * near: with a player in sight they take ten looks a second and otherwise one, each worth as long a walk. */
function after(who, from, to, seconds, {near = true, each} = {}) {
  // Whoever was at them last is out of reach, with what of their swing is still to come.
  [plain, skilled, light, climber].filter(o => o !== who).forEach((o, k) => put(o, at(22, k, 0)))
  put(foe, to); put(who, from, {nextAt: clock}); stand(near ? {x: X + 40, z: Z + 40} : {x: 900, z: 900})
  for (const t of ['wallrun', 'walljump', 'rush']) if (db[t].key.find(npc(who).key)) db[t].key.delete(npc(who).key)
  const seen = {hit: 0, leaps: [], ran: 0, low: from.y, routes: 0, off: 0}
  let last = {...body(who)}, way = '', flying = false
  seen.time = run(seconds, () => {
    const b = {...body(who)}, f = folkOf(who), legs = JSON.parse(db.route.key.find(f.key)?.legs ?? '[]')
    assert.ok(Math.hypot(b.x - last.x, b.z - last.z) < 7 && Math.abs(b.y - last.y) < 9, 'on their own feet: ' + show([last, b]))
    if (legs.length && '' + legs !== way) { way = '' + legs; seen.routes++; for (const m of legs) if (/^leap/.test(m)) seen.leaps.push(m) }
    const air = !!(b.vy || b.grip), leaping = /^leap/.test(legs[4 * f.leg + 3])
    if (air && leaping) {
      assert.ok(f.climbing, 'both hands free on the way: ' + show(b))
      const actor=api.inside.characterOf(timer(clock),'npc:'+f.key); assert.equal(api.inside.npcActiveKit(timer(clock),f.key),1,'armed NPC selected empty second kit'); assert.equal(api.inside.handsFreeOf(timer(clock),actor),true,'actual selected kit is empty during leap'); if (near) assert.equal(api.npcKitsInMyRoom(a).find(k=>k.key===f.key)?.activeKit,1,'near clients see same actual kit')
      if (!flying) seen.off++
    }
    // One stepping off a cube's height (grip 14) has let nothing go to do so.
    if (npc(foe).health < 40) { seen.hit = 40 - npc(foe).health; assert.ok(!f.climbing && (!air || b.grip === 14), 'by what is in their hands again') }
    flying = air
    seen.ran = Math.max(seen.ran, [...db.wallrun.iter()].find(r => r.key.endsWith(f.key))?.used ?? 0)
    seen.low = Math.min(seen.low, b.y); last = b
    each?.(b, f, seen)
    return seen.hit
  })
  return {...seen, end: {x: last.x - X, z: last.z - Z, y: last.y - base}}
}
const pad = rows => rows.map(r => r.padEnd(24, '0')).join('\n')

if (!HANDS) {
// ---- 1 and 2. Every kind ----
const ways = [
  ['over a gap', ['555000555', '555000555', '555000555'], at(0, 1, 5), at(8, 1, 5), /^leap 0 0$/, 0],
  ['along a wall', ['aaaaaaaaaaaa', '555000000555', '555000000555'], at(0, 1, 5), at(11, 1, 5), /^leap \d+ -1$/, 1],
  ['up by the hands', ['000333', '000333', '000333'], at(0, 1, 0), at(5, 1, 3), /^leap 4 0$/, 0],
  ['up a wall', ['000444', '000444', '000444'], at(0, 1, 0), at(5, 1, 4), /^leap 12 0$/, 1],
  ['up a wall and up off it', ['000666', '000666', '000666'], at(0, 1, 0), at(5, 1, 6), /^leap 12 0 up$/, 1],
  ['down a wall and out off it', ['fffffff', '8880000', '0000000', '0000000', '0000000', '0003330'], at(0, 4, 8), at(5, 0, 3), /^leap 8 0 (soon|low) 2$/, 1],
  ['off a ladder', ['999000999', '999000999', '999000999', '4L4000000', '444000000', '444000000'], at(1, 0, 4), at(8, 4, 9), /^leap 0 0$/, 0],
  ['over a wide gap, jump held', ['5500000055', '5500000055', '5500000055'], at(0, 1, 5), at(9, 1, 5), /^leap 4 0$/, 0, light],
  ['up higher, jump held', ['000444', '000444', '000444'], at(0, 1, 0), at(5, 1, 4), /^leap 4 0$/, 0, light],
  ['far over and down, jump held', ['bb0000000555', 'bb0000000555', 'bb0000000555'], at(0, 1, 11), at(10, 1, 5), /^leap 4 0$/, 0, light],
  ['out off rungs', ['oTo', '000', '000', '000', '555', '555'], at(1, 4, 0), at(1, 0, 5), /^leap 4 0 hands 2 /, 0, light],
  ['out off an edge', ['NNNNNNN', '8880000', '0000000', '0000000', '0000000', '0003330'], at(0, 4, 8), at(5, 0, 3), /^leap 0 0 hands 2$/, 0, light]]
// With both sets occupied, an armed NPC cannot silently hide either weapon set to leap.
{
  const second=db.item.insert({id:0n,roomId:'alpha',def:'sword',owner:'npc:'+skilled.key,slot:'kit1.mainHand',scope:'alpha',x:0,z:0})
  const who=()=>api.inside.characterOf(timer(clock),'npc:'+skilled.key)
  assert.equal(api.inside.canFreeNpcHands(timer(clock),who()),false,'neither kit is empty')
  course(pad(['555000555','555000555','555000555']))
  const not=after(skilled,at(0,1,5),at(8,1,5),15)
  assert.ok(!not.leaps.length && !not.hit,'no hand-route when both kits are occupied: '+show(not))
  db.item.id.delete(second.id)
  assert.equal(api.inside.canFreeNpcHands(timer(clock),who()),true,'empty alternate kit restored')
}
for (const [what, rows, from, to, leap, runs, whose = skilled] of process.argv[2] === "kits" ? ways.slice(0,2) : ways) {
  for (const near of [true, false]) {
    course(pad(rows))
    const did = after(whose, from, to, 25, {near})
    assert.ok(did.hit, what + ', and at them: ' + show(did))
    assert.ok(did.leaps.length === 1 && leap.test(did.leaps[0]) && did.routes === 1 && did.low > Math.min(from.y, to.y) - 2.5, what + ': ' + show(did))
    assert.equal(did.ran > 0, !!runs, what + (runs ? ' takes' : ' takes none') + ' of their wallrun: ' + did.ran)
    if (near) said.push(what + ' and at a foe in ' + did.time + ' s')
  }
  course(pad(rows))
  const not = after(plain, from, to, 25)
  assert.ok(!not.hit && !not.leaps.length && !not.ran && !not.off, what + ' without the skill: ' + show(not))
}
if (process.argv[2] === "kits") { console.log("PASS NPC kits: both occupied cannot leap; actual selected empty kit with free hands on leap routes, then weapon returns"); process.exit(0) }
// With a way on foot that is no longer worth it they take that.
course(pad(['555555555', '555000555', '555000555', '000000000']))
const foot = after(skilled, at(2, 2, 5), at(6, 2, 5), 25)
assert.ok(foot.hit && !foot.leaps.length, 'on foot where that is as good: ' + show(foot))

// Among so many places to leap to that one look may not try them all: they look again until they know.
course(pad(['000000606060', '003930006060', '650000060606', '060606065593', '939398880306', '060606000000']))
const many = after(skilled, at(2, 4, 3), at(9, 2, 5), 12)
assert.ok(many.hit && many.leaps.length, 'with more to try than one look may: ' + show(many))
said.push('and across many tops in ' + many.time + ' s')

// ---- 3. In the way, and no place to land ----
// One lane, so that there is no other place to come down on beside it, too high to run up to from below.
const gap = pad(['000000000', '999000999', '000000000'])
{
  // A player where they come down, for a while.
  course(gap)
  let since = 0
  const did = after(skilled, at(0, 1, 9), at(8, 1, 9), 25, {each: (b, f, seen) => {
    if (!since) { since = clock; stand(at(6, 1, 9)) }
    if (clock - since > 2_500_000n) stand({x: X + 40, z: Z + 40}); else assert.ok(!seen.off && b.y === base + 9, 'they wait for room: ' + show(b))
  }})
  assert.ok(did.hit && did.off === 1, 'and go once there is some: ' + show(did))
  said.push('waits for somebody where they land')
}
{
  // Somebody on the way of it, though not where it starts or ends: under a wallrun up over them.
  course(pad(['000000666', '000000666', '000000666']))
  let since = 0
  const did = after(skilled, at(0, 1, 0), at(8, 1, 6), 25, {each: (b, f, seen) => {
    if (!since) { since = clock; stand(at(5, 1, 1.4)) }
    if (clock - since > 4_000_000n) stand({x: X + 40, z: Z + 40}); else { const o = at(5, 1, 1.4); stand(o); assert.ok(Math.hypot(b.x - o.x, b.z - o.z) >= 0.59 || b.y >= base + 3.1, 'not through them: ' + show(b)) }
  }})
  assert.ok(did.hit, 'and up once there is room, or beside them: ' + show(did))
  said.push('nobody runs up through somebody')
}
for (const near of [true, false]) {
  // For good: they give it up, and it is no loop.
  course(gap); let tries = 0
  const did = after(skilled, at(0, 1, 9), at(8, 1, 9), 40, {near, each: (b, f, seen) => { stand(at(6, 1, 9)); tries = f.tries }})
  assert.ok(!did.off && did.leaps.length <= 4, 'nobody jumps into somebody, and they give it up: ' + show(did))
  said.push('given up after ' + did.leaps.length + ' looks in 40 s'); if (!near) break
}
{
  // The far side goes while they are on their way to the edge.
  course(gap); let gone = false
  const did = after(skilled, at(0, 1, 9), at(8, 1, 9), 25, {each: (b, f) => {
    if (gone || f.leg < 1) return
    gone = true; const row = db.townWork.key.find(hall.key), blocks = unpackBlocks(db.townPlan.key.find(hall.key).blocks)
    for (let s = 0; s * SECTION < blocks.length; s++) {
      const old = db.townBlocks.key.find(hall.key + '/' + s)
      db.townBlocks.key.update({...old, state: [...old.state].map((c, k) => { const b = blocks[s * SECTION + k]; return b.x === X + 6 && b.y >= base + 1 ? '0' : c }).join('')})
    }
    db.townWork.key.update({...row, stamp: row.stamp + 1n})
  }})
  assert.ok(gone && did.off <= 1, 'nobody goes on by a way that is gone: ' + show(did))
  said.push('with the far edge gone: ' + show({leaps: did.leaps, off: did.off, hit: did.hit}))
}
// ---- 4. Nobody hangs in the air ----
// Off a platform with a foe on a block out of reach: a look for the way to them comes to nothing in the middle of
// the jump, and they land all the same. With a skill or without.
for (const [who, high] of [[plain, 4], [plain, 7], [skilled, 4]]) {
  course(pad(['888880000', '8' + ('' + high).repeat(4) + '00' + high + '0', '888880000']))
  let still = 0, most = 0, falls = 0, was
  const did = after(who, at(1, 1, high), at(7, 1, high), 20, {each: b => {
    const air = !!(b.vy || b.grip); if (air && b.vy < 0) falls++
    still = air && was && was.x === b.x && was.y === b.y && was.z === b.z ? still + 1 : 0; most = Math.max(most, still); was = b
  }})
  assert.ok(most < 10, 'nobody stops in the air: for ' + most / 20 + ' s, ' + show(did))
  assert.ok(falls, 'and they do come down it: ' + show(did))
}
said.push('nobody stops in the middle of a drop')
said.push(require('node:child_process').execFileSync(process.execPath, [__filename, 'hands'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']}).trim())
} else {
// ---- 5. By the hands ----
const LEDGE = 723, CORNER = 724, BEAM = 725, side = {n: 0, e: 3, s: 2, w: 1} // the turns that have it on that side
const along = (from, to, f) => Array.from({length: to - from + 1}, (_, k) => f(from + k))
const hands = [
  ['along a ledge', ['TTTTTTTTTTT', '55000000055', '00000000000'], along(0, 10, i => [LEDGE, i, 2, 7, side.s]), at(0, 1, 5), at(10, 1, 5), ['catch', 'along', 'drop']],
  ['round the corner of one', ['00000000', '00TTTT00', '00TTTT55', '55TTTT00', '00000000'],
    [...along(1, 3, j => [LEDGE, 2, j, 7, side.w]), ...along(3, 4, i => [LEDGE, i, 3, 7, side.n]), [CORNER, 2, 3, 7, side.w], [CORNER, 5, 3, 7, side.n], ...along(1, 2, j => [LEDGE, 5, j, 7, side.e])],
    at(1, 1, 5), at(7, 2, 5), ['catch', 'along', 'drop']],
  ['under a beam', ['00000000000', '55000000055', '00000000000'], along(1, 9, i => [BEAM, i, 1, 7, 1]), at(0, 1, 5), at(10, 1, 5), ['catch', 'along', 'drop']]]
for (const [what, rows, more, from, to, kinds] of hands) {
  for (const near of [true, false]) {
    course(pad(rows), more)
    let hung = 0, was
    const did = after(climber, from, to, 40, {near, each: b => { if (b.grip === 11 || b.grip === 10 || b.grip === 12 || b.grip === 13 || b.grip >= 73) hung++; was = b }})
    assert.ok(did.hit && hung, what + ', and at them: ' + show(did))
    for (const k of kinds) assert.ok(did.leaps.some(l => l.startsWith('leap ' + k)), what + ' takes a ' + k + ': ' + show(did))
    assert.ok(did.routes === 1, what + ' in one go: ' + show(did))
    if (near) said.push(what + ' and at a foe in ' + did.time + ' s')
  }
  for (const who of [plain, skilled]) {
    course(pad(rows), more)
    const not = after(who, from, to, 25)
    assert.ok(!not.leaps.some(l => /leap [a-z]/.test(l)), what + ' only for who goes by the hands: ' + show(not))
    if (who === plain) assert.ok(!not.hit && !not.off, what + ' without them: ' + show(not))
  }
}
{
  // Home from the top of a shaft too deep to jump down, and a tunnel at the foot: from ledge to ledge.
  const down = who => {
    course(pad(['TTTT', 'Tf0T', 'TT0T', 'TT0T', '0000', '0000']), [...[11, 7, 3].map(y => [LEDGE, 1, 4, y, side.e]), ...along(2, 3, j => along(3, 23, y => [700, 2, j, y])).flat()])
    for (const o of [plain, skilled, light, climber, foe]) put(o, at(22, 0, 0))
    put(who, at(1, 4, 15), {nextAt: clock}); stand({x: X + 40, z: Z + 40})
    const held = [], leaps = new Set()
    run(40, () => {
      const b = body(who), y = b.y - base
      if (b.grip && Math.abs(b.vy) < 0.01 && held[held.length - 1] !== y) held.push(y)
      for (const m of JSON.parse(db.route.key.find(who.key)?.legs ?? '[]')) if (/^leap/.test(m)) leaps.add(m)
      return y < 1 && !b.grip && !b.vy
    })
    return {held, leaps: [...leaps], y: body(who).y - base}
  }
  const did = down(climber)
  assert.ok(did.y < 1 && did.held.length === 4, 'down from ledge to ledge: ' + show(did))
  for (const who of [plain, skilled]) { const not = down(who); assert.ok(not.y === 15 && !not.leaps.length, 'and nobody else: ' + show(not)) }
  said.push('down a shaft from ledge to ledge, held at ' + did.held)
}
{
  // Somebody stands where a jump comes down: up beside them then, by the edge of the block and round its corner.
  course(pad(['000000000', '999000999', '000000000']))
  const did = after(climber, at(0, 1, 9), at(8, 1, 9), 25, {each: b => {
    const o = at(6, 1, 9); stand(o); assert.ok(Math.hypot(b.x - o.x, b.z - o.z) >= 0.59 || Math.abs(b.y - o.y) >= 1.8, 'not through them: ' + show(b))
  }})
  assert.ok(did.hit && did.leaps.some(l => l.startsWith('leap along')) && did.leaps.some(l => l.startsWith('leap pull')), 'up beside them: ' + show(did))
  said.push('round somebody at the edge in ' + did.time + ' s')
}
{
  // What they hang from ahead goes while they are on it: down they come, and hang on nowhere.
  const [, rows, more, from, to] = hands[0]
  course(pad(rows), more); let gone = false, still = 0, last
  const did = after(climber, from, to, 30, {each: b => {
    still = last && b.grip && last.x === b.x && last.y === b.y && last.z === b.z ? still + 1 : 0; last = b
    assert.ok(still < 200, 'nobody hangs on for good: ' + show(b))
    if (gone || b.grip !== 12 || b.x < X + 3) return
    gone = true; const row = db.townWork.key.find(hall.key), blocks = unpackBlocks(db.townPlan.key.find(hall.key).blocks)
    for (let s = 0; s * SECTION < blocks.length; s++) {
      const old = db.townBlocks.key.find(hall.key + '/' + s)
      db.townBlocks.key.update({...old, state: [...old.state].map((c, k) => { const b = blocks[s * SECTION + k]; return b.id === LEDGE && b.x >= X + 6 ? '0' : c }).join('')})
    }
    db.townWork.key.update({...row, stamp: row.stamp + 1n})
  }})
  assert.ok(gone && !did.hit && !body(climber).grip && !body(climber).vy, 'on their feet again: ' + show([did, body(climber)]))
  said.push('nobody hangs on once the ledge ahead is gone')
}
}
console.log((HANDS ? '' : 'PASS ') + said.join('; '))
