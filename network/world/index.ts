// Opt-in disposable survey module only. No migration of the hosted game.
import {schema, table, t, SenderError, type ReducerCtx} from 'spacetimedb/server';
import {size, maxPlayers, windowFor, reconcile, joinBudget, crossingBudget, blocked} from './survey';

const explorer = table({name:'explorer', public:false}, {
  identity:t.identity().primaryKey(), connection:t.connectionId(), roomId:t.string(),
  x:t.i32(), z:t.i32(), nextStep:t.u64(),
  // Empty only for unsequenced explorers. Never change modes in place.
  joinId:t.string(), processed:t.u32()
});
const row = () => ({key:t.string().primaryKey(),roomId:t.string(),payload:t.string()});
const chunk = table({name:'chunk',public:false},row());
const db = schema({explorer,chunk});
export default db;
type Context = ReducerCtx<typeof db.schemaType>;

// All writes, including eviction, share the position transaction. Two rooms
// times four players times nine rows is the absolute residency limit.
function update(ctx:Context, roomId:string, budget:number) {
  const delta = reconcile(roomId,ctx.db.explorer.iter(),ctx.db.chunk.iter(),budget);
  for (const key of delta.remove) ctx.db.chunk.key.delete(key);
  for (const row of delta.add) ctx.db.chunk.insert(row);
}

function join(ctx:Context, roomId:string, intent:string, sequenced:boolean) {
  const connection = ctx.connectionId;
  if (!connection || (roomId !== 'alpha' && roomId !== 'beta') ||
      (intent !== 'host' && intent !== 'join')) throw new SenderError('Invalid survey');
  const prior = ctx.db.explorer.identity.find(ctx.sender);
  if (prior) {
    if (prior.roomId===roomId && prior.connection.isEqual(connection) &&
        (prior.joinId!=='')===sequenced) return;
    throw new SenderError('Already active');
  }
  const count = [...ctx.db.explorer.iter()].filter(p=>p.roomId===roomId).length;
  if (count >= maxPlayers || (intent==='host') !== (count===0)) throw new SenderError('Unavailable');
  const joinId = sequenced ? ctx.newUuidV4().toString() : '';
  ctx.db.explorer.insert({identity:ctx.sender,connection,roomId,x:0,z:0,nextStep:0n,joinId,processed:0});
  update(ctx,roomId,joinBudget);
}

export const joinRoom = db.reducer({roomId:t.string(),intent:t.string()},
  (ctx,{roomId,intent})=>join(ctx,roomId,intent,false));
export const joinRoomV1 = db.reducer({roomId:t.string(),intent:t.string()},
  (ctx,{roomId,intent})=>join(ctx,roomId,intent,true));

function step(ctx:Context, dx:number, dy:number, input?:{joinId:string,sequence:number}) {
  const p = ctx.db.explorer.identity.find(ctx.sender);
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (!p || !ctx.connectionId || !p.connection.isEqual(ctx.connectionId) ||
      !Number.isInteger(dx) || !Number.isInteger(dy) ||
      Math.abs(dx)+Math.abs(dy)!==1) throw new SenderError('Invalid step');
  if (input ? (!p.joinId || input.joinId!==p.joinId || p.processed===0xffffffff ||
               input.sequence!==p.processed+1) : p.joinId!=='')
    throw new SenderError('Invalid survey sequence');

  // A refused but well-formed V1 input is consumed, not a failed transaction.
  // Only gameplay refusals take this path; storage/catalog errors still abort.
  const processed = input ? input.sequence : p.processed;
  const refuse = (reason:string) => {
    if (!input) throw new SenderError(reason);
    ctx.db.explorer.identity.update({...p,processed});
  };
  if (now<p.nextStep) return refuse('Invalid step');
  const x=p.x+dx, z=p.z+dy;
  // Leave room for the full interest window and overlap halo.
  if (Math.max(Math.abs(x),Math.abs(z)) > 9_999_800) return refuse('Survey limit');
  // The current radius includes every possible owner of a blocking footprint
  // at the next cardinal step, including children over a chunk boundary.
  for (const c of windowFor(p))
    if (blocked(ctx.db.chunk.key.find(c.key)!.payload,x,z)) return refuse('Blocked cell');
  ctx.db.explorer.identity.update({...p,x,z,processed,nextStep:now+100000n});
  if (Math.floor(x/size)!==Math.floor(p.x/size) || Math.floor(z/size)!==Math.floor(p.z/size))
    update(ctx,p.roomId,crossingBudget);
}

export const moveIntent = db.reducer({dx:t.i32(),dy:t.i32()}, (ctx,{dx,dy})=>step(ctx,dx,dy));
export const moveIntentV1 = db.reducer({joinId:t.string(),sequence:t.u32(),dx:t.i32(),dy:t.i32()},
  (ctx,input)=>step(ctx,input.dx,input.dy,input));

export const leave = db.clientDisconnected(ctx=>{
  const p = ctx.db.explorer.identity.find(ctx.sender);
  if (!p || !ctx.connectionId || !p.connection.isEqual(ctx.connectionId)) return;
  ctx.db.explorer.identity.delete(ctx.sender);
  update(ctx,p.roomId,0);
});

export const myChunks = db.view({name:'my_chunks',public:true},t.array(t.row('VisibleChunk',row())),ctx=>{
  const p = ctx.db.explorer.identity.find(ctx.sender);
  if (!p) return [];
  return windowFor(p).map(c=>ctx.db.chunk.key.find(c.key)!);
});

export const myPosition = db.view({name:'my_position',public:true},
  t.array(t.row('SurveyPosition',{roomId:t.string(),x:t.i32(),z:t.i32()})),ctx=>{
    const p = ctx.db.explorer.identity.find(ctx.sender);
    return p ? [{roomId:p.roomId,x:p.x,z:p.z}] : [];
  });

// Views are sender-scoped. Consumers must match the bound connection and join.
export const myPositionV1 = db.view({name:'my_position_v1',public:true},
  t.array(t.row('SurveyPositionV1',{roomId:t.string(),connection:t.connectionId(),
    joinId:t.string(),processed:t.u32(),x:t.i32(),z:t.i32()})),ctx=>{
    const p = ctx.db.explorer.identity.find(ctx.sender);
    if (!p?.joinId) return [];
    const {roomId,connection,joinId,processed,x,z} = p;
    return [{roomId,connection,joinId,processed,x,z}];
  });
