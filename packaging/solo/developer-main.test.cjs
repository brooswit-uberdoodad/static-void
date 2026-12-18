'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const { openDeveloperOwner } = require(require('node:path').join(process.argv[2], 'developer-main.js'))

const fail = err => err.message === 'Private Solo owner unavailable' && !err.cause
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
function fixture() {
  const authority = randomBytes(32).toString('hex') // fake, never valid on any service
  const owner = 'a'.repeat(64), connection = 'b'.repeat(32), writer = 'c'.repeat(32)
  const calls = [], moduleBytes = Buffer.from('mock module')
  const pins = {database:'solo-test',moduleSha256:digest(moduleBytes),roomId:'alpha',seed:17,
    protocol:'private-owner-v1'}
  let ciphertext, memory, held=false, published=false
  const os = {
    isEncryptionAvailable:()=>true, getSelectedStorageBackend:()=>'gnome_libsecret',
    encryptString(value) { memory = value; return randomBytes(48) },
    decryptString(blob) { if (ciphertext && !ciphertext.equals(blob)) throw Error(); return memory }
  }
  const checkAuth = headers => assert.deepEqual(headers,{Authorization:'Bearer '+authority})
  const lease = {
    current: id => held && (id===undefined || id===connection),
    async postIdentity(path) {
      calls.push('issue')
      assert.equal(path,'/v1/identity')
      return {identity:owner,token:authority}
    },
    async putModule(path,headers,bytes) {
      calls.push('publish')
      checkAuth(headers)
      assert.equal(path,'/v1/database/solo-test?host_type=Js')
      assert.equal(digest(bytes),pins.moduleSha256)
      assert.equal(published,false)
      published=true
      return true
    },
    async confirmedSubscription(path,headers) {
      calls.push('confirm')
      assert.equal(path,'/v1/database/solo-test/subscribe?compression=None&confirmed=true')
      checkAuth(headers)
      const row = ciphertext ? {generation:2n,writer} : {generation:0n,writer:''}
      return {database:pins.database,identity:owner,connection,applied:true,confirmed:true,
        rows:[{...row,publisher:owner}]}
    },
    stageNew(blob,id) {
      assert.ok(lease.current(id) && !ciphertext && !blob.includes(authority))
      calls.push('stage')
      ciphertext = blob
      return true
    },
    end() { calls.push('end'); held=false }
  }
  const main = {
    enabled:true, processType:'browser', platform:'linux', safeStorage:os, pins, moduleBytes,
    claim(profile,endpoint) {
      assert.equal(profile,'solo-owner-dev-v1-'+pins.moduleSha256)
      assert.deepEqual(endpoint,{host:'127.0.0.1',port:3000})
      if (held) return
      held=true
      calls.push('claim')
      // Simulate a committed suspend separately; the seam never writes game progress.
      return Object.assign(lease,{state:ciphertext ? {kind:'existing',blob:ciphertext,
        generation:2n,writer} : {kind:published?'incomplete':'fresh'}})
    }
  }
  return {main,lease,os,calls,owner,authority,read:()=>ciphertext,
    mutate:fn=>{memory=fn(memory)}, open:mode=>openDeveloperOwner(main,mode)}
}

test('explicit main-only developer gate, pinned module and private protocol required before claim', async()=>{
  for (const mutate of [m=>delete m.enabled,m=>m.processType='renderer',m=>delete m.pins.protocol,
    m=>m.moduleBytes[0]++,m=>m.pins.database='bad/path']) {
    const f=fixture()
    mutate(f.main)
    await assert.rejects(f.open('create'),fail)
    assert.deepEqual(f.calls,[])
  }
})

test('one first publication; protected reopen confirms without issuance, replacement or publication', async()=>{
  for (const platform of ['win32','darwin','linux']) {
    const f=fixture()
    f.main.platform=platform
    const scope=await f.open('create')
    const blob=f.read()
    assert.deepEqual(scope,{boundOwner:f.owner,moduleSha256:f.main.pins.moduleSha256,roomId:'alpha',seed:17})
    assert.deepEqual(await f.open('reopen'),scope)
    assert.equal(f.read(),blob)
    assert.deepEqual(f.calls,['claim','issue','publish','confirm','stage','end','claim','confirm','end'])
    await assert.rejects(f.open('create'),fail)
    assert.equal(f.calls.filter(x=>x==='publish').length,1)
  }
})

