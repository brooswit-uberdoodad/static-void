'use strict'
// Starts a laid-out desktop app's own code where it lies, with a stand-in for
// Electron and nothing of this checkout: node start-check.cjs APP_FOLDER, by layout.test.cjs.
// Says how the app opened its window, as JSON.
const Module = require('node:module')
const path = require('node:path')

const app = path.resolve(process.argv[2]), load = Module._load, said = {}
let cancels
class BrowserWindow {
  constructor({webPreferences}) {
    said.arguments = webPreferences.additionalArguments
    this.webContents = {setWindowOpenHandler() {}, on() {}, session: {setPermissionRequestHandler() {}, webRequest: {onBeforeRequest(_filter, f) { cancels = f }}}}
  }
  loadURL(url) { said.url = url }
}
const electron = {
  app: {getPath: () => path.join(app, 'nothing is written here'), getName: () => 'A game', requestSingleInstanceLock: () => true, whenReady: async () => {}, on() {}, quit() {}},
  BrowserWindow, Menu: {setApplicationMenu() {}, buildFromTemplate: t => t}, ipcMain: {handle() {}}, protocol: {registerSchemesAsPrivileged() {}, handle() {}}, dialog: {},
}
Module._load = function (request, parent, ...rest) {
  if (request === 'electron') return electron
  const file = Module._resolveFilename(request, parent)
  if (!Module.isBuiltin(request) && !file.startsWith(app + path.sep)) throw Error(`the app takes ${file} from outside its folder`)
  return load.call(this, request, parent, ...rest)
}
load(path.join(app, 'main.cjs'), null, true)
setImmediate(() => {
  cancels({url: 'http://127.0.0.1:4318/v1/metrics'}, ({cancel}) => { said.reaches = !cancel })
  console.log(JSON.stringify(said))
})
