'use strict'
// Structural preflight for the pinned thin Mach-O files. NOT a signature
// validator. A CMS slot only makes a file eligible for native code checks.
const {createHash}=require('node:crypto')
const check=ok=>{if(!ok)throw Error('Invalid private Mac image')}
const cpus=Object.freeze({arm64:0x0100000c,x64:0x01000007})

function inspect(bytes,arch){
  check(Buffer.isBuffer(bytes) && bytes.length>=32 && bytes.length<=192*1024*1024 &&
    Object.hasOwn(cpus,arch))
  const le=i=>bytes.readUInt32LE(i),be=i=>bytes.readUInt32BE(i)
  check(le(0)===0xfeedfacf && le(4)===cpus[arch] && le(12)===2)
  const count=le(16),end=32+le(20)
  check(count>0 && count<=4096 && end<=bytes.length)
  let pos=32,signature
  for(let i=0;i<count;i++){
    check(pos+8<=end)
    const size=le(pos+4)
    check(size>=8 && size%8===0 && pos+size<=end)
    if(le(pos)===0x1d){ // LC_CODE_SIGNATURE
      check(!signature && size===16)
      signature={start:le(pos+8),size:le(pos+12)}
    }
    pos+=size
  }
  check(pos===end)
  if(!signature)return 'unsigned'
  const {start,size}=signature
  check(start>=end && size>=12 && start+size<=bytes.length && be(start)===0xfade0cc0)
  const total=be(start+4),slots=be(start+8)
  check(total<=size && slots>0 && slots<=64 && 12+slots*8<=total)
  const seen=new Set()
  let adhoc=false,cms=false
  for(let i=0;i<slots;i++){
    const index=start+12+i*8,type=be(index),offset=be(index+4)
    check(!seen.has(type) && offset>=12+slots*8 && offset+8<=total)
    seen.add(type)
    const magic=be(start+offset),len=be(start+offset+4)
    check(len>=8 && offset+len<=total)
    if(type===0 || (type>=0x1000 && type<=0x1005)){
      check(magic===0xfade0c02 && len>=44)
      if(be(start+offset+12)&2)adhoc=true
    }
    if(type===0x10000){
      check(magic===0xfade0b01)
      cms=len>8
    }
  }
  check(seen.has(0))
  return adhoc?'ad-hoc':cms?'requires-native-validation':'no-cms'
}

function candidate(bytes,arch,expected){
  check(inspect(bytes,arch)==='requires-native-validation')
  check(createHash('sha256').update(bytes).digest('hex')===expected)
}

module.exports={inspect,candidate}
