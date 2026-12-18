'use strict'
// Dedicated packaged main only. No system executables, CLI or legacy boot.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const crypto=require('node:crypto')
const {spawn}=require('node:child_process')
const {vault}=require('../developer-main.js')
const {loop,owned,vacant,transport}=require('./owned-transport.cjs')
const {claimProfile,signer,secure}=require('./private-profile.cjs')
const {claimLease,targets}=require('./portable-lease.cjs')
const runtimeHash=targets['linux-x64']
const helperHash='5c6f9c3ca291efd4c99fc9ef24e7cd2a040aa575056a36c260e0b2fc521fef44'
const check=ok=>{if(!ok)throw Error('Private child unavailable')}
// SpacetimeDB 2.8.3 standalone awaits Tokio ctrl_c (SIGINT on Linux).
// The legacy local-child.stop sends SIGTERM and escalates to SIGKILL.
// Use its startup probe only; never escalate or retry an uncertain close.
async function interruptOwned(child,pid,pin,inode){
  check(pid>0 && child.pid===pid && inode && owned(child,pin,inode)===inode)
  let timer,onExit,onError
  try{
    const exited=new Promise(resolve=>{
      onExit=(code,signal)=>resolve(code===0 && signal===null)
      onError=()=>resolve(false)
      child.once('exit',onExit)
      child.once('error',onError)
      timer=setTimeout(onError,5000)
    })
    // No await between the final ownership proof and signalling this handle.
    check(child.kill('SIGINT')===true)
    check(await exited && child.exitCode===0 && child.signalCode===null && vacant())
    return true
  }finally{
    clearTimeout(timer)
    child.off('exit',onExit)
    child.off('error',onError)
  }
}
function pinned(file,expected,executable=false){
  check(fs.realpathSync(file)===file)
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)
  try{
    const st=fs.fstatSync(fd)
    check(st.isFile() && st.size>0 && !(st.mode&0o022))
    if(!executable){
      check(st.size<8388608)
      const bytes=fs.readFileSync(fd)
      check(crypto.createHash('sha256').update(bytes).digest('hex')===expected)
      return bytes
    }
    check((st.mode&0o111) && !(st.mode&0o6000))
    const hash=crypto.createHash('sha256'), buf=Buffer.alloc(1048576)
    let n
    while((n=fs.readSync(fd,buf,0,buf.length,null)))hash.update(buf.subarray(0,n))
    check(hash.digest('hex')===expected)
    return st
  }finally{fs.closeSync(fd)}
}
function claimLinux({profile,runId,mode,pins,electron}){
  const {app,safeStorage}=electron
  const store=()=>vault({platform:process.platform,safeStorage})
  check(process.type==='browser' && app.isReady() && app.isPackaged &&
    process.platform==='linux' && process.arch==='x64' && process.getuid()!==0 &&
    /^[a-f0-9]{32}$/.test(runId) && (mode==='create'||mode==='reopen') &&
    profile===app.getPath('userData') && profile===path.join(app.getPath('temp'),'sv-playtest-'+runId))
  store()
  secure(profile,true)
  check(fs.statfsSync(profile).type===0x01021994 && Object.keys(os.networkInterfaces()).join()==='lo')
  const root=path.join(__dirname,'sidecar')
  const executable=path.join(root,'spacetimedb-standalone')
  const moduleBytes=pinned(path.join(root,'module.js'),pins.moduleSha256)
  const pin=pinned(executable,runtimeHash,true)
  pinned(path.join(__dirname,'local-child.cjs'),helperHash)
  const make=require('./local-child.cjs')
  const WS=require('ws')
  let child,pid,inode
  function observe(port){
    if(!inode || owned(child,pin,inode,port)!==inode)return null
    const stamp={pid:child.pid,listener:inode}
    return port===undefined?stamp:{...stamp,acceptedPid:child.pid,peerPort:port}
  }
  const driver={
    target:'linux-x64',runtimeHash,
    reserve(){
      check(vacant())
      return claimProfile(profile,mode)
    },
    alive:()=>!!child && !child.killed && child.exitCode===null && child.signalCode===null,
    listener:()=>observe(),
    accepted:port=>observe(port),
    async start(slot){
      check(vacant())
      const now=fs.statSync(executable)
      check(now.ino===pin.ino && now.dev===pin.dev && now.ctimeMs===pin.ctimeMs)
      const keys=signer(slot,mode,store,JSON.stringify([runId,pins.profile,pins.database,pins.moduleSha256]))
      try{
        const server=make({executable,dataDir:slot.data,
          allowed:(host,port)=>host===loop.host && port===loop.port && vacant(),
          probe:c=>owned(c,pin),
          spawn:(file,args,opts)=>{
            child=spawn(file,[...args,'--jwt-priv-key-path',keys.key,'--jwt-pub-key-path',keys.pub],
              {...opts,cwd:slot.root})
            pid=child.pid
            return child
          }}).start(loop)
        await server.ready
        inode=owned(child,pin)
        check(inode)
        return observe()
      }finally{keys.clear()}
    },
    async stopAndConfirm(){
      // An abort before spawn owns no process. After spawn the same checks
      // apply even to pre-admission cleanup; no signal on uncertain ownership.
      return child?interruptOwned(child,pid,pin,inode):true
    }
  }
  return claimLease({profile,runId,mode,pins,electron,moduleBytes,driver,transport,WS})
}
module.exports={claimLinux,pinned,runtimeHash,helperHash}
