// Buying from a town and selling to it, in real towns (index.ts tradeWith,
// tradeIntent, trade_lines; stalls.ts; townsfolk.ts counter and deal).
//   shown    Beside a fence or a shopkeeper a player sees what they deal in, with prices. What the town is out of has a line that
//            says so, and what no town deals in has none. From afar, through a wall and with a worker there is nobody to deal with.
//            A fence going about stands still for whoever is dealing with it, and goes on after.
//   sold     What is sold to a fence goes from the backpack into that town's stores, once, for gold out of them, and its
//            people use it. No other town has anything to do with it, and the fence has none of it to sell.
//   bought   The hall's shop sells what the town can spare, buys nothing, and is out of it when no more can be spared.
//   round    Bought in the hall and sold to the same town's fence, in one go or bit by bit, across what the town needs: never a coin gained.
//   refused  A worse price than was shown, too much, no gold, no room, nobody there any more: nothing at all changes.
//   gear     A sword sold to a fence is that very sword, and somebody else can buy it, for more; only one of two who want it gets it.
//   counter  A shop sells the gear on its own shelf, over what its own places need: the oldest, once, for every coin of its price.
//            Not for a price from before, a coin short or with no room. A fence with no room for more buys no gear.
//   outpost  What is sold to the fence at the hall can be bought back from the one at that town's outpost.
//   saved    A room saved in the middle of it and opened again has the same stores, purses and prices.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/trading.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const WORTH = {wood: 50, food: 40, metal: 300, gems: 900}, KINDS = ['gold', ...Object.keys(WORTH)], MOST = {gold: 1000}, EACH = 150
const swap = (s, was, now) => { assert.ok(s.includes(was), was); return s.replace(was, now) }
const ruled = s => [['twoHandedEquipment?:string,', '$& resource?:string, stack?:number, hundred?:number,'], ['impact?:number, block?:boolean', 'impact?:number, price?:number, block?:boolean'],
  ["sword: {hand:'one',", "sword: {price:60, hand:'one',"],
  ["  bow: {hand:'two', equipment:'bow'},", '$&\n' + KINDS.map(r => `  ${r}: {resource:'${r}', stack:${MOST[r] ?? EACH}${WORTH[r] ? ', hundred:' + WORTH[r] : ''}},`).join('\n')]].reduce((s, [was, now]) => swap(s, was, now), s)
const stage = homes({metal: 400, stations: true, ruled, change: p => {
  p.towns.raid = {size: 2, first: 36_000, for: 60}; p.towns.workers = 2
  Object.assign(p.towns.folk, {start: 8, hands: 2, wanders: true}); Object.assign(p.towns.start, {gold: 3000, wood: 3000, food: 600, built: 14})
  p.towns.buildings.hall.jobs = {}
  p.towns.tilesets.town.tiles.find(o => o.room === 'council').stations[2].kind = 'counter'
  for (const t of p.towns.towns) {
    for (const u of t.units) if (u.role === 'soldier') u.cost = {gold: 10, metal: 9000}; else if (u.at === 'barracks') { u.at = 'hall'; u.places = u.role === 'guard' ? 1 : 2 }
    const more = {at: 'hall', seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8}
    t.units.push({...more, creature: t.name + '-fence', role: 'fence', cost: {gold: 30}, station: ['desk', 'post']}, {...more, creature: t.name + '-keeper', role: 'shopkeeper', cost: {gold: 40}, station: ['counter']},
      // Who learns to wear a sword made in the hall, where two at a time can. Nobody does: it costs what no town has.
      {...more, creature: t.name + '-blade', role: 'soldier', cost: {gold: 60, metal: 9000}, equipment: 'sword', station: ['counter'], kit: [{'kit0.mainHand': 'sword'}]})
  }
  p.towns.buildings.hall.recipes = [{name: 'sword', from: {metal: 10}, items: {sword: 1}, seconds: 10, station: ['desk']}]
}})
const {pays, asks} = require(stage.out + '/check/market.js')
const w = stage.open('alpha'), {db, api} = w, [n, other] = w.sites.map(s => s.name)
const one = (town, role) => w.people(town, role)[0], bodyOf = f => db.npcBody.key.find(f.key)
w.until('both towns have somebody to deal with', 900, () => [n, other].every(t => one(t, 'fence') && one(t, 'shopkeeper') && db.station.key.find(one(t, 'shopkeeper').key)?.kind === 'counter' && db.folk.key.find(one(t, 'shopkeeper').key).job === 'wait'), w.books)

