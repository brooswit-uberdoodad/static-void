// Whose a home is (residence.ts, and the table home_owner in index.ts). Buying one is towns-buys.test.cjs; here rows are put there by hand:
//   rule    Only who bought it may use what is in it, or, with nobody having bought it, only who has a bed there. The same for a
//           player and somebody of a town. Vacant is only one that nobody bought and nobody has a bed in.
//   town    A town whose empty house is somebody's houses nobody there and raises nobody for its beds, while the other town fills
//           its own. Its player leaves and comes back: it is theirs still. Its people all live on.
//   saved   A room saved before there were owners goes on with nothing new, and one with an owner keeps it through a new build.
//   over    An owner who is gone for good leaves it to the town, which fills it. One town cleared takes only its own, and a
//           fresh room begins with none.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-owners.test.cjs
'use strict'
const assert = require('node:assert/strict')
const {open, out} = require('./fixtures/homes.cjs')({change: p => { p.towns.workers = 10; Object.assign(p.towns.start, {built: 6, gold: 900, wood: 900, food: 400}) }}), {mayUse, vacant} = require(out + '/check/residence.js')

// ---- rule ----
const [player, npc, other] = ['player:aa', 'npc:alpha/town:ember#1', 'npc:alpha/town:ember#2']
for (const [owner, stranger] of [[player, npc], [npc, player]]) {
  for (const sleepers of [[], [stranger]]) {
    assert.ok(mayUse({owner, sleepers}, owner)); assert.ok(!mayUse({owner, sleepers}, stranger), 'whoever sleeps there')
    assert.ok(!vacant({owner, sleepers}))
  }
}
assert.ok(mayUse({owner: '', sleepers: [npc, other]}, npc) && mayUse({owner: '', sleepers: [npc, other]}, other))
for (const who of [player, 'npc:alpha/town:ember#3', 'npc:alpha/town:ember#11', '']) assert.ok(!mayUse({owner: '', sleepers: [npc, other]}, who), 'not ' + who)
for (const who of [player, npc, '']) assert.ok(!mayUse({owner: '', sleepers: []}, who), 'an empty one is not open to all')
assert.ok(vacant({owner: '', sleepers: []})); assert.ok(!vacant({owner: '', sleepers: [npc]}))

// ---- town ----
const plain = t => JSON.stringify([...t.iter()], (_, v) => typeof v === 'bigint' ? String(v) : v)
const w = open('alpha'), {db, api} = w, [ember, tide] = w.sites.map(t => t.name), at = n => 'alpha/' + n
const people = () => w.api.inside.people, home = work => people().residence(w.host, work)
const house = n => w.works(n, 'house')[0], sleep = (m, work) => [...m.db.home.iter()].filter(r => r.work === work)
const HALL = 4, HOUSE = 6, me = 'player:' + w.host.sender.toHexString()
w.until('both towns stand', 5, () => house(ember)?.finished && house(tide)?.finished)
assert.ok(vacant(home(house(ember).key)), 'an empty house to begin with')
assert.equal(db.homeOwner.count(), 0)
const buy = (n, owner) => db.homeOwner.insert({key: house(n).key, roomId: 'alpha', town: at(n), owner})
buy(ember, me); const mine = house(ember).key, bought = plain(db.homeOwner)
assert.ok(mayUse(home(mine), me) && !vacant(home(mine)))
const came = new Set(), all = () => {
  for (const f of w.people(ember)) came.add(f.key)
  assert.equal(sleep(w, mine).length, 0, 'nobody of the town has a bed in it')
  assert.ok(w.people(ember).length <= HALL, 'and nobody is raised for one')
}
w.until('the other town fills its house', 400, () => w.people(tide).length === HALL + HOUSE, all); w.run(60, all)
assert.ok(sleep(w, house(tide).key).length > 1); assert.ok(!vacant(home(house(tide).key)))
for (const f of w.people(tide)) { const r = db.home.key.find(f.key); if (r) assert.ok(mayUse(home(r.work), 'npc:' + f.key)); assert.ok(!mayUse(home(mine), 'npc:' + f.key)) }
assert.ok(!mayUse(home(house(tide).key), me), 'the town\'s other people\'s are not theirs')
assert.equal(w.people(ember).length, HALL); for (const key of came) assert.ok(db.npc.key.find(key)?.health, key + ' lives on')
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'resume'}); assert.equal(plain(db.homeOwner), bought, 'theirs when they come back')
const count = `${w.people(ember).length} live in the town whose house is somebody's, ${w.people(tide).length} in the other`

// ---- saved ----
const same = m => ['folk', 'home', 'townWork', 'townStock', 'town'].map(t => plain(m.db[t]))
const later = open('alpha', {from: w}); assert.equal(plain(later.db.homeOwner), bought); assert.deepEqual(same(later), same(w))
later.run(20); assert.equal(plain(later.db.homeOwner), bought); assert.equal(sleep(later, mine).length, 0)
// The table is not there at all in the older room.
const {homeOwner, ...before} = db, old = open('alpha', {from: {...w, db: before}}); assert.equal(old.db.homeOwner.count(), 0); assert.deepEqual(same(old), same(w))
const lived = w.people(ember).concat(w.people(tide)).map(f => f.key)
old.until('its house is the town\'s, and it fills it', 900, () => sleep(old, mine).length > 0, () => { for (const k of lived) assert.ok(old.db.npc.key.find(k)?.health, k + ' lives on') })
assert.equal(old.db.homeOwner.count(), 0, 'and nobody has bought anything')

// ---- over ----
// Somebody of a town has it in their turn: gone for good, it goes back.
const [dies, stays] = w.people(tide).map(f => 'npc:' + f.key)
db.homeOwner.key.update({...db.homeOwner.key.find(mine), owner: dies}); assert.ok(mayUse(home(mine), dies) && !mayUse(home(mine), me))
db.homeOwner.insert({key: at(ember) + '/97', roomId: 'alpha', town: at(ember), owner: stays})
w.kill({key: dies.slice(4)}); w.until('who had it is gone', 60, () => !db.folk.key.find(dies.slice(4)))
assert.deepEqual([...db.homeOwner.iter()].map(r => r.owner), [stays], 'and nobody else\'s goes with it')
w.until('the town houses somebody there', 900, () => sleep(w, mine).length > 0)
for (const [town, roomId] of [[at(ember), 'alpha'], [at(tide), 'alpha'], ['beta/' + ember, 'beta']]) db.homeOwner.insert({key: town + '/98', roomId, town, owner: me})
people().clear(w.host, 'alpha', at(ember)); assert.deepEqual([...db.homeOwner.iter()].map(r => r.key).sort(), [at(tide) + '/98', 'beta/' + ember + '/98'].sort(), 'only that town\'s')
api.leave(w.host); api.joinRoom(w.host, {roomId: 'alpha', intent: 'host'}); assert.deepEqual([...db.homeOwner.iter()].map(r => r.roomId), ['beta'], 'and a fresh room begins with none')
console.log(`PASS towns-owners: a home is private to who bought it or lives there, and a town has no beds in one that is somebody's (${count})`)
