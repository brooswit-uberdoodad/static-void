// Where a town puts its next outpost (outposts.ts), without a town: how far and how
// near it may be, ground it can be reached on, what it is for, and how many.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/outposts.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'outposts-'))
process.on('exit', () => fs.rmSync(out, {recursive: true, force: true}))
const program = ts.createProgram(['outposts', 'land', 'nav'].map(f => path.join(__dirname, f + '.ts')),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out, rootDir: __dirname})
const errors = ts.getPreEmitDiagnostics(program)
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {getCanonicalFileName: f => f, getCurrentDirectory: () => __dirname, getNewLine: () => '\n'}))
program.emit()
const {MAX_OUTPOSTS, noOutposts, allowed, planned, nextOutpost} = require(out + '/outposts.js')

const rules = {plot: 12, margin: 4, far: 130, apart: 80, walk: 260, most: 3, saves: 60, gains: 40}
const at = (x, z) => ({x, z}), off = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const hall = (faction, x, z, more = {}) => ({faction, x, z, door: at(x, z - 12), hall: true, stands: true, ...more})
const outpost = (faction, x, z, more = {}) => ({faction, x, z, door: at(x, z - 7), stands: true, ...more})
const want = (what, spots, need = 1) => ({what, need, spots})
// Level ground without end, but for what is asked to be shut; halls and outposts have their plots.
const ground = (shut = () => false, posts = []) => {
  const open = (x, z) => !shut(x, z) && !posts.some(p => Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < (p.hall ? 12 : 6))
  const clear = (x, z, r) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (!open(x + i, z + j)) return false; return true }
  return {open, free: clear, buildable: () => true}
}
/** One site, held to everything that must be so of any. */
function pick(posts, wants, {seed = 7, shut, land = ground(shut, posts), press, room = false, acceptRoom, accepts, r = rules, faction = 'ember'} = {}) {
  const s = nextOutpost(r, seed, faction, posts, wants, land, press,room,acceptRoom,accepts)
  if (!s) return s
  const half = r.plot / 2, own = posts.filter(p => p.faction === faction && p.stands)
  assert(allowed(r, faction, posts, s))
  for (const p of posts) assert(off(p, s) >= r.apart, 'clear of ' + p.faction)
  assert(own.some(p => off(p, s) <= r.far), 'in reach of its own')
  assert(land.buildable(s.x, s.z, half + r.margin) && land.free(s.x, s.z, half + r.margin))
  const inside = c => c.x >= s.x - half && c.z >= s.z - half && c.x < s.x + half && c.z < s.z + half
  const [dx, dz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][s.front]
  assert(!inside(s.door) && inside(at(s.door.x - dx, s.door.z - dz)), 'the door is in front of its side')
  assert(own.some(p => off(p.door, s.way[0]) < 6)); assert.deepEqual(s.way.at(-1), s.door)
  s.way.forEach((c, i) => {
    assert(land.open(c.x, c.z) && !inside(c), 'the way is open')
    if (!i) return
    const b = s.way[i - 1]
    assert(Math.max(Math.abs(b.x - c.x), Math.abs(b.z - c.z)) === 1 && land.open(b.x, c.z) && land.open(c.x, b.z), 'one cell at a time, round no corner')
  })
  assert(s.way.length <= r.walk)
  if (s.why === 'trips') assert(Object.values(s.saves).some(n => n >= r.saves))
  else if (s.why === 'foothold') assert(s.gains >= r.gains); else assert(room && s.why === 'room' && s.gains === 0)
  return s
}
const none = (...a) => assert.equal(pick(...a), undefined)

// ---- A game's numbers ----
assert.equal(noOutposts(rules), undefined)
assert.equal(noOutposts({...rules, most:24}), undefined)
assert.equal(noOutposts({...rules, most:MAX_OUTPOSTS}), undefined)
assert.match(noOutposts({...rules, most:MAX_OUTPOSTS + 1}), /most/)
// A distant rival gives a town a reason to extend beyond the hall's own reach,
// using the same walking rules with no roads whatsoever.
{
  const ember = hall('ember', 0, 0), rival = hall('tide', 900, 0), posts = [ember, rival], r = {...rules, most:24};
  for (let i = 0; i < 5; i++) {
    const s = pick(posts, [], {r, press:[rival]});
    assert(s && s.why === 'foothold', 'town can extend to foothold ' + (i + 1));
    if (i) assert(off(s, ember) > r.far, 'not confined to hall reach');
    posts.push({...planned('ember', s), stands:true});
  }
  assert.equal(posts.filter(p => !p.hall).length, 5);
  console.log('PASS chained footholds: 5 without connecting roads, final ' + Math.round(off(posts.at(-1), ember)) + ' cells from hall');
}
for (const [bad, why] of [[{plot: 11}, /plot/], [{plot: 4}, /plot/], [{margin: 0}, /margin/], [{apart: 19}, /apart by at least 20/], [{far: 79}, /reach/],
  [{walk: 129}, /walk/], [{most: 0}, /most/], [{most: 1.5}, /most/], [{saves: 0}, /saves/], [{gains: 131}, /gains/]]) assert.match(noOutposts({...rules, ...bad}), why)
