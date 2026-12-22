// Walks a player to a cell of the open ground with moveIntent, a cell at a
// time: straight there, along x first (or z), and round whoever is in the way.
'use strict'
module.exports = function go({api, me, tick, zFirst = false}, p, x, z) {
  const shut = new Set(), key = (x, z) => x + ',' + z
  const straight = c => {
    const dx = Math.sign(x - c.x), dz = Math.sign(z - c.z)
    return (zFirst ? dz : !dx) ? {x: c.x, z: c.z + dz} : {x: c.x + dx, z: c.z}
  }
  const round = from => {
    const back = new Map([[key(from.x, from.z), undefined]]), queue = [from]
    for (const c of queue) {
      if (c.x === x && c.z === z) {
        let at = c
        while (back.get(key(at.x, at.z)) !== from) at = back.get(key(at.x, at.z))
        return at
      }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = {x: c.x + dx, z: c.z + dz}, k = key(n.x, n.z)
        if (back.has(k) || shut.has(k) || Math.abs(n.x - from.x) + Math.abs(n.z - from.z) > 40) continue
        back.set(k, c)
        queue.push(n)
      }
    }
    throw Error('no way to ' + x + ',' + z)
  }
  for (let i = 0; i < 400 && (me(p).x !== x || me(p).z !== z); i++) {
    const from = {x: me(p).x, z: me(p).z}
    let clear = true
    for (let c = from; c.x !== x || c.z !== z;) { c = straight(c); if (shut.has(key(c.x, c.z))) { clear = false; break } }
    const to = clear ? straight(from) : round(from)
    tick(p)
    try { api.moveIntent(p, {dx: to.x - from.x, dy: to.z - from.z}) }
    catch (e) { if (!/Blocked cell/.test(e.message)) throw e; shut.add(key(to.x, to.z)) }
  }
  if (me(p).x !== x || me(p).z !== z) throw Error('never reached ' + x + ',' + z)
}
