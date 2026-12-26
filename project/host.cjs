'use strict'
// Gives the editor the games that it asks for, and saves what it changed
// (EDITOR.md). It answers only this computer, and only whoever has the key that
// it made as it started: other programs' pages can't read a game through it, or
// change one.
//   node project/host.cjs                              the editor asks which game to open
//   node project/host.cjs DIRECTORY                    opens the game itself (--here says the same)
//   node project/host.cjs DIRECTORY --copy NEWFOLDER   opens a copy that it makes there
//   ... --app FOLDER   gives a browser the editor too, as built there by tools/build-editor.sh
// Its first line says where it is and the key, as JSON, and with --app the link
// to open. It stops with its input.
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const {randomBytes, timingSafeEqual} = require('node:crypto')
const {ProjectError} = require('./open.cjs')
const {games} = require('./games.cjs')

const KEY = 'x-static-void-key', most = 256 << 20

/** What the start screen begins with. started: why the game that this was
 * started with isn't open. at: the directory to have in place. */
const known = (games, body, {pick, load, started, at}) => ({recents: games.recents(), picks: Boolean(pick), loads: Boolean(load), ...started && {started}, ...at && {at}})

/** What it was started with is over. */
const begun = about => { delete about.started; delete about.at }

/** Plays the game in a directory. */
async function play(games, path, about) {
  const root = games.look(path)
  // Whoever comes back from playing it goes on with that one. If it isn't open they still have to say how to edit it.
  about.at = games.now() === undefined ? root : undefined
  await about.load(root)
  delete about.started
}

/** What the editor asks, by address: with GET, or with POST and a JSON object. */
const asks = {
  GET: {
    // Where a window begins: with the game opened last, or by asking which.
    '/game': games => games.again() ?? {none: true},
    '/recents': known,
  },
  POST: {
    '/game': (games, {root}) => games.again(String(root)),
    '/open': (games, {path, copy}, about) => {
      const game = games.open(path, {copy: copy === true})
      begun(about)
      return game
    },
    '/save': (games, {root, ...body}) => games.save(root, body),
    '/folder': (games, {path}) => games.folder(path),
    '/forget': (games, {path}, about) => { games.forget(path); return known(games, null, about) },
    // Whoever started this can have the computer's own window for picking a folder. "": none was picked.
    '/pick': async (games, body, {pick}) => {
      if (!pick) throw new ProjectError('no-window', 'There is no window to pick a folder in here. Go through the folders instead.')
      return {path: await pick() || ''}
    },
    // And can play a game, in the editor's place.
    '/load': async (games, {path}, about) => {
      if (!about.load) throw new ProjectError('no-player', "Games can't be loaded from here.")
      await play(games, path, about)
      return {}
    },
  },
}

/** What a browser gets without the key: the editor's page and its build, by exactly
 * these names. Nothing of a game is in them. */
function appFiles(folder) {
  const here = path.join(__dirname, 'app'), html = 'text/html; charset=utf-8', js = 'text/javascript; charset=utf-8'
  const files = {
    '/': [path.join(here, 'index.html'), html], '/page.js': [path.join(here, 'page.js'), js],
    '/Build/out.loader.js': [path.join(folder, 'Build/out.loader.js'), js], '/Build/out.framework.js': [path.join(folder, 'Build/out.framework.js'), js],
    '/Build/out.data': [path.join(folder, 'Build/out.data'), 'application/octet-stream'], '/Build/out.wasm': [path.join(folder, 'Build/out.wasm'), 'application/wasm'],
  }
  for (const [file] of Object.values(files)) if (!fs.statSync(file, {throwIfNoEntry: false})?.isFile()) throw new ProjectError('no-app', `This isn't a build of the editor: ${file} is missing.`)
  return files
}
// Unity's code makes functions from text, and nothing here comes from elsewhere.
const PAGE = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; script-src 'self' blob: 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src blob: data:; worker-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
}

