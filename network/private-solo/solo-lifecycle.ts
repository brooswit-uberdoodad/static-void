// Copied ONLY to the isolated Solo server source tree by compose-solo.mjs.
import { schema, table, t, SenderError, type ReducerCtx, type InferSchema } from 'spacetimedb/server';
import { room, player, owner, lastTile, entity, entityClock, reaction } from './game-tables';
import { seed } from './grid';
import { stageSolo } from './solo-gameplay';
import type { Slot } from '../../private-solo/slot';

const protocol = 'private-owner-v1', roomId = 'alpha';
const encounter = t.object('SoloEncounter', {
  player:t.object('SoloPlayer', {
    x:t.u32(), y:t.u32(), health:t.u32(), loadout:t.u32(), equipment:t.string(),
    manualEquipment:t.bool(), actionSeq:t.u32()
  }),
  entity:t.object('SoloEntity', {x:t.u32(),y:t.u32(),health:t.u32(),revision:t.u32()}),
  counterPending:t.bool()
});
const checkpoint = table({name:'checkpoint',public:false}, {
  id:t.u32().primaryKey(), publisher:t.identity(), database:t.identity(), protocol:t.string(),
  supervisor:t.option(t.connectionId()), actor:t.option(t.identity()), game:t.option(t.connectionId()),
  roomId:t.string(), seed:t.u32(), moduleSha256:t.string(), generation:t.u64(),
  writer:t.string(), phase:t.string(), saved:t.option(encounter), recovery:t.u64()
});
const db = schema({room,player,owner,lastTile,entity,entityClock,reaction,checkpoint});
export default db;
type Ctx = ReducerCtx<InferSchema<typeof db>>;

function current(ctx:Ctx) {
  const row = ctx.db.checkpoint.id.find(1);
  if (!row || row.protocol !== protocol || row.roomId !== roomId || row.seed !== seed ||
      !row.database.isEqual(ctx.databaseIdentity)) throw new SenderError('invalid Solo database');
  return row;
}

export const init = db.init(ctx=>{
  if (/^0+$/.test(ctx.sender.toHexString())) throw new SenderError('missing publisher');
  ctx.db.room.insert({id:roomId,seed});
  ctx.db.checkpoint.insert({id:1,publisher:ctx.sender,database:ctx.databaseIdentity,protocol,
    roomId,seed,supervisor:undefined,actor:undefined,game:undefined,moduleSha256:'',
    generation:0n,phase:'fresh',writer:'',saved:undefined,recovery:0n});
});

export const connected = db.clientConnected(ctx=>{
  const row=current(ctx), connection=ctx.connectionId;
  if (!connection || !ctx.senderAuth.hasJWT) throw new SenderError('authentication required');
  if (ctx.sender.isEqual(row.publisher)) {
    if (row.supervisor) throw new SenderError('supervisor busy');
    ctx.db.checkpoint.id.update({...row,supervisor:connection});
    return;
  }
  if (!row.supervisor || !row.actor?.isEqual(ctx.sender) || row.game)
    throw new SenderError('player unavailable');
  if (row.phase==='active') {
    // Reconnect changes the lease only, never the encounter, cooldown or clock.
    const lease=ctx.db.owner.identity.find(ctx.sender);
    if (!lease || ctx.db.player.identity.find(ctx.sender)?.roomId!==roomId)
      throw new SenderError('missing player');
    ctx.db.owner.identity.update({...lease,connection});
  }
  ctx.db.checkpoint.id.update({...row,game:connection});
});

export const disconnected = db.clientDisconnected(ctx=>{
  const row=current(ctx), connection=ctx.connectionId;
  if (!connection) return;
  if (ctx.sender.isEqual(row.publisher) && row.supervisor?.isEqual(connection))
    ctx.db.checkpoint.id.update({...row,supervisor:undefined});
  else if (row.actor?.isEqual(ctx.sender) && row.game?.isEqual(connection))
    ctx.db.checkpoint.id.update({...row,game:undefined});
});

function publisher(ctx:Ctx) {
  const row=current(ctx);
  if (!ctx.senderAuth.hasJWT || !ctx.connectionId || !row.supervisor?.isEqual(ctx.connectionId) ||
      !row.publisher.isEqual(ctx.sender)) throw new SenderError('not supervisor');
  return row;
}