assert.match(noOutposts(undefined), /plot/)

// ---- Shorter walks ----
const ember = hall('ember', 0, 0), tide = hall('tide', 0, 330), mine = at(140, 0)
const growth = pick([ember,tide],[],{room:true});assert(growth && growth.why==='room','an explicit unmet building can claim independent room without resource demand')
let probed=0;
const witnessed=pick([ember,tide],[],{room:true,acceptRoom:function*(site){yield 10;return ++probed>1;}});
assert(witnessed&&witnessed.why==='room'&&probed===2,'reject an unusable candidate and continue to the next');
assert.notDeepEqual([witnessed.x,witnessed.z,witnessed.front],[growth.x,growth.z,growth.front]);
const only=ground(undefined,[ember,tide]);
only.buildable=(x,z,r,side)=>x===growth.x&&z===growth.z&&side===growth.front;
// A place it can't stand at is no place, whatever it is for.
for(const [wants,o] of [[[want('gold',[mine])],{}],[[],{press:[tide]}],[[],{room:true}]]) {
  const first=pick([ember,tide],wants,o), next=pick([ember,tide],wants,{...o,accepts:function*(site){yield 1;return site.x!==first.x||site.z!==first.z;}});
  assert.ok(next&&(next.x!==first.x||next.z!==first.z)&&next.why===first.why,'the next best instead');
}
assert.equal(pick([ember,tide],[],{room:true,land:only,accepts:function*(){yield 1;return false;}}),undefined,'and none if there is no other');
const unwitnessed=pick([ember,tide],[],{room:true,land:only,acceptRoom:function*(){yield 1;return false;}});
assert.equal(unwitnessed,undefined,'never accept room without a witness');

assert.equal(pick([ember,tide],[want('gold',[mine])],{room:true,acceptRoom:function*(){throw Error('not for trips');}}).why,'trips','resource sites remain preferred even during a room shortage');
assert.equal(pick([ember,tide],[],{room:true,press:[tide],acceptRoom:function*(){throw Error('not for foothold');}}).why,'foothold','tactical sites remain preferred too');
none([ember,outpost('ember',0,100,{stands:false})],[],{room:true});
const first = pick([ember, tide], [want('gold', [mine])])
assert.equal(first.why, 'trips'); assert.equal(first.gains, 0)
assert(off(first, mine) < 45, 'by the mine'); assert(first.saves.gold > 200 && first.saves.gold < 2 * 140)
// What it says it saves is what it does.
{
  const {findPath} = require(out + '/nav.js')
  const steps = (a, b, land) => findPath({columns: () => undefined, solid: (x, z) => !land.open(x, z)}, {...a, y: 0}, [{...b, y: 0}])
    .reduce((n, l, i, all) => n + (l.x !== (i ? all[i - 1] : a).x && l.z !== (i ? all[i - 1] : a).z ? 1.4 : 1), 0)
  assert(Math.abs(2 * (steps(ember.door, mine, ground(undefined, [ember])) - steps(first.door, mine, ground(undefined, [ember, first]))) - first.saves.gold) < 0.01)
}
// The walks to what is short, not to what isn't; to what is wanted most, where it can't be both.
const woods = at(-140, 0), both = need => pick([ember, tide], [want('gold', [mine], 1), want('wood', [woods], need)])
assert(both(3).x < -60); assert(both(0.3).x > 60)
assert(pick([ember, tide], [want('gold', [mine], 0), want('wood', [woods])]).x < -60)
assert.equal(pick([ember, tide], [want('gold', [mine], 0), want('wood', [at(28, -5)])]), undefined, 'nor is one it has enough of a reason')
assert.deepEqual(Object.keys(pick([ember, tide], [want('gold', [mine]), want('wood', [at(150, 10)], 0)]).saves), ['gold'])
none([ember, tide], [want('gold', [mine], 0)]); none([ember, tide], []); none([ember, tide], [want('gold', [])])
// The nearest of a kind is what counts: one by the hall, and there is nothing to be saved.
none([ember, tide], [want('gold', [mine, at(30, 0)])])
// Between two things it does for both.
const two = pick([ember, tide], [want('gold', [at(130, 50)]), want('stone', [at(130, -50)])])
assert(two.saves.gold > 60 && two.saves.stone > 60)
// A mine is solid itself: its people stand round it.
assert.equal(pick([ember, tide], [want('gold', [mine])], {shut: (x, z) => Math.max(Math.abs(x - mine.x), Math.abs(z)) <= 2}).why, 'trips')

