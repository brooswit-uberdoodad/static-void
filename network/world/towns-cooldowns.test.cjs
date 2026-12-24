// What a usable item has left goes with that very item, whoever has it (uses.ts
// charges, holdings.ts), in a real town with a fence and a custodian:
//   sold     Half used, it is sold to the fence, and somebody else buys it back: it has what it had, and is full when it would have been.
//            Who sold it has it no sooner by buying another of its kind that is full.
//   rested   An artifact that saved its wearer doesn't save who buys it, till it has rested.
//   saved    Sold, and bought after the room was saved and opened again: the same.
//   fallen   An NPC that falls with it leaves it on the ground as it is; the custodian brings it in, and their pay too, and it is sold as it is.
//   time     Only time fills it, on a shelf as in a hand.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-cooldowns.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const S = 1_000_000n, EVERY = 600, DRAUGHT = 'healing_draught', FEATHER = 'phoenix_feather'
const list = require('./fixtures/usables.json').items.filter(e => [DRAUGHT, FEATHER].includes(e.id)).map(e => ({...e, price: 60, ...e.id === DRAUGHT && {every: EVERY}}))
const swap = (s, was, now) => { assert.ok(s.includes(was), was); return s.replace(was, now) }
const ruled = s => [['twoHandedEquipment?:string,', '$& resource?:string, stack?:number, price?:number,'], ["'feet', 'ammo']", "'feet', 'amulet', 'ammo']"],
  ["  bow: {hand:'two', equipment:'bow'},", "$&\n  gold: {resource:'gold', stack:1000},"]].reduce((s, [was, now]) => swap(s, was, now), s)
const stage = homes({metal: 400, stations: true, ruled, change: p => {
  p.usables = list
  p.towns.raid = {size: 2, first: 36_000, for: 60}; p.towns.workers = 2
  Object.assign(p.towns.folk, {start: 8, hands: 2, wanders: true}); Object.assign(p.towns.start, {gold: 3000, wood: 3000, food: 600, built: 14})
  p.towns.buildings.hall.jobs = {}
  p.towns.tilesets.town.tiles.find(o => o.room === 'stores').stations.push({kind: 'till', x: 3, z: 2})
  for (const t of p.towns.towns) {
    for (const u of t.units) if (u.role === 'soldier') u.cost = {gold: 10, metal: 9000}; else if (u.at === 'barracks') { u.at = 'hall'; u.places = u.role === 'guard' ? 1 : 2 }
    const more = {at: 'hall', seconds: 5, equipment: '', health: 3, places: 1, pace: 0.8}
    t.units.push({...more, creature: t.name + '-fence', role: 'fence', cost: {gold: 30}, station: ['desk', 'post']}, {...more, creature: t.name + '-custodian', role: 'custodian', cost: {gold: 20}, station: ['till']})
  }
}})
/** How many are back by now, as a client counts them. */
const chargesLeft = ({max, every, full}, now) => full <= now ? max : Math.max(0, max - Number((full - now + every - 1n) / every))
let w = stage.open('alpha'); const n = w.sites[0].name, one = role => w.people(n, role)[0], fences = 'fence:alpha/' + n
w.until('a fence and a custodian', 900, () => !!one('fence') && !!one('custodian'), w.books)

