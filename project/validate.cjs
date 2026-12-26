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
// cases for each field (cases/, such as goal.json).

const {bodyOf} = require('./untouched.cjs')

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

/** What stands for nothing in a drawing without anybody saying so. */
const blank = ['.', ' ']

/** So many choices are all said. More would only hide what is wrong. */
const few = 20

/** What is wrong with one value for a field, or undefined. In the same words
 * as WrongIn in the editor's ProjectData.cs, which cases/ hold both to. */
function wrongIn(f, value) {
  switch (f.kind) {
    case 'int': case 'number': case 'colour':
      if (f.written === 'text') return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) || value === '' && f.none ? undefined : 'This must be a colour such as #a0c040.'
      // The client keeps numbers in 32 bits.
      if (typeof value !== 'number' || !Number.isFinite(Math.fround(value))) return 'This must be a number.'
      if (f.kind !== 'number' && !Number.isInteger(value)) return 'This must be a whole number.'
      if (f.kind === 'colour') return value < 0 || value > 0xffffff ? "This isn't a colour." : undefined
      if (f.min !== undefined && value < f.min) return `This must be ${f.min} or more.`
      if (f.above !== undefined && Math.fround(value) <= f.above) return `This must be more than ${f.above}.`
      if (f.max !== undefined && value > f.max) return `This must be ${f.max} or less.`
      if (f.step !== undefined && value % f.step !== 0) return `This must be in steps of ${f.step}.`
      return f.kind === 'int' && f.max === undefined && Math.abs(value) > 0x7fffffff ? 'This number is too big.' : undefined
    case 'choice':
      if (f.written === 'number' ? typeof value === 'number' && f.options.includes(String(value)) : f.options.includes(value)) return undefined
      return f.options.length <= few ? `This must be ${f.options.map(o => f.written === 'number' ? f.said?.[o] ?? o : o).join(', ')}.` : typeof value === 'string' ? `There is no ${f.label.toLowerCase()} called "${value}".` : 'This must be text.'
    case 'text': case 'asset': return typeof value !== 'string' ? 'This must be text.' : f.filled && !value ? "This can't be empty." : f.pattern && !new RegExp(f.pattern).test(value) ? f.says : undefined
    case 'bool': return typeof value !== 'boolean' ? 'This must be yes or no.' : f.only && !value ? 'This is yes, or taken out.' : undefined
    case 'list': case 'records': if (!f.named) return Array.isArray(value) ? undefined : 'This must be a list.' // falls through
    case 'record': case 'signs': return isObject(value) || value === null && f.nothing ? undefined : 'This must have fields.'
    case 'ref': return value !== null && typeof value === 'object' ? 'This must be one name or number.' : undefined
    default: return undefined
  }
}

/** Whether two records of a kind can stand for each other: with the same in some
 * fields, or in those of a part of them ("ledge.base"), a list in any order, and
 * in others both with something or both without. What is in a field that means
 * nothing for such a record, as the height of a floor, is as good as not there.
 * As Like in the editor's ProjectData.cs. */
function areLike(fields, a, b, {same, has}) {
  const at = (r, path) => {
    const [key, ...inner] = path.split('.'), {when = {}} = fields.find(f => f.key === key)
    return Object.entries(when).every(([k, values]) => values.includes(r[k])) ? inner.reduce((v, k) => v?.[k], r[key]) : undefined
  }
  const said = v => Array.isArray(v) ? JSON.stringify(v.map(String).sort()) : v
  return same.every(k => said(at(a, k)) === said(at(b, k))) && has.every(k => !at(a, k) === !at(b, k))
}

/** Everything wrong with a record by the description of its kind, as [{path, text}].
 * What it has beside those fields isn't seen here: every save keeps that as it
 * was (untouched.cjs).
 * known: {any: kind => whether the game has records of it at all; record: (kind, key, by, as, place, split) => whether there is such a record, or one that
 * has it in a field of those in by, or, with as, only one that has it there: as one of a list or, with split, between two of those; like: (kind, key, other, {same, has}) => whether two of its records are alike in that; asset: (kind, name) => whether there is such a file, or why it can't be used}.
 * home: the record that this one is in, or itself: what is drawn has the size and
 * the signs that home says (drawn), and some fields are only for some homes
 * (given). place: whose records those in this one or beside it are (here). A reference with
 * in is only to what is in the record that this one's field of that name has. */
