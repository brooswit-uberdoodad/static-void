'use strict'
// Single in-memory serialization queue per store, shared across connections.
// Never stage a write directly into the last committed state.
function transport(adapter, f, peer) {
  return adapter({
    transaction(signal,work) {
      async function run() {
        signal.throwIfAborted()
        const draft = structuredClone({slot:f.slot,live:f.live,clock:f.clock,fresh:f.fresh})
        function write(key,value) {
          draft[key] = value
          if (f.fail === key) throw Error('write failed: '+key)
          return f.fail !== 'refused:'+key
        }
        const result = work({
          authenticatedPeer:() => peer,
          context:() => ({...f.scope,connection:f.connection,freshProvision:draft.fresh,
            now:f.now,turnMicros:100n,validEncounter:p => p.player.x < 10}),
          read:() => draft,
          initialEncounter:() => f.initial,
          writeSlot(slot) { draft.fresh = false; return write('slot',slot) },
          replaceLive:live => write('live',live),
          replaceClock:clock => write('clock',clock)
        })
        if (f.beforeCommit) await f.beforeCommit()
        signal.throwIfAborted()
        if (f.fail === 'commit') throw Error('commit failed')
        Object.assign(f,draft)
        f.commits++
        if (f.fail === 'lost') throw Error('outcome lost')
        if (f.fail === 'stale') return {generation:result.generation-1n}
        if (f.fail === 'unrelated') return {generation:result.generation}
        return result
      }
      const pending = f.queue.then(run)
      f.queue = pending.then(()=>{},()=>{})
      return pending
    }
  })
}

function storage(scope,initial) {
  return {scope,initial,fresh:true,slot:undefined,live:null,clock:null,
    now:10n,commits:0,queue:Promise.resolve()}
}
module.exports = {transport,storage}
