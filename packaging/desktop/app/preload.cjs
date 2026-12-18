'use strict'
// Only the menu page gets the desktop API: start a game, list LAN addresses.
const {contextBridge, ipcRenderer} = require('electron')
if (process.isMainFrame && (location.href === 'staticvoid://app/' || location.href === 'staticvoid://app/menu.html'))
  contextBridge.exposeInMainWorld('staticVoidDesktop', {
    play: (mode, address) => ipcRenderer.invoke('staticvoid:play', mode, address),
    lan: () => ipcRenderer.invoke('staticvoid:lan')
  })
