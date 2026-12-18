'use strict'
// Private main only. No registration in the stock desktop or Linux launcher.
const {spawn}=require('node:child_process')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const {claimLease,targets}=require('../portable-lease.cjs')
const {transport}=require('../owned-transport.cjs')
const {vault}=require('../../developer-main.js')
const {supervise}=require('./protocol.cjs')
const target='win32-x64'
const helperHash='f07262ca6641d0c5ddd293650f3baeac89c93603283dd13ae1c20dbb6646049d'
const check=ok=>{if(!ok)throw Error('Private Windows lease unavailable')}

function claimWindows({enabled,profile,runId,mode,pins,moduleBytes,electron,profileStore,WS}){
  const {app,safeStorage}=electron
  check(enabled===true && process.type==='browser' && process.platform==='win32' &&
    process.arch==='x64' && process.versions.electron==='45.7.0' &&
    app.isReady() && app.isPackaged && typeof profileStore?.reserve==='function')
  const helper=path.join(process.resourcesPath,'private-solo','lease-win.exe')
  const store=()=>vault({platform:'win32',safeStorage})
  function available(){
    const s=store(), probe='private-solo-v1'
    const sealed=s.encryptString(probe)
    check(Buffer.isBuffer(sealed) && sealed.length>0 && !sealed.includes(probe) &&
      s.decryptString(sealed)===probe)
  }
  let worker,rejectedBeforeSpawn=false
  const driver={
    target,runtimeHash:targets[target],
    async reserve(){
      available()
      // Main-only port: deny-write/delete image handle and exclusive profile
      // lock must already be held before hashing. Never use the POSIX store.
      const context=JSON.stringify([runId,pins.profile,pins.database,pins.moduleSha256])
      const slot=await profileStore.reserve(profile,mode,helper,context)
      try{
        check(slot.current()===true && slot.root===path.join(profile,'private-gameplay-v1') &&
          typeof slot.openSigner==='function' && typeof slot.commit==='function' &&
          typeof slot.stage==='function' && typeof slot.unlock==='function')
        return slot
      }catch{await slot.unlock();throw Error('Private profile unavailable')}
    },
    async start(slot){
      available()
      check(!worker && slot.current()===true && fs.realpathSync.native(helper)===helper)
      const stat=fs.lstatSync(helper)
      check(stat.isFile() && stat.nlink===1 && stat.size>0 && stat.size<8388608 &&
        createHash('sha256').update(fs.readFileSync(helper)).digest('hex')===helperHash)
      const signer=await slot.openSigner()
      try{
        check(slot.current()===true && typeof signer.clear==='function')
        worker=supervise(spawn(helper,[],{cwd:slot.root,stdio:['pipe','pipe','ignore'],
          shell:false,windowsHide:true,env:{}}))
        return await worker.ready
      }finally{
        check(await signer.clear()===true)
        if(worker?.vcRejected()){
          rejectedBeforeSpawn=true
          // Don't hold up abortStart and the guard's END on user input.
          void electron.dialog.showMessageBox({type:'error',title:'Offline Solo cannot start',
            message:'The local server needs the Microsoft Visual C++ v14 Redistributable (x64).',
            detail:'MSVCP140.dll or a required component is missing or incompatible. Close the game and ask your administrator to install or repair the official x64 runtime.',
            buttons:['OK']}).catch(()=>{})
        }
      }
    },
    alive:()=>worker?.alive()===true,
    listener:()=>worker.query(0),
    accepted:port=>worker.query(port),
    // Only a pre-admission abort can reach this without a listener stamp.
    // A running server always requires STOPPED and a zero exit.
    stopAndConfirm:()=>worker && !rejectedBeforeSpawn?worker.stop():true
  }
  return claimLease({profile,runId,mode,pins,moduleBytes,electron,driver,transport,WS})
}
function claimProtectedWindows(options){
  return claimWindows({...options,profileStore:require('./profile.cjs')})
}
module.exports={claimWindows,claimProtectedWindows}
