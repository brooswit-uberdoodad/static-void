// Compile beside the generated SDK bindings, not into the server module.
// Caller owns the authenticated connection and Unity instance, never an endpoint here.
import type {DbConnection} from './index';

type Send = (method:'ApplyWindow'|'ClearWorld', json:string)=>void;
export function observe(conn:DbConnection, send:Send) {
  const {myChunks:chunks,myPosition:positions} = conn.db;
  let closed = false, queued = false, applied = false;
  const refresh = () => {
    if (closed || queued || !applied) return;
    queued = true;
    // Process the committed transaction, not intermediate insert/delete events.
    queueMicrotask(()=>{
      queued = false;
      if (closed) return;
      const [self] = positions.iter();
      const rows = [...chunks.iter()];
      if (!self || rows.length!==9 || rows.some(c=>c.roomId!==self.roomId)) {
        send('ClearWorld','');
        return;
      }
      send('ApplyWindow', JSON.stringify({
        roomId:self.roomId,x:self.x,z:self.z,chunks:rows.map(row=>JSON.parse(row.payload))
      }));
    });
  };
  chunks.onInsert(refresh); chunks.onDelete(refresh); chunks.onUpdate(refresh);
  positions.onInsert(refresh); positions.onDelete(refresh);
  const sub = conn.subscriptionBuilder().onApplied(()=>{applied=true;refresh()})
    .onError(()=>{ if (!closed) { applied=false; send('ClearWorld',''); } })
    .subscribe(['SELECT * FROM my_position','SELECT * FROM my_chunks']);
  return () => {
    if (closed) return;
    closed = true;
    chunks.removeOnInsert(refresh); chunks.removeOnDelete(refresh); chunks.removeOnUpdate(refresh);
    positions.removeOnInsert(refresh); positions.removeOnDelete(refresh);
    send('ClearWorld','');
    if (!sub.isEnded()) sub.unsubscribe();
  };
}
