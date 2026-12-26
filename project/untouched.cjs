'use strict'
// What nobody described in a record stays in it as it was: nothing here can tell
// what a field is for that resource-types.json doesn't have, so nobody can say
// that a game does without it, or with another value. That goes for whatever it
// is in as well: a box, a ledge or a whole list can only be taken out if it holds
// no such field. The editor goes by the same (Untouched.cs), and
// cases/untouched.json holds both to it.

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const holds = v => v !== null && typeof v === 'object'
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const own = (v, k) => Object.hasOwn(v, k) ? v[k] : undefined
// A field that is described and still not to be changed (fixed) is as one that isn't.
/** A kind's description as that of one field: a record with its fields, or what
 * all of it is (body). */
const bodyOf = type => type.body ?? {kind: 'record', fields: type.fields}
const known = f => f.fields.filter(x => !x.fixed)
const strange = (f, v) => Object.keys(v).filter(k => !known(f).some(x => x.key === k)).sort()
const isRecord = (f, v) => f?.kind === 'record' && isObject(v)
const isRecords = (f, v) => f?.kind === 'records' && (f.named ? isObject(v) : Array.isArray(v))
const isList = (f, v) => f?.kind === 'list' && Array.isArray(v)
// Under any name, each the same: as a record that has just these fields.
const isSigns = (f, v) => f?.kind === 'signs' && isObject(v)
const each = (f, ...all) => ({kind: 'record', fields: [...new Set(all.flatMap(v => Object.keys(v)))].map(key => ({...f.of, key, fixed: undefined}))})

/** A file's data to compare: as JSON.parse has it, but a number that it would
 * change, like 1.0 or one of twenty digits, is as it is written. */
const exact = text => JSON.parse(text.replace(/^\uFEFF/, ''), (key, value, {source}) =>
  typeof value === 'number' ? String(value) === source ? value : `\0${source}` : typeof value === 'string' && value[0] === '\0' ? `\0${value}` : value)

/** All in a value that nobody described, or undefined: wherever in a list it is. */
function hidden(f, v) {
  let all
  if (isSigns(f, v)) return hidden(each(f, v), v)
  // Its entries are records of their own, which are looked at by themselves.
  if (isRecords(f, v)) return undefined
  if (isRecord(f, v)) all = [...known(f).map(x => [x.key, hidden(x, own(v, x.key))]).filter(([, h]) => h), ...strange(f, v).map(k => [k, 'as', v[k]])]
  else if (isList(f, v)) all = v.map(e => hidden(f.of, e)).filter(h => h).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)
  else all = holds(v) ? ['as', v] : []
  return all.length ? all : undefined
}
/** The path to the first of it. Empty: the value itself isn't what it should be. */
function first(f, v) {
  if (isSigns(f, v)) return first(each(f, v), v)
  if (isRecord(f, v)) {
    for (const x of known(f)) if (hidden(x, own(v, x.key))) return [x.key, ...first(x, v[x.key])]
    return strange(f, v).slice(0, 1)
  }
  if (!isList(f, v)) return []
  const i = v.findIndex(e => hidden(f.of, e))
  return [String(i), ...first(f.of, v[i])]
}
/** A value without any of it. */
const plain = (f, v) => isSigns(f, v) ? plain(each(f, v), v) : isRecord(f, v) ? known(f).map(x => [x.key, plain(x, own(v, x.key))]).filter(([, p]) => p !== undefined)
  : isList(f, v) ? v.map(e => plain(f.of, e)) : holds(v) ? null : v

const stays = "Nothing can check this field, so it has to stay as it was."
const within = path => path.length ? `This has to stay, as nothing can check "${path.at(-1)}" in it.` : 'This has to stay, as nothing can check what is in it.'

/** What was lost, changed or put in of what nobody described: [{path, text}].
 * f: {kind: 'record', fields} or a field. before: undefined where there was nothing. */