// The main process provisions the other identity before allowing it to connect.
// Only a public identity fingerprint travels here, never a credential.
export const bindPlayer = db.reducer({actor:t.identity(),moduleSha256:t.string()},(ctx,input)=>{
  const row=publisher(ctx);
  if (row.actor || row.phase!=='fresh' || row.generation!==0n || row.moduleSha256 ||
      input.actor.isEqual(row.publisher) || input.actor.isEqual(row.database) ||
      /^0+$/.test(input.actor.toHexString()) || !/^[a-f0-9]{64}$/.test(input.moduleSha256) ||
      /^0+$/.test(input.moduleSha256)) throw new SenderError('invalid player binding');
  ctx.db.checkpoint.id.update({...row,actor:input.actor,moduleSha256:input.moduleSha256});
});

export const receipt = db.view({public:true}, t.array(t.row('SoloReceipt',{
  publisher:t.identity(),database:t.identity(),protocol:t.string(),moduleSha256:t.string(),
  generation:t.u64(),writer:t.string(),phase:t.string(),actor:t.option(t.identity())
})),ctx=>{
  const row=ctx.db.checkpoint.id.find(1);
  if (!row?.supervisor || !row.publisher.isEqual(ctx.sender) || row.protocol!==protocol ||
      row.roomId!==roomId || row.seed!==seed) return [];
  const {publisher,database,moduleSha256,generation,writer,phase,actor}=row;
  return [{publisher,database,protocol,moduleSha256,generation,writer,phase,actor}];
});

export const transition = db.reducer({
  kind:t.string(),expected:t.u64(),protocol:t.string(),database:t.identity(),moduleSha256:t.string()
},(ctx,input)=>{
  const row=publisher(ctx);
  const {kind,expected}=input;
  const {actor,game,supervisor,database,generation,saved,recovery,moduleSha256}=row;
  if (!actor || !game || !supervisor || !database.isEqual(input.database) ||
      input.protocol!==protocol || !moduleSha256 || input.moduleSha256!==moduleSha256 ||
      expected!==generation || (kind!=='create' && kind!=='suspend' && kind!=='resume'))
    throw new SenderError('unsupported or stale checkpoint');
  const scope={roomId,seed,moduleSha256,boundOwner:row.publisher.toHexString()};
  const connection=supervisor.toHexString();
  const header={...scope,version:1 as const,generation};
  let slot:Slot|undefined;
  if (row.phase==='active' && generation>0n && !saved && !recovery)
    slot={...header,phase:'active',connection};
  else if (row.phase==='suspended' && generation>0n && saved)
    slot={...header,phase:'suspended',saved,recovery};
  else if (row.phase!=='fresh' || generation || saved || recovery || row.writer)
    throw new SenderError('inconsistent checkpoint');

  const binding={scope,database,supervisor,player:actor,fresh:slot===undefined,slot};
  stageSolo(ctx,{
    read:()=>binding,
    authenticatedPlayer:()=>({identity:actor,connection:game}),
    replace(prior,next) {
      // One synchronous SpacetimeDB transaction includes all gameplay rows.
      const live=publisher(ctx);
      if (prior!==binding || live.generation!==expected || !live.actor?.isEqual(actor) ||
          !live.game?.isEqual(game) || live.moduleSha256!==moduleSha256) return false;
      ctx.db.checkpoint.id.update({...live,generation:next.generation,writer:connection,
        phase:next.phase,saved:next.phase==='suspended'?next.saved:undefined,
        recovery:next.phase==='suspended'?next.recovery:0n});
      return true;
    }
  },{kind,expected});
});

// Called only by the private copies of the unchanged gameplay bodies.
export function allowGame(ctx:Ctx) {
  const row=current(ctx);
  if (!ctx.connectionId || !ctx.senderAuth.hasJWT || !row.supervisor || row.phase!=='active' ||
      !row.game?.isEqual(ctx.connectionId) || !row.actor?.isEqual(ctx.sender))
    throw new SenderError('not active Solo player');
}
export function running(ctx:Ctx) {
  const row=current(ctx);
  return row.phase==='active' && !!row.game && !!row.supervisor;
}
