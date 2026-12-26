'use strict'
// Copies a game to work on, and saves what the editor changed: only kinds of
// data that can be checked (validate.cjs), only what the game says people make
// (ownership.cjs), only if nobody else changed it since it was read, only once
// every record in it and the engine take it, only with everything that nobody
// described as it was (untouched.cjs), and all of it or none. The engine's check
// runs the game's rules (check.cjs), so a save needs the user's trust in them as
// a check does. Copying and reading don't.
const fs = require('node:fs')
const path = require('node:path')
const {openProject, alike, ProjectError} = require('./open.cjs')
const {check} = require('./check.cjs')
const {ownership} = require('./ownership.cjs')
const {keyedRecordsOf, valuesAt} = require('./inventory.cjs')
const {validators, saves, wrongIn, areLike} = require('./validate.cjs')
const {untouched, lost, exact, bodyOf} = require('./untouched.cjs')

const fail = (code, message) => { throw new ProjectError(code, message) }
// What tools make again, and the history, which a copy to try things in has no use for.
const left = new Set(['.git', 'node_modules', 'Library', 'Temp', 'Obj', 'obj', 'Logs', 'UserSettings', 'Build', 'Builds'])

/** A copy of an opened game in a folder that is empty or not there yet, opened. */
function copyProject(project, to) {
  const target = path.resolve(to)
  if (fs.existsSync(target) && (!fs.statSync(target).isDirectory() || fs.readdirSync(target).length)) fail('not-empty', `${target} isn't empty. Pick a new folder for the copy.`)
  fs.mkdirSync(target, {recursive: true})
  const real = fs.realpathSync(target)
  if ((real + path.sep).startsWith(project.root + path.sep)) { fs.rmdirSync(target); fail('inside', `The copy can't be inside the game's own folder.`) }
  // Links stay as they are. One to a file outside is refused when the copy opens,
  // so nothing saved in a copy can end up in the game it was made from.
  for (const name of fs.readdirSync(project.root)) if (!left.has(name))
    fs.cpSync(path.join(project.root, name), path.join(real, name), {recursive: true, verbatimSymlinks: true, filter: from => !left.has(path.basename(from))})
  return openProject(real)
}

/** The text of one of a game's files as the editor gets it. A file it couldn't write back the same is refused. */
function readDocument(project, file) {
  if (!project.documents.some(d => d.file === file)) fail('not-data', `${file} isn't data of this game.`)
  const bytes = fs.readFileSync(path.join(project.root, file)), text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes)) fail('not-text', `${file} isn't UTF-8 text.`)
  return text
}

const parse = text => JSON.parse(text.replace(/^\uFEFF/, ''))
/** One record of a kind. Where that is a whole document, only the keys in it that are the kind's. */
const of = (type, record) => type.shape === 'record' ? Object.fromEntries(type.keys.filter(k => Object.hasOwn(record, k)).map(k => [k, record[k]])) : record
// A save looks at the same few texts for every kind that is in them. Nobody
// changes what is read here, and none of it outlives the save (allWrong).
const texts = new Map()
const once = (how, text) => {
  const all = texts.get(how) ?? texts.set(how, new Map()).get(how)
  return all.get(text) ?? all.set(text, how(text)).get(text)
}
/** The records of a kind in a file's text: each with its key, as it is read, and as it is to compare. */
function recordsIn(type, text) {
  const written = keyedRecordsOf(type, once(exact, text))
  return keyedRecordsOf(type, once(parse, text)).map(({key, record, ...where}, i) => ({key, ...where, at: i, record: of(type, record), exact: of(type, written[i].record)}))
}
/** A record as it is by itself: of a list whose entries are records of their own, only whether it has any. */
const alone = (type, record) => {
  const lists = (type.fields ?? []).filter(f => f.kind === 'records' && Object.keys(record?.[f.key] ?? {}).length)
  return JSON.stringify(lists.length ? {...record, ...Object.fromEntries(lists.map(f => [f.key, true]))} : record)
}

