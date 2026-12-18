'use strict'
// Developer main contract only. Not registered. No Darwin native adapter or
// approved signed runtime is shipped. Never substitute a shell or a PID scan.
const fs=require('node:fs')
const path=require('node:path')
const {vault}=require('../../developer-main.js')
const {claimLease,targets}=require('../portable-lease.cjs')
const {transport,loop}=require('../owned-transport.cjs')
const {candidate}=require('./image.cjs')
const {instance,observe,stopped}=require('./proof.cjs')
const denied=()=>Error('Private Mac Solo unavailable')
const check=ok=>{if(!ok)throw denied()}

function pinnedImage(file,arch,hash){
  check(fs.realpathSync.native(file)===file)
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)
  try{
    const st=fs.fstatSync(fd,{bigint:true})
    check(st.isFile() && st.nlink===1n && (st.mode&0o111n)!==0n && !(st.mode&0o6022n) &&
      st.size>0n && st.size<=192n*1024n*1024n)
    candidate(fs.readFileSync(fd),arch,hash)
    return Object.freeze({file,arch,hash,dev:st.dev,ino:st.ino,ctimeNs:st.ctimeNs})
  }finally{fs.closeSync(fd)}
}

function claimDarwin({enabled,electron,profile,runId,mode,pins,moduleBytes,WS,native}){
  const {app,safeStorage}=electron
  check(enabled===true && process.type==='browser' && process.platform==='darwin' &&
    ['arm64','x64'].includes(process.arch) && process.versions.electron==='45.7.0' &&
    app.isPackaged && app.isReady() && process.getuid()>0 &&
    typeof native?.verifyStatic==='function' && typeof native.reserve==='function' &&
    typeof runId==='string' && /^[0-9a-f]{32}$/.test(runId) &&
    profile===path.join(app.getPath('temp'),'sv-playtest-'+runId) &&
    profile===app.getPath('userData') && profile===app.getPath('sessionData'))
  const target='darwin-'+process.arch,runtimeHash=targets[target]
  const file=path.resolve(process.resourcesPath,'..','Helpers','spacetimedb-standalone')
  const image=pinnedImage(file,process.arch,runtimeHash)
  const store=()=>vault({platform:'darwin',safeStorage})
  let slot,child,owner,listener,request=0,failed=false
  function available(){
    const s=store(),probe='private-mac-solo-v1'
    const b=s.encryptString(probe)
    check(Buffer.isBuffer(b) && b.length>0 && !b.includes(probe) && s.decryptString(b)===probe)
  }
  async function bounded(task,ms){
    const cancel=new AbortController()
    let timer
    try{
      return await Promise.race([task(cancel.signal),new Promise((_,reject)=>{
        timer=setTimeout(()=>{reject(denied());cancel.abort()},ms)
      })])
    }catch{failed=true;throw denied()}
    finally{clearTimeout(timer)}
  }
  const live=()=>!failed && !!owner && slot.current()===true && child.alive(owner)===true
  async function sample(port){
    check(live())
    const id=++request
    return bounded(async signal=>{
      const rows=await child.observe(id,port,signal)
      check(live() && rows?.imageHash===runtimeHash)
      return observe(rows,owner,id,listener,port)
    },1000)
  }
  const driver={
    target,runtimeHash,
    async reserve(){
      check(!slot && !failed)
      const result=await bounded(signal=>native.verifyStatic(image,signal),2000)
      check(result?.appStatus===0 && result.childStatus===0 && result.requirementsMatched===true &&
        result.imageBound===true && result.imageHash===runtimeHash && result.nativeArch===process.arch)
      available()
      const context=JSON.stringify([runId,pins.profile,pins.database,pins.moduleSha256])
      slot=await bounded(signal=>native.reserve({profile,mode,image,context,store,signal}),2000)
      try{
        check(slot?.root===path.join(profile,'private-gameplay-v1') && slot.exclusive===true &&
          slot.uid===process.getuid() && slot.permissions===0o700 && slot.noLinks===true &&
          slot.ownerOnly===true && slot.current()===true &&
          ['stage','commit','unlock','startOwned'].every(k=>typeof slot[k]==='function'))
        return slot
      }catch{await slot?.unlock?.();throw denied()}
    },
    async start(held){
      check(slot===held && slot.current()===true && !failed && !child)
      available()
      child=await bounded(signal=>slot.startOwned(loop,signal),12000)
      owner=instance(child)
      check(child.signerCleared===true && typeof child.terminateAndWait==='function')
      const proof=await sample()
      listener=proof.listener
      return proof
    },
    alive:live,
    listener:()=>sample(),
    accepted:port=>sample(port),
    async stopAndConfirm(){
      // No PID-based cleanup. An unknown start or exit keeps the lease held.
      if(!owner || slot.current()!==true)return false
      const id=++request
      return bounded(async signal=>{
        const receipt=await child.terminateAndWait(id,signal)
        check(child.alive(owner)===false && slot.current()===true)
        return stopped(receipt,owner,id)
      },5000)
    }
  }
  return claimLease({profile,runId,mode,pins,electron,moduleBytes,driver,transport,WS})
}
module.exports={claimDarwin}
