'use strict'
// Which towns of rooms that were saved a change to a game would found anew. A
// server that starts with other data goes on with a saved town as long as it
// lies as it did, and else clears it and founds it again with nothing
// (network/world/townsfolk.ts found). It says nothing of that, so a save asks here
// first. This goes by the server's own code, so it holds for whatever moves a town:
// its size and distance, its wall, a plan's width, the ground under it.

/** What of a world pack decides that. Tiles and rules have no part in it. */
const decides = ({terrain, seeds, formerSeeds, towns}) => JSON.stringify([terrain, seeds, formerSeeds, towns])

/** The towns that rooms of a game may have, as their rows say it, each with all
 * that it builds, and which of those it had (was) it would found anew:
 * {rows: [{seed, world, index, name, label, next, plan}], lost}. js: (name) =>
 * that file of the server as it was made for the game. */
function townsAs(js, was = []) {
  const {towns, seeds, seedFor, formerSeedFor, numberOf, townsOf, townSince} = js('survey'), {footing, laidAs} = js('townsfolk'), rows = []
  if (!towns) return {rows, lost: was}
  // A room keeps its world, also when that is no longer listed (index.ts seedOf). Alpha gets each of a list in turn.
  const now = seeds.map((_, i) => seedFor('alpha', i)), former = Array.from({length: 64}, (_, i) => formerSeedFor('alpha', i))
  // One that is on land left as it is may have rooms from before it was.
  const levelled = [...new Set([...former, ...now].map(numberOf))], had = new Map(was.map(r => [r.seed, was.filter(o => o.seed === r.seed)])), lost = []
  const row = (seed, here) => { const next = here.plan.works.length; rows.push({seed, world: numberOf(seed), index: here.index, name: here.name, label: towns.towns[here.index].label ?? here.name, next, plan: footing(seed, here, next)}) }
  // World by world: where a town goes takes a while to find, and the server keeps only the last few.
  for (const seed of new Set([...levelled, ...now, ...had.keys()])) {
    const all = townsOf(seed)
    for (const here of all) row(seed, here)
    // Some were begun by an order from before. Of its buildings today's may have none, and they are the same in every world.
    if (seed === levelled[0]) for (const here of all) for (const order of (towns.former ?? []).keys()) row(seed, townSince(seed, here, [{order, until: Infinity}]))
    for (const r of had.get(seed) ?? []) {
      const today = all.find(t => t.name === r.name && t.index === r.index)
      if (!today || !laidAs(seed, today, r)) lost.push(r)
    }
  }
  return {rows, lost}
}

/** That for people. */
function lossOf(lost, rows) {
  const names = [...new Set(lost.map(r => r.label))], worlds = of => new Set(of.map(r => r.world)).size, [some, all] = [lost, rows].map(worlds)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0], one = names.length === 1
  return `With this, ${list} ${one ? 'doesn\'t' : 'don\'t'} lie as before${some < all ? ` in ${some} of ${all} worlds` : ''}. In rooms that were saved ${one ? 'it is' : 'they are'} founded anew, and ${one ? 'loses its' : 'lose their'} buildings, people, stock and training. Trees that were cut there stand again.`
}

module.exports = {decides, townsAs, lossOf}