/** Refuses a new text for a file that isn't by hand, or that differs in what a script makes in it. */
function ours(project, whose, {file, was, text}) {
  const whole = whose(file)
  if (!whole.editable) fail(whole.owner === 'unknown' ? 'unknown-owner' : 'read-only', `${file} can't be saved from here. ${whole.why}`)
  const made = (type, text) => {
    const all = {}
    for (const {key, exact: record} of recordsIn(type, text)) {
      const {owner, by, fields} = whose(file, type.id, key), add = (by, what) => { (all[by] ??= []).push([String(key), what]) }
      if (owner === 'script') add(by, record)
      for (const f of fields) add(f.by, f.names.map(n => record?.[n] ?? null))
    }
    return all
  }
  const document = project.documents.find(d => d.file === file).document
  for (const type of project.types.types) if (type.document === document) {
    const before = made(type, was), after = made(type, text)
    for (const by of new Set([...Object.keys(before), ...Object.keys(after)])) if (JSON.stringify(before[by]) !== JSON.stringify(after[by]))
      fail('generated', `${file} can't be saved: ${type.label} data that ${by} makes is different in it, and it would write over that.`)
  }
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
/** A name that is twice in one object of a JSON text: readers differ on which counts. */
function doubled(text) {
  const open = []
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"(?:\s*:)?|[{}[\]]/g)) {
    if (token === '{' || token === '[') open.push(new Set())
    else if (token === '}' || token === ']') open.pop()
    else if (token.endsWith(':')) {
      const name = JSON.parse(token.slice(0, -1)), names = open[open.length - 1]
      if (names.has(name)) return name
      names.add(name)
    }
  }
}
/** The records of a kind as they are to compare: of a document's own keys, those that are the kind's. */
const seen = (type, data) => keyedRecordsOf(type, data).map(({key, record}) =>
  [key, type.shape === 'record' ? type.keys.map(k => record[k] ?? null) : record])
/** What is left of a document without the records that can be checked, and
 * without the lists of them: the game reads one that isn't there as an empty one. */
function rest(types, data) {
  const left = structuredClone(data)
  for (const t of types) if (saves(t.id)) for (const holder of valuesAt(left, t.shape === 'record' ? t.at : t.at.slice(0, -1))) {
    const last = t.at.at(-1)
    if (t.shape === 'record') { if (isObject(holder)) for (const k of t.keys) delete holder[k] }
    else if (isObject(holder) && (t.shape === 'list' ? Array.isArray(holder[last]) : isObject(holder[last]))) delete holder[last]
  }
  // Nor is there anything in what only holds such lists, once they are out.
  for (const t of types) if (saves(t.id) && t.at.length > 1 && !t.at.includes('*')) for (const holder of valuesAt(left, t.at.slice(0, -2))) {
    const over = isObject(holder) ? holder[t.at.at(-2)] : undefined
    if (isObject(over) && !Object.keys(over).length) delete holder[t.at.at(-2)]
  }
  return left
}

/** Whether another record has what only one of its kind can have: all of those
 * fields alike, or of a list any entry. As Problems in the editor's ProjectData.cs. */
function twice(type, records, i) {
  if (!type.once || type.once.unsaid) return []
  // A field that isn't there is read as nothing: 0, or empty.
  const all = v => Array.isArray(v) ? v : [v || ''], {fields, says} = type.once, {record} = records[i]
  const other = records.some((r, j) => j !== i && fields.every(k => all(record?.[k]).some(v => all(r.record?.[k]).includes(v))))
  return other ? [{path: [fields[0]], text: says}] : []
}

/** The same where the game has something of its own for each choice nobody made a
 * record for (once.unsaid): what is alike in all that it goes by then, as the
 * default keys of an inventory. Those of once.among only count as far as the
 * file has as many in that list. held: those of once.held that go for this
 * game, which are the engine's own and in no file.
 * [{at, other, path, text, as}]: other is a record too, or none, and as is the
 * same for the same two. As Problems in the editor's ProjectData.cs. */
