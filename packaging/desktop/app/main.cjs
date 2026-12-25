'use strict'
// Desktop app for a Static Void game: a menu (solo, host on LAN, join a LAN
// game), the game's web build, and a local world server for solo and hosting.
const {app, BrowserWindow, Menu, ipcMain, protocol, dialog} = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const {localServer, lanAddresses} = require('./server.cjs')
const {DEFAULT_PORT, parseServer, gamePage, mayReach, contentPolicy} = require('./address.cjs')
// Off unless whoever starts the app asks for it (telemetry/README.md; build.sh copies it here).
const telemetry = require('./telemetry.cjs').forPage()
if (telemetry.refused && telemetry.refused !== 'off') console.warn(`Telemetry stays off: ${telemetry.refused}.`)

const DATABASE = 'game' // the local database name for solo and LAN games
const web = path.join(__dirname, 'web') // the web build's game/ folder
const own = new Set(['menu.html', 'menu.js', 'menu.css'])
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.data': 'application/octet-stream',
  '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain'}

const server = localServer({bin: path.join(__dirname, 'spacetime'), module: path.join(__dirname, 'module.js'),
  worlds: path.join(app.getPath('userData'), 'worlds'), database: DATABASE})
let allowed // "host:port" the game page may reach, set when the menu picks a game
let win

async function serve(request) {
  const url = new URL(request.url)
  if (url.host !== 'app' || request.method !== 'GET') return new Response(null, {status: 404})
  let file = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'menu.html'
  const base = own.has(file) ? __dirname : web
  const full = path.resolve(base, file)
  if (!full.startsWith(path.resolve(base) + path.sep)) return new Response(null, {status: 404})
  try {
    return new Response(await fs.readFile(full), {headers: {
      'Content-Type': types[path.extname(full).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': contentPolicy(allowed, telemetry.to)}})
  } catch { return new Response(null, {status: 404}) }
}

// The menu page asks main to start a game and gets back the page to open.
async function play(event, mode, address) {
  if (event.senderFrame?.url !== 'staticvoid://app/' && event.senderFrame?.url !== 'staticvoid://app/menu.html')
    throw Error('Denied')
  if (mode === 'solo' || mode === 'host') {
    const {port} = await server.start(mode === 'solo' ? '127.0.0.1' : '0.0.0.0', DEFAULT_PORT)
    allowed = `127.0.0.1:${port}`
    return gamePage('host', '127.0.0.1', port, DATABASE)
  }
  if (mode === 'join') {
    const target = parseServer(address)
    if (!target) throw Error('Type the host computer\'s address, like 192.168.1.20')
    if (server.bind) await server.stop() // a joiner doesn't run a server
    allowed = `${target.host}:${target.port}`
    return gamePage('join', target.host, target.port, DATABASE)
  }
  throw Error('Unknown mode')
}

function toMenu() { win?.loadURL('staticvoid://app/') }

protocol.registerSchemesAsPrivileged([{scheme: 'staticvoid',
  privileges: {standard: true, secure: true, supportFetchAPI: true, stream: true}}])

if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(() => {
  protocol.handle('staticvoid', serve)
  ipcMain.handle('staticvoid:play', (event, mode, address) =>
    play(event, mode, address).catch(error => { throw Error(String(error?.message ?? error)) }))
  ipcMain.handle('staticvoid:lan', () => ({title: app.getName(), addresses: lanAddresses(), port: DEFAULT_PORT}))
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{role: 'appMenu'}] : []),
    {label: 'Game', submenu: [{label: 'Main menu', accelerator: 'CmdOrCtrl+M', click: toMenu},
      {type: 'separator'}, {role: 'togglefullscreen'}, {role: 'quit'}]}
  ]))
  win = new BrowserWindow({width: 1280, height: 800, title: app.getName(),
    webPreferences: {preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      additionalArguments: telemetry.to ? ['--static-void-telemetry=' + encodeURIComponent(telemetry.text)] : []}})
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({action: 'deny'}))
  // Pages stay inside the app; the game page reaches only the server the menu picked,
  // and the telemetry address if there is one.
  contents.on('will-navigate', (event, target) => { if (!target.startsWith('staticvoid://app/')) event.preventDefault() })
  contents.session.webRequest.onBeforeRequest({urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']}, (details, reply) => {
    reply({cancel: !mayReach(details.url, allowed, telemetry.to)})
  })
  contents.session.setPermissionRequestHandler((_c, _p, reply) => reply(false))
  toMenu()
})

let quitting = false
app.on('before-quit', event => {
  if (quitting || !server.bind) return
  event.preventDefault()
  quitting = true
  server.stop().finally(() => app.quit())
})
app.on('window-all-closed', () => app.quit())
process.on('unhandledRejection', error => dialog.showErrorBox('Error', String(error?.message ?? error)))