/** Somebody who plays there. */
function person(c, w_ = w) {
  const {db, api, survey, seed} = w_
  const who = c.sender, hex = who.toHexString(), row = () => db.player.identity.find(who), mine = () => [...db.item.iter()].filter(i => i.owner === hex)
  const p = {c, mine, world: w_,
    stand({x, z, y}) {
      const cell = {x: Math.round(x), z: Math.round(z)}
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n})
      for (const at of survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(at.key)) db.chunk.insert({key: at.key, roomId: row().roomId, payload: JSON.stringify(survey.materialize(row().roomId, seed, at.cx, at.cz))})
      db.player.identity.update({...row(), ...cell, health: 20}); db.motion.identity.update({...db.motion.identity.find(who), x, z, y: y ?? 0, vy: 0})
      c.timestamp.microsSinceUnixEpoch = w_.clock
    },
    with(trader) { api.tradeWith(c, {sequence: row().actionSeq + 1, trader}); return p.lines() },
    lines: () => api.tradeLines(c), line: (what, n) => p.lines().find(l => l.what === what && (n === undefined || l.n === n)),
    ask(side, what, n, gold) { api.tradeIntent(c, {sequence: row().actionSeq + 1, side, what, n, gold}) },
    has: r => mine().filter(i => i.def === r).reduce((sum, i) => sum + (db.stack.id.find(i.id)?.amount ?? 1), 0),
    /** Empty, and then with so many of each. */
    given(what = {}) {
      for (const i of mine()) { db.item.id.delete(i.id); db.stack.id.delete(i.id) }
      let place = 0
      for (const [def, all] of Object.entries(what)) for (let left = all; left > 0;) {
        const amount = Math.min(left, MOST[def] ?? (KINDS.includes(def) ? EACH : 1)), {id} = db.item.insert({id: 0n, roomId: row().roomId, def, owner: hex, slot: 'pack:' + place++, scope: 'pack:' + hex, x: 0, z: 0})
        if (KINDS.includes(def)) db.stack.insert({id, roomId: row().roomId, amount}); left -= amount
      }
    }}
  return p
}
const joined = (name, w_ = w) => { const c = w_.client({name, isEqual(o) { return o === this }, toHexString() { return 'c0ffee' + name }}); c.timestamp.microsSinceUnixEpoch = w_.clock; w_.api.joinRoom(c, {roomId: 'alpha', intent: 'join'}); return person(c, w_) }
const a = person(w.host), b = joined('B')
/** What a town has, and what is kept of it: changed here and there by the test, which is on nobody's books. */
const has = t => w.stores(t), need = (t, r) => db.townNeed.key.find('alpha/' + t + '/' + r) ?? [...db.townNeed.iter()].find(o => o.town === 'alpha/' + t && o.resource === r)
const put = (t, r, amount) => w.lose(() => {
  const row = w.town(t)
  if (r === 'gold') db.town.key.update({...row, gold: amount, warGold: 0}); else if (r === 'wood') db.town.key.update({...row, wood: amount, warWood: 0})
  else { const s = [...db.townStock.iter()].find(s => s.town === row.key && s.resource === r); db.townStock.key.update({...s, amount, war: 0}) }
})
/** Up to one of them, a cell off on a side with nothing between. */
function upTo(p, t, role, away = 1, f = one(t, role), at = p.world.db.npcBody.key.find(f.key)) {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { p.stand({x: at.x + dx * away, z: at.z + dz * away}); if (p.with(f.key).length) return f }
  assert.fail('no way up to the ' + role)
}
const everything = () => JSON.stringify([has(n), has(other), [...db.item.iter()].map(i => [i.id, i.owner, i.slot, db.stack.id.find(i.id)?.amount]), [...db.folk.iter()].map(f => [f.key, f.gold, f.wood])], (k, v) => typeof v === 'bigint' ? String(v) : v)
const sum = (...all) => KINDS.map(r => all.reduce((s, x) => s + (x.has ? x.has(r) : has(x)[r]), 0))

