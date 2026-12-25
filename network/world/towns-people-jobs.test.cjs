// A town raises no more people than it has jobs for (jobs.ts employs), however many beds and however much food it has:
//   full    It stops at one for each job, everybody has one, and whoever falls is followed by one more. The other town, whose
//           militia have no number of places, goes on up to its beds.
//   saved   A room saved with more people than there are jobs keeps every one of them and raises nobody, until so many have
//           fallen that a job has no one.
//   posts   What an outpost has places for counts from when it is begun, so that there is somebody for it once it stands.
//   stuck   Places nobody can ever come to raise nobody: a guard who has to have been a militia member, with one place for militia.
//   first   With beds to walk up to, who is there on the first day is no more than the jobs there are.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-people-jobs.test.cjs
'use strict'
const assert = require('node:assert/strict')
const homes = require('./fixtures/homes.cjs')
const WORKERS = 3, MILITIA = 2, JOBS = WORKERS + MILITIA
const few = p => {
  const t = p.towns
  Object.assign(t.start, {built: 9, gold: 9000, wood: 9000, food: 4000}); Object.assign(t.folk, {start: 1, hands: 2, idle: 3}); t.workers = WORKERS; t.raid.first = 36000
  t.order = ['hall', 'farm', 'house', 'barracks', 'farm', 'house']
  for (const town of t.towns) for (const u of town.units) if (u.role === 'militia') u.places = MILITIA
}
const raised = (w, n) => [...w.db.training.iter()].filter(r => r.town === w.room + '/' + n && w.unit(n, r.unit)?.role === 'folk').length
const all = (w, n) => w.people(n).length + raised(w, n), notes = []

// ---- full ----
const {open} = homes({change: p => { few(p); delete p.towns.towns.find(t => t.name === 'tide').units.find(u => u.role === 'militia').places }})
const w = open('alpha'), [ember, tide] = ['ember', 'tide'], idle = (m, n) => m.people(n, 'folk').length
let most = 0
const look = () => { most = Math.max(most, all(w, ember)) }
w.until('there is somebody for each job, and each has one', 900, () => w.people(ember).length === JOBS && !idle(w, ember), look)
w.run(200, look); assert.equal(most, JOBS, 'and never one more'); assert.equal(w.people(ember, 'worker').length, WORKERS); assert.equal(w.people(ember, 'militia').length, MILITIA)
const beds = n => w.works(n, 'house').filter(b => b.finished).length * 6 + 4
assert.ok(beds(ember) >= 2 * JOBS && w.stores(ember).food > 100, 'though it has beds and food'); assert.ok(w.people(tide).length > JOBS + 2, 'the other, with no end of jobs, goes on: ' + w.people(tide).length)
w.kill(w.people(ember, 'militia')[0]); w.until('who fell is followed by somebody', 300, () => w.people(ember).length === JOBS && !idle(w, ember) && w.people(ember, 'militia').length === MILITIA, look)
assert.equal(most, JOBS); notes.push(JOBS + ' jobs, ' + most + ' people, ' + beds(ember) + ' beds')

// ---- saved ----
{
  const before = homes({change: p => { few(p); for (const t of p.towns.towns) delete t.units.find(u => u.role === 'militia').places }}).open('alpha')
  before.until('more than there will be jobs for', 900, () => before.people(ember).length >= JOBS + 3)
  // Whoever was being raised as it was saved has eaten, and still comes.
  const saved = open('alpha', {from: before}), were = saved.people(ember).map(f => f.key), due = were.length + raised(saved, ember), same = () => { for (const k of were) assert.ok(saved.db.npc.key.find(k)?.health, k + ' lives on') }
  saved.run(200, () => { same(); assert.ok(all(saved, ember) <= due, 'nobody is raised') })
  assert.equal(saved.people(ember).length, due)
  while (saved.people(ember).length > JOBS) { saved.kill(saved.people(ember)[0]); saved.run(1) }
  const now = saved.db.town.key.find('alpha/' + ember).born; saved.run(60); assert.equal(saved.db.town.key.find('alpha/' + ember).born, now, 'as many as there are jobs: still nobody new')
  saved.kill(saved.people(ember)[0]); saved.until('then one is', 300, () => saved.db.town.key.find('alpha/' + ember).born > now); saved.run(60); assert.equal(saved.people(ember).length, JOBS)
  notes.push(due + ' saved people kept')
}

