'use strict'
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const check=ok=>{if(!ok)throw Error('Private profile unavailable')}
const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false})
function secure(file,dir=false){
  const s=stat(file)
  check(s && fs.realpathSync(file)===file && s.uid===process.getuid() && !(s.mode&0o077) &&
    (dir?s.isDirectory():s.isFile() && s.nlink===1))
  return s
}
function checkRecord(file){
  const s=secure(file)
  check(s.size>0 && s.size<=65536)
}
function read(file){
  checkRecord(file)
  return fs.readFileSync(file)
}
// Menu hint only. Inspect metadata for the selected profile, never list or
// reclaim slots. A positive result grants nothing: claimProfile still takes
// the lock, and session admission still verifies the vault and DB receipt.
function canOfferSlot(profile,mode){
  try{
    secure(profile,true)
    const root=path.join(profile,'private-gameplay-v1')
    if(mode==='create')return !stat(root)
    if(mode!=='reopen')return false
    secure(root,true)
    if(stat(root+'/in-use') || stat(root+'/enrolling.sealed') || stat(root+'/next.sealed'))return false
    secure(root+'/data',true)
    checkRecord(root+'/owner.sealed')
    checkRecord(root+'/signer.sealed')
    return true
  }catch{return false}
}
function exclusive(file,data){
  const fd=fs.openSync(file,'wx',0o600)
  try{fs.writeFileSync(fd,data);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function sync(dir){
  const fd=fs.openSync(dir,'r')
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function claimProfile(profile,mode){
  secure(profile,true)
  check(mode==='create'||mode==='reopen')
  const root=path.join(profile,'private-gameplay-v1')
  const fresh=mode==='create'
  if(fresh)fs.mkdirSync(root,{mode:0o700})
  secure(root,true)
  const lock=root+'/in-use', record=root+'/owner.sealed', staged=root+'/enrolling.sealed'
  const next=root+'/next.sealed', data=root+'/data'
  fs.mkdirSync(lock,{mode:0o700})
  const origin=secure(lock,true)
  let locked=true,stage,committed=false
  function current(){
    if(!locked)return false
    const actual=secure(lock,true)
    return actual.dev===origin.dev && actual.ino===origin.ino
  }
  function unlock(){
    check(current())
    fs.rmdirSync(lock)
    locked=false
    sync(root)
  }
  try{
    check(!stat(staged) && !stat(next))
    if(fresh){
      check(!stat(record))
      fs.mkdirSync(data,{mode:0o700})
    }
    secure(data,true)
    const prior=fresh?undefined:read(record)
    sync(root)
    return {root,data,current,unlock,blob:prior && Buffer.from(prior),
      stage(blob){
        check(current() && fresh && !stage && !stat(record))
        exclusive(staged,blob)
        stage=Buffer.from(blob)
        sync(root)
        return true
      },
      commit(blob){
        check(current() && !committed && Buffer.isBuffer(blob) && blob.length && blob.length<=65536)
        if(fresh)check(stage && read(staged).equals(stage) && !stat(record))
        else check(read(record).equals(prior))
        exclusive(next,blob)
        fs.renameSync(next,record)
        if(fresh)fs.unlinkSync(staged)
        sync(root)
        committed=true
        return true
      }}
  }catch{unlock();throw Error('Private slot unavailable')}
}
// 2.8.3 accepts PEM paths, not an Electron key handle. Only materialize the
// service's own startup inputs in a locked, private tmpfs until it is listening.
function signer(slot,mode,store,context){
  check(slot.current() && fs.statfsSync(slot.root).type===0x01021994)
  const file=slot.root+'/signer.sealed', key=slot.root+'/in-use/signer.pem', pub=slot.root+'/in-use/public.pem'
  let pem
  if(mode==='create'){
    pem=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1',
      privateKeyEncoding:{type:'pkcs8',format:'pem'}}).privateKey
    const raw=JSON.stringify({context,pem})
    const bytes=store().encryptString(raw)
    check(Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=65536 &&
      !bytes.includes('PRIVATE KEY') && store().decryptString(bytes)===raw)
    exclusive(file,bytes)
    sync(slot.root)
  }else{
    const old=JSON.parse(store().decryptString(read(file)))
    check(old.context===context)
    pem=old.pem
  }
  const publicKey=crypto.createPublicKey(pem)
  check(publicKey.asymmetricKeyDetails?.namedCurve==='prime256v1')
  exclusive(pub,publicKey.export({type:'spki',format:'pem'}))
  try{exclusive(key,pem)}catch{fs.unlinkSync(pub);throw Error('Private signer unavailable')}
  return {key,pub,clear(){
    check(slot.current())
    fs.unlinkSync(key)
    fs.unlinkSync(pub)
  }}
}
module.exports={claimProfile,signer,secure,canOfferSlot}
