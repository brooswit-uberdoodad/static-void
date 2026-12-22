// Workers of one town share out what there is to do (townsfolk.ts toil): before
// they set out each speaks for a block or a tree and a place to stand that
// nobody else of the town has, and what one of them can't finish is free again
// for the others: they died, are held fast, were called off, or it was done
// meanwhile.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-jobs.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

// A room with two towns at peace. Who is bound where is read off the ways they
// walk and what they do there, not only off what they say they are doing.
function world(change) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-jobs-'))
  const {towns} = require('./fixtures/towns.cjs')(out, pack => { pack.towns.raid = {size: 20, first: 36_000, for: 60}; change(pack.towns) })
  ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
    {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
  const {SECTION} = require(out + '/check/masonry.js'), {townsOf} = require(out + '/check/survey.js')
  const {api, client, timer, db} = require('./test-module.cjs')(out)
  const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
  let clock = 1_000_000n
  a.timestamp.microsSinceUnixEpoch = clock
  api.joinRoom(a, {roomId: 'alpha', intent: 'host'})
  const w = {towns, db, SECTION, here: name => townsOf(Number(db.roomSeed.roomId.find('alpha')?.seed ?? 0)).find(t => t.name === name)}
  w.hands = (name = 'ember') => [...db.folk.iter()].filter(f => f.town === 'alpha/' + name && f.unit === name + '-worker' && db.npc.key.find(f.key)?.health)
  w.body = f => db.npcBody.key.find(f.key)
  w.works = (name = 'ember') => [...db.townWork.iter()].filter(o => o.town === 'alpha/' + name)
  // Where they are going, or came to: the last of their way that is still ahead of them. Nowhere, while they look for a new one.
  w.bound = f => {
    const way = db.route.key.find(f.key), legs = JSON.parse(way?.legs ?? '[]'), b = w.body(f)
    if (!way) return ''
    return (f.leg * 4 < legs.length ? legs.slice(-4, -1) : [Math.round(b.x), Math.round(b.z), b.y]).join()
  }
  // What they have spoken for: TARGET@PLACE, behind the job while they are only on the way to a gate.
  w.claim = f => { const [, job, at] = f.job === 'gate' ? f.at.match(/^(\w*) ?(.*)$/) : [, f.job, f.at], cut = at.lastIndexOf('@')
    return {job, target: cut < 0 ? at : at.slice(0, cut), place: cut < 0 ? '' : at.slice(cut + 1)} }
  w.state = (key, change) => {
    for (const r of [...db.townBlocks.iter()].filter(r => r.work === key)) db.townBlocks.key.update({...r, state: [...r.state].map((c, i) => change(r.section * SECTION + i, c)).join('')})
    const all = [...db.townBlocks.iter()].filter(r => r.work === key).map(r => r.state).join(''), full = db.townPlan.key.find(key).full, row = db.townWork.key.find(key)
    const missing = [...full].filter((c, i) => (all[i] ?? '0') === '0').length, hurt = [...full].filter((c, i) => (all[i] ?? '0') !== '0' && all[i] !== c).length
    db.townWork.key.update({...row, missing, hurt, stamp: clock + 1n})
  }
  w.block = (key, i) => [...db.townBlocks.iter()].find(r => r.work === key && r.section === Math.floor(i / SECTION))?.state[i % SECTION] ?? '0'
  // Every tick: nobody goes where another of the town goes, for the same work, block or tree.
  w.most = {block: 0, mine: 0, tree: 0, store: 0, gate: 0, places: 0}; w.shared = 0; w.trips = 0
  w.check = () => {
    for (const name of ['ember', 'tide']) {
      const hands = w.hands(name), count = {}, ends = new Map(), claims = new Map(), places = new Map()
      for (const f of hands) {
        count[f.job] = (count[f.job] ?? 0) + 1
        const said = JSON.stringify([f.key, f.job, f.at]), {job, target, place} = w.claim(f)
        if (['block', 'mine', 'tree'].includes(f.job)) {
          const to = f.job + ' ' + w.bound(f); w.trips++
          if (w.bound(f) && ends.has(to)) { w.shared++; if (w.strict) assert.fail('two for one place: ' + said + ' and ' + ends.get(to)) }
          ends.set(to, said)
        }
        if (!w.strict) continue
        if ((job === 'block' && /#\d+$/.test(target)) || (job === 'tree' && target)) {
          assert.ok(!claims.has(job + target), 'two for one thing: ' + said + ' and ' + claims.get(job + target)); claims.set(job + target, said) }
        if (place && job !== 'store') { assert.ok(!places.has(place), 'two spoke for one place: ' + said + ' and ' + places.get(place)); places.set(place, said) }
      }
      for (const [job, n] of Object.entries(count)) if (n > (w.most[job] ?? 0)) w.most[job] = n
    }
  }
  w.strict = true
  w.tick = () => {
    clock += 100_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp) api.campTurn(timer(clock), {clock: camp})
    w.check()
  }
  w.run = (seconds, each) => { for (let i = 0; i < seconds * 10; i++) { w.tick(); each?.() } }
  w.until = (yes, most, what, each) => { let s = 0; for (; s < most * 10; s++) { const it = yes(); if (it) return it; w.tick(); each?.() } assert.fail(what + ' within ' + most + ' s: ' + JSON.stringify(w.hands().map(f => [f.key, f.job, f.at, f.tries, f.shun]))) }
  w.now = () => clock
  // Held where they are: they think, and get nowhere.
  w.hold = f => { const at = w.body(f); return () => db.npcBody.key.update({...w.body(f), x: at.x, z: at.z, y: at.y}) }
  w.fell = ({x, z}) => { const key = 'alpha/' + x + '/' + z, row = db.felling.key.find(key)
    if (row) db.felling.key.update({...row, left: 0}); else db.felling.insert({key, roomId: 'alpha', x, z, left: 0, base: 0}) }
  return w
}
const blockAt = target => { const cut = target.lastIndexOf('#'); return [target.slice(0, cut), +target.slice(cut + 1)] }
const said = []