/** Starts for what games.cjs has. app: the folder of the editor's build, to give
 * a browser as well. pick: asks the user for a folder, and gives its path or
 * nothing. load: plays the game in a directory. started: why the game that it was
 * started with isn't open. at: the directory that the start screen has in place.
 * {address, key, link (with app), load, leave, close}. load plays the game in a
 * directory as the start screen does, or else the one that was opened last, and
 * leave has the start screen ask again. */
function host(games, {app, pick, load, started, at, port = 0, key = randomBytes(32).toString('hex')} = {}) {
  const about = {pick, load, started, at}, wanted = Buffer.from(key), pages = app === undefined ? {} : appFiles(app)
  const server = http.createServer(async (request, response) => {
    const answer = (status, body) => { response.writeHead(status, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}); response.end(JSON.stringify(body)) }
    try {
      const has = Buffer.from(String(request.headers[KEY] ?? '')), {address, port} = server.address()
      const here = request.headers.host === `${address}:${port}`, page = Object.hasOwn(pages, request.url) && pages[request.url]
      if (here && request.method === 'GET' && page) {
        const body = await fs.promises.readFile(page[0])
        response.writeHead(200, {...PAGE, 'content-type': page[1], 'content-length': body.length})
        return response.end(body)
      }
      // A page elsewhere can give its own name this address, but not this name.
      if (!here || has.length !== wanted.length || !timingSafeEqual(has, wanted)) return answer(403, {problem: 'This is for the editor that was started with it.'})
      const ask = Object.hasOwn(asks, request.method) && Object.hasOwn(asks[request.method], request.url) && asks[request.method][request.url]
      if (ask && request.method === 'GET') return answer(200, ask(games, null, about))
      if (ask) {
        const parts = []
        let size = 0
        for await (const part of request) { if ((size += part.length) > most) return answer(413, {problem: 'That is too much to save at once.'}); parts.push(part) }
        let body
        try { body = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { body = null }
        return answer(200, await ask(games, body ?? {}, about))
      }
      answer(404, {problem: 'There is nothing here.'})
    } catch (error) {
      answer(error instanceof ProjectError ? 409 : 500, {problem: error.message})
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({address: `http://127.0.0.1:${server.address().port}`, key,
      ...app !== undefined && {link: `http://127.0.0.1:${server.address().port}/#${key}`},
      load: async (path = games.now()) => {
        try {
          if (path === undefined) throw new ProjectError('no-path', 'Pick a game first.')
          await play(games, path, about)
        } catch (error) {
          if (games.now() === undefined) about.started = error.message
          throw error
        }
      },
      leave() { games.leave(); begun(about) },
      close: () => new Promise(done => { server.close(done); server.closeAllConnections() })}))
  })
}

module.exports = {host, KEY}

if (require.main === module) (async () => {
  const args = process.argv.slice(2), at = args.indexOf('--app'), app = at >= 0 ? args.splice(at, 2)[1] : undefined
  const [directory, how, to] = args, copy = how === '--copy'
  const right = args.length < 2 ? directory !== '' && !directory?.startsWith('--') : copy ? to && args.length === 3 : how === '--here' && args.length === 2
  if (!right || at >= 0 && !app) {
    console.error('Usage: node project/host.cjs [DIRECTORY [--here | --copy NEWFOLDER]] [--app FOLDER]')
    process.exitCode = 2
    return
  }
  try {
    // Before a copy is made for nothing.
    if (app) appFiles(app)
    const all = games(), game = directory === undefined ? null : all.open(path.resolve(directory), {copy, to: copy ? path.resolve(to) : undefined})
    const {address, key, link, close} = await host(all, {app})
    console.log(JSON.stringify({address, key, link, root: game?.project.root ?? null, copy: game?.copy ?? false}))
    process.stdin.on('end', close).resume()
  } catch (error) { console.error(error.message); process.exitCode = 1 }
})()
