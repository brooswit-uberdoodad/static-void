// Compile beside the generated SDK bindings, not into the server module.
// Caller owns the authenticated connection and Unity instance, never an endpoint here.
import type {DbConnection} from './index';

type Send = (method:'ApplyWindow'|'ClearWorld', json:string)=>void;
// report, if given, gets one line whenever the outcome changes (for a console).
export function observe(conn:DbConnection, send:Send, report?:(line:string)=>void) {
  const {myChunks:chunks,myPosition:positions} = conn.db;
  let closed = false, queued = false, applied = false, last = '';
  const note = (line:string) => { if (line !== last) { last = line; report?.(line); } };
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
        note(`world window incomplete: ${self ? 'position '+self.x+','+self.z : 'no position'}, ${rows.length} of 9 chunks` +
          (self && rows.some(c=>c.roomId!==self.roomId) ? ', some from another room' : ''));
        send('ClearWorld','');
        return;
      }
      note('world window sent: 9 chunks');
      send('ApplyWindow', JSON.stringify({
        roomId:self.roomId,x:self.x,z:self.z,chunks:rows.map(row=>JSON.parse(row.payload))
      }));
    });
  };
  chunks.onInsert(refresh); chunks.onDelete(refresh); chunks.onUpdate(refresh);
  positions.onInsert(refresh); positions.onDelete(refresh);
  const sub = conn.subscriptionBuilder().onApplied(()=>{applied=true;note('world subscription applied');refresh()})
    .onError(error=>{ if (!closed) { applied=false; note('world subscription failed: '+String((error as {event?:unknown})?.event ?? error)); send('ClearWorld',''); } })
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
