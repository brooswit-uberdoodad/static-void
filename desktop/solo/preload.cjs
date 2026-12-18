'use strict'
const {contextBridge,ipcRenderer}=require('electron')
if(process.isMainFrame && location.href==='staticvoid://app/index.html?solo=1'){
  contextBridge.exposeInMainWorld('staticVoidSolo',{
    start(...args){
      if(args.length) throw Error('No arguments allowed')
      return ipcRenderer.invoke('staticvoid:solo')
    }
  })
}