// ---- shown ----
a.given({gold: 500, wood: 100, gems: 5}); put(n, 'metal', 0)
{
  const f = upTo(a, n, 'fence'), at = bodyOf(f), lines = a.lines()
  assert.deepEqual([...new Set(lines.map(l => l.what))].sort(), ['food', 'metal', 'wood'], 'what the town deals in: no gems, though it is worth something elsewhere')
  assert.ok(lines.every(l => l.side === 'sell' && l.kind === 'resource' && l.trader === f.key), 'a fence buys')
  assert.deepEqual([a.line('wood').have, a.line('metal').why, a.line('metal').want], [100, 'none', 200], 'what I have of each, and what it is dying for')
  const {have, wood} = {have: has(n).wood, wood: need(n, 'wood').need}
  assert.equal(a.line('wood', 100).gold, pays({have, need: wood, worth: WORTH.wood}, 100), 'for what it has and needs')
  for (const away of [2.7, 9]) { a.stand({x: at.x + away, z: at.z}); assert.equal(a.with(f.key).length, 0, 'not from ' + away + ' cells') }
  upTo(a, n, 'fence'); assert.equal(a.with('').length, 0, 'and turned away again')
  const worker = one(n, 'worker'); a.stand({x: bodyOf(worker).x + 1, z: bodyOf(worker).z}); assert.equal(a.with(worker.key).length, 0, 'a worker sells nothing')
  const k = upTo(a, n, 'shopkeeper')
  assert.ok(a.lines().every(l => l.side === 'buy' && l.trader === k.key), 'a shop sells')
  assert.equal(b.lines().length, 0, 'nobody else sees it')
  assert.deepEqual([a.line('metal').why, a.line('metal').have, a.line('gems')], ['none', 0, undefined], 'out of one, and never had the other')
  // Close by, but with a wall of the hall between: put to stand against it from inside, and then with the way clear.
  const {minX, maxX, minZ, maxZ} = db.townSite.key.find(w.works(n, 'hall')[0].key), was = {...bodyOf(k)}, {world} = api.inside.sceneOf(w.host, 'alpha', true)
  const walls = []; for (let x = minX + 2; x <= maxX - 2; x++) for (const [z, dz] of [[minZ, 1], [maxZ, -1]]) if ([0, 1, 1.6].every(up => world.solid(x, was.y + up, z)) && [1, 2].every(d => !world.solid(x, was.y + 1, z + dz * d))) walls.push([x, z, dz])
  assert.ok(walls.length, 'a wall with room on the inside'); let through = 0
  for (const [x, z, dz] of walls) { db.npcBody.key.update({...was, x, z: z + dz}); a.stand({x, z: z - dz}); assert.equal(a.with(k.key).length, 0, 'not through the wall'); a.stand({x, z: z + 2 * dz}); if (a.with(k.key).length) through++ }
  assert.ok(through, 'though it would do inside'); db.npcBody.key.update(was)
}

// ---- and while they are at it ----
{
  const f = one(n, 'fence'), at = () => { const {x, z} = bodyOf(f); return {x, z} }, off = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)
  let from = at(); w.until('it goes about', 120, () => off(at(), from) > 2, w.books)
  upTo(a, n, 'fence'); from = at(); w.run(20, w.books); assert.ok(off(at(), from) < 0.05, 'it stands while I deal with it'); assert.ok(a.lines().length)
  a.stand({x: from.x + 6, z: from.z}); w.until('it goes on when I walk off', 120, () => off(at(), from) > 2, w.books)
}

