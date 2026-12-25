'use strict'
// Which kinds of data can be saved: those whose records are checked here, and
// no others. The rest can be looked at, and save.cjs refuses a change to them,
// whatever an editor shows. That a kind is described in resource-types.json,
// or that the world server reads its file when it starts (check.cjs), isn't
// enough: the server says nothing of what only the screen uses.
//
// To add a kind, find out what the server and the client do with each of its
// fields, describe them all with their limits, and add it to `validators` with
// whatever a description can't say and the server doesn't refuse, and with
// cases for each field (cases/tile.json).

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** What is wrong with one value for a field, or undefined. In the same words
 * as WrongIn in the editor's ProjectData.cs, which cases/ hold both to. */
function wrongIn(f, value) {
  switch (f.kind) {
    case 'int': case 'number': case 'colour':
      // The client keeps numbers in 32 bits.
      if (typeof value !== 'number' || !Number.isFinite(Math.fround(value))) return 'This must be a number.'
      if (f.kind !== 'number' && !Number.isInteger(value)) return 'This must be a whole number.'
      if (f.kind === 'colour') return value < 0 || value > 0xffffff ? "This isn't a colour." : undefined
      if (f.min !== undefined && value < f.min) return `This must be ${f.min} or more.`
      if (f.above !== undefined && Math.fround(value) <= f.above) return `This must be more than ${f.above}.`
      if (f.max !== undefined && value > f.max) return `This must be ${f.max} or less.`
      return f.kind === 'int' && Math.abs(value) > 0x7fffffff ? 'This number is too big.' : undefined
    case 'choice': return f.options.includes(value) ? undefined : `This must be ${f.options.join(', ')}.`
    case 'text': case 'asset': return typeof value === 'string' ? undefined : 'This must be text.'
    case 'bool': return typeof value === 'boolean' ? undefined : 'This must be yes or no.'
    case 'list': return Array.isArray(value) ? undefined : 'This must be a list.'
    case 'record': return isObject(value) ? undefined : 'This must have fields.'
    default: return undefined
  }
}

/** Everything wrong with a record by the description of its kind, as [{path, text}].
 * was: the record as it stands in the file, if it does: a field that nobody
 * described is kept, and can't be put in or changed.
 * known: (kind, key) => whether there is such a record. */
function described(type, record, was, known) {
  const all = [], say = (path, text) => { all.push({path, text}) }
  const inside = (fields, holder, before, path) => {
    if (!isObject(holder)) return say(path, 'This must have fields.')
    for (const f of fields) {
      const at = [...path, f.key]
      if (!Object.hasOwn(holder, f.key)) { if (f.required) say(at, 'This is needed.'); continue }
      for (const [k, values] of Object.entries(f.when ?? {})) if (!values.includes(holder[k])) say(at, `This is only for ${k.toLowerCase()} ${values.join(' or ')}.`)
      look(f, holder[f.key], before?.[f.key], at)
    }
    for (const k of Object.keys(holder)) if (!fields.some(f => f.key === k) && !(isObject(before) && Object.hasOwn(before, k) && same(before[k], holder[k])))
      say([...path, k], 'Nothing can check this field, so it has to stay as it was.')
  }
  const look = (f, value, before, path) => {
    const wrong = wrongIn(f, value)
    if (wrong) return say(path, wrong)
    if (f.kind === 'record') inside(f.fields, value, before, path)
    if (f.kind === 'ref' && !(f.other ?? []).includes(value) && !known(f.to, value)) say(path, `There is no ${f.to} ${JSON.stringify(value)}.`)
    if (f.kind !== 'list') return
    if (f.min !== undefined && value.length < f.min) say(path, `There must be at least ${f.min}.`)
    if (f.max !== undefined && value.length > f.max) say(path, `There can be at most ${f.max}.`)
    value.forEach((e, i) => look(f.of, e, Array.isArray(before) ? before[i] : undefined, [...path, String(i)]))
  }
  inside(type.fields, record, was, [])
  return all
}

/** By kind: (type, record, was, known) => [{path, text}], as `described` has it. */
const validators = {
  // The server refuses a tile whose shape, sides, ledge, beam or paint make no
  // sense (survey.ts, tower.ts badShape), and every save asks it. It says
  // nothing of colours, boxes and how far a tile is in the way, which the client
  // reads as whole or 32-bit numbers (StreamedWorld.cs): the description does.
  tile: described
}
const saves = id => Object.hasOwn(validators, id)

module.exports = {validators, saves, described}
