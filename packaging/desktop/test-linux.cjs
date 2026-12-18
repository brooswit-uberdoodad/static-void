// Read the pinned standalone as data only. Synthetic /proc and schema; no real child or socket.
'use strict'
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
const assert = require('node:assert/strict')
const file = path.resolve(process.argv[2], 'spacetimedb-standalone')
const fakeDir = '/fixture/resources/app'
const child = {pid:4321, exitCode:null, signalCode:null}
let inode = '987', address = '0100007F', calls = 0, change = false
const mock = {
  constants:fs.constants, fstatSync:fs.fstatSync, readSync:fs.readSync, closeSync:fs.closeSync,
  openSync(p, flags) {
    assert.equal(p,fakeDir+'/sidecar/spacetimedb-standalone')
    return fs.openSync(file,flags)
  },
  statSync(p) {
    assert([fakeDir+'/sidecar/spacetimedb-standalone','/proc/4321/exe'].includes(p))
    return fs.statSync(file)
  },
  readFileSync(p) {
    assert.equal(p,'/proc/4321/net/tcp')
    return 'header\n0: '+address+':0BB8 00000000:0000 0A 0 0 0 0 0 '+inode
  },
  readdirSync(p) { assert.equal(p,'/proc/4321/fd'); return ['7'] },
  readlinkSync(p) { assert.equal(p,'/proc/4321/fd/7'); return 'socket:[987]' }
}
const schema = async (host,port)=>{
  assert.equal(host,'127.0.0.1')
  assert.equal(port,3000)
  calls++
  if(change) inode = '988'
  return true
}
const m={}
const imports={'node:fs':mock,'./schema.cjs':{schema}}
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'private-runtime.cjs'),'utf8'),{
  module:m, require:k=>imports[k]??require(k), Buffer, __dirname:fakeDir,
  process:{platform:'linux',arch:'x64'}
})
async function test() {
  const rt=m.exports
  assert(await rt.probe(child))
  assert(!await rt.probe(child,'10.0.0.1',3000))
  address='00000000'
  assert(!await rt.probe(child))
  address='0100007F'
  change=true
  assert(!await rt.probe(child))
  child.exitCode=0
  assert(!await rt.probe(child))
  assert.equal(calls,2)
  console.log('PASS Linux pinned bytes, owned loopback, wildcard and changed inode rejected, dead child')
}
test().catch(err=>{console.error(err);process.exitCode=1})