// ---- sold ----
{
  put(n, 'metal', 0); a.given({metal: 60, wood: 40}); upTo(a, n, 'fence')
  const were = [has(n), JSON.stringify(has(other)), sum(a, n)], {gold} = a.line('metal', 60)
  assert.equal(gold, pays({have: 0, need: need(n, 'metal').need, worth: WORTH.metal}, 60))
  w.lose(() => a.ask('sell', 'metal', 60, gold)); a.ask('sell', 'metal', 60, gold)
  assert.deepEqual([a.has('metal'), a.has('gold'), has(n).metal, has(n).gold], [0, gold, 60, were[0].gold - gold], 'metal for gold, once')
  assert.deepEqual([JSON.stringify(has(other)), sum(a, n)], were.slice(1), 'none of it the other town\'s, and nothing made or lost')
  assert.equal([...db.item.iter()].filter(i => i.owner === 'fence:alpha/' + n).length, 0, 'the fence has none of it')
  upTo(b, n, 'fence'); assert.ok(!b.lines().some(l => l.side === 'buy'), 'and sells none')
  // What was brought is what they are taught their work with, as any of the town's.
  const guard = one(n, 'guard'); if (guard) w.kill(guard)
  put(n, 'metal', 0); w.run(20, w.books); assert.ok(!w.people(n, 'guard').length, 'no guard without any'); a.given({metal: 60}); upTo(a, n, 'fence'); w.lose(() => a.ask('sell', 'metal', 60, a.line('metal', 60).gold))
  w.until('a guard out of what I sold them', 400, () => w.people(n, 'guard').length === 1, w.books); assert.ok(has(n).metal < 60)
}

// ---- bought, and round ----
let trips = 0
{
  a.given({gold: 1000}); upTo(a, n, 'shopkeeper')
  const l = a.line('wood', 100), {need: called, keep} = need(n, 'wood'), was = has(n)
  assert.ok(l && !l.why, 'it has wood to spare'); assert.equal(l.gold, asks({have: was.wood, need: called, worth: WORTH.wood}, 100))
  w.lose(() => a.ask('buy', 'wood', 100, l.gold))
  assert.deepEqual([a.has('wood'), a.has('gold'), has(n).wood, has(n).gold], [100, 1000 - l.gold, was.wood - 100, was.gold + l.gold])
  const still = everything(); a.ask('sell', 'wood', 100, 0); assert.equal(everything(), still, 'the shop buys nothing')
  // With no more than is kept, there is none for sale, though there is some.
  const all = has(n).wood; put(n, 'wood', Math.min(keep, 200)); assert.deepEqual([a.line('wood').why, a.line('wood').have], ['none', 0], 'all it has is wanted'); a.ask('buy', 'wood', 1, 1000); assert.equal(a.has('wood'), 100)
  put(n, 'wood', all)
  // There and back, over and over, on both sides of what is needed: never richer, and nothing comes or goes.
  for (const [r, stocks] of [['wood', [called + 400, called + 60, 2 * called + 50]], ['food', [need(n, 'food').need + 40, 2 * need(n, 'food').need + 20]]]) for (const stock of stocks) for (const [out, back] of [[[100], [100]], [[100], [1, 9, 40, 50]], [[1, 1, 1, 97], [100]], [[30, 70], [70, 30]]]) {
    put(n, r, stock); put(n, 'gold', 3000); a.given({gold: 900}); upTo(a, n, 'shopkeeper')
    const total = sum(a, n), go = (side, all) => all.reduce((left, m) => { const had = a.has(r); w.lose(() => a.ask(side, r, m, side === 'buy' ? 900 : 0)); return left + Math.abs(a.has(r) - had) }, 0)
    const got = go('buy', out); if (!got) continue
    upTo(a, n, 'fence'); go('sell', back); assert.ok(a.has('gold') <= 900, 'no gain from ' + [r, stock, out, back].join(' ')); assert.deepEqual(sum(a, n), total, 'and all of it is somewhere')
    if (got === 100) trips++
  }
  assert.ok(trips >= 8, 'really there and back: ' + trips)
}

