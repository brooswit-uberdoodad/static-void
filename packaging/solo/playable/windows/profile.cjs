'use strict'
// Main only. The pipe carries a context digest and Electron-sealed buffers,
// never a grant, plaintext signing key or caller-selected path.
const {spawn,spawnSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const pin='c8095465899660efe319ddb8f5cd8bacd1da8f1e4834df45b6063a62bed7951f'
const digest=b=>createHash('sha256').update(b).digest('hex')
const denied=()=>Error('Private profile unavailable')
const check=b=>{if(!b)throw denied()}
const valid=b=>Buffer.isBuffer(b) && b.length>0 && b.length<=65536

function pinned(){
  const exe=path.join(process.resourcesPath,'private-solo','profile-win.exe')
  const st=fs.lstatSync(exe)
  check(st.isFile() && st.nlink===1 && st.size>0 && st.size<=8388608 &&
    fs.realpathSync.native(exe)===exe && digest(fs.readFileSync(exe))===pin)
  return exe
}

// Call before Electron ready, then use the returned path for userData and
// sessionData. Fail rather than inheriting or repairing any existing ACL.
function prepareProfile({enabled,app,mode,runId}){
  try{
    check(enabled===true && process.type==='browser' && process.platform==='win32' &&
      process.arch==='x64' && process.versions.electron==='45.7.0' &&
      app.isPackaged && !app.isReady() && (mode==='create'||mode==='reopen') &&
      typeof runId==='string' && /^[a-f0-9]{32}$/.test(runId))
    const cwd=app.getPath('temp')
    check(path.isAbsolute(cwd) && fs.realpathSync.native(cwd)===cwd)
    const r=spawnSync(pinned(),[],{cwd,shell:false,windowsHide:true,env:{},timeout:3000,
      stdio:['pipe','pipe','ignore'],maxBuffer:64,encoding:'utf8',input:'PROFILE '+mode+' '+runId+'\n'})
    check(!r.error && r.status===0 && r.signal===null && r.stdout==='PROFILE\n')
    return path.join(cwd,'sv-playtest-'+runId)
  }catch{throw denied()}
}

async function reserve(profile,mode,helper,context){
  let child,pending,finish
  let failed=false,closing=false,buffer=''
  const exit=new Promise(resolve=>{finish=resolve})
  const current=()=>!!child && !failed && !closing && !child.killed &&
    child.exitCode===null && child.signalCode===null
  function fail(){
    if(!failed){
      failed=true
      pending?.reject(denied())
      child?.stdin?.destroy()
      finish(false)
    }
  }
  async function exchange(line){
    try{
      check(current() && !pending)
      return await new Promise((resolve,reject)=>{
        const timer=setTimeout(fail,3000)
        pending={
          resolve(value){clearTimeout(timer);pending=null;resolve(value)},
          reject(error){clearTimeout(timer);pending=null;reject(error)}
        }
        child.stdin.write(line+'\n')
      })
    }catch{fail();throw denied()}
  }
  async function ok(line){
    if(await exchange(line)!=='OK' || !current()){fail();throw denied()}
    return true
  }
  try{
    check(process.type==='browser' && process.platform==='win32' && process.arch==='x64' &&
      (mode==='create' || mode==='reopen') && /^sv-playtest-[a-f0-9]{32}$/.test(path.basename(profile)) &&
      helper===path.join(process.resourcesPath,'private-solo','lease-win.exe'))
    child=spawn(pinned(),[],{cwd:profile,shell:false,windowsHide:true,env:{},stdio:['pipe','pipe','ignore']})
    child.once('error',fail)
    child.stdout.once('error',fail)
    child.stdin.once('error',fail)
    child.stdout.on('data',chunk=>{
      if(!pending || buffer.length+chunk.length>90000)return fail()
      buffer+=chunk.toString('latin1')
      if(!buffer.includes('\n'))return
      if(!/^[A-Za-z0-9+/= ]+\n$/.test(buffer))return fail()
      const line=buffer.slice(0,-1)
      buffer=''
      if(line==='RELEASED')closing=true
      pending.resolve(line)
    })
    child.once('close',(code,signal)=>{
      if(!closing || pending || code!==0 || signal!==null)return fail()
      finish(true)
    })
    const reply=await exchange(mode+' '+digest(context))
    check(current())
    let blob
    if(mode==='create')check(reply==='FRESH')
    else{
      check(reply.startsWith('EXISTING '))
      const encoded=reply.slice(9)
      blob=Buffer.from(encoded,'base64')
      check(valid(blob) && blob.toString('base64')===encoded)
    }
    function write(command,data){
      check(valid(data))
      return ok(command+' '+data.toString('base64'))
    }
    return {root:path.join(profile,'private-gameplay-v1'),blob,current,
      async openSigner(){
        await ok('SIGN')
        return {clear:()=>ok('CLEAR')}
      },
      stage:data=>write('STAGE',data),
      commit:data=>write('COMMIT',data),
      async unlock(){
        const timer=setTimeout(fail,4000)
        try{check(await exchange('END')==='RELEASED' && await exit && !failed)}
        catch{fail();throw denied()}
        finally{clearTimeout(timer)}
      }
    }
  }catch{fail();throw denied()}
}
module.exports={reserve,prepareProfile}