// ---- How near, how far ----
assert(allowed(rules, 'ember', [ember], at(130, 0))); assert(!allowed(rules, 'ember', [ember], at(131, 0)))
assert(allowed(rules, 'ember', [ember], at(0, 80))); assert(!allowed(rules, 'ember', [ember], at(0, 79)))
assert(!allowed(rules, 'ember', [tide], at(0, 230)), 'not from another\'s')
assert(!allowed(rules, 'ember', [{...ember, stands: false}], at(100, 0)), 'nor from a hall in ruins')
for (const other of [hall('tide', 140, 20), outpost('tide', 140, 20), outpost('tide', 140, 20, {stands: false}), outpost('third', 140, 20, {stands: false})]) {
  const s = pick([ember, other], [want('gold', [mine])])
  assert(!s || off(s, other) >= 80, 'whatever stands or is only planned there keeps it off')
}
// Two towns after the same mine: whoever chose first has it, from that moment on.
{
  const a = hall('ember', 0, 0), b = hall('tide', 220, 0), wants = [want('gold', [at(110, 90)])]
  const one = pick([a, b], wants), taken = [a, b, planned('ember', one)]
  assert.deepEqual(planned('ember', one), {faction: 'ember', x: one.x, z: one.z, door: one.door, stands: false})
  const other = pick(taken, wants, {faction: 'tide'})
  assert(off(pick([a, b], wants, {faction: 'tide'}), one) < 80, 'it would have liked the same place')
  assert(!other || off(other, one) >= 80)
}

// ---- One leads on to the next ----
{
  const far = at(330, 0), wants = [want('ore', [far])], long = {...rules, walk: 400}, posts = [ember]
  for (let i = 0; i < 3; i++) {
    const s = pick(posts, wants, {r: long})
    assert(s.x > posts.at(-1).x + 60, 'further out each time')
    posts.push(planned('ember', s))
    none(posts, wants, {r: long}) // not while that one is still to be built
    posts[posts.length - 1].stands = true
    if (off(s, far) < 45) break
  }
  assert(posts.length > 2 && off(posts.at(-1), ember) > 130, 'beyond the reach of the hall itself')
  assert(posts.slice(1).every((p, i) => posts.slice(0, i + 1).some(q => off(p, q) <= 130)))
  // With one in ruins, that is put right before there are any more; what stood beyond it stands.
  posts[1].stands = false
  none(posts, [want('wood', [at(-140, 0)])], {r: long})
}
// No more than there may be, however good the place.
none([ember, outpost('ember', 0, 100), outpost('ember', 0, -100), outpost('ember', -100, 0)], [want('gold', [mine])])
assert(pick([ember, outpost('ember', 0, 100), outpost('ember', 0, -100)], [want('gold', [mine])]))
assert(pick([ember, outpost('tide', 0, 100), outpost('tide', 0, -100), outpost('tide', -100, 0)], [want('gold', [mine])]), 'the others\' are not counted')
none([{...ember, stands: false}, tide], [want('gold', [mine])]); none([tide], [want('gold', [mine])])
// From one of its own that stands: a hall in ruins sends nobody out, nor does the way lead from there.
assert(off(pick([{...ember, stands: false}, outpost('ember', 100, 0)], [want('gold', [at(20, -150)])]).way[0], at(100, -7)) < 1)

// ---- Three to choose from ----
// Stone on an island close by, more out in the open with no road to it, and more by a rival. Only
// the second will do; and each of the others would, but for what is wrong with it.
{
  const island = at(100, 0), field = at(-125, -60), beside = at(0, -130), rival = hall('tide', 0, -190)
  const water = (x, z) => { const d = off(at(x, z), island); return d > 40 && d <= 46 }, road = (x, z) => x >= -1 && x <= 1 && z < 0
  const go = (spots, more = {}, posts = [ember, rival]) => pick(posts, [want('stone', spots)], {shut: water, ...more})
  const s = go([island, field, beside])
  assert(off(island, ember) < off(field, ember) && off(s, field) < 45, 'the one they can walk to and nobody else holds')
  assert(!s.way.slice(12).some(c => road(c.x, c.z)), 'and no road goes there')
  assert.deepEqual(go([island, field]), go([field]), 'one nobody can walk to changes nothing')
  assert(go([field]).saves.stone > s.saves.stone, 'what it saves is against the nearest they walk to today')
  none([ember, rival], [want('stone', [island])], {shut: water})
  assert(off(go([island], {shut: undefined}), island) < 45, 'a way over, and the island it is')
  const near = go([beside]), alone = go([beside], {}, [ember])
  assert(!near || off(near, rival) >= 80); assert(off(alone, rival) < 80, 'without the rival it goes right there')
  assert(!near || near.saves.stone < alone.saves.stone)
}

