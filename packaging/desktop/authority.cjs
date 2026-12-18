'use strict'
const page='staticvoid://app/index.html?solo=1'
function access(owner, runtime, database){
  let child, online=false, closed=false
  async function start(event,...args){
    if(closed || child || args.length || event.sender!==owner ||
       !event.senderFrame || event.senderFrame!==owner.mainFrame || event.senderFrame.url!==page)
      throw Error('Denied')
    try {
      child=runtime.start()
      child.exited.then(()=>{ online=false; closed=true })
      await child.ready
      if(closed) throw Error()
      online=true
      return database
    } catch { throw Error('Solo unavailable') }
  }
  function permit(details){
    if(!online || closed || details.webContentsId!==owner.id)return false
    const u=new URL(details.url)
    if(u.hostname!=='127.0.0.1'||u.port!=='3000'||u.username||u.password||u.hash)return false
    return (u.protocol==='ws:' && u.pathname==='/v1/database/'+database+'/subscribe' &&
      details.method==='GET') ||
      (u.protocol==='http:' && u.pathname==='/v1/identity/websocket-token' &&
       !u.search && ['POST','OPTIONS'].includes(details.method))
  }
  function stop(){closed=true;online=false;return child?.stop()??Promise.resolve()}
  return {start,permit,stop}
}
module.exports={page,access}
