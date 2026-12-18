// Replaces only the designated loader in the private developer overlay.
// Unity's compiled Solo shim still says "host"; it must never reach a reducer.
if(location.href!=='staticvoid://app/index.html?solo=1'||!globalThis.staticVoidSolo)
  throw Error('Developer Solo only')
const port=globalThis.staticVoidSolo
let session
function fail(){
  const s=session
  session=undefined
  s?.onError('Local session unavailable')
}
function snapshot(state){
  if(!session)return
  if(!state)return fail()
  session.state=state
  if(session.attached)session.onSnapshot(state)
}
globalThis.StaticVoidSpacetimeBridge=Object.freeze({
  connect(options){
    if(session || options.gameObject!=='StaticVoidSolo' || options.uri!=='ws://127.0.0.1:3000')
      throw Error('Invalid Solo entry')
    const first=port.attach(snapshot)
    if(!first.snapshot)throw Error('Solo unavailable')
    session={...options,state:first.snapshot,attached:false}
    options.onConnected({identity:first.identity})
  },
  joinRoom(name,room){
    if(!session || session.gameObject!==name || room!==session.state.roomId)return fail()
    if(session.attached)return
    session.attached=true
    session.onSnapshot(session.state)
  },
  moveIntent(name,x,y){
    if(session?.attached && session.gameObject===name)port.move(x,y).catch(fail)
  },
  actionIntent(name,seq,choice){
    if(session?.attached && session.gameObject===name)port.action(seq,choice).catch(fail)
  },
  disconnect(name){
    // Unity teardown is not an instruction to drop the main-owned player
    // connection. The supervisor needs that lease to checkpoint on close.
    if(session?.gameObject===name)session=undefined
  }
})