function alikeInAll({once, fields}, records, root, held) {
  if (!once?.unsaid) return []
  const by = fields.find(f => f.key === once.unsaid), it = fields.find(f => f.key === once.fields[0]), all = []
  const has = Object.entries(once.among).flatMap(([list, choices]) => choices.slice(valuesAt(root, [list]).flat().filter(v => typeof v === 'string' && v).length))
  for (const choice of by.options) if (!has.includes(choice)) {
    let at, value = it.start[by.key][choice]
    records.forEach(({record}, i) => {
      const said = record?.[by.key] === choice && it.options.find(o => o.toLowerCase() === String(record[it.key]).toLowerCase())
      if (said) [at, value] = [i, said]
    })
    all.push({choice, at, value})
  }
  const gone = new Set([...held.flatMap(h => h.keys), ...all.map(a => a.value)]), free = it.options.filter(o => !gone.has(o)).slice(0, 5).map(o => it.said?.[o] ?? o)
  const its = held.flatMap(h => all.filter(a => a.at !== undefined && h.keys.includes(a.value)).map(a => ({at: a.at, path: [it.key], as: JSON.stringify([a.choice, '', h.by, a.value]),
    text: `"${h.by}" has this key already, and can't get another. Free are ${free.join(', ')} and more.`})))
  return its.concat(all.flatMap(a => all.filter(b => a.at !== undefined && b !== a && b.value === a.value).map(b => ({at: a.at, other: b.at, path: [it.key], as: JSON.stringify([a.choice, b.choice, a.value]),
    text: b.at === undefined ? `"${by.said[b.choice]}" has this key already. It is the engine's own for it, as long as it has none here.` : once.says}))))
}

/** What is wrong with the records of a kind that has no name for each: several may
 * have the same key, and nothing says which of them is which. So they can be taken out, added and
 * moved, and one that is as it was is found by all that is in it.
 * [{key, at, path, text}]: at is which of the file's records of the kind it is. */
function several(type, old, records, known) {
  const all = [], say = (i, path, text) => { all.push({key: String(records[i]?.key ?? ''), ...i === undefined ? {} : {at: records[i].at}, path, text}) }
  const check = r => validators[type.id](type, r.record, known, r.home, r.place)
  const left = old.map(o => JSON.stringify(o.exact)), text = records.map(r => JSON.stringify(r.exact))
  // As it was where it was, or else anywhere.
  const stayed = text.map((t, i) => left[i] === t && delete left[i])
  records.forEach((r, i) => {
    const moved = stayed[i] ? -1 : left.indexOf(text[i])
    if (stayed[i] || moved >= 0 && delete left[moved]) return
    for (const p of check(r)) say(i, p.path, p.text)
    for (const p of twice(type, records, i)) say(i, p.path, p.text)
  })
  if (records.length < type.min) say(undefined, [], `There must be at least ${type.min} of these.`)
  for (const {path: [at, ...path], text} of untouched({kind: 'list', of: bodyOf(type)}, old.map(o => o.exact), records.map(r => r.exact)))
    say(at === undefined ? undefined : Number(at), path, text)
  return all
}

/** What is wrong with the records of a kind that have a name each, all of one
 * place, or that would be lost. */
function one(type, old, records, {say, known, whole, missing}) {
  const times = new Map(), check = r => validators[type.id](type, r.record, known, r.home ?? r.record, r.place ?? JSON.stringify([r.key]))
  for (const {key} of old) times.set(String(key), (times.get(String(key)) ?? 0) + 1)
  // Which it was: by its key. One that had none, or that another had too, is
  // told by where it stands, so that this can be put right.
  const clear = ({key}) => key !== undefined && key !== null && key !== '' && times.get(String(key)) === 1
  const by = new Map(old.filter(o => type.shape === 'record' || clear(o)).map(o => [String(o.key), o])), found = new Set(), now = new Set()
  const stoodAs = (key, i) => by.get(String(key)) ?? (old.length === records.length && !clear(old[i]) ? old[i] : undefined)
  if (records.length < type.min && !missing) say('', [], `There must be at least ${type.min} of these.`)
  if (records.length > type.max) say(records[type.max].key, [], `There can be at most ${type.max} of these.`, records[type.max].at)
  records.forEach((r, i) => {
    const {key, record, exact, at} = r, stood = stoodAs(key, i)
    if (now.has(String(key))) say(key, [type.key], `Another ${type.label.toLowerCase()} has this too.`, at)
    now.add(String(key))
    found.add(stood)
    const same = stood !== undefined && alone(type, stood.exact) === alone(type, exact)
    const called = type.name && !stood && wrongIn({kind: 'text', ...type.name}, key)
    if (called) say(key, [], `${type.name.label}: ${called}`)
    // Where one that is wrong costs the game all of them, those that nobody touched count as well.
    if (!same || whole) for (const p of [...check(r), ...twice(type, records, i)]) say(key, p.path, p.text, at)
    // One that is as it was can still have been made wrong by a change to the record that it is in.
    else if (r.home && JSON.stringify(r.home) !== JSON.stringify(stood.home)) {
      const had = new Set(check(stood).map(p => JSON.stringify(p)))
      for (const p of check(r)) if (!had.has(JSON.stringify(p))) say(key, p.path, p.text, at)
    }
    // Or by one to those in it, such as a tile that its stairs go by.
    else if (JSON.stringify(stood.exact) !== JSON.stringify(exact)) for (const p of check(r)) say(key, p.path, p.text, at)
    if (!same) for (const p of [...untouched(bodyOf(type), stood?.exact, exact), ...lost(bodyOf(type), stood?.exact, exact)]) say(key, p.path, p.text, at)
  })
  // Worlds that were saved, the game's own code and data nobody can check may still go by it.
  for (const o of old) if (!found.has(o)) if (type.spare) for (const p of untouched(bodyOf(type), o.exact, undefined)) say(o.key, p.path, p.text)
  else say(o.key, [], `It can't be taken out or get another ${type.key || 'name'}: nothing here can tell what still needs it.`)
}

