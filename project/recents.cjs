'use strict'
// The games opened lately, kept in one file of the user's own (games.cjs says
// where), never in a game's directory. Losing it loses nothing.
const fs = require('node:fs')
const path = require('node:path')
const {openProject} = require('./open.cjs')

const most = 12

function recents(file, {now = () => new Date().toISOString(), open = openProject} = {}) {
  const read = () => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      return data?.format === 1 && Array.isArray(data.projects)
        ? data.projects.filter(p => typeof p?.path === 'string' && typeof p.name === 'string') : []
    } catch { return [] }
  }
  const write = projects => {
    fs.mkdirSync(path.dirname(file), {recursive: true})
    const next = file + '.new'
    fs.writeFileSync(next, JSON.stringify({format: 1, projects}, null, 2) + '\n')
    fs.renameSync(next, file)
  }
  return {
    /** Puts an opened game first. copy: it is one that was made to work on. */
    add(project, copy = false) {
      write([{path: project.root, name: project.name, opened: now(), ...copy && {copy}}, ...read().filter(p => p.path !== project.root)].slice(0, most))
    },
    /** Those that still open, newest first. One that doesn't (a drive that is out) stays in the file. */
    list() {
      return read().flatMap(p => { try { return [{...p, name: open(p.path).name}] } catch { return [] } })
    },
    isCopy(directory) { return read().some(p => p.path === directory && p.copy === true) },
    remove(directory) { write(read().filter(p => p.path !== directory)) }
  }
}

module.exports = {recents}