// ---- Ground ----
// Across water with no way over there is nothing; through the one gap in it, there is.
const river = gap => (x, z) => x >= 40 && x <= 60 && !(gap && Math.abs(z - 30) <= 2)
none([ember], [want('gold', [mine])], {shut: river(false)})
{
  const s = pick([ember], [want('gold', [mine])], {shut: river(true)})
  assert(s.x > 60 && s.way.some(c => c.x === 50 && Math.abs(c.z - 30) <= 2))
  // Two cells that only touch at a corner are no way through.
  none([ember], [want('gold', [mine])], {shut: (x, z) => x === 50 ? z !== 0 : x === 51 ? z === 0 : false})
}
// Nowhere level, nowhere free, and the rest of the land with none of it where it was.
const flat = ground(undefined, [ember])
none([ember], [want('gold', [mine])], {land: {...flat, buildable: () => false}}); none([ember], [want('gold', [mine])], {land: {...flat, free: () => false}})
assert(pick([ember], [want('gold', [mine])], {land: {...flat, free: (x, z, r) => z - r > 10 && flat.free(x, z, r)}}).z > 10)
assert(pick([ember], [want('gold', [mine])], {land: {...flat, buildable: (x, z, r) => z + r < -10}}).z < -10)

// ---- A foothold ----
{
  const posts = [ember, tide], press = [tide], s = pick(posts, [], {press})
  assert.equal(s.why, 'foothold'); assert(s.z > 60 && s.gains <= 130); assert.deepEqual(s.saves, {})
  assert.equal(pick(posts, [want('gold', [mine])], {press}).why, 'trips', 'the walks come first')
  assert.equal(pick(posts, [want('gold', [at(40, 0)])], {press}).why, 'foothold')
  const on = {...planned('ember', s), stands: true}, next = pick([...posts, on], [], {press})
  assert(!next || off(next, tide) + 40 <= off(on, tide), 'the next is nearer still, or there is none')
  none(posts, []) // nobody to press
  none([ember, hall('tide', 90, 0)], [], {press: [at(90, 0)]}) // near enough already
}

// ---- The same again ----
const jumble = list => [...list].reverse()
let places = new Set()
for (let seed = 1; seed <= 12; seed++) {
  const posts = [ember, tide, outpost('ember', 0, 100), outpost('tide', 100, 330, {stands: false})], wants = [want('gold', [mine, at(150, 10)], 0.7), want('wood', [woods, at(-150, 20)], 0.9)]
  const s = pick(posts, wants, {seed})
  assert.deepEqual(pick(jumble(posts), jumble(wants.map(w => ({...w, spots: jumble(w.spots)}))), {seed}), s, 'whatever order it is told in')
  places.add(s.x + ',' + s.z)
}
assert(places.size > 6, 'another seed, another place')

// ---- Real ground ----
// Coasts and hills (land.ts), as steep as anybody can stand on: the way there is one nav.ts finds too.
const {CoastTerrain, WADE, buildable} = require(out + '/land.js'), {findPath} = require(out + '/nav.js')
let built = 0
for (const seed of [11, 12, 21, 4242]) {
  const f = new CoastTerrain(seed), high = new Map(), y = (x, z) => { const k = x + ',' + z; let h = high.get(k); if (h === undefined) high.set(k, h = f.sample(x, z)); return h }
  const steep = (x, z) => { const a = y(x, z), b = y(x + 1, z), c = y(x, z + 1), d = y(x + 1, z + 1); return Math.max(Math.hypot(b - a, c - a), Math.hypot(d - c, d - b)) > 1.2 }
  const deep = (x, z) => y(x, z) < f.sea - WADE
  const land = {open: (x, z) => !deep(x, z) && !steep(x, z), free: () => true, buildable: (x, z, r) => buildable(f, x, z, r)}
  const posts = [hall('ember', 0, 0)], wants = [want('stone', [at(150, 60)], 0.8), want('ore', [at(-120, 130)]), want('wood', [at(40, -160)], 0.5)]
  for (let i = 0; i < 3; i++) {
    const s = pick(posts, wants, {seed, land})
    if (!s) break
    const [from] = s.way, way = findPath({columns: () => undefined, solid: deep, slopes: (x, z) => ({y: y(x, z), steep: steep(x, z)})}, {...from, y: 0}, [{...s.door, y: 0}], {budget: 200000})
    assert(way && way.length <= s.way.length + 2, 'a character finds it as short')
    posts.push({...planned('ember', s), stands: true})
    built++
  }
}
assert(built >= 6)
console.log('PASS outposts: ' + places.size + ' places on 12 seeds, ' + built + ' on real coasts, each in reach, apart from all others and with a way on foot')