/** What a game has by some state of its files, as validate.cjs asks for it.
 * then: (file) => what that one holds. */
function knowing(project, then) {
  const there = new Map(), whole = new Map()
  // Read once, however many ask.
  const kept = (of, key, make) => of.get(key) ?? of.set(key, make()).get(key)
  const all = kind => kept(there, kind, () => project.types.types.filter(t => t.id === kind).flatMap(t => project.documents.filter(d => d.document === t.document)
    .flatMap(d => keyedRecordsOf(t, kept(whole, d.file, () => once(parse, then(d.file)))))))
  // Whether a value is it, or a list has it, or it is one of several with split between them.
  const has = (value, key, split) => Array.isArray(value) ? value.some(v => has(v, key, split)) : split && typeof value === 'string' ? value.split(split).includes(key) : value === key
  return {
    any: kind => all(kind).length > 0,
    record: (kind, key, by, as, place, split) =>
      all(kind).some(r => (place === undefined || r.place === place) && (as ? has(r.record?.[as], key, split) : r.key === key || by.some(b => r.record?.[b] === key))),
    // What it goes by there is as in record. A star is for whatever it has there, if it has that at all.
    fits: (kind, key, where, place, as, split) => all(kind).some(r => (place === undefined || r.place === place) && (as ? has(r.record?.[as], key, split) : r.key === key) && Object.entries(where).every(([k, values]) => values.includes(String(r.record?.[k] ?? '')) || values.includes('*') && (r.record?.[k] ?? null) !== null)),
    like: (kind, key, other, like) => {
      const [a, b] = [key, other].map(k => all(kind).find(r => String(r.key) === String(k))?.record)
      return isObject(a) && isObject(b) && areLike(project.types.types.find(t => t.id === kind).fields, a, b, like)
    },
    asset: (kind, name) => alike(project.assets[kind], name) !== undefined || project.unusable[kind][alike(Object.keys(project.unusable[kind]), name)]
  }
}

/** Refuses a new text for a file that differs in anything but records of kinds
 * that can be checked, and says what is wrong with those that do, and with
 * the others too where the game takes all that is in such a file or nothing.
 * then: (file) => what that one holds after the save, which may change several. */
