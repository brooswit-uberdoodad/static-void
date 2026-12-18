// Run the module's actual callbacks with fresh in-memory tables, not a server.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

module.exports = function testModule(out) {
  const rows = name => {
    const data = new Map()
    return {iter:()=>data.values(), [name]:{
      find:key=>data.get(key), delete:key=>data.delete(key),
      update:r=>{assert(data.has(r[name])); data.set(r[name],r)}
    }, insert:r=>{assert(!data.has(r[name])); data.set(r[name],r)}, count:()=>data.size}
  }
  const db = {explorer:rows('identity'),chunk:rows('key')}
  const last = (...args)=>args.at(-1)
  const column = {primaryKey:()=>null}
  const server = {
    table:()=>null, SenderError:Error, t:new Proxy({}, {get:()=>()=>column}),
    schema:()=>({reducer:last,view:last,clientDisconnected:last})
  }
  const api = {}
  const source = fs.readFileSync(path.join(out,'src/index.ts'),'utf8')
  const js = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText
  const survey=require(path.join(out,'check/survey.js'))
  new Function('require','exports',js)(id=>{
    if(id==='spacetimedb/server')return server
    assert.equal(id,'./survey')
    return survey
  },api)
  let connections=0, joins=0
  function newUuidV4(){
    const id='00000000-0000-4000-8000-'+(++joins).toString(16).padStart(12,'0')
    return {toString:()=>id}
  }
  function client(sender){
    const hex=(++connections).toString(16).padStart(32,'0')
    const connectionId=Object.freeze({isEqual:id=>id===connectionId,toHexString:()=>hex})
    return {db,sender,connectionId,newUuidV4,timestamp:{microsSinceUnixEpoch:1n}}
  }
  return {api, client, db, survey}
}