function untouched(f, before, after) {
  const all = [], say = (path, text) => { all.push({path, text}) }
  // A value that isn't what it should be is said by who checks those.
  const added = (f, v, path) => { const at = hidden(f, v) ? first(f, v) : []; if (at.length) say([...path, ...at], stays) }
  const look = (f, a, b, path) => {
    if (same(a, b)) return
    if (isSigns(f, a) && isSigns(f, b)) return look(each(f, a, b), a, b, path)
    if (isRecord(f, a) && isRecord(f, b)) {
      for (const x of known(f)) look(x, own(a, x.key), own(b, x.key), [...path, x.key])
      for (const k of new Set([...strange(f, a), ...strange(f, b)])) if (!same(own(a, k), own(b, k))) say([...path, k], f.fields.find(x => x.key === k)?.fixed ?? stays)
    } else if (isList(f, a) && isList(f, b)) list(f.of, a, b, path)
    else if (hidden(f, a)) { if (!same(hidden(f, a), hidden(f, b))) say(path, within(first(f, a))) }
    else if (hidden(f, b)) added(f, b, path)
  }
  // Entries have no names. Those that are the same are, wherever they went. Of
  // the others, one is what another was if it holds the same that nobody
  // described, and nothing says that this came from another entry. With as many
  // as there were, one that holds what none did is what stood in its place.
  const list = (f, a, b, path) => {
    const entry = (v, i) => ({v, i, all: JSON.stringify(v), hidden: JSON.stringify(hidden(f, v)), plain: JSON.stringify(plain(f, v))})
    const old = a.map(entry), now = []
    for (const e of b.map(entry)) { const i = old.findIndex(o => o.all === e.all); if (i < 0) now.push(e); else old.splice(i, 1) }
    const left = old.filter(o => o.hidden), before = all.length
    for (const e of now) {
      const fits = left.filter(o => o.hidden === e.hidden)
      const was = fits.find(o => o.i === e.i) ?? fits[0] ?? (a.length === b.length ? left.find(o => o.i === e.i && !now.some(n => n.hidden === o.hidden)) : undefined)
      if (was) left.splice(left.indexOf(was), 1)
      const moved = was && was.i !== e.i && was.plain !== e.plain && (old.some(o => o !== was && o.plain === e.plain) || now.some(o => o !== e && o.plain === was.plain))
      if (was && !moved) look(f, was.v, e.v, [...path, String(e.i)])
      else added(f, e.v, [...path, String(e.i)])
    }
    // One that was changed is told already, and not as two.
    if (all.length === before) for (const o of left) say(path, within(first(f, o.v)).replace('This', `#${o.i + 1}`))
  }
  look(f, before, after, [])
  return all
}

/** What saved games go by that a save would lose: [{path, text}].
 * kept: entries of a list go by their places, so each that was there stays in its
 * place as it is (by: with that field as it is). past: a field that has to be the
 * last in another list, as it was, before it can be anything else. */
function lost(f, before, after) {
  const all = [], say = (path, text) => { all.push({path, text}) }
  const as = (f, v) => f.kept.by && isObject(v) ? own(v, f.kept.by) : v
  // The first in a value that has to stay, for one that is taken out whole.
  const lasting = (f, v) => isList(f, v) && f.kept && v.length ? f : isRecord(f, v) ? f.fields.map(x => lasting(x, own(v, x.key))).find(x => x) : undefined
  const look = (f, a, b, path) => {
    if (a === undefined || same(a, b)) return
    if (f.kept && isList(f, a) && isList(f, b)) {
      const i = a.findIndex((v, i) => i >= b.length || !same(as(f, v), as(f, b[i])))
      if (i >= 0) say(i < b.length ? [...path, String(i)] : path, f.kept.says)
    } else if (isRecord(f, a) && isRecord(f, b)) for (const x of f.fields) {
      const was = own(a, x.key), now = own(b, x.key)
      if (x.past && was !== undefined && !same(was, now)) {
        const had = own(b, x.past.in)
        if (!Array.isArray(had) || !same(had.at(-1), was)) say([...path, x.key], x.past.says)
      }
      look(x, was, now, [...path, x.key])
    } else {
      const stays = lasting(f, a)
      if (stays) say(path, stays === f ? f.kept.says : `This has to stay, as "${stays.label}" in it has to.`)
    }
  }
  look(f, before, after, [])
  return all
}

module.exports = {untouched, lost, exact, bodyOf}
