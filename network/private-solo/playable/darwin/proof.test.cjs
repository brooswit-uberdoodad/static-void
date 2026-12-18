'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {observe,instance,stopped}=require('./proof.cjs')
const {inspect,candidate}=require('./image.cjs')
const {createHash}=require('node:crypto')

const owner={pid:42,instance:'a'.repeat(32)}
const listener={...owner,family:4,protocol:'tcp',state:'LISTEN',address:'127.0.0.1',port:3000,socket:'b'.repeat(32)}
const peer={...listener,state:'ESTABLISHED',peerAddress:'127.0.0.1',peerPort:49153,socket:'c'.repeat(32)}
const rows={...owner,completeIPv4:true,completeIPv6:true,listeners:[listener],dynamicStatus:0,
  requirementMatched:true,imageBound:true,connections:[peer],peerPort:49153,request:17}
const read=patch=>observe({...rows,...patch},owner,17,listener.socket,49153)
test('bound owner and accepted peer; pending accept never permits a header',()=>{
  assert.deepEqual(instance(owner),owner)
  assert.deepEqual(read({}),{pid:42,listener:listener.socket,acceptedPid:42,peerPort:49153})
  assert.equal(read({connections:[]}),null)
  for(const patch of [{pid:0},{pid:42.1},{instance:''},{instance:'0'.repeat(32)}])
    assert.throws(()=>instance({...owner,...patch}))
  for(const patch of [{completeIPv4:false},{completeIPv6:undefined},{listeners:[]},{listeners:[listener,listener]},
    {dynamicStatus:-1},{imageBound:false},{requirementMatched:false},{request:16},{instance:'d'.repeat(32)},
    {connections:null},{connections:[peer,peer]},{peerPort:49152},{pid:41}])
    assert.throws(()=>read(patch))
})
test('no wildcard, wrong family, stale socket, peer mismatch, or listener-only substitution',()=>{
  for(const patch of [{family:6},{protocol:'udp'},{address:'0.0.0.0'},{port:3001},{pid:43},
    {instance:'e'.repeat(32)},{socket:''}]){
    assert.throws(()=>read({listeners:[{...listener,...patch}]}))
    assert.throws(()=>read({connections:[{...peer,...patch}]}))
  }
  assert.throws(()=>read({listeners:[{...listener,socket:'e'.repeat(32)}]}))
  for(const patch of [{peerPort:49154},{peerAddress:'127.0.0.2'},{state:'LISTEN'},{socket:listener.socket}])
    assert.throws(()=>read({connections:[{...peer,...patch}]}))
})
test('shutdown requires exact wait result, no forced termination and both families vacant',()=>{
  const exit={...owner,request:18,termRequested:true,reaped:true,signal:null,exitCode:0,
    forced:false,listeners:[],completeIPv4:true,completeIPv6:true}
  assert(stopped(exit,owner,18))
  for(const patch of [{termRequested:false},{reaped:false},{forced:true},{signal:'SIGTERM'},
    {exitCode:1},{request:17},{pid:43},{instance:'e'.repeat(32)},{completeIPv6:false},{listeners:[listener]}])
    assert.throws(()=>stopped({...exit,...patch},owner,18))
})
test('reject truncated, malformed, other architecture or unsigned thin images even at matching digest',()=>{
  const image=Buffer.alloc(48)
  for(const [i,n] of [[0,0xfeedfacf],[4,0x0100000c],[12,2],[16,1],[20,16],[32,1],[36,16]])
    image.writeUInt32LE(n,i)
  assert.equal(inspect(image,'arm64'),'unsigned')
  assert.throws(()=>candidate(image,'arm64',createHash('sha256').update(image).digest('hex')))
  assert.throws(()=>inspect(image,'x64'))
  assert.throws(()=>inspect(image.subarray(0,47),'arm64'))
  image.writeUInt32LE(0x1d,32)
  assert.throws(()=>inspect(image,'arm64'))
  image.writeUInt32LE(0,36)
  assert.throws(()=>inspect(image,'arm64'))
})
