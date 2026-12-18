'use strict'
const http = require('node:http')
const {database} = require('./solo.json')
function matchesSchema(raw) {
  const s = raw?.V9 ?? raw
  const exports = s?.misc_exports ?? s?.miscExports
  if (!Array.isArray(s?.tables) || !Array.isArray(s.reducers) ||
      !Array.isArray(exports)) return false
  const player = s.tables.find(t => t?.name === 'player')
  const access = player?.table_access ?? player?.tableAccess
  return !!access && Object.keys(access).length === 1 &&
    Object.hasOwn(access, 'Private') &&
    s.tables.some(t => t?.name === 'room') &&
    ['join_room','move_intent','action_intent'].every(n => s.reducers.some(r => r?.name === n)) &&
    ['players_in_my_room','entity_in_my_room'].every(name=>exports.some(e => {
      const v = e?.View
      return v?.name === name &&
        (v.is_public ?? v.isPublic) === true &&
        (v.is_anonymous ?? v.isAnonymous) === false
    }))
}

function schema(host,port) {
  return new Promise(resolve=>{
    const req = http.get({host,port,agent:false,family:4,
      path:'/v1/database/'+database+'/schema?version=9'},res=>{
      if (res.statusCode !== 200) { res.destroy(); return resolve(false) }
      let body=''
      res.setEncoding('utf8')
      res.on('error',()=>resolve(false))
      res.on('data',chunk=>{
        body+=chunk
        if (body.length>262144) { res.destroy(); resolve(false) }
      })
      res.on('end',()=>{
        try {
          resolve(matchesSchema(JSON.parse(body)))
        } catch { resolve(false) }
      })
    })
    const timer=setTimeout(()=>{req.destroy();resolve(false)},500)
    req.on('error',()=>resolve(false))
    req.on('close',()=>{clearTimeout(timer);resolve(false)})
  })
}

module.exports = {matchesSchema, schema}
