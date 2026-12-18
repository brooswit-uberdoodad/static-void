'use strict'
// Main only. Requires an exclusive, child-verified disposable profile lease.
// The generated SDK stays here. No authority, raw SDK objects or errors cross IPC.
const {createHash}=require('node:crypto')
const {vault,authorization}=require('../developer-main.js')
const origin='ws://127.0.0.1:3000', protocol='private-owner-v1'
const check=ok=>{if(!ok)throw Error('Solo unavailable')}
const id=v=>v.toHexString().toLowerCase().replace(/^0x/,'')
const rows=table=>[...table.iter()]
function one(table){
  const values=rows(table)
  check(values.length===1)
  return values[0]
}
async function wait(checkReady){
  for(let i=0;i<200;i++){
    if(checkReady())return
    await new Promise(resolve=>setTimeout(resolve,20))
  }
  throw Error('Solo unavailable')
}

function session({pins,lease,safeStorage,platform,DbConnection,Identity},notify){
  const {moduleSha256,database,roomId,seed}=pins
  const context=JSON.stringify(['solo-gameplay-dev-v1',lease.runId,database,moduleSha256,roomId,seed])
  const store=()=>vault({safeStorage,platform})
  const current=()=>check(!failed && lease.current()===true)
  const credentials=grant=>{
    check(typeof grant.identity==='string' && /^[a-f0-9]{64}$/.test(grant.identity))
    authorization(grant.token)
    return {identity:grant.identity,token:grant.token}
  }
  let control,game,domain,actor,active=false,generation=0n,record,started=false
  let queue=Promise.resolve(),pending=0,failed=false,attempted=false,cleanAbort=false
  // An SDK connection/subscription need not settle after a lost handshake.
  // Interrupt pending startup waits, never retry an ambiguous transition.
  let cancel
  const cancelled=new Promise(resolve=>{cancel=()=>resolve(false)})
  async function duringStart(work){
    const result=await Promise.race([work,cancelled])
    current()
    return result
  }
  function seal(data){
    const raw=JSON.stringify(data)
    const blob=store().encryptString(raw)
    check(Buffer.isBuffer(blob) && blob.length>0 && blob.length<=65536 &&
      !blob.includes(data.publisher.token) && !blob.includes(data.player.token) &&
      store().decryptString(blob)===raw)
    return blob
  }

  async function connect(grant,queries){
    current()
    const c=await duringStart(new Promise((resolve,reject)=>{
      const builder=DbConnection.builder().withUri(origin).withDatabaseName(database)
        .withCompression('none').withConfirmedReads(true).withToken(grant.token)
        .withWSFn(async options=>{
          current()
          check(options.url.origin===origin && options.nameOrAddress===database &&
            Array.isArray(options.wsProtocol) && options.wsProtocol.length===2 &&
            options.wsProtocol[0]==='v3.bsatn.spacetimedb' && options.wsProtocol[1]==='v2.bsatn.spacetimedb' &&
            options.compression==='none' && options.confirmedReads===true &&
            options.authToken===grant.token)
          // Trusted port must verify the connected peer before header emission.
          return lease.headerSocket(origin+'/v1/database/'+database+'/subscribe?compression=None&confirmed=true',
            options.wsProtocol,authorization(grant.token))
        })
        .onConnect(resolve).onConnectError(()=>reject(Error('Solo unavailable')))
        .onDisconnect(()=>{if(active){active=false;failed=true;notify(null)}})
      builder.build()
    }))
    check(id(c.identity)===grant.identity)
    await duringStart(new Promise((resolve,reject)=>c.subscriptionBuilder().onApplied(()=>resolve())
      .onError(()=>reject(Error('Solo unavailable'))).subscribe(queries)))
    return c
  }

  function receipt(phase,n,writer,bound=true){
    current()
    check(control.isActive)
    const r=one(control.db.receipt), slot=one(control.db.checkpoint)
    for(const v of [r,slot]){
      check(id(v.publisher)===id(control.identity) && id(v.database)===id(domain) &&
        v.protocol===protocol && v.generation===n && v.phase===phase && v.writer===writer &&
        v.moduleSha256===(bound?moduleSha256:'') &&
        (bound?id(v.actor)===actor:v.actor===undefined))
    }
    check(slot.roomId===roomId && slot.seed===seed && id(slot.supervisor)===id(control.connectionId))
    if(game)check(game.isActive && id(slot.game)===id(game.connectionId))
    else check(slot.game===undefined)
    const clocks=rows(control.db.entityClock)
    check(clocks.length===(phase==='active' && one(game.db.entityInMyRoom).health?1:0))
    if(clocks.length)check(clocks[0].roomId===roomId && clocks[0].scheduledAt.tag==='Interval' &&
      clocks[0].scheduledAt.value.micros===1000000n)
    return slot
  }
  async function transition(kind){
    current()
    check(game.isActive && control.isActive)
    const n=generation+1n, saving=kind==='suspend'
    await control.reducers.transition({kind,expected:generation,protocol,database:domain,moduleSha256})
    await wait(()=>rows(control.db.receipt)[0]?.generation===n &&
      rows(control.db.checkpoint)[0]?.generation===n &&
      (saving || (rows(game.db.playersInMyRoom).length===1 && rows(game.db.entityInMyRoom).length===1)))
    const writer=id(control.connectionId)
    const slot=receipt(saving?'suspended':'active',n,writer)
    check(saving?!!slot.saved:slot.saved===undefined)
    generation=n
    return writer
  }
  function snapshot(){
    current()
    check(game.isActive && control.isActive)
    const p=one(game.db.playersInMyRoom), e=one(game.db.entityInMyRoom)
    check(id(p.identity)===actor && p.roomId===roomId && e.roomId===roomId)
    return {roomId,seed,players:[{identity:actor,roomId,x:p.x,y:p.y,health:p.health,
      loadout:p.loadout,equipment:p.equipment,manualEquipment:p.manualEquipment,actionSeq:p.actionSeq}],
      entities:[{roomId,x:e.x,y:e.y,health:e.health,revision:e.revision}]}
  }
  function refresh(){
    if(!active)return
    try{notify(snapshot())}catch{active=false;failed=true;notify(null)}
  }

  async function admit(){
    store()
    await lease.prepare()
    current()
    const bytes=Buffer.from(lease.moduleBytes)
    check(createHash('sha256').update(bytes).digest('hex')===moduleSha256)
    const fresh=lease.mode==='create'
    check(fresh?lease.blob===undefined:lease.mode==='reopen' && Buffer.isBuffer(lease.blob) &&
      lease.blob.length>0 && lease.blob.length<=65536)
    if(!fresh){
      const old=JSON.parse(store().decryptString(lease.blob))
      check(old.context===context && /^[1-9][0-9]{0,19}$/.test(old.generation) &&
        /^[a-f0-9]{32}$/.test(old.writer) && /^[a-f0-9]{64}$/.test(old.domain))
      generation=BigInt(old.generation)
      check(generation>=2n && generation%2n===0n && generation<=0xfffffffffffffffdn)
      record={context,publisher:credentials(old.publisher),player:credentials(old.player),
        domain:old.domain,writer:old.writer}
      check(record.publisher.identity!==record.player.identity && record.publisher.token!==record.player.token)
    }
    check(await lease.startOwned()===true)
    current()
    if(fresh){
      const publisher=credentials(await lease.issue())
      current()
      const player=credentials(await lease.issue())
      check(player.identity!==publisher.identity && player.token!==publisher.token)
      current()
      record={context,publisher,player}
      // Staging is NOT a resumable generation. Never recreate after an
      // interrupted publish or retry it against an occupied database.
      check(await lease.stageEncrypted(seal(record))===true)
      current()
      check(await lease.publish('/v1/database/'+database+'?host_type=Js',
        authorization(publisher.token),bytes)===true)
    }
    actor=record.player.identity
    control=await connect(record.publisher,['SELECT * FROM receipt','SELECT * FROM checkpoint','SELECT * FROM entity_clock'])
    domain=one(control.db.receipt).database
    check(/^[a-f0-9]{64}$/.test(id(domain)) && id(domain)!==actor && id(domain)!==record.publisher.identity)
    if(fresh){
      receipt('fresh',0n,'',false)
      await duringStart(control.reducers.bindPlayer({actor:Identity.fromString(actor),moduleSha256}))
      await wait(()=>rows(control.db.receipt)[0]?.actor && rows(control.db.checkpoint)[0]?.actor)
      receipt('fresh',0n,'')
    }else{
      check(record.domain===id(domain))
      check(receipt('suspended',generation,record.writer).saved)
    }
    // Only connect the game after the exact module and both identities match.
    game=await connect(record.player,['SELECT * FROM players_in_my_room','SELECT * FROM entity_in_my_room'])
    await wait(()=>rows(control.db.checkpoint)[0]?.game)
    check(id(one(control.db.checkpoint).game)===id(game.connectionId))
    current()
    attempted=true
    await transition(fresh?'create':'resume')
    for(const table of [game.db.playersInMyRoom,game.db.entityInMyRoom]){
      table.onInsert(refresh);table.onUpdate(refresh);table.onDelete(refresh)
    }
    const initial=snapshot()
    active=true
    return {database,identity:actor,snapshot:initial}
  }

  async function open(){
    check(!started)
    started=true
    try{return await admit()}catch{
      failed=true
      if(!attempted)cleanAbort=await lease.abortStart()===true
      throw Error('Private Solo unavailable')
    }
  }
  function intent(kind,x,y){
    current()
    check(active && !failed && pending<16 && Number.isInteger(x) && Number.isInteger(y))
    if(kind==='move')check(Math.abs(x)<=1 && Math.abs(y)<=1 && (x||y))
    else check(kind==='action' && x>0 && x<=0xffffffff && y>=0 && y<=0xffffffff)
    pending++
    const result=queue.then(()=>{
      current()
      check(!failed)
      return kind==='move'?game.reducers.moveIntent({dx:x,dy:y}):
        game.reducers.actionIntent({sequence:x,choice:y})
    })
    queue=result.catch(()=>{failed=true;notify(null)}).finally(()=>{pending--})
    return result.then(()=>true)
  }
  async function close(){
    check(active)
    active=false
    await queue
    check(!failed)
    store()
    const writer=await transition('suspend')
    const blob=seal({...record,domain:id(domain),writer,generation:String(generation)})
    current()
    check(await lease.commitEncrypted(blob)===true)
    current()
    record=undefined
    game.disconnect()
    await wait(()=>!game.isActive && !one(control.db.checkpoint).game)
    control.disconnect()
    await wait(()=>!control.isActive)
    current()
    check(await lease.stopOwned()===true)
  }
  return {open,intent,close,cleanAbort:()=>cleanAbort,invalidate(){active=false;failed=true;cancel()}}
}
module.exports={session}