/** Somebody who plays there. */
function person(c) {
  if (Object.getPrototypeOf(c.sender) === Object.prototype) Object.setPrototypeOf(c.sender, Object.create(null)) // no plain row, so that a copy of the room keeps the very same
  const who = c.sender, hex = who.toHexString(), row = () => w.db.player.identity.find(who), now = () => { c.timestamp.microsSinceUnixEpoch = w.clock }
  const p = {hex, key: 'player:' + hex, mine: () => [...w.db.item.iter()].filter(i => i.owner === hex),
    stand({x, z}, health = 20) {
      const {db} = w, cell = {x: Math.round(x), z: Math.round(z)}; now()
      db.explorer.identity.update({...db.explorer.identity.find(who), ...cell, readyAt: 0n, downUntil: 0n})
      for (const at of w.survey.windowFor(db.explorer.identity.find(who))) if (!db.chunk.key.find(at.key)) db.chunk.insert({key: at.key, roomId: 'alpha', payload: JSON.stringify(w.survey.materialize('alpha', w.seed, at.cx, at.cz))})
      db.player.identity.update({...row(), ...cell, health}); db.motion.identity.update({...db.motion.identity.find(who), x, z, y: 0, vy: 0})
    },
    /** A cell off the town's fence, with nothing between. */
    atFence() {
      const f = one('fence'), at = {...w.db.npcBody.key.find(f.key)}
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { p.stand({x: at.x + dx, z: at.z + dz}); w.api.tradeWith(c, {sequence: row().actionSeq + 1, trader: f.key}); if (p.lines().length) return }
      assert.fail('no way up to the fence')
    },
    lines: () => w.api.tradeLines(c).filter(l => l.kind === 'gear'),
    deals(side, id) {
      p.atFence(); const l = p.lines().find(l => l.side === side && l.what.endsWith('#' + id)); assert.ok(l && !l.why, side + ' ' + id + ': ' + l?.why)
      w.lose(() => w.api.tradeIntent(c, {sequence: row().actionSeq + 1, side, what: l.what, n: 1, gold: l.gold})); assert.equal(w.db.item.id.find(id).owner, side === 'buy' ? hex : fences)
    },
    free: () => 'pack:' + [0, 1, 2, 3, 4, 5, 6, 7].find(i => !p.mine().some(o => o.slot === 'pack:' + i)),
    given(def, slot, amount) {
      const {id} = w.db.item.insert({id: 0n, roomId: 'alpha', def, owner: hex, slot, scope: 'pack:' + hex, x: 0, z: 0}); if (amount) w.db.stack.insert({id, roomId: 'alpha', amount}); return id
    },
    move(id, to = p.free()) { now(); w.api.moveItem(c, {itemId: id, to}); assert.equal(w.db.item.id.find(id).slot, to) },
    uses(id) {
      const {slot} = w.db.item.id.find(id); now(); w.api.useIntent(c, {sequence: row().actionSeq + 1, slot: Number(slot.slice(-1)), item: id, ax: 1000, ay: 0, az: 0})
      const {answer} = w.api.myUse(c)[0]; if (!answer) w.run(2, () => {}); return answer
    },
    told: id => { now(); return w.api.myCharges(c).find(r => r.id === id) },
    left: id => { const r = p.told(id); return r ? chargesLeft(r, w.clock) : list.find(e => e.id === w.db.item.id.find(id).def).charges ?? 1 },
    hit(by) { now(); w.lose(() => w.api.inside.hitCharacter(c, w.api.inside.characterOf(c, p.key), by, w.api.inside.sceneOf(c, 'alpha').land, {who: '', impact: 0, cause: 'swing', weapon: 'sword', from: {x: 0, z: 0}})); return row().health }}
  if (!p.mine().length) p.given('gold', 'pack:7', 900)
  return p
}
const enters = sender => { const c = w.client(sender); c.timestamp.microsSinceUnixEpoch = w.clock; w.api.joinRoom(c, {roomId: 'alpha', intent: 'join'}); return c }
for (const i of [...w.db.item.iter()]) if (!i.owner) { w.db.item.id.delete(i.id); w.db.issued.id.delete(i.id) }
let a = person(w.host), b = person(enters({name: 'B', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeB' }}))
/** When it is full, by what is saved of it. */
const full = id => w.db.usableCharge.id.find('item:' + id)?.full

// ---- sold ----
const cup = a.given(DRAUGHT, 'quick:0'); a.stand({x: 0, z: 0})
assert.deepEqual([a.uses(cup), a.uses(cup), a.left(cup)], ['', '', 2]); const due = full(cup); assert.ok(due > w.clock)
a.move(cup); a.deals('sell', cup); assert.equal(full(cup), due); w.run(5, w.books)
b.deals('buy', cup); assert.deepEqual([b.left(cup), b.told(cup).full, full(cup)], [2, due, due], 'it has what it had')
b.move(cup, 'quick:0'); assert.deepEqual([b.uses(cup), b.uses(cup), b.uses(cup), b.left(cup)], ['', '', 'empty', 0]); const later = full(cup); assert.equal(later, due + 2n * BigInt(EVERY) * S)
const other = a.given(DRAUGHT, 'quick:0'); assert.equal(a.left(other), 2, 'and another is no way round it for who sold it')

// ---- rested ----
const feather = a.given(FEATHER, 'amulet'); a.stand({x: 0, z: 0}, 1); assert.equal(a.hit(5), 2, 'saved'); const rests = full(feather); assert.equal(rests, w.clock + 1800n * S)
w.run(3, w.books); a.move(feather); a.deals('sell', feather); b.deals('buy', feather); b.move(feather, 'amulet'); w.run(12, w.books)
assert.deepEqual([b.left(feather), full(feather)], [0, rests]); b.stand({x: 0, z: 0}, 1); assert.equal(b.hit(5), 0, 'not a second time')

// ---- saved ----
b.move(cup); b.deals('sell', cup)
const same = w.host.sender; w.api.leave(w.host); w = stage.open('alpha', {from: w}); assert.equal(w.db.item.id.find(cup).owner, fences)
const kept = id => ({...[...w.db.item.iter()].find(i => i.id === id)})
a = person(enters(same)); assert.equal(full(cup), later, 'saved with the room')
a.deals('buy', cup); assert.deepEqual([a.left(cup), a.told(cup).full], [0, later]); a.move(other); a.move(cup, 'quick:0'); assert.equal(a.uses(cup), 'empty')

// ---- fallen ----
{
  const f = one('worker'), {putItem} = w.api.inside, owner = 'npc:' + f.key
  w.lose(() => putItem(w.host, {...kept(cup), owner, slot: 'pack:0', scope: 'pack:' + owner}))
  const c = w.api.inside.characterOf(w.host, owner); w.lose(() => assert.equal(w.api.inside.hitCharacter(w.host, c, 50, {walkable: () => true}, {who: '', impact: 0, cause: 'swing', weapon: 'sword', from: {x: 0, z: 0}}), 'kill'))
  assert.deepEqual([kept(cup).owner, full(cup)], ['', later], 'on the ground, as it was')
  // And their pay with it, which is the town's again then.
  const lies = () => [...w.db.stack.iter()].reduce((sum, s) => { const {owner, slot} = w.db.item.id.find(s.id); return owner && !(owner.startsWith('npc:') && Number(slot.slice(5)) < 3) ? sum : sum + s.amount }, 0), pay = lies(); assert.equal(pay, 40)
  let left = pay; const looks = () => { const now = lies(); if (now !== left) w.brought.push([n, {gold: left - now}]); left = now; w.books() }
  w.until('the custodian brings it in', 400, () => kept(cup).owner === fences && !left, looks); assert.equal(full(cup), later)
}

// ---- time ----
w.clock = later - BigInt(EVERY) * S - S; w.host.timestamp.microsSinceUnixEpoch = w.clock; w.lose(() => {})
a.deals('buy', cup); assert.equal(a.left(cup), 2, 'two are back by now'); a.move(cup, 'quick:0'); assert.equal(a.uses(cup), '')
console.log('PASS towns-cooldowns: half used, sold and bought back; an artifact at rest; over a restart; fallen, fetched and sold; only time fills one')
