'use strict'
// Explicit test composition only. No imports from the normal desktop entry.
const {session}=require('./session.cjs')
const page='staticvoid://app/index.html?solo=1'
const fail=()=>{throw Error('Private Solo unavailable')}
function install({enabled,electron,owner,lease,pins,DbConnection,Identity}){
  const {app,ipcMain,safeStorage}=electron
  if(enabled!==true || process.type!=='browser' || !app.isReady() ||
     !app.isPackaged || lease.profile!==app.getPath('userData') ||
     lease.profile!==require('node:path').join(app.getPath('temp'),'sv-playtest-'+lease.runId) ||
     !/^[a-f0-9]{32}$/.test(lease.runId) || pins.profile!=='solo-gameplay-dev-v1' ||
     !/^[a-z0-9-]{1,64}$/.test(pins.database) || !/^[a-f0-9]{64}$/.test(pins.moduleSha256) ||
     pins.roomId!=='alpha' || !Number.isSafeInteger(pins.seed))fail()
  const prefs=owner.getLastWebPreferences()
  if(!prefs.sandbox || !prefs.contextIsolation || prefs.nodeIntegration || prefs.webSecurity===false ||
     prefs.devTools!==false)fail()
  // All DB I/O belongs to main, including the player connection.
  owner.session.webRequest.onBeforeRequest({urls:['ws://*/*','wss://*/*','http://*/*','https://*/*']},
    (_request,reply)=>reply({cancel:true}))
  const api=session({pins:Object.freeze({...pins}),lease,safeStorage,platform:process.platform,DbConnection,Identity},
    state=>{if(!owner.isDestroyed() && owner.mainFrame.url===page)owner.send('sv:dev:state',state)})
  let closing=false,done=false,opened
  const bounded=async work=>{
    let timer
    try{return await Promise.race([work,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Solo timeout')),15000)
    })])}catch{api.invalidate();fail()}finally{clearTimeout(timer)}
  }
  const channels=['start','move','action']
  for(const op of channels)ipcMain.handle('sv:dev:'+op,async(event,...args)=>{
    try{
      if(closing || event.sender!==owner || !event.senderFrame ||
         event.senderFrame!==owner.mainFrame || event.senderFrame.url!==page)fail()
      if(op==='start'){
        if(args.length || opened)fail()
        opened=bounded(api.open())
        try{return await opened}catch{
          // Only the authenticated, one-shot open may show this dialog.
          // Never infer corruption from an unavailable vault or server.
          if(process.platform==='linux' && !closing && !owner.isDestroyed())
            electron.dialog.showErrorBox('Offline Solo',lease.mode==='reopen'?
              'Cannot resume. The save may be missing, locked or unreadable. Close the game, check the original profile and unlock its keyring. Do not reset the slot.':
              'Cannot start a new game. Check the keyring and that the slot is empty. If it already has a save, close the game and choose Resume.')
          fail()
        }
      }
      if(!opened || args.length!==2)fail()
      return await api.intent(op,...args)
    }catch{fail()}
  })
  app.on('before-quit',event=>{
    if(done || !opened || api.cleanAbort())return
    event.preventDefault()
    if(closing)return
    closing=true
    for(const op of channels)ipcMain.removeHandler('sv:dev:'+op)
    bounded(opened.then(()=>api.close())).then(()=>{
      done=true
      app.quit()
    },()=>{
      // Do not claim success, automatically reset, kill the DB or replay an
      // ambiguous suspend. Keep the exclusive test lease for operator review.
      if(api.cleanAbort()){done=true;app.quit();return}
      electron.dialog.showErrorBox('Private Solo','Save or shutdown unconfirmed. Keep the test profile for review.')
    })
  })
}
module.exports={install}
