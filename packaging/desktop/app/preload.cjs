'use strict'
// Only the menu page gets the desktop API: start a game, list LAN addresses.
// The game's page gets the telemetry settings, a line of text, when there are any.
const {contextBridge, ipcRenderer} = require('electron')
if (process.isMainFrame && (location.href === 'staticvoid://app/' || location.href === 'staticvoid://app/menu.html'))
  contextBridge.exposeInMainWorld('staticVoidDesktop', {
    play: (mode, address) => ipcRenderer.invoke('staticvoid:play', mode, address),
    lan: () => ipcRenderer.invoke('staticvoid:lan')
  })
const telemetry = process.argv.find(a => a.startsWith('--static-void-telemetry='))
if (telemetry && process.isMainFrame && location.href.startsWith('staticvoid://app/index.html'))
  contextBridge.exposeInMainWorld('staticVoidTelemetry', decodeURIComponent(telemetry.slice(telemetry.indexOf('=') + 1)))