// ---- refused ----
{
  const same = (why, go) => { const was = everything(); go(); assert.equal(everything(), was, why) }
  put(n, 'wood', 3000); a.given({gold: 100, wood: 50}); const k = upTo(a, n, 'shopkeeper'), {gold} = a.line('wood', 10)
  same('for less than it costs', () => a.ask('buy', 'wood', 10, gold - 1)); same('none', () => a.ask('buy', 'wood', 0, 100)); same('more than I can pay', () => a.ask('buy', 'wood', 900, 9999)); same('no such thing', () => { a.ask('buy', 'gems', 1, 100); a.ask('buy', 'gold', 1, 100); a.ask('buy', '__proto__', 1, 100); a.ask('take', 'wood', 1, 100) })
  same('more than there is', () => a.ask('buy', 'wood', 4_000_000_000, 4_294_967_295))
  // It got dearer since: at what it was, nothing. At that or less, what it costs now.
  put(n, 'wood', need(n, 'wood').need + 200); const dear = a.line('wood', 10)?.gold ?? 0; if (dear > gold) same('dearer by now', () => a.ask('buy', 'wood', 10, gold))
  put(n, 'wood', 3000); a.given({gold: 200, sword: 7}); same('no room', () => { assert.equal(a.line('wood', 10).why, 'no room'); a.ask('buy', 'wood', 10, 200) })
  put(n, 'gold', 0); a.given({wood: 100}); upTo(a, n, 'fence'); same('a town with no gold', () => { assert.equal(a.line('wood', 100).why, 'town short of gold'); a.ask('sell', 'wood', 100, 0) })
  // A step away is near enough to go on, and four are not, on open ground.
  put(n, 'gold', 3000); const at = bodyOf(one(n, 'fence')), ways = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([x, z]) => [1, 2, 3, 4].every(d => !api.inside.sceneOf(w.host, 'alpha', true).world.solid(at.x + x * d, at.y + 1.5, at.z + z * d)))
  assert.ok(ways.length, 'open ground'); let gone = 0
  for (const [x, z] of ways) { a.given({wood: 100}); a.stand({x: at.x + x, z: at.z + z}); a.with(one(n, 'fence').key); a.stand({x: at.x + x * 3.9, z: at.z + z * 3.9}); same('not when I have gone', () => a.ask('sell', 'wood', 10, 0)); a.stand({x: at.x + x * 3.2, z: at.z + z * 3.2}); w.lose(() => a.ask('sell', 'wood', 10, 0)); if (a.has('wood') === 90) gone++ }
  assert.ok(gone, 'a step away is no matter'); a.given({wood: 100}); upTo(a, n, 'fence')
  same('dearer than it pays', () => a.ask('sell', 'wood', 100, a.line('wood', 100).gold + 1)); same('more than I have', () => a.ask('sell', 'wood', 101, 0))
  const f = one(n, 'fence'); w.kill(f); same('and not with the dead', () => a.ask('sell', 'wood', 100, 0)); assert.equal(a.with(f.key).length, 0)
  w.until('another fence', 400, () => !!one(n, 'fence'), w.books)
}