function checked(project, {file, was: before_, text}, then) {
  const before = once(exact, before_), after = once(exact, text), next = once(parse, text)
  const {document} = project.documents.find(d => d.file === file), {label, format, whole} = project.types.documents.find(d => d.id === document)
  const types = project.types.types.filter(t => t.document === document), no = what => fail('no-validator', `${file} can't be saved: ${what}`)
  const nothing = 'Nothing here can tell yet whether a change to it is right, so it can only be looked at.'
  // The engine's check reads one file of tiles, and that is the one.
  if (!types.some(t => saves(t.id)) || document === 'tiles' && file !== project.files.tiles) no(`it holds ${label.toLowerCase()} data. ${nothing}`)
  if (format !== undefined && before.format !== format) no(`it isn't in format ${format}, the only one that can be checked here.`)
  // One that nothing can check may still hold some that can be, as a town does its studies.
  const left = rest(types, before), now = rest(types, after)
  const other = types.find(t => !saves(t.id) && JSON.stringify(seen(t, left)) !== JSON.stringify(seen(t, now)))
  if (other) no(`${other.label} data is different in it. ${nothing}`)
  if (JSON.stringify(left) !== JSON.stringify(now)) no(`something besides its records is different in it. ${nothing}`)
  for (const t of [before_, text]) { const name = doubled(t); if (name !== undefined) fail('bad-json', `${file} can't be saved: "${name}" is there twice in one place.`) }

  const all = [], known = knowing(project, then)
  for (const type of types) if (saves(type.id)) {
    const inside = type.at.includes('*'), say = (key, path, problem, at) => { all.push({file, type: type.id, key: String(key ?? ''), ...inside && at !== undefined ? {at} : {}, path, text: problem}) }
    const was = recordsIn(type, before_), now = recordsIn(type, text)
    // The game's reader has more to say of the whole than of each: nothing in it, or not even a place for it.
    if (whole && type.shape === 'record' && !now.length) for (const p of validators[type.id](type, {}, known)) say('', p.path, p.text)
    const missing = whole && type.shape === 'list' && !valuesAt(next, type.at).some(Array.isArray)
    if (missing) say('', [], 'There must be a list of these.')
    // A game without towns at all needs none either: what they stand in isn't there.
    const without = !valuesAt(next, type.at.slice(0, -1)).some(isObject)
    // Those in one other record are by themselves: each tileset can have a tile called wall.
    for (const place of new Set(inside ? [...was, ...now].map(r => r.place) : [undefined])) {
      const [old, records] = [was, now].map(all => all.filter(r => r.place === place))
      if (type.many) all.push(...several(type, old, records, known).map(p => ({file, type: type.id, ...p})))
      else one(type, old, records, {say, known, whole, missing: missing || without})
    }
  }
  return all
}

/** The same for what no record says alone: which of a kind, and of what the
 * engine has itself, are alike in something that only one can have. Any of them
 * may make one wrong that nobody touched, and so may one that goes, how many of a
 * list there are and what another file says the game has: turning on a view of far
 * land gives the engine a use for O, whatever the items' own file made of it.
 * So this is asked of the game as it was and as all the changes together leave it.
 * What was so already, and nobody touched, is left. */
function clashes(project, was, then) {
  const all = []
  for (const type of project.types.types) if (saves(type.id) && type.once?.unsaid) {
    const held = text => (type.once.held ?? []).filter(({where}) => !where || project.documents.some(d => d.document === where.document && (!where.at || valuesAt(once(parse, text(d.file)), where.at).some(Boolean))))
    for (const {file} of project.documents.filter(d => d.document === type.document)) {
      const old = recordsIn(type, was(file)), records = recordsIn(type, then(file)), same = new Set(old.map(o => JSON.stringify(o.exact)))
      const before = new Set(alikeInAll(type, old, once(parse, was(file)), held(was)).map(p => p.as)), changed = i => i !== undefined && !same.has(JSON.stringify(records[i].exact))
      for (const p of alikeInAll(type, records, once(parse, then(file)), held(then))) if (!before.has(p.as) || changed(p.at) || changed(p.other))
        all.push({file, type: type.id, key: String(records[p.at].key ?? ''), path: p.path, text: p.text})
    }
  }
  return all
}

/** The kinds of record that the fields of one refer to. */
const referred = fields => (fields ?? []).flatMap(f => [f.to, ...f.or ?? [], f.keys?.to, ...referred(f.fields), ...f.of ? referred([f.of]) : []]).filter(Boolean)

/** What refers to something that isn't there any more once the changes are made,
 * though nobody touched it: a plan that is built of a group of tiles, when the
 * last of them gets another. What led nowhere before is left. As Beside in the
 * editor's ProjectData.cs. */
function adrift(project, changes, was, then) {
  const kinds = new Set(project.types.types.filter(t => changes.some(c => project.documents.find(d => d.file === c.file).document === t.document)).map(t => t.id))
  const before = knowing(project, was), after = knowing(project, then), all = []
  for (const type of project.types.types) if (saves(type.id) && referred([bodyOf(type)]).some(k => kinds.has(k)))
    for (const {file} of project.documents.filter(d => d.document === type.document)) {
      const left = new Map(recordsIn(type, was(file)).map(o => [JSON.stringify([o.place, o.exact]), o])), inside = type.at.includes('*')
      for (const r of recordsIn(type, then(file))) {
        const old = left.get(JSON.stringify([r.place, r.exact]))
        if (!old) continue
        const wrong = (r, known) => validators[type.id](type, r.record, known, r.home ?? r.record, r.place ?? JSON.stringify([r.key])), now = wrong(r, after)
        const had = now.length ? new Set(wrong(old, before).map(p => JSON.stringify(p))) : undefined
        for (const p of now) if (!had.has(JSON.stringify(p))) all.push({file, type: type.id, key: String(r.key ?? ''), ...inside || type.many ? {at: r.at} : {}, path: p.path, text: p.text})
      }
    }
  return all
}