test('unavailable encryption, unsupported systems and weak or unknown Linux backend fail closed',async()=>{
  for (const backend of ['basic_text','unknown','',undefined]) {
    const f=fixture()
    f.os.getSelectedStorageBackend=()=>backend
    await assert.rejects(f.open('create'),fail)
    assert.deepEqual(f.calls,[])
  }
  for (const mutate of [f=>f.os.isEncryptionAvailable=()=>false,f=>f.main.platform='other',
    f=>f.os.encryptString=text=>Buffer.from(text)]) {
    const f=fixture()
    mutate(f)
    await assert.rejects(f.open('create'),fail)
    assert.equal(f.read(),undefined)
  }
})

test('no public schema, stale writer, different publisher or unconfirmed generation can authorize reopen',async()=>{
  for (const invalidate of [
    p=>p.rows=[], p=>p.confirmed=false, p=>p.identity='d'.repeat(64),
    p=>p.rows[0].publisher='d'.repeat(64), p=>p.rows[0].generation=1n,
    p=>p.rows[0].writer='e'.repeat(32), p=>p.connection='e'.repeat(32)
  ]) {
    const f=fixture()
    await f.open('create')
    const blob=f.read(), read=f.lease.confirmedSubscription
    f.lease.confirmedSubscription=async (...args)=>{
      const proof=await read(...args)
      invalidate(proof)
      return proof
    }
    await assert.rejects(f.open('reopen'),fail)
    assert.equal(f.read(),blob)
    assert.deepEqual(f.calls.slice(6),['claim','confirm','end'])
  }
})

test('wrong profile, corrupt or missing record, lost keyring and invalid token never create a replacement',async()=>{
  const fresh=fixture()
  await assert.rejects(fresh.open('reopen'),fail)
  assert.deepEqual(fresh.calls,['claim','end'])
  for (const change of [
    f=>f.main.pins.seed++, f=>f.mutate(()=>'{'), f=>f.mutate(()=>undefined),
    f=>f.os.getSelectedStorageBackend=()=>'basic_text',
    f=>f.mutate(text=>JSON.stringify([...JSON.parse(text).slice(0,2),'invalid']))
  ]) {
    const f=fixture()
    await f.open('create')
    const blob=f.read()
    change(f)
    await assert.rejects(f.open('reopen'),fail)
    assert.equal(f.read(),blob)
    assert.ok(f.calls.slice(6).every(x=>x==='claim'||x==='end'))
  }
})

test('lost response and invalid initialization leave no staged owner, no retry or credential-bearing errors',async()=>{
  for (const operation of ['postIdentity','putModule','confirmedSubscription','stageNew']) {
    const f=fixture()
    f.lease[operation]=()=>{throw Error(f.authority)}
    await assert.rejects(f.open('create'),err=>fail(err) && !err.stack.includes(f.authority))
    assert.equal(f.read(),undefined)
    assert.equal(f.calls.at(-1),'end')
    assert.ok(f.calls.filter(x=>x==='publish').length<=1)
  }
  const f=fixture()
  f.lease.confirmedSubscription=async()=>({rows:[]})
  await assert.rejects(f.open('create'),fail)
  await assert.rejects(f.open('create'),fail)
  assert.deepEqual(f.calls,['claim','issue','publish','end','claim','end'])
  assert.equal(f.read(),undefined)
})

test('developer lease is exclusive; lost child after issuance blocks publication',async()=>{
  const f=fixture()
  let resolveIssue, started
  const issuing=new Promise(resolve=>{started=resolve})
  const original=f.lease.postIdentity
  f.lease.postIdentity=async path=>{
    started()
    await new Promise(resolve=>{resolveIssue=resolve})
    return original(path)
  }
  const first=f.open('create')
  await issuing
  await assert.rejects(f.open('create'),fail)
  f.lease.current=()=>false
  resolveIssue()
  await assert.rejects(first,fail)
  assert.deepEqual(f.calls,['claim','issue','end'])
})