// ---- gear ----
{
  a.given({sword: 1}); b.given({gold: 100}); const {id} = a.mine()[0], f = upTo(a, n, 'fence'), l = a.lines().find(l => l.kind === 'gear'), was = has(n).gold
  const told = p => { const g = db.gear.key.find('player:' + p.c.sender.toHexString()); return [g?.seq ?? 0, g?.kind, g?.item, g?.takes] }, [heard] = told(a)
  assert.deepEqual([l.gold, l.def], [15, 'sword']); w.lose(() => a.ask('sell', l.what, 1, l.gold))
  assert.deepEqual(told(a), [heard + 1, 'move', 'sword', 0n], 'the room is told of it once, and no hand is busy with it')
  assert.deepEqual([a.has('gold'), has(n).gold, db.item.id.find(id).owner], [15, was - 15, 'fence:alpha/' + n])
  a.given({gold: 100}); upTo(b, n, 'fence'); a.stand(db.motion.identity.find(b.c.sender)); a.with(f.key)
  const sale = p => p.lines().find(l => l.kind === 'gear' && l.side === 'buy'); assert.deepEqual([sale(a).gold, sale(b).gold], [45, 45])
  const {what} = sale(a), [mine, theirs] = [told(a), told(b)[0]]; w.lose(() => { b.ask('buy', what, 1, 45); a.ask('buy', what, 1, 45) })
  assert.deepEqual([db.item.id.find(id).owner, b.has('gold'), a.has('gold'), a.has('sword')], [b.c.sender.toHexString(), 55, 100, 0], 'the same one, to whoever was first')
  assert.deepEqual([told(a), told(b)], [mine, [theirs + 1, 'move', 'sword', 0n]], 'and only of theirs')
  // Another town's fence knows nothing of what this one has.
  b.given({sword: 1, wood: 10}); upTo(b, n, 'fence'); w.lose(() => b.ask('sell', b.lines().find(l => l.kind === 'gear').what, 1, 15)); upTo(b, other, 'fence'); assert.ok(!sale(b))
  const were = [has(n), has(other).wood]; w.lose(() => b.ask('sell', 'wood', 10, 0)); assert.deepEqual([has(n), has(other).wood], [were[0], were[1] + 10], 'paid and stored where it was sold')
  assert.deepEqual(told(b).slice(1), ['move', 'wood', 0n], 'of units too')
}

// ---- over the counter ----
{
  const T = 'alpha/' + n, hall = w.works(n, 'hall')[0].key, make = () => w.holdings.made(w.host, 'alpha', T, 'sword', hall), shelf = () => [...db.item.iter()].filter(i => i.owner === 'stock:' + T && i.def === 'sword' && i.slot === hall).sort((p, q) => Number(p.id - q.id))
  const same = (why, go) => { const was = everything(); go(); assert.equal(everything(), was, why) }, sword = p => p.lines().find(l => l.what === 'sword')
  for (const i of shelf()) db.item.id.delete(i.id)
  a.given({gold: 1060}); b.given({gold: 60}); const k = upTo(a, n, 'shopkeeper'); b.stand(db.motion.identity.find(a.c.sender)); b.with(k.key)
  assert.deepEqual([sword(a).gold, sword(a).have, sword(a).why], [60, 0, 'none'], 'out of it'); same('none there', () => a.ask('buy', 'sword', 1, 60))
  let kept = 0; for (; !sword(a).have && kept < 5; kept++) { same('what its own places need stays', () => a.ask('buy', 'sword', 1, 60)); make() }
  const {id} = shelf()[0]; assert.equal(kept, 3, 'one for each of the two places, and one over'); assert.deepEqual([sword(a).have, sword(a).why], [1, '']); same('a price from before', () => a.ask('buy', 'sword', 1, 59)); same('they buy none', () => a.ask('sell', 'sword#' + id, 1, 0))
  b.given({gold: 59}); same('a coin short', () => { assert.equal(sword(b).why, 'short of gold'); b.ask('buy', 'sword', 1, 60) })
  b.given({gold: 70, sword: 7}); same('a full backpack', () => { assert.equal(sword(b).why, 'no room'); b.ask('buy', 'sword', 1, 60) })
  // The last coin of a stack makes the room there is for it. Two want it, and one gets it.
  b.given({gold: 60, sword: 7}); a.given({gold: 1060}); const was = has(n).gold, all = [...db.item.iter()].filter(i => i.def === 'sword').length
  w.lose(() => { b.ask('buy', 'sword', 1, 60); a.ask('buy', 'sword', 1, 60) })
  assert.deepEqual([b.has('gold'), b.has('sword'), a.has('gold'), a.has('sword'), has(n).gold - was, shelf().length], [0, 8, 1060, 0, 60, kept - 1], 'a coin at a time and a sword at a time')
  assert.equal(db.item.id.find(id).owner, b.c.sender.toHexString(), 'that very sword, the oldest'); assert.equal([...db.item.iter()].filter(i => i.def === 'sword').length, all)
  // What another building made is not for sale here. What is put by for somebody is one of those that are kept, on the shelf or not.
  const house = w.works(n, 'house').find(k => k.finished).key; for (let i = 0; i < 3; i++) w.holdings.made(w.host, 'alpha', T, 'sword', house)
  assert.equal(sword(a).why, 'none', 'not from another shelf'); same('nor sold from it', () => a.ask('buy', 'sword', 1, 60))
  const f = one(n, 'folk') ?? one(n, 'worker'); w.lose(() => assert.ok(w.holdings.setAside(w.host, f.key, {'kit0.mainHand': 'sword'}, hall, shelf()))); assert.equal(shelf().length, 1)
  same('nor what is put by', () => a.ask('buy', 'sword', 1, 60)); make(); assert.deepEqual([sword(a).have, sword(a).why], [1, ''], 'one over what is put by')
  // Should anything come between the town's half and the buyer's, the whole call fails, and with it all it wrote.
  const {update} = db.town.key; db.town.key.update = row => { update.call(db.town.key, row); for (let i = 0; i < 8; i++) db.item.insert({id: 0n, roomId: 'alpha', def: 'bow', owner: a.c.sender.toHexString(), slot: 'pack:' + i, scope: '', x: 0, z: 0}) }
  try { w.lose(() => assert.throws(() => a.ask('buy', 'sword', 1, 60), /Half a trade/)) } finally { db.town.key.update = update }
}