/** What is wrong with changes, going by what kinds of data are described as. Throws for what no save may do. */
function allWrong(now, changes) {
  const whose = ownership(now)
  try {
    for (const c of changes) ours(now, whose, c)
    const read = new Map(), was = file => read.get(file) ?? read.set(file, readDocument(now, file)).get(file)
    const then = file => changes.find(c => c.file === file)?.text ?? was(file)
    const problems = changes.flatMap(c => checked(now, c, then)).concat(clashes(now, was, then)), said = new Set(problems.map(p => JSON.stringify([p.file, p.type, p.key, p.path, p.text])))
    problems.push(...adrift(now, changes, was, then).filter(p => !said.has(JSON.stringify([p.file, p.type, p.key, p.path, p.text]))))
    return problems
  } finally { texts.clear() }
}

/** Saves changes, [{file, was, text}]: was is what the file held when it was read.
 * trust: as check wants it. Without it nothing is saved ('untrusted').
 * agree: the hash of what rooms that were saved lose by it (check.cjs), which the
 * user has said may go. Without that one it saves nothing that takes them anything:
 * {ok: false, code: 'loses', problem, agree}.
 * backup: a folder outside the game that gets the files as they were.
 * {ok: true, hash} or, with nothing written, {ok: false, problem}, and
 * problems, [{file, type, key, at, path, text}], where it is known which records have them:
 * by key, or by at, which of its kind in the file, where several may have the same. */
function saveProject(project, changes, {trust, agree, backup} = {}) {
  // Opened again: the folder may be another by now.
  const now = openProject(project.root)
  if (new Set(changes.map(c => c.file)).size !== changes.length) fail('twice', 'A file is there twice.')
  for (const c of changes) {
    if (readDocument(now, c.file) !== c.was) fail('changed', `${c.file} was changed by something else since you opened it. Nothing was saved.`)
    try { parse(c.text) } catch (error) { fail('bad-json', `${c.file} wouldn't be valid JSON: ${error.message}`) }
  }
  const problems = allWrong(now, changes)
  if (problems.length) {
    const [{type, key, path: at, text}] = problems, {label} = now.types.types.find(t => t.id === type)
    return {ok: false, problem: `${label}${key ? ` ${key}` : ''}${at.length ? ', ' + at.join(' ') : ''}: ${text}`, problems}
  }
  const files = changes.map(c => {
    // Through a link, to what it leads to: the link stays.
    const full = fs.realpathSync(path.join(now.root, c.file))
    return {...c, full, next: `${full}.${process.pid}.saving~`, mode: fs.statSync(full).mode}
  })
  const done = []
  try {
    for (const f of files) fs.writeFileSync(f.next, f.text, {mode: f.mode, flag: 'wx', flush: true})
    const instead = Object.fromEntries(['tiles', 'world'].flatMap(role => files.filter(f => f.file === now.files[role]).map(f => [role, f.next])))
    const {loses, ...result} = check(now, {trust, instead})
    if (!result.ok) return result
    if (loses && loses.hash !== agree) return {ok: false, code: 'loses', problem: loses.text, agree: loses.hash}
    if (backup) for (const f of files) {
      const to = path.join(backup, f.file)
      fs.mkdirSync(path.dirname(to), {recursive: true})
      fs.copyFileSync(f.full, to)
    }
    for (const f of files) {
      if (fs.readFileSync(f.full, 'utf8') !== f.was) fail('changed', `${f.file} was changed by something else just now. Nothing was saved.`)
      fs.renameSync(f.next, f.full)
      done.push(f)
    }
    return result
  } catch (error) {
    for (const f of done) fs.writeFileSync(f.full, f.was)
    throw error
  } finally { for (const f of files) fs.rmSync(f.next, {force: true}) }
}

module.exports = {copyProject, readDocument, saveProject}
