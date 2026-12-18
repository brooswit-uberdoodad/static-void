'use strict'
// Internal Electron main only. A target pin is not a driver or permission to
// start. Only the Linux entry currently supplies a native implementation.
const path=require('node:path')
const {createHash}=require('node:crypto')
const {vault}=require('../developer-main.js')
const {loop}=require('./owned-transport.cjs')
const targets=Object.freeze({
  'linux-x64':'d53ce792f9fa4a6ff3bca3831c67e5451f5fa45f8489e1d4f0f500bb7b15fd44',
  'win32-x64':'e9ab45cc00bbe4e14f43c27e2c7e743d0dbb97986b3be3d8380c6a3576118189',
  'darwin-arm64':'8ae8f701e010f694004080a3c2dcb50e029bd3b298d90c024ea810a99cca066d',
  'darwin-x64':'3d3aea63f1ccbbcb89d6c88632a7bf40183953abbf31949a5fbfd5b9f577a657'
})
const check=ok=>{if(!ok)throw Error('Private child unavailable')}
const digest=b=>createHash('sha256').update(b).digest('hex')
function endpoint(s){
  return !s.destroyed && s.remoteAddress===loop.host && s.remotePort===loop.port &&
    s.localAddress===loop.host && Number.isInteger(s.localPort) && s.localPort>0 && s.localPort<=65535
}

// driver holds a pinned OS process handle, not just a PID. No credentials,
// sockets or caller-selected addresses are passed to the observation methods.
function claimLease({profile,runId,mode,pins,electron,moduleBytes,driver,transport,WS}){
  const {app,safeStorage}=electron
  const target=process.platform+'-'+process.arch
  check(process.type==='browser' && app.isReady() && app.isPackaged &&
    Object.hasOwn(targets,target) && driver?.target===target && driver.runtimeHash===targets[target] &&
    ['reserve','start','alive','listener','accepted','stopAndConfirm'].every(k=>typeof driver[k]==='function') &&
    /^[a-f0-9]{32}$/.test(runId) && (mode==='create'||mode==='reopen') &&
    profile===app.getPath('userData') && profile===path.join(app.getPath('temp'),'sv-playtest-'+runId) &&
    pins.profile==='solo-gameplay-dev-v1' && /^[a-z0-9-]{1,64}$/.test(pins.database) &&
    digest(moduleBytes)===pins.moduleSha256)
  const store=()=>vault({platform:process.platform,safeStorage})
  store()
  let slot,stamp,started=false,staged=false,publishing=false,published=false,committed=false
  let issues=0,invalid=false,stopping=false,reserving=false,reservation
  const live=()=>!invalid && !stopping && slot?.current()===true && (!stamp || driver.alive()===true)
  const same=proof=>live() && !!stamp && proof?.pid===stamp.pid && proof.listener===stamp.listener
  const listening=async()=>live() && !!stamp && same(await driver.listener())
  async function verify(socket){
    if(!live() || !stamp || !socket || !endpoint(socket))return false
    const port=socket.localPort
    // Require the reversed ESTABLISHED tuple and the same unique listener
    // in one native observation. A listener-only proof is insufficient.
    const proof=await driver.accepted(port)
    return same(proof) && proof.acceptedPid===stamp.pid && proof.peerPort===port &&
      endpoint(socket) && socket.localPort===port
  }
  const wire=transport({verify,database:pins.database,WS})
  async function halt(){
    check(!stopping)
    stopping=true
    if(reservation)await reservation
    if(started)check(await driver.stopAndConfirm()===true)
    if(slot)await slot.unlock()
    invalid=true
    return true
  }
  return {
    profile,runId,moduleBytes,mode,current:live,
    get blob(){return slot.blob},
    prepare(){
      store()
      check(!invalid && !reserving)
      reserving=true
      const held=driver.reserve()
      // Native guards acquire and hold OS handles across the whole session.
      if(typeof held?.then==='function'){
        reservation=held.then(result=>{slot=result})
        return reservation.then(()=>check(live())).finally(()=>{reservation=undefined})
      }
      slot=held
      check(live())
    },
    async startOwned(){
      store()
      check(live() && !started && digest(moduleBytes)===pins.moduleSha256)
      started=true
      const proof=await driver.start(slot)
      check(Number.isSafeInteger(proof?.pid) && proof.pid>0 &&
        typeof proof.listener==='string' && proof.listener.length>0)
      stamp=Object.freeze({pid:proof.pid,listener:proof.listener})
      return listening()
    },
    async issue(){
      check(mode==='create' && await listening() && issues<2 && !staged)
      issues++
      return wire.issue()
    },
    async stageEncrypted(bytes){
      store()
      check(mode==='create' && await listening() && issues===2 && !staged)
      staged=await slot.stage(bytes)===true
      return staged
    },
    async publish(url,headers,bytes){
      check(mode==='create' && staged && await listening() && !publishing && digest(bytes)===pins.moduleSha256)
      publishing=true
      published=await wire.publish(url,headers,bytes)===true
      return published
    },
    async headerSocket(...args){
      check(await listening() && (mode==='reopen' || published))
      return wire.headerSocket(...args)
    },
    async commitEncrypted(bytes){
      store()
      check(await listening() && !committed && (mode==='reopen' || published))
      committed=await slot.commit(bytes)===true
      return committed
    },
    async stopOwned(){
      check(committed && wire.drained()===true && await listening())
      return halt()
    },
    // session calls this only before attempting create/resume.
    async abortStart(){
      check(!committed)
      invalid=true
      wire.cancel()
      return halt()
    }
  }
}
module.exports={claimLease,targets}