function described(type, record, known, home = record, place) {
  const all = [], say = (path, text) => { all.push({path, text}) }
  const inside = (fields, holder, path) => {
    if (!isObject(holder)) return say(path, 'This must have fields.')
    for (const f of fields) {
      const at = [...path, f.key]
      const not = Object.entries(f.when ?? {}).find(([k, values]) => !values.includes(holder[k])), beside = f.not?.find(k => Object.hasOwn(holder, k))
      if (!Object.hasOwn(holder, f.key)) { if (f.required && !not && !beside) say(at, 'This is needed.'); continue }
      if (not) say(at, `This is only for ${not[0].toLowerCase()} ${not[1].join(' or ')}.`)
      if (beside) say(at, `This can't go with "${fields.find(o => o.key === beside).label}".`)
      if (f.given && !Object.hasOwn(home, f.given.key)) say(at, f.given.says)
      const lacks = holder[f.key] === false ? undefined : f.needs?.find(k => !Object.hasOwn(holder, k))
      if (lacks) say(at, `This needs "${fields.find(o => o.key === lacks).label}" as well.`)
      look(f, holder[f.key], at)
      const over = fields.find(o => o.key === f.over)
      if (over && ![f, over].some(o => wrongIn(o, holder[o.key])) && Math.fround(holder[f.key]) <= Math.fround(holder[over.key])) say(at, `This must be more than "${over.label}", which is ${holder[over.key]}.`)
    }
  }
  // Whether something can go by a name: one of the few there always are, one as they are written, or a record of the game's, if it has any of those.
  const isKey = (keys, key) => key !== '' && (keys.options?.includes(key) || keys.pattern && new RegExp(keys.pattern).test(key) || !known.any(keys.to) || known.record(keys.to, key, [], keys.as, keys.here && place, keys.split)
    // A tile is 4 in its own file, and "4" where something goes by it.
    || !keys.as && String(Number(key)) === key && known.record(keys.to, Number(key), [], undefined, keys.here && place))
  const look = (f, value, path) => {
    const wrong = wrongIn(f, value)
    if (wrong) return say(path, wrong)
    if (f.kind === 'record' && value) inside(f.fields, value, path)
    if (f.kind === 'signs') {
      for (const [sign, e] of Object.entries(value)) {
        if (f.keys ? !isKey(f.keys, sign) : [...sign].length !== 1) say([...path, sign], f.keys ? f.keys.options ? `The game has no ${sign || 'place without a name'} to put this in.` : `There is no ${f.keys.what ?? f.keys.to.replaceAll('-', ' ')} ${sign}.` : 'Each of these goes by one sign, such as a letter.')
        else if (f.keys?.where && ![sign, Number(sign)].some(k => known.fits(f.keys.to, k, f.keys.where))) say([...path, sign], f.keys.fits)
        look(f.of, e, [...path, sign])
        if (f.of.like && known.fits(f.of.to, e, f.of.where ?? {}) && !known.like(f.of.to, sign, e, f.of.like)) say([...path, sign], f.of.fits)
      }
      if (f.min !== undefined && Object.keys(value).length < f.min) say(path, `There must be at least ${f.min}.`)
    }
    // Only what is in the record that another field names, if there is one of that name: without it, that field is what is wrong.
    const whose = f.in && type.fields.find(o => o.key === f.in), within = whose && JSON.stringify([record[f.in]])
    if (whose && value !== '' && !known.record(whose.to, record[f.in], [])) return
    if (f.kind === 'ref' && !(f.other ?? []).includes(value) && !(f.free && value !== '' && !known.any(f.to)) && ![f.to, ...f.or ?? []].some(kind => known.record(kind, value, f.by ?? [], f.as, within ?? (f.here && place), f.split))) say(path, value === '' ? "This can't be empty." : `There is no ${f.what ?? [f.to, ...f.or ?? []].join(' or ').replaceAll('-', ' ')} ${value}${whose ? ` in ${record[f.in]}` : ''}.`)
    else if (f.another && value === record[type.key]) say(path, `This can't be the ${type.label.toLowerCase()} itself.`)
    else if (f.where && !(f.other ?? []).includes(value) && !known.fits(f.to, value, f.where, f.here && place, f.as, f.split)) say(path, f.fits)
    if (f.kind === 'asset' && value) {
      const there = known.asset(f.asset, value)
      if (there !== true) say(path, there || `The game has no ${f.asset} ${value} in a folder called Resources.`)
    }
    if (f.kind !== 'list' && f.kind !== 'records') return
    if (f.drawn) return drawing(f.drawn, value, path)
    const size = f.named ? Object.keys(value).length : value.length, many = home[f.asMany]
    if (f.min !== undefined && size < f.min) say(path, `There must be at least ${f.min}.`)
    if (f.max !== undefined && size > f.max) say(path, `There can be at most ${f.max}.`)
    if (Number.isInteger(many) && size !== many) say(path, `There must be ${many} of these.`)
    if (f.kind === 'list') value.forEach((e, i) => look(f.of, e, [...path, String(i)]))
  }
  // Rows of signs, each a cell: as many as home says, and no sign it has nothing for.
  const drawing = ({size, signs}, rows, path) => {
    const n = home[size], known = isObject(home[signs]) ? home[signs] : {}
    if (!rows.every(row => typeof row === 'string') || Number.isInteger(n) && (rows.length !== n || rows.some(row => [...row].length !== n))) return say(path, `This must be ${n} rows of ${n} signs.`)
    const strange = [...rows.join('')].find(sign => !blank.includes(sign) && !Object.hasOwn(known, sign))
    if (strange) say(path, `Nothing says what "${strange}" stands for.`)
  }
  look(bodyOf(type), record, [])
  return all
}

