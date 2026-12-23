// A town that more foes are in than its fighters can hold off (folk.flees, townsfolk.ts):
//   1. What a world pack may say of it.
//   2. Raiders come in and stay, and nobody is left to hold the town: its workers
//      leave by a gate and dig at the mine meanwhile, and are alive when the
//      raiders have gone. Then they come home with what they dug, the town
//      mends, and takes on more of them. Every coin of it is on the books, and
//      nobody is raised for nothing.
//   3. The same raiders before a pack that says nothing of it: the workers stay
//      in the town, and fall.
//   4. The same raiders with two of its own there to fight, three to one: nobody
//      leaves work.
//   5. The raiders stand by near the town, in nobody's way: whoever is called to
//      arms stays and is trained, while the workers are out. Then their raid is
//      over, and with them there still the workers come home.
//   6. With no raid on, one of them stands in the town and is after nobody: the
//      workers stay at work. Another comes in who does go for them, on no raid
//      either: they leave for as long as that lasts.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-flees.test.cjs
'use strict'
const assert = require('node:assert/strict')
const RAIDERS = 6, LIVE = 4, STAY = 5 * 60
const stage = flees => require('./fixtures/homes.cjs')({metal: 400, change: p => {
  p.towns.order = ['hall', 'farm', 'house', 'farm', 'barracks']; p.towns.raid.first = 36_000
  p.towns.start = {...p.towns.start, gold: 2000, wood: 1000, built: 5, workers: 4}
  Object.assign(p.towns.folk, {meals: 8, quiet: 20, wages: 4, digs: true, ...flees && {flees: true}})
}})

