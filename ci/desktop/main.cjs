// Desktop shell for a Static Void game: one window on the game's production site.
// CI writes game.json ({"title", "url"}) next to this file before packaging.
const {app, BrowserWindow, shell} = require('electron')
const {title, url} = require('./game.json')
const home = new URL(url)

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1280, height: 800, title, autoHideMenuBar: true,
    webPreferences: {contextIsolation: true, sandbox: true, nodeIntegration: false}
  })
  // Pages on the game's own site stay in the app; anything else opens in the browser.
  const sameSite = target => { try { return new URL(target).host === home.host } catch { return false } }
  win.webContents.setWindowOpenHandler(({url: target}) => {
    if (sameSite(target)) return {action: 'allow'}
    shell.openExternal(target)
    return {action: 'deny'}
  })
  win.webContents.on('will-navigate', (event, target) => {
    if (!sameSite(target)) { event.preventDefault(); shell.openExternal(target) }
  })
  win.loadURL(url)
})
app.on('window-all-closed', () => app.quit())
