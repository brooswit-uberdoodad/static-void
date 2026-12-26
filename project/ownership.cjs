'use strict'
// Who makes each record of a game, by what its manifest says: people, in the
// file itself ("authored"), or a script of the game's ("generated"), which
// would write over an edit. What the manifest doesn't say is unknown, and an
// editor must leave that as it is. Nothing is guessed from what a script or a
// folder is called.

/** For an opened game: (file, type, key), or of the file as such (file), => {owner, editable, why, by, from, fields}.
 * owner: 'people', 'script', 'unknown', or 'elsewhere' for what no game's data
 * is to say. fields: those a script writes in a record that is otherwise by hand. */
function ownership(project) {
  const readOnly = new Map(project.types.documents.map(d => [d.id, d.readOnly])), kinds = new Map(project.documents.map(d => [d.file, d.document]))
  return (file, type, key) => {
    const fixed = readOnly.get(kinds.get(file))
    if (fixed) return {owner: 'elsewhere', editable: false, why: fixed, fields: []}
    const made = project.generated.filter(g => g.file === file && (g.type === undefined || g.type === type) && (g.keys === undefined || g.keys.some(k => String(k) === String(key))))
    const whole = made.find(g => !g.fields)
    if (whole) return {owner: 'script', editable: false, by: whole.by, from: whole.from, fields: [],
      why: `Made by ${whole.by}${whole.from ? ` from ${whole.from}` : ''}, which would write over a change here.`}
    if (!project.authored.includes(file)) return {owner: 'unknown', editable: false, fields: [],
      why: `${project.name} doesn't say whether this is made by hand or by a script, so it can only be looked at. Its ${project.manifest} can say so ("authored", "generated").`}
    return {owner: 'people', editable: true, fields: made.map(g => ({names: g.fields, by: g.by, from: g.from}))}
  }
}

module.exports = {ownership}
