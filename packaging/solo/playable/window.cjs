'use strict'
// Developer package entry only; never loaded by the normal desktop launcher.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {install}=require('./main.cjs')
const page='staticvoid://app/index.html?solo=1'
const loader='TemplateData/StaticVoidNetwork/StaticVoidNetworkLoader.mjs'
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript',
  '.wasm':'application/wasm','.data':'application/octet-stream','.css':'text/css',
  '.ico':'image/x-icon','.png':'image/png'}
const check=ok=>{if(!ok)throw Error('Invalid private Solo input')}
function pinned(file,hash){
  check(path.isAbsolute(file) && fs.realpathSync(file)===file && fs.statSync(file).isFile())
  const bytes=fs.readFileSync(file)
  check(createHash('sha256').update(bytes).digest('hex')===hash)
  return bytes
}
function webHandler(web,pins){
  const {files}=JSON.parse(pinned(path.join(web,'web.json'),pins.webManifestSha256))
  const assets=new Map()
  for(const file of files){
    const key=file.path
    const bytes=pinned(path.join(web,'game',key),file.sha256)
    if(key==='Build/out.framework.js')check(file.sha256===pins.frameworkSha256)
    if(key.startsWith('TemplateData/StaticVoidNetwork/') && key!==loader)continue
    const url=key==='index.html'?page:'staticvoid://app/'+key
    const type=mime[path.extname(key)]
    check(type && !assets.has(url))
    if(key===loader)check(file.sha256===pins.loaderSha256)
    assets.set(url,{type,bytes:key===loader?
      pinned(path.join(__dirname,path.basename(loader)),pins.bridgeSha256):bytes})
  }
  return request=>{
    const file=assets.get(request.url)
    if(!file || request.method!=='GET')return new Response(null,{status:404})
    return new Response(file.bytes,{headers:{'Content-Type':file.type,'Cache-Control':'no-store',
      'Content-Security-Policy':"frame-ancestors 'none'; object-src 'none'; connect-src 'self' blob: data:"}})
  }
}

// SDK code lives in main, outside the served tree. Match the generated
// private client set from the independently accepted stop/reopen run.
function verifyClient(root,pins){
  const lines=pinned(path.join(root,'client.sha256'),pins.bindingsSha256).toString().trimEnd().split('\n')
  const wanted=new Set()
  for(const line of lines){
    const [,hash,file]=/^([0-9a-f]{64})  client\/([a-z_]+\.js)$/.exec(line) || []
    check(file && !wanted.has(file))
    pinned(path.join(root,'client',file),hash)
    wanted.add(file)
  }
  check(wanted.has('index.js') && fs.readdirSync(path.join(root,'client')).length===wanted.size)
}
async function openDeveloperWindow({enabled,electron,runId,web,pins,claim,windowsMode}){
  const windows=process.platform==='win32'
  check(enabled===true && process.type==='browser' && process.arch==='x64' &&
    typeof runId==='string' && /^[a-f0-9]{32}$/.test(runId))
  if(windows)check(process.versions.electron==='45.7.0' && claim===undefined &&
    (windowsMode==='create'||windowsMode==='reopen'))
  else check(process.platform==='linux' && windowsMode===undefined &&
    typeof claim==='function' && process.getuid()!==0)
  const {app,BrowserWindow,protocol}=electron
  check(app.isPackaged && !app.isReady() && pins.profile==='solo-gameplay-dev-v1')
  const profile=path.join(app.getPath('temp'),'sv-playtest-'+runId)
  if(!windows){
    const stat=fs.lstatSync(profile)
    check(stat.isDirectory() && stat.uid===process.getuid() && !(stat.mode&0o077) &&
      fs.realpathSync(profile)===profile)
  }
  const handle=webHandler(web,pins)
  verifyClient(__dirname,pins)
  // No dependency fallback to the operator's system installation.
  const sdk=path.join(__dirname,'node_modules/spacetimedb/dist/index.cjs')
  const ws=path.join(__dirname,'node_modules/ws/index.js')
  check(require.resolve('spacetimedb')===sdk && require.resolve('ws')===ws)
  pinned(sdk,'2059af81bb96cbd18079091deb334f708b9317a322a4d634c8caffad02979f77')
  pinned(ws,'70a117e957f85622a6fe2be39afb9597489965fe3fe6ebefd84adb8f0d9d114a')
  const {DbConnection}=require('./client/index.js')
  const {Identity}=require('spacetimedb')
  if(windows){
    const {prepareProfile}=require('./windows/profile.cjs')
    const {claimProtectedWindows}=require('./windows/provider.cjs')
    const moduleBytes=pinned(path.join(process.resourcesPath,'private-solo','module.js'),pins.moduleSha256)
    const WS=require('ws')
    check(prepareProfile({enabled,app,mode:windowsMode,runId})===profile)
    claim=scope=>claimProtectedWindows({...scope,enabled,mode:windowsMode,pins,electron,moduleBytes,WS})
  }
  app.setPath('userData',profile)
  app.setPath('sessionData',profile)
  check(app.requestSingleInstanceLock())
  protocol.registerSchemesAsPrivileged([{scheme:'staticvoid',privileges:{
    standard:true,secure:true,supportFetchAPI:true,corsEnabled:false,stream:true}}])
  await app.whenReady()
  const lease=claim({profile,runId})
  const win=new BrowserWindow({width:1280,height:800,autoHideMenuBar:true,show:false,
    webPreferences:{partition:'sv-playtest-'+runId,preload:path.join(__dirname,'preload.cjs'),
      sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,devTools:false}})
  const owner=win.webContents
  owner.setWindowOpenHandler(()=>({action:'deny'}))
  owner.on('will-navigate',event=>event.preventDefault())
  owner.on('will-attach-webview',event=>event.preventDefault())
  owner.session.setPermissionRequestHandler((_wc,_permission,reply)=>reply(false))
  owner.session.setPermissionCheckHandler(()=>false)
  owner.session.protocol.handle('staticvoid',handle)
  install({enabled,electron,owner,lease,pins,DbConnection,Identity})
  app.on('window-all-closed',()=>app.quit())
  owner.once('render-process-gone',()=>app.quit())
  await win.loadURL(page)
  win.show()
  return win
}
module.exports={openDeveloperWindow,webHandler,verifyClient}
