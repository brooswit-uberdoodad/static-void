'use strict'
// One request in flight. Only send a canonical port (0 = listener) or STOP.
// No endpoint selection, auth, filenames, receipt bodies, or raw child logs.
const failure=()=>Error('Private Windows child unavailable')
function supervise(child){
  let pending,stamp,buffer='',failed=false,stopping=false,closed=false
  let finish,vcRejected=false
  const exit=new Promise(resolve=>{finish=resolve})
  function fail(){
    if(failed)return
    failed=true
    pending?.reject(failure())
    child.stdin.destroy()
    finish(false)
  }
  function exchange(command,ms){
    return new Promise((resolve,reject)=>{
      if(failed || closed || pending)return reject(failure())
      const timer=setTimeout(fail,ms)
      pending={
        resolve(line){clearTimeout(timer);pending=null;resolve(line)},
        reject(e){clearTimeout(timer);pending=null;reject(e)}
      }
      if(command!==undefined)child.stdin.write(command+'\n')
    })
  }
  child.once('error',fail)
  child.stdin.once('error',fail)
  child.stdout.once('error',fail)
  child.stdout.on('data',chunk=>{
    if(!pending || buffer.length+chunk.length>64)return fail()
    buffer+=chunk.toString('latin1')
    if(!buffer.includes('\n'))return
    if(!/^[a-zA-Z0-9 ]+\n$/.test(buffer))return fail()
    const line=buffer.slice(0,-1)
    buffer=''
    pending.resolve(line)
  })
  child.once('close',(code,signal)=>{
    closed=true
    // The pinned helper reserves 42 for requireVC, before CreateProcess.
    // A partial reply, prior failure or anything after READY is ambiguous.
    vcRejected=code===42 && signal===null && child.exitCode===42 &&
      child.signalCode===null && !child.killed && !stamp && !!pending &&
      !failed && !stopping && buffer===''
    if(!stopping || pending || failed || code!==0 || signal!==null)return fail()
    finish(true)
  })
  const alive=()=>!!stamp && !failed && !stopping && !closed &&
    !child.killed && child.exitCode===null && child.signalCode===null
  const ready=exchange(undefined,13500).then(line=>{
    const match=/^READY ([1-9][0-9]{0,9}) ([0-7][a-f0-9]{15})$/.exec(line)
    if(!match || Number(match[1])>0xffffffff || match[2]==='0000000000000000'){
      fail();throw failure()
    }
    stamp=Object.freeze({pid:Number(match[1]),listener:match[2]})
    if(!alive())throw failure()
    return stamp
  })
  let queue=Promise.resolve()
  function query(port){
    if(!alive() || !Number.isInteger(port) || port<0 || port>65535 || port===3000)
      return Promise.reject(failure())
    queue=queue.then(async()=>{
      if(!alive())throw failure()
      const reply=await exchange(String(port),1000)
      if(!alive())throw failure()
      if(port && reply==='PENDING')return null
      if(reply!=='OWN '+stamp.pid+' '+stamp.listener+' '+port){fail();throw failure()}
      return port?{...stamp,acceptedPid:stamp.pid,peerPort:port}:stamp
    })
    return queue
  }
  async function stop(){
    if(!alive())return false
    stopping=true
    const timer=setTimeout(fail,5500)
    try{
      await queue
      if(await exchange('STOP',5000)!=='STOPPED'){fail();return false}
      return await exit && !failed
    }catch{fail();return false}
    finally{clearTimeout(timer)}
  }
  return {ready,alive,query,stop,vcRejected:()=>vcRejected}
}
module.exports={supervise}
