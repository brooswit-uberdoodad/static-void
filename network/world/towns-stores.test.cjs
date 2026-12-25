// What a town has lies in its buildings, and is what they hold together (stores.ts, townsfolk.ts lotsOf).
//   1. The sharing out by itself: whatever comes in, is spent or is put by, no more and no less of it is there afterwards,
//      it comes in where it was brought, and what is only put by stays where it lies.
//   2. A world saved before buildings held anything of their own: nothing of it moves, however often it is opened,
//      and what its players are told of it is the same.
//   3. A town with next to nothing in its hall builds with what lies in another building of its own. What players are
//      told is the sum. All of it is on the books at every tick.
//      What somebody deals with it for in a building comes into that one and out of it.
//   4. That building in ruins, and the hall too: what lay there is the town's still, and it builds itself up again with it.
//   5. A batch is stored where it is smelted.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-stores.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {towns, open, out} = require('./fixtures/homes.cjs')({gather: true, change: p => { p.towns.raid = {size: 2, first: 3600, for: 120}; for (const t of p.towns.towns) t.studies = [] }})
const notes = [], text = r => JSON.stringify(r, (_, v) => typeof v === 'bigint' ? String(v) : v), dump = (db, t) => [...db[t].iter()].map(text).sort()

// ---- 1. By itself ----
{
  const {RESOURCES, plus, stock, total} = require(out + '/check/ledger.js'), {shareOut, sumOf} = require(out + '/check/stores.js')
  let roll = 88172645
  const die = n => { roll ^= roll << 13; roll ^= roll >>> 17; roll ^= roll << 5; return (roll >>> 0) % n }
  const some = most => stock(Object.fromEntries(RESOURCES.map(r => [r, die(3) ? die(most) : 0])))
  for (let i = 0; i < 4000; i++) {
    const lots = [0, 3, 4, 1002].slice(0, 1 + die(4)).map(at => ({at, town: some(60), war: some(30)})), was = JSON.stringify(lots), had = sumOf(lots)
    const goal = {town: stock(), war: stock()}, to = lots[die(lots.length)].at, put = !(i % 3)
    for (const r of RESOURCES) {
      const all = had.town[r] + had.war[r]
      if (put) { goal.war[r] = die(all + 1); goal.town[r] = all - goal.war[r] } else for (const purse of ['town', 'war']) goal[purse][r] = die(3) ? die(had[purse][r] + 20) : had[purse][r]
    }
    const now = shareOut(lots, goal, to), held = lot => plus(lot.town, lot.war)
    assert.equal(JSON.stringify(lots), was, 'what it is given is left alone')
    assert.deepEqual(sumOf(now), goal, 'all of it, and no more')
    for (const [k, lot] of now.entries()) for (const r of RESOURCES) {
      const [a, b] = [held(lots[k])[r], held(lot)[r]], more = held(goal)[r] - held(had)[r]
      assert.ok(Number.isInteger(lot.town[r]) && lot.town[r] >= 0 && lot.war[r] >= 0, 'nobody is in debt')
      if (put) assert.equal(b, a, 'what is put by stays where it lies')
      if (lot.at !== to) assert.ok(b <= a, 'only the building it is brought to gets any')
      // The hall is asked last.
      if (!lot.at && to && more < 0 && b < a && goal.town[r] <= had.town[r] && goal.war[r] <= had.war[r]) for (const purse of ['town', 'war']) if (lot[purse][r] < lots[k][purse][r])
        assert.ok(now.slice(1).every(o => !o[purse][r]), 'the hall gives only what no other has')
    }
  }
  assert.ok(total(sumOf([]).town) === 0)
}

const told = (w, as = w) => { const p = {sender: as.host.sender, db: w.db}, all = w.api.townsInMyRoom(p); assert.equal(all.length, 2); return text([all, w.api.storesInMyRoom(p)]) }
const held = w => name => w.stores(name)

// ---- 2. A world from before ----
{
  const old = open('alpha')
  old.run(120, old.books)
  // Before, there was no such table: whatever a town had was on these rows.
  const names = old.sites.map(s => s.name), had = names.map(held(old))
  for (const g of [...old.db.workStock.iter()]) {
    const hall = old.db.town.key.find(g.town), row = old.db.townStock.key.find(g.town + '/stock/' + g.resource)
    if (row) old.db.townStock.key.update({...row, amount: row.amount + g.amount, war: row.war + g.war})
    else old.db.town.key.update(g.resource === 'gold' ? {...hall, gold: hall.gold + g.amount, warGold: hall.warGold + g.war} : {...hall, wood: hall.wood + g.amount, warWood: hall.warWood + g.war})
    old.db.workStock.key.delete(g.key)
  }
  assert.deepEqual(names.map(held(old)), had)
  const saved = ['town', 'townStock', 'townWork', 'townBlocks', 'folk', 'burden', 'training', 'item'].map(t => [t, dump(old.db, t)]), said = told(old)
  const once = open('alpha', {from: old}), twice = open('alpha', {from: once})
  for (const w of [once, twice]) {
    for (const [t, rows] of saved) assert.deepEqual(dump(w.db, t), rows, t + ' is as it was saved')
    assert.deepEqual(names.map(held(w)), had); assert.equal(told(w, old), said); assert.equal(w.db.workStock.count(), 0)
  }
  // And they go on from there, with every bit of it on the books.
  twice.until('they build on', 300, () => twice.ledger.blocks > 5, twice.books)
  notes.push('a world saved before: the same ' + had.map(h => h.gold + ' gold and ' + h.wood + ' wood').join(' and ') + ', opened once or twice')
}