/** By kind: (type, record, known) => [{path, text}], as `described` has it. */
const validators = {
  // The server refuses a tile whose shape, sides, ledge, beam or paint make no
  // sense (survey.ts, tower.ts badShape), and every save asks it. It says
  // nothing of colours, boxes and how far a tile is in the way, which the client
  // reads as whole or 32-bit numbers (StreamedWorld.cs): the description does.
  tile: described,
  // PlaytestRun.Parse refuses a whole list for one goal that is wrong, and what
  // the rest of PlaytestRun.cs does with each field is in the description too.
  // Which events there are only the game's own code knows.
  'goal-list': described,
  goal: described,
  // The client reads these tables with defaults for what is missing and says
  // nothing of what is wrong (MovementEvents.cs, CombatEvents.cs, GearEvents.cs,
  // UseEvents.cs): a sound is silent then, or loud at any distance. The
  // description has the events there are, what each may be for, and that a sound
  // ends further away than where it starts to fade. The server never reads them.
  'movement-sound': described,
  'movement-sound-settings': described,
  'combat-sound': described,
  'gear-sound': described,
  'use-sound': described,
  // What players see and use of the rules' items (StaticVoidInventory.cs,
  // Conditions.cs, FieldShape.cs, QuickSlots.cs). The server never reads this
  // file, so nothing says when it is wrong: a colour that can't be read is grey,
  // a key that there isn't is the engine's own, a length is cut to what fits,
  // and of two things in one place the player gets one. The descriptions have
  // all of those limits. Whether the rules have such an item, slot or condition,
  // and give the backpack as many places, isn't looked at: an entry too many
  // does nothing.
  item: described,
  'equipment-slot': described,
  condition: described,
  'gathering-spot': described,
  trader: described,
  'field-look': described,
  'key-binding': described,
  'inventory-settings': described,
  // The server refuses a world that it can't make: compile in pack.ts,
  // checkSpawnList and checkRidables, all of which every save asks. The
  // descriptions have the same limits, so that they are told at the field. What
  // goes beyond one record is the server's to say: a part outside its structure,
  // a list of worlds that leaves one out, towns that there aren't. Where it would
  // take a value of another sort without a word, the description doesn't.
  // Two things are only shown (fixed): the worlds as they once were listed, which
  // rooms from then go by, and which databases have the playtest room.
  'world-settings': described,
  'spawn-list': described,
  structure: described,
  ridable: described,
  'placed-ridable': described,
  // camps.ts looks at both, and every save asks it: that a camp's people come within
  // the structure it stands on, and that no town has its name, are only its to say.
  camp: described,
  calling: described,
  // checkTowns in towns.ts refuses a town that can't live, and every save asks it.
  // Who can be what, that a unit is called by nobody, a study comes before the one
  // it is after or changes nothing, and what a town can come by, are the server's to
  // say. It takes any name for what a unit holds or wears, and the description only
  // an item of the game's, where it has any. Gear in a place where it doesn't go is
  // for the check of the whole game to say (check.cjs).
  'town-unit': described,
  'called-unit': described,
  study: described,
  // towns.ts checkTowns looks at all of them, with outposts.ts, streets.ts and
  // repute.ts for their parts, and every save asks it. It takes a text where a
  // number belongs here and there, or a tile that isn't there: the description
  // doesn't. What saved towns go by is only in the save (lost in untouched.cjs).
  'town-rules': described,
  // Whether a tile is the same to touch as another, to the last of its ledges, and
  // whether a town has whom it takes to live, are the server's to say.
  town: described,
  // Where work can be done, what a room has to be called and what a town can come by
  // go by the structure and all the other buildings, so those are the server's to say.
  'town-building': described,
  deposit: described,
  // mason.ts checkStructure and towns.ts checkTowns refuse a plan or a price that
  // makes no sense, and every save asks them. That a plan can be laid out at all, and
  // stands once it is built, the server finds out only when a town builds it: that is
  // for the check of the whole game to say (check.cjs).
  'town-structure': described,
  'town-block': described,
  // The server refuses tilesets that it can't build with (building.ts
  // checkTileset, wfc.ts, and tower.ts for the towers that structures make of
  // them), and every save asks it. It would take a sign in a drawing that
  // nothing stands for as an empty cell, and leave a height or a stack out of a
  // building on the ground: the description doesn't. Two things on one cell and
  // stairs that can't turn are the server's to say.
  tileset: described,
  'tileset-tile': described,
  // As mason.ts checkMason has them. What stands in the way of a door or on the
  // floor of another, and who can get to where they work, are the server's to say.
  // That nothing says how often is asked for here is only so for people to read.
  'town-tileset': described,
  'town-tile': described,
  // checkMason wants a column for each cell and only blocks in them. A side that
  // no tile has stands nowhere, and is most likely a slip: only the description says so.
  'town-wall-pattern': described,
  'town-link': described
}
const saves = id => Object.hasOwn(validators, id)

module.exports = {validators, saves, described, wrongIn, areLike}