// ---- over to a fence, piece by piece ----
{
  put(n, 'gold', 3000); a.given({sword: 1, mace: 1}); b.given({gold: 44}); const f = upTo(a, n, 'fence'), it = a.mine().find(i => i.def === 'sword'), what = 'sword#' + it.id, mine = () => a.lines().filter(l => l.kind === 'gear' && l.side === 'sell')
  const same = (why, go) => { const was = everything(); go(); assert.equal(everything(), was, why) }
  assert.deepEqual(mine().map(l => [l.what, l.gold, l.why]), [[what, 15, '']], 'a quarter of its price, and nothing for what has none')
  same('which sword?', () => a.ask('sell', 'sword', 1, 15)); same('more than it pays', () => a.ask('sell', what, 1, 16)); same('what has no price', () => a.ask('sell', 'mace#' + a.mine().find(i => i.def === 'mace').id, 1, 0))
  b.stand(db.motion.identity.find(a.c.sender)); b.with(f.key); same('what is another\'s', () => b.ask('sell', what, 1, 0))
  // A town pays out of what it doesn't keep: one coin short, and then just enough.
  const {keep} = need(n, 'gold'); put(n, 'gold', keep + 14); same('one coin short', () => { assert.equal(mine()[0].why, 'town short of gold'); a.ask('sell', what, 1, 15) }); put(n, 'gold', keep + 15)
  db.item.id.update({...it, slot: 'kit0.mainHand', scope: 'alpha'}); same('what is in hand', () => { assert.equal(mine().length, 0); a.ask('sell', what, 1, 15) }); db.item.id.update(it)
  w.lose(() => a.ask('sell', what, 1, 15)); assert.deepEqual([a.has('gold'), has(n).gold, db.item.id.find(it.id).owner], [15, keep, 'fence:alpha/' + n])
  put(n, 'gold', 3000); same('three quarters of it, and a coin short', () => { assert.deepEqual(b.lines().filter(l => l.what === what).map(l => [l.gold, l.why]), [[45, 'short of gold']]); b.ask('buy', what, 1, 45) })
  b.given({gold: 45}); w.lose(() => b.ask('buy', what, 1, 45)); assert.deepEqual([b.has('gold'), b.has('sword'), has(n).gold], [0, 1, 3045])
}

