// One line of what tools/world/AimCheck.cs reads: somebody somewhere, the way
// they face, what is about and what of it a stroke is for.
//   name | x z feet | ax az | pick | x,z,reach,ground;... | flat | k,j,ground,wall[,lo:hi:kind...];...
// kind: s solid, r a ramp, b a beam. A cell with spans is one of blocks; one
// that isn't named is open ground, flat high.
'use strict'
const clean = name => name.replace(/[|;\n]/g, ' ')
exports.line = (name, at, [ax, az], pick, things, cells, flat) => [clean(name), [at.x, at.z, at.feet].join(' '), ax + ' ' + az, pick,
  things.map(t => [t.x, t.z, t.reach, t.ground].join(',')).join(';'), flat,
  Object.entries(cells).map(([cell, c]) => [cell, c.ground ?? flat, c.wall ?? 0, ...c.spans?.length === 0 ? ['none'] : [], ...(c.spans ?? []).map(s => [s.lo, s.hi, s.ramp ? 'r' : s.beam !== undefined ? 'b' : 's'].join(':'))].join(',')).join(';')].join('|')
