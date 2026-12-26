'use strict'
// Static Void as a desktop app: a window for each game, and beside
// each a process that reads and saves files (files.cjs). It is given electron,
// so that it can be tried without it.
const path = require('node:path')
const {fork} = require('node:child_process')
const {begin, besides} = require('./begin.cjs')

/** The app's own environment, less what would have Node load other code than what the app came with. */
function plain(env) {
  const own = Object.fromEntries(Object.entries(env).filter(([name]) => !/^NODE_(PATH|OPTIONS)$/i.test(name)))
  return {...own, ELECTRON_RUN_AS_NODE: '1'}
}

function start({app, BrowserWindow, Menu, dialog}) {
  const first = begin(process.argv.slice(app.isPackaged ? 1 : 2), {beside: besides(app.getPath('exe'))})
  // One app, with as many windows as wanted: a second start is one more window.
  if (!app.requestSingleInstanceLock(first)) return app.quit()
  let windows = 0

  /** how: as begin.cjs has it. Without, the start screen asks. */
  function open(how = {}) {
    const win = new BrowserWindow({width: 1400, height: 900, minWidth: 900, minHeight: 600, title: 'Static Void', backgroundColor: '#17191c',
      // A session of its own that is never written down: the key to its game is in its address.
      webPreferences: {partition: 'window-' + ++windows, sandbox: true, contextIsolation: true, nodeIntegration: false}})
    const contents = win.webContents
    let own, closed = false // own: the address of its files' process, the only one that its page may reach
    contents.setWindowOpenHandler(() => ({action: 'deny'}))
    contents.on('will-navigate', event => event.preventDefault())
    contents.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
    contents.session.webRequest.onBeforeRequest({urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']}, ({url}, answer) => {
      let ok = false
      try { ok = own !== undefined && new URL(url).origin === own } catch {}
      answer({cancel: !ok})
    })
    // The page says that it has changes that aren't saved (project/app/page.js).
    contents.on('will-prevent-unload', event => {
      const close = dialog.showMessageBoxSync(win, {type: 'warning', message: 'Some changes aren’t saved.', detail: 'They are lost if you close the window.',
        buttons: ['Keep editing', 'Close without saving'], defaultId: 0, cancelId: 0, noLink: true})
      if (close === 1) event.preventDefault() // so nothing stops it from closing
    })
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
      if (message.link) { own = new URL(message.link).origin; win.loadURL(message.link).catch(error => never(error.message)) }
      if (message.failed) never(message.failed)
      if (message.pick) {
        const {canceled, filePaths} = await dialog.showOpenDialog(win, {title: 'Choose a game’s folder', properties: ['openDirectory']}).catch(() => ({canceled: true}))
        if (files.connected) files.send({picked: canceled ? '' : filePaths[0]})
      }
    })
    files.on('error', error => { if (!own) never(error.message) })
    files.on('exit', () => {
      if (closed) return
      if (!own) never(said.trim() || 'The part of it that reads and saves files stopped.')
      else sorry('The part of Static Void that reads and saves files stopped, so nothing can be saved from this window any more. What was saved before is safe. Open a new window to go on.\n\n' + said.trim())
    })
    // Not stopped by force: it ends by itself, after a save that it is still at.
    win.on('closed', () => { closed = true; if (files.connected) files.disconnect() })
    return win
  }

  app.on('second-instance', (_event, _args, _from, sent) => { open(sent ?? {}).focus() })
  app.on('window-all-closed', () => app.quit())
  return app.whenReady().then(() => {
    // No Edit menu: undo, copy and the rest are the editor's in the window, and a menu would take their keys.
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...process.platform === 'darwin' ? [{role: 'appMenu'}] : [],
      {label: 'File', submenu: [{label: 'New window', accelerator: 'CmdOrCtrl+Shift+N', click: () => open()}, {role: 'close', label: 'Close window'}]},
      {label: 'View', submenu: [{role: 'togglefullscreen'}, {role: 'toggleDevTools'}]},
    ]))
    open(first)
  })
}

module.exports = {start, plain}
