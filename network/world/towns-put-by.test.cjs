// What a town puts by for war while its shelves are not full yet (townsfolk.ts think). Everybody who comes for a job finds a
// set, and it keeps half as many again, for more metal than it has: it makes those out of what is left, and the machine its
// pilot waits for is paid for first.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-put-by.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const HAND = 'kit0.mainHand', T = 'ember', KEY = 'alpha/' + T, METAL = 40
const change = pack => {
  const t = pack.towns
  pack.ridables = {kinds: {engine: {pace: 0.75, seat: 1.2, tall: 2.8, health: 20, rider: 5, weapon: 'sword', braced: true}}}
  t.raid = {size: 3, first: 36_000, for: 500}; t.deposits = []; delete t.buildings.smelter; delete t.land
  t.buildings.works = {structure: 'farm', needs: ['barracks']}
  t.order = ['hall', 'farm', 'house', 'barracks', 'works', 'house']
  t.buildings.house.homes = 10
  Object.assign(t.start, {gold: 6000, wood: 4000, food: 3000, stone: 500, metal: METAL, built: 10}); t.folk.start = 12
  // One sword takes all the metal there is.
  t.buildings.barracks.recipes = [{name: 'sword', from: {metal: METAL}, items: {sword: 1}, seconds: 25, station: ['drill']}]
  for (const town of t.towns) {
    const n = town.name, unit = role => town.units.find(u => u.role === role)
    town.studies = []
    Object.assign(unit('soldier'), {kit: [{[HAND]: 'sword'}], cost: {gold: 60, metal: 1}, places: 2})
    town.units.push({creature: n + '-pilot', role: 'pilot', at: 'works', cost: {gold: 40, metal: 5}, seconds: 8, equipment: 'sword', health: 5, rest: 1, places: 1,
      station: ['bench'], rides: {ridable: 'engine', cost: {gold: 60, wood: 30, metal: 10}, seconds: 30}})
  }
}
const {check, towns: def, open} = homes({gather: true, coast: true, stations: true, change}); check(def)
const w = open('alpha'), {db, host} = w, {people} = w.api.inside
const lay = () => { for (const k of w.works(T).filter(k => k.finished)) for (const [item, floor] of Object.entries(people.floors(host, KEY, k.key)))
  for (let i = w.holdings.onShelf(host, KEY, k.key, item).length; i < floor; i++) w.holdings.made(host, 'alpha', KEY, item, k.key) }
lay()
const engine = () => [...db.ridable.iter()].find(r => r.home.startsWith(KEY + '/'))
w.until('the machine its pilot waits for', 300, () => !!engine(), lay)
const after = Math.round(Number(w.clock) / 1e6)
w.until('and the pilot', 300, () => w.people(T).some(f => f.unit === T + '-pilot'), lay)
console.log(`PASS a town short of spare swords pays for its machine out of the same metal, there after ${after} s`)
