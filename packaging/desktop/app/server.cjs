'use strict'
// Runs the game's world server on this computer for solo play and LAN hosting:
// the bundled SpacetimeDB standalone server, with the game's module published
// once into a world kept per module version.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const exe = name => process.platform === 'win32' ? name + '.exe' : name

// bin: folder with spacetimedb-standalone and spacetimedb-cli
// module: the game's world module (bundle.js); worlds: where saved worlds live
// database: the local database name the game page connects to
function localServer({bin, module, worlds, database, spawn = require('node:child_process').spawn,
  fetch = globalThis.fetch, wait = ms => new Promise(r => setTimeout(r, ms)), log = () => {}}) {
  if (!/^[a-z0-9-]{1,64}$/.test(database)) throw Error('Invalid database name')
  const version = crypto.createHash('sha256').update(fs.readFileSync(module)).digest('hex')
  // A new game version starts a fresh local world: its module may not fit the old data.
  const root = path.join(worlds, version.slice(0, 16))
  let running // {bind, child, exited, port}

  const ping = async port => {
    try { return (await fetch(`http://127.0.0.1:${port}/v1/ping`)).ok } catch { return false }
  }

  function prepare() {
    fs.mkdirSync(path.join(root, 'data'), {recursive: true, mode: 0o700})
    const key = path.join(root, 'private.pem')
    if (!fs.existsSync(key)) {
      const pair = crypto.generateKeyPairSync('ec', {namedCurve: 'prime256v1',
        privateKeyEncoding: {type: 'pkcs8', format: 'pem'}, publicKeyEncoding: {type: 'spki', format: 'pem'}})
      fs.writeFileSync(path.join(root, 'public.pem'), pair.publicKey, {mode: 0o600})
      fs.writeFileSync(key, pair.privateKey, {mode: 0o600})
    }
  }

  function run(file, args, stdio = 'ignore') {
    log('run', file, args.join(' '))
    return spawn(path.join(bin, exe(file)), args, {cwd: root, shell: false, windowsHide: true, stdio})
  }

  /** The end of what a program says, in plain lines. */
  function words(child, count) {
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream?.setEncoding('utf8').on('data', text => { said = (said + text).slice(-4000) })
    return () => said.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map(line => line.trim()).filter(Boolean).slice(-count).join('\n')
  }

  async function publish(port) {
    const marker = path.join(root, 'published')
    if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === version) return
    const child = run('spacetimedb-cli', ['--root-dir', path.join(root, 'cli'), 'publish', '--no-config',
      '--server', `http://127.0.0.1:${port}`, '--anonymous', '--yes=skip-login', '--delete-data=never',
      '--js-path', module, database], ['ignore', 'ignore', 'pipe'])
    const said = words(child, 6)
    const code = await new Promise(resolve => { child.once('close', resolve); child.once('error', () => resolve(-1)) })
    // Among it is what is wrong with the module, if that is what it was.
    const why = said()
    if (code !== 0) throw Error(`Could not set up the local world (publish exited ${code})${why && ':\n' + why}`)
    fs.writeFileSync(marker, version)
  }

  async function stop() {
    const current = running
    running = undefined
    if (!current) return
    current.child.kill()
    const forced = setTimeout(() => current.child.kill('SIGKILL'), 5000)
    await current.exited
    clearTimeout(forced)
  }

  // bind: '127.0.0.1' for solo, '0.0.0.0' to host on the LAN. Restarts on a bind change.
  async function start(bind, port = 3000) {
    if (running && running.bind === bind && running.port === port) return running.ready
    await stop()
    if (await ping(port)) throw Error(`Port ${port} is already in use by another program`)
    prepare()
    const child = run('spacetimedb-standalone', ['start', '--listen-addr', `${bind}:${port}`,
      '--data-dir', path.join(root, 'data'), '--jwt-priv-key-path', path.join(root, 'private.pem'),
      '--jwt-pub-key-path', path.join(root, 'public.pem'), '--non-interactive'], ['ignore', 'pipe', 'pipe'])
    const said = words(child, 8)
    let dead = false, ran = true
    const exited = new Promise(resolve => {
      child.once('exit', code => { dead = `exit ${code}`; resolve() })
      child.once('error', error => { dead = error.message; ran = false; resolve() })
    })
    const current = {bind, port, child, exited}
    running = current
    current.ready = (async () => {
      for (let i = 0; i < 300 && !dead; i++) {
        if (await ping(port)) {
          if (running !== current) throw Error('Local server stopped')
          await publish(port)
          return {port, database}
        }
        await wait(100)
      }
      const why = said()
      throw Object.assign(Error(`${dead ? `The local server stopped while starting (${dead})` : 'The local server did not start'}${why && ':\n' + why}`), {stopped: !!dead && ran})
    })().catch(async error => {
      // Whatever went wrong, nothing stays behind, so that the next start is a new one.
      if (running === current) await stop()
      throw error
    })
    return current.ready
  }

  return {start, stop, root, version, get bind() { return running?.bind }}
}

// IPv4 addresses other computers on the LAN can use to reach this one.
function lanAddresses(interfaces = require('node:os').networkInterfaces()) {
  return Object.values(interfaces).flat()
    .filter(a => a && (a.family === 'IPv4' || a.family === 4) && !a.internal)
    .map(a => a.address)
}

module.exports = {localServer, lanAddresses}
