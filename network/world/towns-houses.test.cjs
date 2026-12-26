// Homes a town puts up for the jobs it has (outposts.ts grows.homes, townsfolk.ts homesDue), in a room.
//   town     Once its own plan is done a town builds houses along the roads from its outpost until what it has laid out has beds for so many percent of
//            its jobs, rounded up: not one house more, before anything else it builds out there, and over `most`. Nobody more is raised for it than
//            there are jobs. One that is broken is mended and nothing built in its place. One somebody has bought has no bed for the town, so it
//            builds another.
//   wild     The same on land left as it is, where its own plan goes up along those roads first, or only what the homes are not to come before.
//   cramped  Where there is no room for one of those homes at any root it puts up what its order names there instead, on level ground and on land left
//            as it is. It begins no such home without a place for it and raises nobody more. Once one does fit it finds that out by itself.
//   saved    A room saved by a game without this built none, keeps all it has and everybody, and what is missing goes up.
//   rule     What a game may say.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-houses.test.cjs [town|wild|cramped|saved|rule]
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs'), only = process.argv[2]
const PERCENT = 125, WILD = 126, HALL = 4, HOUSE = 3, ROOM = 'alpha'
// Eight jobs, so ten beds and two houses on level ground, all there is room for with one more that is somebody's, and on wild land eleven and three.
// On level ground: three who work, a militia, a guard and a soldier at the barracks, and two at the outpost. On wild land the town has no
// barracks: six who work, and two at the outpost.
const SIDE = 16; // tiles of a manor, a home there is no room for
const pack = ({wild, percent, before, home = 'house'}) => p => {
  const t = p.towns
  t.raid = {size: 2, first: 36_000, for: 60}
  t.order = ['hall', 'farm', 'house', ...wild ? [] : ['barracks']]
  t.start = {...t.start, gold: 9000, wood: 9000, metal: 400, food: 4000, stone: 9000, ...!wild && {built: 8}}
  if (home === 'manor') {
    t.structures.manor = {...t.structures.farm, width: SIDE, depth: SIDE}; t.buildings.manor = {structure: 'manor', homes: HOUSE}
    t.start = {...t.start, gold: 90_000, wood: 90_000, stone: 90_000}
    if (wild) t.grades.deep = 1
  }
  delete t.ring; t.workers = wild ? 6 : 3; Object.assign(t.folk, {start: 4, hands: 2})
  Object.assign(t.outposts, {most: 1, apart: 80, after: wild ? 200 : 4, grows: {...t.outposts.grows, order: ['farm'], most: 1, hall: 1, near: 40, gap: 1, after: 1, each: 0, ...percent && {homes: {building: home, percent, ...before && {before}}}}})
  for (const town of t.towns) for (const u of town.units) if (['militia', 'guard', 'soldier'].includes(u.role)) { u.places = 1; delete u.also }
  delete t.buildings.hall.jobs
  for (const b of Object.values(t.buildings)) if (b.structure === 'farm') b.homes ??= 0
  const cells = [[2, 4], [2, 3], [3, 2]], rooms = {council: ['desk', 'bed', 'bed'], granary: ['bed', 'bed', 'bed']}
  for (const o of t.tilesets.town.tiles) if (rooms[o.room]) o.stations = rooms[o.room].map((kind, i) => ({kind, x: cells[i][0], z: cells[i][1]}))
}
const stages = new Map(), stage = (percent, wild = false, before, more = {}) => {
  const key = [percent, wild, before, JSON.stringify(more)].join('/')
  if (!stages.has(key)) stages.set(key, homes({coast: true, gather: true, metal: 400, stations: true, outposts: true, grows: true, grades: true, ...wild && {natural: true}, change: pack({wild, percent, before, ...more})}))
  return stages.get(key)
}
const built = (w, n) => w.works(n).filter(k => !['road', 'path'].includes(k.name)).map(k => k.name + (k.finished ? '' : '*')).join()
if (process.env.LOOK) { const w = stage(PERCENT, only === 'wild').open(ROOM); for (let i = 0; i < 22; i++) { w.run(100); console.log(i, w.sites.map(({name: n}) => n + ' ' + [...w.db.folk.iter()].filter(f => f.town === ROOM + '/' + n).map(f => f.unit.split('-')[1]).sort() + ' ' + built(w, n)).join(' | ')) } process.exit() }
const BEDS = {hall: HALL, house: HOUSE}, names = w => w.sites.map(s => s.name), T = n => ROOM + '/' + n
const owned = (w, k) => !!w.db.homeOwner.key.find(k.key), houses = (w, n) => w.works(n, 'house')
/** The beds a town has laid out for its own people, up already or not. */
const beds = (w, n) => w.works(n).reduce((sum, k) => sum + (owned(w, k) ? 0 : BEDS[k.name] ?? 0), 0)
const folk = (w, n) => [...w.db.folk.iter()].filter(f => f.town === T(n)), coming = (w, n) => [...w.db.training.iter()].filter(r => r.town === T(n) && r.unit.endsWith('-folk')).length
const enough = (jobs, percent = PERCENT) => Math.ceil(jobs * percent / 100)
/** On every tick: never a person more than there are jobs, and never a house begun with beds enough without it. */
function watched(w, jobs, percent = PERCENT) {
  const had = new Map(names(w).map(n => [n, houses(w, n).length]))
  return () => { for (const n of names(w)) {
    assert.ok(folk(w, n).length + coming(w, n) <= jobs, `${n} has ${folk(w, n).length} people and ${coming(w, n)} to come for ${jobs} jobs`)
    const now = houses(w, n).length
    if (now > had.get(n)) assert.ok(beds(w, n) - HOUSE < enough(jobs, percent), `${n} has begun a house more than it wants: ${beds(w, n)} beds`)
    had.set(n, now)
  } }
}
const standing = (w, n) => houses(w, n).every(k => k.finished && !k.missing)
const parts = {
  town() {
    const JOBS = 8, w = stage(PERCENT).open(ROOM), look = watched(w, JOBS), done = () => names(w).every(n => beds(w, n) >= enough(JOBS) && standing(w, n) && w.works(n, 'outpost').some(k => k.finished))
    w.until('houses for one and a half times the jobs', 3000, done, look)
    const want = Math.ceil((enough(JOBS) - HALL) / HOUSE)
    for (const n of names(w)) {
      assert.equal(houses(w, n).length, want, n + ' houses')
      // The one lot of its outpost went to a house, and not to the farm its order names.
      assert.equal(w.works(n, 'farm').length, 1, n + ' puts its houses up first')
    }
    // Everybody has a job, no more are raised, and nothing more goes up for them.
    w.run(400, look); for (const n of names(w)) { assert.equal(houses(w, n).length, want); assert.equal(folk(w, n).length, JOBS, n + ' people') }
    // One in ruins is mended, and one that is somebody's has another put up for it.
    const [broken, other] = names(w), gone = houses(w, broken)[want - 1], sold = houses(w, other)[want - 1]
    w.raze(gone); w.lose(() => w.db.homeOwner.insert({key: sold.key, roomId: ROOM, town: T(other), owner: 'player:' + w.host.sender.toHexString()}))
    w.until('the one that was broken is up again, and there is another for the one that is owned', 1500, () => standing(w, broken) && houses(w, other).length === want + 1 && standing(w, other), look)
    assert.ok(houses(w, other).filter(k => k.index > 1000).length > 1, 'more than `most`')
    w.run(200, look); assert.equal(houses(w, broken).length, want); assert.equal(houses(w, other).length, want + 1)
    return `${want} houses for ${JOBS} jobs, one mended, one more for one that is somebody's`
  },
  wild() {
    const JOBS = 8, first = (w, n) => w.works(n).filter(k => ['farm', 'house'].includes(k.name)).map(k => k.name), look = (w, look = watched(w, JOBS, WILD)) => look
    const plan = stage(WILD, true).open(ROOM), sooner = stage(WILD, true, ['farm']).open(ROOM), want = Math.ceil((enough(JOBS, WILD) - HALL) / HOUSE)
    assert.ok(plan.natural && sooner.natural)
    for (const w of [plan, sooner]) w.until('its plan and the homes', 2400, () => names(w).every(n => beds(w, n) >= enough(JOBS, WILD) && w.works(n, 'farm').length && standing(w, n)), look(w))
    for (const n of names(plan)) {
      assert.equal(first(plan, n)[0], 'farm', n + ' goes by its plan')
      // The two jobs at the outpost count once that is laid out, which may be after the farm.
      assert.ok(first(sooner, n).indexOf('farm') >= Math.ceil((enough(JOBS - 2, WILD) - HALL) / HOUSE), n + ' puts homes before the farm: ' + first(sooner, n))
      for (const w of [plan, sooner]) assert.equal(houses(w, n).length, want, n + ' houses')
    }
    return `${want} houses for ${JOBS} jobs, after the plan or before its farm`
  },
  cramped() {
    const JOBS = 8, manor = {home: 'manor'}, laid = (w, n) => w.works(n, 'manor').length + [...w.db.lot.iter()].filter(l => l.town === T(n) && l.name === 'manor').length
    const level = stage(PERCENT, false, undefined, manor).open(ROOM), wild = stage(WILD, true, undefined, manor).open(ROOM), farms = w => names(w).map(n => w.works(n, 'farm').length)
    assert.ok(wild.natural && !level.natural)
    for (const w of [level, wild]) {
      const look = watched(w, JOBS), quiet = () => { look(); for (const n of names(w)) assert.equal(laid(w, n), 0, n + ' has no room for a manor') }
      // The one farm of its plan, and one its order names. No more than one of those to a root.
      w.until('the farm there is room for', 2400, () => farms(w).every(k => k > 1) && names(w).every(n => w.works(n, 'farm').every(k => k.finished)), quiet)
      for (const n of names(w)) assert.ok(beds(w, n) < enough(JOBS, w === wild ? WILD : PERCENT), n + ' is still short of homes')
      w.run(200, quiet); assert.ok(farms(w).every(k => k <= (w === wild ? 3 : 2)), 'not more than `most` and `hall`: ' + farms(w))
    }
    // From here on a manor is no bigger than a house. The town finds that out by itself.
    level.survey.towns.buildings.manor.structure = 'farm'; BEDS.manor = HOUSE
    level.until('a manor each', 1200, () => names(level).every(n => beds(level, n) >= enough(JOBS) && level.works(n, 'manor').every(k => k.finished)), watched(level, JOBS))
    delete BEDS.manor
    return 'a farm where no manor fits, and manors once they do'
  },
  saved() {
    const JOBS = 8, w = stage(0).open(ROOM); w.run(900)
    for (const n of names(w)) assert.ok(houses(w, n).length <= 1, n + ' built houses without being told to')
    const kept = db => ({folk: [...db.folk.iter()].map(f => f.key).sort(), work: [...db.townWork.iter()].filter(k => k.finished).map(k => k.key + k.name).sort(), home: [...db.home.iter()].map(h => h.key + h.work).sort()}), was = kept(w.db)
    const next = stage(PERCENT).open(ROOM, {from: w}); next.run(1)
    const is = kept(next.db); for (const k of ['folk', 'work', 'home']) assert.deepEqual(was[k].filter(x => !is[k].includes(x)), [], k)
    next.until('the homes it is short of', 2400, () => names(next).every(n => beds(next, n) >= enough(JOBS) && standing(next, n)), watched(next, JOBS))
    const last = new Set(next.db.folk.iter().map(f => f.key)); assert.ok(was.folk.every(k => last.has(k)), 'everybody lives on')
    return `${was.folk.length} people and ${was.work.length} works kept`
  },
  rule() {
    const {towns, check} = stage(PERCENT), wild = stage(PERCENT, true), at = (def, homes) => ({...def, outposts: {...def.outposts, grows: {...def.outposts.grows, homes}}})
    const no = (homes, why, {towns: def, check: to} = {towns, check}) => assert.throws(() => to(at(def, homes)), why)
    check(at(towns, {building: 'house', percent: 1})); check(at(towns, undefined)); wild.check(at(wild.towns, {building: 'house', percent: 400, before: ['farm']}))
    for (const percent of [0, 401, 1.5, '150', undefined]) no({building: 'house', percent}, /1\.\.400 percent/)
    for (const homes of [null, {percent: 150}, {building: 'house', percent: 150, most: 3}]) no(homes, /homes are a building/)
    for (const before of [[], 'farm', ['farm', 'farm'], [3]]) no({building: 'house', percent: 150, before}, /come before one or more/, wild)
    for (const before of [['house'], ['tent']]) no({building: 'house', percent: 150, before}, /come before other buildings/, wild)
    no({building: 'house', percent: 150, before: ['farm']}, /natural land/)
    for (const building of ['hall', 'tent', 'farm', 'outpost']) no({building, percent: 150}, /only a home/)
    return 'what a game may say'
  },
}
for (const [name, part] of Object.entries(parts)) if (!only || only === name) console.log('PASS towns-houses ' + name + ': ' + part())
