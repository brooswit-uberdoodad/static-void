'use strict'
// Normalized receipts from a future trusted, process-owning native adapter.
// Never parse text supplied by a renderer or equate an FD number with a socket.
const {loop}=require('../owned-transport.cjs')
const check=ok=>{if(!ok)throw Error('Mac child evidence unavailable')}
const opaque=v=>typeof v==='string' && /^[0-9a-f]{32}$/.test(v) && !/^0+$/.test(v)
function instance(value){
  check(Number.isSafeInteger(value?.pid) && value.pid>1 && value.pid<=0x7fffffff &&
    opaque(value.instance))
  return Object.freeze({pid:value.pid,instance:value.instance})
}
const same=(a,b)=>a?.pid===b.pid && a.instance===b.instance
function table(sample,expected,request){
  check(sample?.request===request && same(sample,expected) &&
    sample.completeIPv4===true && sample.completeIPv6===true && Array.isArray(sample.listeners))
  return sample.listeners
}
function local(row,expected,state){
  check(same(row,expected) && row.family===4 && row.protocol==='tcp' &&
    row.state===state && row.address===loop.host && row.port===loop.port && opaque(row.socket))
}

function observe(sample,expected,request,listener,port){
  const rows=table(sample,expected,request)
  check(sample.dynamicStatus===0 && sample.requirementMatched===true &&
    sample.imageBound===true && rows.length===1)
  local(rows[0],expected,'LISTEN')
  const key=rows[0].socket
  check(listener===undefined || listener===key)
  const proof={pid:expected.pid,listener:key}
  if(port===undefined)return proof
  check(Number.isSafeInteger(port) && port>0 && port<=65535 && port!==loop.port &&
    sample.peerPort===port && Array.isArray(sample.connections))
  // A lagging accept may be re-observed by agentFor, but never admitted.
  if(sample.connections.length===0)return null
  check(sample.connections.length===1)
  const row=sample.connections[0]
  local(row,expected,'ESTABLISHED')
  check(row.peerAddress===loop.host && row.peerPort===port && row.socket!==key)
  return {...proof,acceptedPid:row.pid,peerPort:port}
}

function stopped(receipt,expected,request){
  check(table(receipt,expected,request).length===0 && receipt.termRequested===true &&
    receipt.reaped===true && receipt.exitCode===0 && receipt.signal===null && receipt.forced===false)
  return true
}
module.exports={instance,observe,stopped}