// ---- posts ----
{
  const m = homes({outposts: true, change: p => { few(p); p.towns.outposts.after = 2; Object.assign(p.towns.outposts, {most: 1}) }}).open('alpha'), post = () => m.works(ember, 'outpost')[0]
  let top = 0, early = 0
  m.until('the outpost has all of its people', 2400, () => [...m.db.posted.iter()].filter(r => r.work === post()?.key).length === 2, () => {
    const n = all(m, ember); top = Math.max(top, n)
    if (!post()) assert.ok(n <= JOBS, 'none for an outpost nobody has begun: ' + n); else if (!post().finished) early = Math.max(early, n)
  })
  m.run(100, () => { top = Math.max(top, all(m, ember)) }); assert.equal(top, JOBS + 2); assert.ok(early > JOBS, 'some are raised while it is built')
  notes.push('2 more for an outpost')
}

// ---- stuck ----
{
  const game = places => homes({metal: 9000, stations: true, change: p => {
    few(p); p.towns.workers = 2; delete p.towns.buildings.hall.jobs
    for (const t of p.towns.towns) {
      t.units = t.units.filter(u => u.role !== 'soldier'); const of = role => t.units.find(u => u.role === role)
      of('militia').places = places[t.name]; Object.assign(of('guard'), {from: [of('militia').creature], places: 3})
    }
  }})
  const m = game({ember: 1, tide: 2}).open('alpha')
  let top = 0
  m.until('where two can be militia, three go on to be guards', 1500, () => m.people(tide, 'guard').length === 3 && m.people(tide, 'militia').length === 2, () => { top = Math.max(top, all(m, ember)) })
  m.run(200, () => { top = Math.max(top, all(m, ember)); assert.ok(all(m, tide) <= 2 + 2 + 3) })
  assert.equal(m.people(ember, 'militia').length, 1); assert.equal(m.people(ember, 'guard').length, 0); assert.equal(top, 2 + 1, 'where only one can, nobody is raised to wait for good')
  // Guards of before, whom nobody could follow now, take no place from the militia.
  const later = game({ember: 1, tide: 1}).open('alpha', {from: m}), of = role => later.people(tide, role)
  for (const f of of('militia')) later.kill(f)
  later.until('one more comes for the militia', 300, () => of('militia').length === 1 && !idle(later, tide)); later.run(150); assert.deepEqual([of('worker').length, of('militia').length, of('guard').length, all(later, tide)], [2, 1, 3, 6])
  notes.push('none for 3 places out of reach')
}

// ---- first ----
{
  const m = homes({change: p => { few(p); p.towns.start.workers = 3; p.towns.folk.start = 4; p.towns.order = ['hall', 'farm', 'house', 'farm', 'house']; p.towns.start.built = 6; for (const b of ['farm', 'barracks']) p.towns.buildings[b].homes = 0
    for (const o of p.towns.tilesets.town.tiles) if (o.room) o.stations = [{kind: 'bed', x: 2, z: 4}, {kind: 'bed', x: 2, z: 3}, {kind: 'bed', x: 3, z: 2}] }}).open('alpha')
  m.until('the first day', 5, () => m.people(ember).length > 0); assert.equal(m.people(ember).length, WORKERS, 'three workers, and nobody there is no job for'); m.run(60); assert.equal(all(m, ember), WORKERS)
  assert.ok(m.db.home.count() >= WORKERS)
}
console.log('PASS towns-people-jobs: a town has no more people than jobs, and keeps who it has (' + notes.join('; ') + ')')
