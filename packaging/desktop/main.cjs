'use strict'
const {app,BrowserWindow,ipcMain,protocol,session}=require('electron')
const path=require('node:path')
const {readFile}=require('node:fs/promises')
const {createHash}=require('node:crypto')
const {page,access}=require('./authority.cjs')
if(!app.isPackaged || path.resolve(__dirname)!==path.resolve(process.resourcesPath,'app'))
  throw Error('Expected packaged Solo')
const {database}=require('./solo.json')
const {productName}=require('./package.json')
const {files}=require('./web.json')
const channel='staticvoid:solo'
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.json':'application/json','.wasm':'application/wasm','.data':'application/octet-stream',
  '.ico':'image/x-icon','.png':'image/png'}

const assets=new Map(files.map(f=>['staticvoid://app/'+f.path,f]))
assets.set(page,assets.get('staticvoid://app/index.html'))
async function serve(request){
  const file=assets.get(request.url)
  if(!file||request.method!=='GET')return new Response(null,{status:404})
  const bytes=await readFile(path.join(__dirname,'web',file.path))
  if(createHash('sha256').update(bytes).digest('hex')!==file.sha256)
    return new Response(null,{status:500})
  return new Response(bytes,{headers:{'Content-Type':mime[path.extname(file.path)],'Cache-Control':'no-store',
    'Content-Security-Policy':"frame-ancestors 'none'; object-src 'none'; connect-src 'self' blob: data: ws://127.0.0.1:3000 http://127.0.0.1:3000"}})
}
function open(){
  const win=new BrowserWindow({width:1280,height:800,title:productName,autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,devTools:false}})
  const owner=win.webContents
  const local=access(owner,require('./private-boot.cjs')(app),database)
  owner.setWindowOpenHandler(()=>({action:'deny'}))
  owner.on('will-navigate',e=>e.preventDefault())
  owner.on('will-attach-webview',e=>e.preventDefault())
  win.on('page-title-updated',e=>e.preventDefault())
  owner.session.webRequest.onBeforeRequest({urls:['ws://*/*','wss://*/*','http://*/*','https://*/*']},
    (details,reply)=>reply({cancel:!local.permit(details)}))
  ipcMain.handle(channel,local.start)
  let closing=false,done=false
  app.on('before-quit',event=>{
    if(done)return
    event.preventDefault()
    if(closing)return
    closing=true
    ipcMain.removeHandler(channel)
    local.stop().then(()=>{done=true;app.quit()},()=>app.exit(1))
  })
  owner.once('render-process-gone',()=>app.quit())
  app.on('window-all-closed',()=>app.quit())
  win.loadURL(page).catch(()=>app.quit())
}
protocol.registerSchemesAsPrivileged([{scheme:'staticvoid',privileges:{
  standard:true,secure:true,supportFetchAPI:true,corsEnabled:false,stream:true}}])
if(!app.requestSingleInstanceLock())app.quit()
else app.whenReady().then(()=>{
  protocol.handle('staticvoid',serve)
  session.defaultSession.setPermissionRequestHandler((_wc,_permission,reply)=>reply(false))
  open()
})
