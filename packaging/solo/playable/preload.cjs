'use strict'
// Dedicated development window only. No event objects, generic IPC or SDK handles.
const {contextBridge,ipcRenderer}=require('electron')
if(process.isMainFrame && location.href==='staticvoid://app/index.html?solo=1'){
  let initial,latest,watcher
  ipcRenderer.on('sv:dev:state',(_event,state)=>{
    latest=state
    if(watcher)watcher(state)
  })
  contextBridge.exposeInMainWorld('staticVoidSolo',{
    async start(...args){
      if(args.length || initial)throw Error('Solo unavailable')
      initial=await ipcRenderer.invoke('sv:dev:start')
      return initial.database
    },
    attach(fn){
      if(!initial || watcher || typeof fn!=='function')throw Error('Solo unavailable')
      watcher=fn
      return {identity:initial.identity,snapshot:latest===undefined?initial.snapshot:latest}
    },
    move:(dx,dy)=>ipcRenderer.invoke('sv:dev:move',dx,dy),
    action:(sequence,choice)=>ipcRenderer.invoke('sv:dev:action',sequence,choice)
  })
}