// ---- Building and gathering, all at once and all apart ----
{
  const w = world(t => { t.start = {gold: 900, wood: 900, built: 2, workers: 8} })
  let blocks = 0, sites = 0
  w.run(240, () => {
    const at = w.hands().filter(f => f.job === 'block').map(f => w.claim(f)).filter(c => /#\d+$/.test(c.target))
    blocks = Math.max(blocks, new Set(at.map(c => c.target)).size)
    sites = Math.max(sites, ...Object.values(at.reduce((n, c) => { const [k] = blockAt(c.target); n[k] = (n[k] ?? 0) + 1; return n }, {})))
  })
  assert.ok(blocks >= 4 && sites >= 4, 'several at one building, each with a block of their own: ' + [blocks, sites])
  assert.ok(w.most.mine >= 2 && w.most.tree >= 2, 'several at the mine and in the forest: ' + JSON.stringify(w.most))
  assert.ok(w.works().some(o => o.finished && o.name === 'farm'), 'and a farm is up')
  said.push(w.trips + ' looks at 8 workers a town, none bound for another\'s place, up to ' + sites + ' at one building')

  // ---- One dies on the way: what they spoke for goes up all the same ----
  const left = f => JSON.parse(w.db.route.key.find(f.key)?.legs ?? '[]').length / 4 - f.leg // legs to go
  const target = f => { const c = w.claim(f); return f.job === 'block' && /#\d+$/.test(c.target) && w.block(...blockAt(c.target)) === '0' && left(f) >= 8 && c.target }
  const lost = w.until(() => w.hands().find(target), 240, 'somebody on their way to a block'), block = target(lost)
  w.db.npc.key.update({...w.db.npc.key.find(lost.key), health: 0})
  assert.ok(!w.hands().some(f => w.claim(f).target === block), 'nobody else had it')
  w.until(() => w.block(...blockAt(block)) !== '0', 240, 'the block of the one who died is laid')

  // ---- One is held fast: they let go of it, and somebody else lays it ----
  const stuck = w.until(() => w.hands().find(target), 240, 'another on their way'), theirs = target(stuck), hold = w.hold(stuck), t0 = w.now()
  w.until(() => w.claim(w.db.folk.key.find(stuck.key)).target !== theirs, 12, 'who gets nowhere lets go', hold)
  const freed = Number(w.now() - t0) / 1e6; assert.ok(freed >= 2, 'only once they have tried')
  w.until(() => w.block(...blockAt(theirs)) !== '0', 240, 'and it is laid by somebody else', hold)
  assert.ok(w.db.folk.key.find(stuck.key), 'who was held is still there')
  w.until(() => w.db.folk.key.find(stuck.key).wood + w.db.folk.key.find(stuck.key).gold > 0 || w.db.folk.key.find(stuck.key).job === 'block' && !w.db.folk.key.find(stuck.key).tries, 60, 'and goes on, let go')
  said.push('held fast, let go after ' + freed + ' s')

  // ---- It is done before they are there: on to something else, and nothing paid for it twice ----
  const late = w.until(() => w.hands().find(target), 240, 'a third on their way'), done = target(late), [work, i] = blockAt(done)
  w.state(work, (n, c) => n === i ? w.db.townPlan.key.find(work).full[i] : c)
  w.until(() => w.claim(w.db.folk.key.find(late.key)).target !== done, 90, 'they leave what is done')
  w.run(20); assert.equal(w.block(work, i), w.db.townPlan.key.find(work).full[i])

  // ---- A tree felled by somebody else meanwhile ----
  const cutter = w.until(() => w.hands().find(f => f.job === 'tree' && w.claim(f).target && left(f) > 0), 240, 'one on their way to a tree')
  const [x, z] = w.claim(cutter).target.split(',').map(Number)
  w.fell({x, z})
  w.until(() => w.claim(w.db.folk.key.find(cutter.key)).target !== x + ',' + z, 90, 'they leave the stump')
  w.until(() => { const f = w.db.folk.key.find(cutter.key); return f.job === 'block' || f.gold + f.wood > 0 }, 120, 'and find something else to do')

  // ---- A room saved before anybody spoke for anything ----
  // Only the work, a tree or nothing at all was written down then.
  for (const f of w.db.folk.iter()) if (f.unit.endsWith('worker')) {
    const {job, target} = w.claim(f)
    w.db.folk.key.update({...f, at: f.job === 'block' ? blockAt(target)[0] || target : f.job === 'tree' ? target : ''}) }
  const stood = [...w.db.townBlocks.iter()].reduce((n, r) => n + [...r.state].filter(c => c !== '0').length, 0), kept = w.hands().map(f => f.key)
  w.strict = false; w.run(60); w.strict = true; w.run(60)
  assert.deepEqual(w.hands().map(f => f.key).filter(k => kept.includes(k)), kept, 'everybody is still there')
  assert.ok([...w.db.townBlocks.iter()].reduce((n, r) => n + [...r.state].filter(c => c !== '0').length, 0) > stood + 50, 'and builds on')
}

// ---- A town behind its wall: out by the gate, and home to mend ----
{
  const w = world(t => { t.start = {gold: 100, wood: 100, built: 12, workers: 8} })
  w.run(1)
  // With its mine dug out they are all bound for the forest by the gate, and each has their tree already.
  w.db.town.key.update({...w.db.town.key.find('alpha/ember'), ore: 0})
  let trees = 0, through = 0
  w.run(150, () => {
    const at = w.hands().filter(f => f.job === 'gate').map(f => w.claim(f)); through = Math.max(through, at.length)
    trees = Math.max(trees, new Set(at.filter(c => c.job === 'tree').map(c => c.target)).size)
  })
  assert.ok(trees >= 4 && through >= 4, 'several by the gate at once, each to a tree of their own: ' + [trees, through])

  // Breached in two places: two mend it, a block each and apart.
  const hall = w.works().find(o => o.name === 'hall')
  w.db.town.key.update({...w.db.town.key.find('alpha/ember'), gold: 6000, wood: 6000})
  w.state(hall.key, (n, c) => n < 160 ? '0' : c)
  let menders = 0
  w.until(() => { menders = Math.max(menders, new Set(w.hands().map(f => w.claim(f)).filter(c => c.job === 'block' && c.target.startsWith(hall.key + '#')).map(c => c.target)).size); return !w.db.townWork.key.find(hall.key).missing }, 400, 'the hall is mended')
  assert.equal(menders, 2, 'by two, each with a block of their own')
  said.push(through + ' through the gate at once to ' + trees + ' trees, and a breach mended by two')
}

// ---- One tree and nothing else: one goes, the rest idle until it is theirs ----
{
  const w = world(t => { t.start = {gold: 0, wood: 0, built: 12, workers: 6}; t.order = ['hall', 'farm']; t.wood.each = 4000 })
  w.run(1)
  const [last, ...rest] = w.here('ember').trees
  for (const tree of rest) w.fell(tree)
  w.db.town.key.update({...w.db.town.key.find('alpha/ember'), ore: 0})
  const at = last.x + ',' + last.z, has = () => w.hands().filter(f => w.claim(f).job === 'tree')
  let first = w.until(() => has()[0], 60, 'one goes for the tree')
  assert.equal(w.claim(first).target, at)
  w.run(30, () => assert.ok(has().length <= 1, 'one at a time: ' + JSON.stringify(w.hands().map(f => [f.job, f.at, f.wood]))))
  assert.ok(w.hands().filter(f => ['', 'rest'].includes(f.job)).length >= 4, 'the rest have nothing to do: ' + w.hands().map(f => f.job))
  w.until(() => first = has()[0], 60, 'somebody has it')
  w.db.npc.key.update({...w.db.npc.key.find(first.key), health: 0})
  const next = w.until(() => has()[0], 30, 'it is somebody else\'s')
  assert.notEqual(next.key, first.key)
  said.push('one tree for six is one\'s, and the next one\'s when they die')
}
console.log('PASS ' + said.join('; '))
