'use strict'
// Gives the editor one game, and saves what it changed (EDITOR.md). It answers
// only this computer, and only whoever has the key that it made as it started:
// other programs' pages can't read a game through it, or change one.
//   node project/host.cjs DIRECTORY --copy NEWFOLDER   works on a copy that it makes
//   node project/host.cjs DIRECTORY --here             works on the game itself
// Its first line says where it is and the key, as JSON. It stops with its input.
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {randomBytes, timingSafeEqual} = require('node:crypto')
const {openProject, ProjectError} = require('./open.cjs')
const {rulesOf} = require('./check.cjs')
const {copyProject, readDocument, saveProject} = require('./save.cjs')

const KEY = 'x-static-void-key', most = 256 << 20

/** A game as the editor gets it, as it is now: what openProject says and its files' text. */
function given(root, copy) {
  const project = openProject(root), files = {}
  // One that can't be shown as it is doesn't keep the rest from being opened.
  project.documents = project.documents.filter(({file}) => {
    try { files[file] = readDocument(project, file); return true } catch (error) { project.problems.push({file, problem: error.message}); return false }
  })
  return {project, files, copy}
}

/** What became of the editor's {trust, changes}. Never throws for what a user can do something about. */
function save(root, {trust, changes}, backup) {
  if (!Array.isArray(changes) || !changes.length || changes.some(c => ['file', 'was', 'text'].some(k => typeof c?.[k] !== 'string'))) throw new ProjectError('bad-request', 'There is nothing to save.')
  try {
    const {ok, problem, problems} = saveProject(openProject(root), changes, {trust, backup: backup?.()})
    return {ok, problem, problems}
  } catch (error) {
    if (!(error instanceof ProjectError)) throw error
    const answer = {ok: false, code: error.code, problem: error.message}
    if (error.code !== 'untrusted') return answer
    // To be read by the user before they say yes to exactly these.
    const {file, bytes, hash} = rulesOf(openProject(root))
    return {...answer, rules: {file, text: bytes.toString('utf8'), hash}}
  }
}

/** Starts for the game in root. backup: gives a new folder for the files as they
 * were before a save, or none. {address, key, close}. */
function host(root, {copy = false, backup, port = 0, key = randomBytes(32).toString('hex')} = {}) {
  const wanted = Buffer.from(key)
  const server = http.createServer(async (request, response) => {
    const answer = (status, body) => { response.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}); response.end(JSON.stringify(body)) }
    try {
      const has = Buffer.from(String(request.headers[KEY] ?? '')), {address, port} = server.address()
      // A page elsewhere can give its own name this address, but not this name.
      if (request.headers.host !== `${address}:${port}` || has.length !== wanted.length || !timingSafeEqual(has, wanted)) return answer(403, {problem: 'This is for the editor that was started with it.'})
      if (request.method === 'GET' && request.url === '/game') return answer(200, given(root, copy))
      if (request.method === 'POST' && request.url === '/save') {
        const parts = []
        let size = 0
        for await (const part of request) { if ((size += part.length) > most) return answer(413, {problem: 'That is too much to save at once.'}); parts.push(part) }
        let body
        try { body = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { body = null }
        return answer(200, save(root, body ?? {}, backup))
      }
      answer(404, {problem: 'There is nothing here.'})
    } catch (error) {
      answer(error instanceof ProjectError ? 409 : 500, {problem: error.message})
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({address: `http://127.0.0.1:${server.address().port}`, key,
      close: () => new Promise(done => { server.close(done); server.closeAllConnections() })}))
  })
}

/** A new folder for each save, by the game's name and the time, where the user's own things are. */
const backups = (name, home = os.homedir()) => () =>
  path.join(home, '.static-void', 'backups', name.replace(/[^\p{L}\p{N} _-]+/gu, '_').slice(0, 60) || 'game', new Date().toISOString().replace(/[:.]/g, '-'))

module.exports = {host, given, backups, KEY}

if (require.main === module) (async () => {
  const [directory, how, to] = process.argv.slice(2), copy = how === '--copy'
  if (!directory || !(copy ? to && process.argv.length === 5 : how === '--here' && process.argv.length === 4)) {
    console.error('Usage: node project/host.cjs DIRECTORY --copy NEWFOLDER\n       node project/host.cjs DIRECTORY --here')
    process.exitCode = 2
    return
  }
  try {
    let game = openProject(directory)
    if (copy) game = copyProject(game, to)
    const {address, key, close} = await host(game.root, {copy, backup: copy ? undefined : backups(game.name)})
    console.log(JSON.stringify({address, key, root: game.root, copy}))
    process.stdin.on('end', close).resume()
  } catch (error) { console.error(error.message); process.exitCode = 1 }
})()