// ---- a full fence ----
{
  const mine = 'fence:alpha/' + n, room = 80 - [...db.item.iter()].filter(i => i.owner === mine).length, ids = []
  for (let i = 0; i < room; i++) ids.push(db.item.insert({id: 0n, roomId: 'alpha', def: 'bow', owner: mine, slot: '', scope: 'away', x: 0, z: 0}).id)
  put(n, 'gold', 3000); a.given({sword: 1, wood: 10}); upTo(a, n, 'fence'); const l = a.lines().find(l => l.kind === 'gear' && l.side === 'sell'), was = everything()
  assert.equal(l.why, 'fence full'); a.ask('sell', l.what, 1, l.gold); assert.equal(everything(), was, 'no more gear'); w.lose(() => a.ask('sell', 'wood', 10, 0)); assert.equal(a.has('wood'), 0, 'though wood goes to the stores')
  for (const id of ids) db.item.id.delete(id)
  w.lose(() => a.ask('sell', l.what, 1, l.gold)); assert.equal(a.has('sword'), 0)
}

// ---- saved ----
{
  a.given({gold: 300, wood: 80}); const f = upTo(a, n, 'fence'), lines = a.lines(), room = stage.open('alpha', {from: w})
  const again = person(room.host, room); assert.deepEqual([again.has('gold'), again.has('wood'), room.stores(n), room.stores(other)], [300, 80, has(n), has(other)])
  assert.deepEqual(room.api.tradeLines(room.host), lines, 'the same prices, still with ' + f.key)
}
w.run(30, w.books)

// ---- one town's fences, at the hall and at its outpost ----
{
  const v = homes({gather: true, coast: true, outposts: true, ruled, change: p => {
    p.towns.raid = {size: 2, first: 36_000, for: 60}; p.towns.outposts.most = 1; for (const b of Object.values(p.towns.buildings)) if (b.homes) b.homes += 2
    Object.assign(p.towns.folk, {start: 14, wanders: true}); Object.assign(p.towns.start, {gold: 3000, wood: 6000, food: 900, built: 12})
    for (const t of p.towns.towns) { t.units.push({creature: t.name + '-fence', role: 'fence', at: 'hall', cost: {gold: 30}, seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8}); p.towns.outposts.jobs = {[t.name + '-fence']: 1, ...p.towns.outposts.jobs} }
  }}).open('alpha'), n = v.sites[0].name, out = f => /\/\d+$/.test(v.db.posted.key.find(f.key)?.work ?? '')
  v.until('a fence at the hall and one at the outpost', 1500, () => v.people(n, 'fence').length === 2 && v.people(n, 'fence').filter(out).length === 1, v.books)
  const p = person(v.host, v), q = joined('Q', v), fence = far => v.people(n, 'fence').find(f => out(f) === far), coins = () => p.has('gold') + q.has('gold') + v.stores(n).gold
  p.given({sword: 1}); q.given({gold: 45}); const {id} = p.mine()[0], what = 'sword#' + id, had = coins()
  upTo(p, n, '', 1, fence(false)); v.lose(() => p.ask('sell', what, 1, 15)); assert.deepEqual([p.has('gold'), p.has('sword')], [15, 0])
  upTo(q, n, '', 1, fence(true)); v.lose(() => q.ask('buy', what, 1, 45)); assert.deepEqual([q.has('gold'), v.db.item.id.find(id).owner], [0, q.c.sender.toHexString()], 'sold at the hall, bought at the outpost, the same sword'); assert.equal(coins(), had)
}
console.log(`PASS trading: prices shown by need, out of it and not dealt in told apart; sold to a fence into the right town's stores and used; bought at the hall; ${trips} round trips of 100 without a coin gained; nothing changed by what was refused; gear by the piece, over the counter and from one fence to the other; kept over a restart`)