// ---- 3. and 4. Out of any building of its own, whole or not ----
const w = open('alpha'), {db, api} = w, [n] = w.sites.map(s => s.name), key = 'alpha/' + n
w.run(1)
const put = (work, goods) => w.lose(() => { for (const [resource, amount] of Object.entries(goods)) {
  const row = {key: work.key + '/stock/' + resource, roomId: 'alpha', town: work.town, work: work.key, resource, amount, war: 0}
  if (db.workStock.key.find(row.key)) db.workStock.key.update(row); else db.workStock.insert(row)
} })
const bare = () => w.lose(() => { db.town.key.update({...w.town(n), gold: 0, wood: 0, warGold: 0, warWood: 0}); for (const s of [...db.townStock.iter()]) if (s.town === key) db.townStock.key.update({...s, amount: 0, war: 0}) })
const inIt = work => Object.fromEntries([...db.workStock.iter()].filter(g => g.work === work.key).map(g => [g.resource, g.amount + g.war]))
const farm = w.works(n, 'farm')[0], LOT = {gold: 900, wood: 900, stone: 900, food: 400, metal: 40}
bare(); put(farm, LOT)
{
  const p = {sender: w.host.sender, db}, row = api.townsInMyRoom(p).find(t => t.name === n), has = w.stores(n)
  assert.deepEqual([row.gold + row.warGold, row.wood + row.warWood], [has.gold, has.wood]); assert.equal(row.gold, 900, 'players are told what it has all together')
  for (const s of api.storesInMyRoom(p)) if (s.town === key) { assert.equal(s.key, key + '/stock/' + s.resource); assert.equal(s.amount + s.war, has[s.resource], s.resource) }
  const before = w.ledger.blocks
  w.until('it builds with what is in its farm', 240, () => w.ledger.blocks > before + 30, w.books)
  const left = inIt(farm)
  assert.ok((left.wood ?? 0) < 900 || (left.stone ?? 0) < 900, 'and that is where it was taken')
  notes.push('an empty hall and a full farm: ' + (w.ledger.blocks - before) + ' blocks, out of what lay there')
}
// Somebody deals with it there: what they bring lies there, and what they get comes from there while there is any. Nothing else moves.
{
  const {people} = api.inside, hall = w.works(n, 'hall')[0], dealt = (at, takes, gives) => w.lose(() => assert.equal(people.deal(w.host, key, {takes, gives, at: at.key}), true))
  const inHall = () => [text(w.town(n)), ...[...db.townStock.iter()].filter(s => s.town === key && s.resource !== 'metal').map(text)], metal = () => db.townStock.key.find(key + '/stock/metal').amount
  w.lose(() => put(farm, {...LOT, stone: 3000})); const was = inHall(), had = w.stores(n), there = inIt(farm), bars = metal()
  dealt(farm, {metal: 7}, {stone: 5}); assert.equal(metal(), bars, 'none of it comes to the hall'); assert.deepEqual(inIt(farm), {...there, metal: there.metal + 7, stone: there.stone - 5})
  dealt(hall, {metal: 3}); assert.equal(metal(), bars + 3)
  assert.deepEqual(inHall(), was); assert.deepEqual(w.stores(n), {...had, metal: had.metal + 10, stone: had.stone - 5})
  // Gold for a piece of gear somebody sells there, though other buildings have some too: out of the purse of that one.
  const more = w.works(n).find(k => ![farm.key, hall.key].includes(k.key)); put(more, {gold: 200}); const all = w.stores(n).gold, lay = inIt(farm).gold
  dealt(farm, {}, {gold: 15}); assert.equal(inIt(farm).gold, lay - 15); assert.equal(inIt(more).gold, 200); dealt(more, {}, {gold: 15}); assert.equal(inIt(more).gold, 185); assert.equal(inIt(farm).gold, lay - 15)
  assert.deepEqual(inHall(), was); assert.equal(w.stores(n).gold, all - 30)
}
{
  w.raze(farm); w.raze(w.works(n, 'hall')[0])
  bare(); put(farm, LOT)
  const before = w.stores(n), blocks = w.ledger.blocks
  w.run(1, w.books)
  assert.ok(before.wood === 900 && w.stores(n).wood > 700, 'what lies in ruins is still theirs')
  w.until('and is good for mending them', 240, () => w.ledger.blocks > blocks + 10, w.books)
  notes.push('in ruins, the hall too: all ' + before.wood + ' wood still there, and spent on mending')
}
// ---- 5. Made there, kept there ----
{
  const w = open('beta'), {db} = w, [{name}] = w.sites, key = 'beta/' + name
  const plenty = () => w.lose(() => { db.town.key.update({...w.town(name), gold: 3000, wood: 3000}); for (const s of [...db.townStock.iter()]) if (s.town === key && s.resource !== 'metal') db.townStock.key.update({...s, amount: 900}) })
  w.run(1); plenty()
  // Whatever they begin is up at once, to come to those who need metal sooner.
  const up = what => w.works(name, what).some(k => k.finished)
  w.until('a smelter, and a barracks', 200, () => up('smelter') && up('barracks'), () => { for (const k of [...db.townWork.iter()]) if (k.town === key && !k.finished) w.raise(k) })
  const smelter = w.works(name, 'smelter')[0], metal = () => db.workStock.key.find(smelter.key + '/stock/metal'), before = w.stores(name).metal
  plenty()
  w.until('a batch is done, and lies where it was smelted', 120, () => !!metal(), w.books)
  assert.equal(w.stores(name).metal, before + metal().amount + metal().war)
  notes.push((metal().amount + metal().war) + ' metal lies in the smelter it was made in')
}
console.log('PASS towns-stores: what a town has is what its buildings hold\n  ' + notes.join('\n  '))
