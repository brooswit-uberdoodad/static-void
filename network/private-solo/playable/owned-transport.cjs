'use strict'
// Linux inspection followed by the shared authenticated transport. No renderer.
const fs=require('node:fs')
const net=require('node:net')
const http=require('node:http')
const loop=Object.freeze({host:'127.0.0.1',port:3000})
const check=ok=>{if(!ok)throw Error('Private transport unavailable')}
const address='0100007F:0BB8'
function parse(text){
  const [header,...lines]=text.trim().split('\n')
  check(header.includes('local_address') && header.includes('inode'))
  return lines.map(line=>{
    const fields=line.trim().split(/\s+/)
    check(fields.length>=10)
    return {local:fields[1],remote:fields[2],state:fields[3],inode:fields[9]}
  })
}
function portRows(read=fs.readFileSync){
  return ['tcp','tcp6'].flatMap(name=>parse(read('/proc/net/'+name,'utf8')))
    .filter(r=>r.local.endsWith(':0BB8'))
}
function vacant(){
  return !portRows().some(r=>r.state==='0A')
}
// Capture the listening inode once; for a connected socket additionally require
// the reversed ESTABLISHED tuple to be an accepted descriptor of the same PID.
function match(rows,owns,expected,peerPort){
  const listeners=rows.filter(r=>r.state==='0A')
  const [row]=listeners
  if(listeners.length!==1 || row.local!==address || !owns(row.inode) ||
    (expected && row.inode!==expected))return false
  if(peerPort!==undefined){
    if(!Number.isInteger(peerPort) || peerPort<1 || peerPort>65535)return false
    const peer='0100007F:'+peerPort.toString(16).padStart(4,'0').toUpperCase()
    const connected=rows.filter(r=>r.state==='01' && r.local===address && r.remote===peer)
    if(connected.length!==1 || !owns(connected[0].inode))return false
  }
  return row.inode
}
function owned(child,pin,expected,peerPort){
  if(!child || !Number.isSafeInteger(child.pid) || child.pid<=0 || child.killed ||
    child.exitCode!==null || child.signalCode!==null)return false
  const base='/proc/'+child.pid
  const exe=fs.statSync(base+'/exe')
  if(exe.dev!==pin.dev || exe.ino!==pin.ino || exe.ctimeMs!==pin.ctimeMs)return false
  const rows=portRows()
  const fds=new Set(fs.readdirSync(base+'/fd').map(fd=>{
    try{return fs.readlinkSync(base+'/fd/'+fd)}catch{return ''}
  }))
  return match(rows,inode=>/^[1-9]\d*$/.test(inode) && fds.has('socket:['+inode+']'),expected,peerPort)
}
function agentFor(verify,dial=net.connect){
  const agent=new http.Agent({keepAlive:false,maxSockets:1})
  agent.createConnection=(_options,done)=>{
    // Deliberately return undefined: http.Agent must not see the socket until
    // verification completes, even if the request has already been queued.
    const s=dial(loop)
    let ended=false,again
    const timeout=setTimeout(reject,2000)
    function finish(ok){
      if(ended)return
      ended=true
      clearTimeout(timeout);clearTimeout(again)
      s.off('error',reject);s.off('close',reject)
      if(ok)done(null,s)
      else {s.destroy();done(Error('Private peer unavailable'))}
    }
    function reject(){finish(false)}
    async function probe(){
      if(ended)return
      try{
        const verified=await verify(s)
        if(ended)return
        if(s.destroyed)return reject()
        if(verified===true)return finish(true)
        again=setTimeout(probe,15) // accept() can lag the TCP handshake
      }catch{reject()}
    }
    s.once('error',reject);s.once('close',reject);s.once('connect',probe)
  }
  return agent
}
function transport({verify,database,WS}){
  const base='/v1/database/'+database
  const live=new Set()
  const headers=h=>{
    check(Object.keys(h).length===1 && /^Bearer [a-zA-Z0-9._~-]{32,8192}$/.test(h.Authorization))
    return {Authorization:h.Authorization}
  }
  function request(method,path,body,auth){
    return new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('Private request failed'))
      const req=http.request({...loop,method,path,agent:agentFor(verify),
        headers:{...auth,'Content-Type':'application/octet-stream','Content-Length':body.length}},res=>{
        const chunks=[]
        let total=0
        res.once('error',fail);res.once('aborted',fail)
        res.on('data',chunk=>{
          if((total+=chunk.length)>65536){res.destroy();fail()}
          else chunks.push(chunk)
        })
        res.once('end',()=>res.complete && res.statusCode>=200 && res.statusCode<300?
          resolve(Buffer.concat(chunks)):fail())
      })
      const timer=setTimeout(()=>req.destroy(Error('Timeout')),6000)
      req.once('close',()=>clearTimeout(timer))
      req.once('error',fail)
      req.end(body)
    })
  }
  return {
    async issue(){
      const {identity,token}=JSON.parse(await request('POST','/v1/identity',Buffer.alloc(0),{}))
      return {identity:identity.toLowerCase().replace(/^0x/,''),token}
    },
    async publish(path,h,body){
      check(path===base+'?host_type=Js')
      await request('PUT',path,body,headers(h))
      return true
    },
    headerSocket(url,protocols,h){
      check(url==='ws://127.0.0.1:3000'+base+'/subscribe?compression=None&confirmed=true')
      const ws=new WS(url,protocols,{agent:agentFor(verify),headers:headers(h),followRedirects:false,
        perMessageDeflate:false,maxPayload:1048576,handshakeTimeout:4000})
      live.add(ws)
      ws.once('close',()=>live.delete(ws))
      ws.binaryType='arraybuffer'
      return {
        get protocol(){return ws.protocol},get readyState(){return ws.readyState},
        set onopen(fn){ws.onopen=fn},set onclose(fn){ws.onclose=fn},
        set onerror(fn){ws.onerror=fn},
        set onmessage(fn){ws.onmessage=({data})=>{
          const bytes=new Uint8Array(data)
          if(bytes[0]!==0)return ws.terminate()
          fn({data:bytes.subarray(1)})
        }},
        send(bytes){ws.send(bytes)},close(){ws.close()}
      }
    },
    drained:()=>live.size===0,
    cancel(){for(const ws of live)ws.terminate()}
  }
}
module.exports={loop,owned,vacant,transport,match,agentFor}
