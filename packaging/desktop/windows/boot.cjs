'use strict'
// Packaged Windows only. No renderer arguments, environment-selected tools,
// database addresses, tokens, IPC file paths or child output forwarding.
const path=require('node:path')
const fs=require('node:fs')
const {createHash}=require('node:crypto')
const {spawn}=require('node:child_process')
const {helperSha256}=require('./windows.json')
module.exports=function windowsBoot(app){
  if (!app.isPackaged || process.platform!=='win32' || process.arch!=='x64' ||
      path.resolve(__dirname)!==path.resolve(process.resourcesPath,'app'))
    throw Error('Expected private Windows x64 package')
  const dir=path.join(__dirname,'sidecar')
  const exe=path.join(dir,'solo-host.exe')
  return {start(...args){
    if(args.length || !fs.lstatSync(exe).isFile() || fs.realpathSync.native(exe)!==exe ||
      createHash('sha256').update(fs.readFileSync(exe)).digest('hex')!==helperSha256)
      throw Error('Invalid private runtime')
    const child=spawn(exe,[],{cwd:dir,env:{SystemRoot:process.env.SystemRoot},
      shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']})
    let quitting=false, ended=false, status='', timeout, deadline, force, finish, resolve, reject
    const exited=new Promise(r=>finish=r)
    const ready=new Promise((r,j)=>{resolve=r;reject=j})
    const fail=()=>reject(Error('Private Solo unavailable'))
    function end(code){
      if(ended)return
      ended=true; clearTimeout(timeout); clearTimeout(force); clearTimeout(deadline)
      fail()
      finish(code===0)
      // Only the pinned supervisor's prerequisite check, never child output.
      if(code===42 && !quitting && status===''){
        require('electron').dialog.showErrorBox('Offline Solo cannot start',
          'The local server needs a compatible Microsoft Visual C++ v14 Redistributable (x64). '+
          'MSVCP140.dll or a required component is missing or incompatible. '+
          'Close the app, install or repair the official x64 runtime, then reopen the app.')
      }
    }
    function stop(){
      if(!quitting&&!ended){
        quitting=true
        clearTimeout(timeout)
        fail()
        child.stdin.end()
        force=setTimeout(()=>{if(!ended)child.kill()},6000)
        deadline=setTimeout(()=>end(-1),8000)
      }
      return exited.then(clean=>{if(!clean)throw Error('Solo stop unconfirmed')})
    }
    function cancel(){stop().catch(()=>{})}
    child.once('error',()=>child.pid?cancel():end(-1))
    child.once('exit',end)
    child.stdin.on('error',cancel)
    child.stdout.on('error',cancel)
    child.stdout.on('data',chunk=>{
      if(ended||quitting)return
      status+=chunk.toString('latin1')
      if(!'READY\n'.startsWith(status))return cancel()
      if(status==='READY\n'){clearTimeout(timeout);resolve()}
    })
    timeout=setTimeout(cancel,43000)
    return {ready,exited,stop}
  }}
}
