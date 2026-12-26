'use strict'
// Static Void as a desktop app: a window for each game, which shows the editor or
// plays the game, and beside each a process that reads and saves files and runs
// the game's world (files.cjs). It is given electron, so that it can be tried
// without it.
const path = require('node:path')
const {fork} = require('node:child_process')
const {begin, besides} = require('./begin.cjs')
const {gamePage} = require('./address.cjs')
const {SCHEME, page, reaches} = require('./pages.cjs')
const {forPage} = require('./telemetry.cjs')

const WAIT = 'staticvoid://app/wait.html'

/** The app's own environment, less what would have Node load other code than what the app came with. */
function plain(env) {
  const own = Object.fromEntries(Object.entries(env).filter(([name]) => !/^NODE_(PATH|OPTIONS)$/i.test(name)))
  return {...own, ELECTRON_RUN_AS_NODE: '1'}
}

function start({app, BrowserWindow, Menu, dialog, protocol}) {
  protocol.registerSchemesAsPrivileged([SCHEME])
  const first = begin(process.argv.slice(app.isPackaged ? 1 : 2), {beside: besides(app.getPath('exe'))})
  // One app, with as many windows as wanted: a second start is one more window.
  if (!app.requestSingleInstanceLock(first)) return app.quit()
  let windows = 0
  // Off unless whoever starts the app asks for it (telemetry/README.md). files.cjs has the editor's part.
  const telemetry = forPage()
  if (telemetry.refused && telemetry.refused !== 'off') console.warn(`Telemetry stays off: ${telemetry.refused}.`)
  const goes = new Map() // by window: what the menu does there

  /** how: as begin.cjs has it. Without, the start screen asks. */
  function open(how = {}) {
    const win = new BrowserWindow({width: 1400, height: 900, minWidth: 900, minHeight: 600, title: 'Static Void', backgroundColor: '#17191c',
      // A session of its own that is never written down: the key to its game is in its address.
      webPreferences: {partition: 'window-' + ++windows, sandbox: true, contextIsolation: true, nodeIntegration: false,
        // It hands the player's page the settings of telemetry, and no other page anything.
        ...telemetry.to && {preload: path.join(__dirname, 'preload.cjs'), additionalArguments: ['--static-void-telemetry=' + encodeURIComponent(telemetry.text)]}}})
    const contents = win.webContents
    let link, closed = false
    let playing // {port, database, folder} while it plays a game, of which the page may reach the server
    let busy = false, stays // stays: told when the user keeps a page that was about to go
    contents.setWindowOpenHandler(() => ({action: 'deny'}))
    contents.on('will-navigate', event => event.preventDefault())
    // Whoever plays looks around with the mouse, from a click on until Esc.
    contents.session.setPermissionRequestHandler((_contents, permission, answer) => answer(playing !== undefined && permission === 'pointerLock'))
    contents.session.webRequest.onBeforeRequest({urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']}, ({url}, answer) => {
      let ok = false
      try { ok = playing ? reaches(url, `127.0.0.1:${playing.port}`, telemetry.to) : link !== undefined && new URL(url).origin === new URL(link).origin } catch {}
      answer({cancel: !ok})
    })
    contents.session.protocol.handle('staticvoid', request => page(request,
      file => file === 'wait.html' ? __dirname : !playing ? undefined : file.startsWith('project/') ? playing.folder : path.join(__dirname, 'player'),
      playing && `127.0.0.1:${playing.port}`, playing && telemetry.to))
    // The page says that it has changes that aren't saved (project/app/page.js).
    contents.on('will-prevent-unload', event => {
      const go = dialog.showMessageBoxSync(win, {type: 'warning', message: 'Some changes aren’t saved.', detail: stays ? 'They are lost if you leave the editor.' : 'They are lost if you close the window.',
        buttons: ['Keep editing', stays ? 'Leave without saving' : 'Close without saving'], defaultId: 0, cancelId: 0, noLink: true})
      if (go === 1) event.preventDefault() // so nothing stops it from going
      else stays?.()
    })
    // Windows can be short of something for a moment, and then even this computer isn't reached (ERR_NO_BUFFER_SPACE).
    const load = (address, tries = 5) => win.loadURL(address).catch(async error => {
      if (closed || tries === 1 || error.code === 'ERR_ABORTED') throw error
      await new Promise(resolve => setTimeout(resolve, 500))
      return load(address, tries - 1)
    })
    /** Whether the window went to a page: the user can keep the one that it has. */
    const to = address => new Promise((resolve, reject) => {
      stays = () => resolve(false)
      load(address).then(() => resolve(true), reject)
    }).finally(() => { stays = undefined })
    contents.on('render-process-gone', (_event, {reason}) => {
      if (closed || reason === 'clean-exit') return
      dialog.showMessageBoxSync(win, {type: 'error', message: 'Static Void stopped.', detail: 'What was saved is safe. Changes that weren’t saved are lost.', buttons: ['Start it again'], noLink: true})
      contents.reload()
    })

    const files = fork(path.join(__dirname, 'files.cjs'), [JSON.stringify(how)], {env: plain(process.env), execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true})
    const sorry = why => { if (!closed) dialog.showErrorBox('Static Void', why) }
    const never = why => { sorry('Static Void can’t start here. ' + why); win.destroy() }
    let said = ''
    files.stderr?.setEncoding('utf8').on('data', text => { process.stderr.write(text); said = (said + text).slice(-2000) })
    files.on('message', async message => {
      if (closed) return
      if (message.link) link = message.link
      if (message.show) await show(message).catch(error => never(error.message))
      if (message.failed) never(message.failed)
      if (message.pick) {
        const {canceled, filePaths} = await dialog.showOpenDialog(win, {title: 'Choose a game’s folder', properties: ['openDirectory']}).catch(() => ({canceled: true}))
        if (files.connected) files.send({picked: canceled ? '' : filePaths[0]})
      }
      if (message.trust) {
        const {name, file, path} = message.trust
        const {response} = await dialog.showMessageBox(win, {type: 'warning', title: 'Static Void', message: `Do you trust the rules of ${name}?`,
          detail: `Playing it runs ${file}, a program that can do anything you can on this computer. Only play games from people you trust.\n\n${path}`,
          buttons: ['Don’t play', 'Trust and play'], defaultId: 0, cancelId: 0, noLink: true}).catch(() => ({}))
        if (files.connected) files.send({trusted: response === 1})
      }
    })
    async function show({show, problem, ...game}) {
      playing = show === 'player' ? game : undefined
      const went = await to(playing ? gamePage('host', '127.0.0.1', playing.port, playing.database) : link)
      busy = false
      if (!went) { playing = undefined; files.send({go: 'stay'}) }
      if (problem) sorry(problem)
    }
    // Away from the page first, so that it asks about unsaved changes before anything else happens.
    goes.set(win, async go => {
      if (busy || closed || !link || !files.connected || go === 'play' && playing) return
      busy = true
      if (await to(WAIT).catch(() => false)) files.send({go})
      else busy = false
    })
    // The keys of the menu, before the page has them: a game takes every key.
    contents.on('before-input-event', (event, {type, key, shift, control, alt, meta}) => {
      if (key !== 'F5' || control || alt || meta) return
      event.preventDefault()
      if (type === 'keyDown') goes.get(win)?.(shift ? 'edit' : 'play')
    })
    if (how.directory && how.mode === 'load' && !how.problem) win.loadURL(WAIT).catch(() => {})
    files.on('error', error => { if (!link) never(error.message) })
    files.on('exit', () => {
      if (closed) return
      if (!link) never(said.trim() || 'The part of it that reads and saves files stopped.')
      else sorry('The part of Static Void that reads and saves files stopped, so nothing can be saved from this window any more. What was saved before is safe. Open a new window to go on.\n\n' + said.trim())
    })
    // Not stopped by force: it ends by itself, after a save that it is still at.
    win.on('closed', () => { closed = true; goes.delete(win); if (files.connected) files.disconnect() })
    return win
  }

  app.on('second-instance', (_event, _args, _from, sent) => { open(sent ?? {}).focus() })
  app.on('window-all-closed', () => app.quit())
  return app.whenReady().then(() => {
    // No Edit menu: undo, copy and the rest are the editor's in the window, and a menu would take their keys.
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...process.platform === 'darwin' ? [{role: 'appMenu'}] : [],
      {label: 'File', submenu: [{label: 'New window', accelerator: 'CmdOrCtrl+Shift+N', click: () => open()}, {role: 'close', label: 'Close window'}]},
      {label: 'Game', submenu: [['Play', 'play', 'F5'], ['Edit', 'edit', 'Shift+F5'], ['Another game…', 'leave']].map(([label, go, accelerator]) =>
        ({label, accelerator, registerAccelerator: false, click: (_item, win) => goes.get(win)?.(go)}))},
      {label: 'View', submenu: [{role: 'togglefullscreen'}, {role: 'toggleDevTools'}]},
    ]))
    open(first)
  })
}

module.exports = {start, plain}
