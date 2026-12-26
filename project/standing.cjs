'use strict'
// Which towns of rooms that were saved a change to a game would found anew. A
// server that starts with other data goes on with a saved town as long as it
// lies as it did, and else clears it and founds it again with nothing
// (network/world/townsfolk.ts found). It says nothing of that, so a save asks here
// first. Nobody here knows which rooms there are: a game had other data before this,
// and its rooms may have towns from all of that. So a change goes by without a word only
// if no town can move by it (stays). For any other the server's own code says which
// towns it surely moves (townsAs), and of the rest that nobody can tell (lossOf).

const first = o => Object.values(o ?? {})[0], aside = (o, ...keys) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !keys.includes(k)))
const each = (o, f) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, f(v)]))
/** What of a world pack where its towns lie and how they are laid out goes by:
 * all that townSites and planTown (towns.ts) read, and the ground (survey.ts).
 * A test holds it to what they do read. */
const bearing = ({terrain, seeds, formerSeeds, towns: t}) => ({
  terrain: {...aside(terrain, 'steep', 'profile'), profile: terrain?.profile && aside(terrain.profile, 'view')},
  // Of a room that has none saved, the world goes by these.
  seeds: formerSeeds ?? seeds,
  towns: {tile: first(t.tilesets).tileSize, size: t.size, distance: t.distance, ashore: t.ashore, radius: t.wood.radius, hall: t.hall,
    ring: t.ring && {gate: t.ring.gate, corner: t.ring.corner, runs: t.ring.runs}, legacy: t.legacyStructures},
  names: t.towns.map(town => town.name),
  structures: each(t.structures, s => ({width: s.width, depth: s.depth, door: s.openings?.[0]?.at})),
  buildings: each(t.buildings, b => ({structure: b.structure, takes: b.takes?.[0], needs: b.needs, watch: !!b.watch})),
  order: t.order, former: t.former ?? []})
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** What a world pack's towns are, as text: with the same they are the same, in the same worlds. */
const decides = pack => JSON.stringify(pack.towns ? [bearing(pack), pack.seeds, pack.towns.natural?.seeds] : null)

/** Whether a town of any room stays as it is when a game with towns that was one
 * world pack is another: whatever order it was begun by, however far it has come
 * and whichever world it is in. False if that can't be said. */
function stays(was, now) {
  if (!now.towns) return false
  const [a, b] = [was, now].map(bearing), n = a.names.length, had = (x, y) => Object.keys(x).every(k => Object.hasOwn(y, k) && same(x[k], y[k]))
  return same([a.terrain, a.seeds, a.towns], [b.terrain, b.seeds, b.towns])
    // New ones come after those there were and move none, but the first two are placed together.
    && (same(a.names, b.names) || n > 1 && same(a.names, b.names.slice(0, n)))
    && had(a.structures, b.structures) && had(a.buildings, b.buildings)
    // Rows say an order by its place. The one from before has to be among them, after all that it can have come after.
    && same(a.former, b.former.slice(0, a.former.length))
    && (same(a.order, b.order) || b.former.slice(a.former.length).some(o => same(o, a.order)))
}

/** The towns that rooms of a game may have, as their rows say it, each with all
 * that it builds, and which of those it had (was) it would found anew:
 * {rows: [{seed, world, index, name, next, plan}], lost, failed}. js: (name) =>
 * that file of the server as it was made for the game. A town that went over from
 * one order to the next as it was built isn't among them: there are too many ways.
 * failed: why some of its worlds can't be laid out, which throws for one that is to
 * be played, unless this is only about how it was (past). */
function townsAs(js, was = [], past = false) {
  const {towns, seeds, seedFor, formerSeedFor, numberOf, townsOf, townSince} = js('survey'), {footing, laidAs} = js('townsfolk'), rows = [], lost = [], failed = []
  if (!towns) return {rows, lost: was, failed}
  // A room keeps its world, also when that is no longer listed (index.ts seedOf). Alpha gets each of a list in turn.
  const now = seeds.map((_, i) => seedFor('alpha', i)), former = Array.from({length: 64}, (_, i) => formerSeedFor('alpha', i))
  // One that is on land left as it is may have rooms from before it was.
  const levelled = new Set([...former, ...now].map(numberOf)), had = new Map(was.map(r => [r.seed, []]))
  for (const r of was) had.get(r.seed).push(r)
  const attempt = (f, must) => { try { return f() } catch (error) { if (must) throw error; failed.push(error.message) } }
  const row = (seed, here) => { const next = here.plan.works.length; rows.push({seed, world: numberOf(seed), index: here.index, name: here.name, next, plan: footing(seed, here, next)}) }
  // World by world: where a town goes takes a while to find, and the server keeps only the last few.
  for (const seed of new Set([...levelled, ...now, ...had.keys()])) {
    const all = attempt(() => townsOf(seed), !past && (now.includes(seed) || had.has(seed)))
    if (!all) continue
    for (const here of all) row(seed, here)
    // Some were begun by an order from before, each as its own world has it.
    if (levelled.has(seed)) for (const here of all) for (const order of (towns.former ?? []).keys()) attempt(() => row(seed, townSince(seed, here, [{order, until: Infinity}])))
    const gone = new Set()
    for (const r of had.get(seed) ?? []) {
      // One is enough: it is about the town.
      if (gone.has(r.name)) continue
      const today = all.find(t => t.name === r.name && t.index === r.index)
      let lies
      // The server couldn't go on with one that it can't lay out, either.
      try { lies = today && laidAs(seed, today, r) } catch { /* It doesn't. */ }
      if (!lies) { lost.push(r); gone.add(r.name) }
    }
  }
  return {rows, lost, failed}
}

/** That for people, or undefined if there is nothing to say. rows: all that the
 * game had, lost: those that go, labels: what towns are called, by name, sure:
 * whether the rest stays, unknown: why it can't be said what the game had. */
function lossOf({rows, lost, labels = {}, sure, unknown}) {
  const names = [...new Set(lost.map(r => labels[r.name] ?? r.name))], worlds = of => new Set(of.map(r => r.world)).size, [some, all] = [lost, rows].map(worlds)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0], one = names.length === 1
  const towns = of => new Set(of.map(r => r.seed + ' ' + r.name)).size, rest = !sure && (unknown || towns(lost) < towns(rows) || !rows.length)
  const why = unknown ? `the game as it was can't be looked through (${unknown.replace(/\.$/, '')})` : 'this changes what towns are laid out by, and a room may have one from an older version of the game'
  if (lost.length) return `With this, ${list} ${one ? 'doesn\'t' : 'don\'t'} lie as before${some < all ? ` in ${some} of ${all} worlds` : ''}. In rooms that were saved ${one ? 'it is' : 'they are'} founded anew, and ${one ? 'loses its' : 'lose their'} buildings, people, stock and training. Trees that were cut there stand again.${rest ? ` Whether the other towns stay can't be told for certain${unknown ? ': ' + why : ''}.` : ''}`
  if (rest) return `It can't be told for certain whether the towns of saved rooms stay: ${why}. A town that doesn't lie as before is founded anew, and loses its buildings, people, stock and training. Trees that were cut there stand again.`
}

module.exports = {bearing, decides, stays, townsAs, lossOf}