function raid(staged, {held, near} = {}) {
  const w = staged.open('alpha'), {db} = w, [ember, tide] = w.sites.map(s => s.name), {site} = w.sites[0], n = site.size
  const role = (name, f) => w.unit(name, f.unit).role, armed = name => w.people(name).filter(f => !['folk', 'worker'].includes(role(name, f)))
  const workers = () => w.people(ember, 'worker')
  const inside = f => { const c = db.npc.key.find(f.key); return c.x >= site.x && c.z >= site.z && c.x < site.x + n && c.z < site.z + n }
  const fall = who => w.lose(() => { for (const f of who) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) })
  w.run(1, w.books)
  w.until('it works, and has people in arms', 40 * 60, () => workers().length >= 4 && armed(ember).length >= 2 && w.people(tide).length >= RAIDERS && w.stores(ember).food >= 120, w.books)
  // Some fall before anybody can get away.
  if (!held) fall([...armed(ember), ...workers().slice(LIVE)])

  // They come in by the hall and go for whoever they see; one who heads for home is back there again.
  const raiders = w.people(tide).slice(0, RAIDERS), work = w.sites[0].plan?.works?.[0] ?? w.sites[0].works?.[0], door = work.front
  const put = (f, i) => { const x = site.x + door.x + i % 3,  z = site.z + door.z + (i / 3 | 0), y = site.base
    db.npc.key.update({...db.npc.key.find(f.key), health: 500, x: Math.round(x), z: Math.round(z)})
    db.npcBody.key.update({...db.npcBody.key.find(f.key), x, z, y, vy: 0, grip: 0}) }
  const stay = () => raiders.forEach((f, i) => {
    if (held || !inside(f)) put(f, i)
    if (held) db.folk.key.update({...db.folk.key.find(f.key), nextAt: w.clock + 900_000_000n})
    // Whom the town trains meanwhile is no help to it.
    else fall(armed(ember)) })
  w.lose(() => { raiders.forEach(put)
    // As soldiers, on a raid that lasts.
    for (const f of raiders) db.folk.key.update({...db.folk.key.find(f.key), unit: tide + '-fighter', raid: true})
    db.town.key.update({...w.town(tide), raidUntil: w.clock + 36_000_000_000n}) })
  const notes = {before: workers().length, born: w.town(ember).born, out: 0, dug: w.town(ember).ore}
  if (near) {
    // Outside, there to stay, and after nobody.
    const spots = [40, 41, 42].flatMap(d => [0, 1].map(i => ({x: site.x - d, z: site.z + (n >> 1) + i})))
    const wait = (but = []) => raiders.forEach((f, i) => {
      if (but.includes(f)) return
      const {x, z} = spots[i], b = db.npcBody.key.find(f.key)
      db.npc.key.update({...db.npc.key.find(f.key), health: 500, x, z}); db.npcBody.key.update({...b, x, z, y: site.base, vy: 0, grip: 0})
      db.folk.key.update({...db.folk.key.find(f.key), foe: '', nextAt: w.clock + 900_000_000n}) })
    let out = 0
    w.until('somebody is in arms again', 10 * 60, () => { wait(); out = Math.max(out, workers().filter(f => !inside(f)).length); return armed(ember).length >= 2 }, w.books)
    const trained = armed(ember).length
    w.run(30, () => { wait(); fall(armed(ember)); w.books() })
    const away = workers().filter(f => !inside(f)).length
    w.lose(() => { for (const f of raiders) db.folk.key.update({...db.folk.key.find(f.key), raid: false}) })
    w.until('the workers are home', 3 * 60, () => { wait(); fall(armed(ember)); return workers().every(inside) }, w.books)
    // On no raid, any of them: one in the town who is only leaving, and then one who fights there as well.
    const [leaves, fights] = raiders, row = f => db.folk.key.find(f.key), outside = () => workers().filter(f => !inside(f) && row(f).job === 'flee').length
    const fled = () => workers().filter(f => row(f).job === 'flee').length
    let past = 0, struck = 0, gone = 0
    w.run(30, () => { wait(); put(leaves, 0); fall(armed(ember)); past = Math.max(past, fled()); w.books() })
    w.lose(() => { put(fights, 1); db.folk.key.update({...row(fights), nextAt: w.clock}) })
    // Nobody tells that one what to do: only the others are kept where they are.
    w.run(90, () => { wait([fights]); put(leaves, 0); fall(armed(ember)); w.books()
      if (inside(fights)) db.npc.key.update({...db.npc.key.find(fights.key), health: 500})
      assert.ok(![leaves, fights].some(f => row(f).raid) && !row(leaves).foe)
      struck += +(!!row(fights).foe && inside(fights)); gone = Math.max(gone, outside()) })
    return {before: notes.before, out, armed: trained, away, past, struck: struck > 0, gone}
  }
  if (held) {
    let left = 0
    w.run(60, () => { stay(); w.books(); left = Math.max(left, workers().filter(f => /\bflee\b/.test(f.job + ' ' + f.at)).length) })
    return {...notes, left}
  }
  w.run(STAY, () => { stay(); w.books(); notes.out = Math.max(notes.out, workers().filter(f => !inside(f)).length) })
  notes.alive = workers().length; notes.dug -= w.town(ember).ore
  if (!staged.towns.folk.flees) return notes

  fall(raiders)
  const {learnt, blocks} = w.ledger
  w.until('what they dug is home', 5 * 60, () => workers().length > 0 && workers().every(f => !f.gold), w.books)
  w.until('they mend the town, and more are taken on', 10 * 60, () => w.ledger.learnt > learnt && w.ledger.blocks > blocks && workers().length > notes.alive, w.books)
  return {...notes, after: workers().length, learnt: w.ledger.learnt - learnt, blocks: w.ledger.blocks - blocks}
}
const flees = stage(true), {towns, check} = flees
check(towns)
for (const no of [1, 'yes', null]) assert.throws(() => check({...towns, folk: {...towns.folk, flees: no}}), /folk flees must be/)
const out = raid(flees), stood = raid(stage()), held = raid(flees, {held: true}), called = raid(flees, {near: true})
assert.ok(out.alive >= out.before - 1 && out.alive >= stood.alive + 2, `they live, who would have fallen: ${out.alive}, ${stood.alive}`)
assert.ok(out.dug > 0, 'and they dig meanwhile')
assert.equal(held.left, 0, 'nobody leaves a town that is held')
assert.ok(called.out >= LIVE - 1, 'the workers are out, with raiders near')
assert.ok(called.away >= 1, 'who stay out while it lasts')
assert.ok(called.armed >= 2, 'and whoever is called to arms is trained')
assert.equal(called.past, 0, 'nobody leaves for one who is only on the way home')
assert.ok(called.struck && called.gone >= 1, 'but they do for one who fights them there, on a raid or not')
console.log(`PASS towns-flees: ${JSON.stringify(out)}, without a word ${JSON.stringify(stood)}, with raiders near ${JSON.stringify(called)}`)
