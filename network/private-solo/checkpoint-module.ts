// Standalone PRIVATE checkpoint scaffold. Never part of network/hosted.
// Build this file as src/index.ts, not alongside the multiplayer exports.
import { schema, table, t, SenderError } from 'spacetimedb/server';
import { stageCheckpoint, type Transaction } from './transaction';
import type { Encounter } from './slot';

const protocol = 'private-owner-v1';
// Synthetic server-owned encounter only. No client-supplied snapshot or game rules.
const roomId = 'solo', seed = 17, turnMicros = 1_000_000n;
function initialEncounter(): Encounter {
  return {
    player:{x:1,y:2,health:3,loadout:0,equipment:'',manualEquipment:false,actionSeq:0},
    entity:{x:3,y:2,health:3,revision:1}, counterPending:false
  };
}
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
  roomId:t.string(), seed:t.u32(),
  lease:t.string(), generation:t.u64(), writer:t.string(), moduleSha256:t.string(),
  phase:t.string(), state:t.option(encounter), readyAt:t.u64(), recovery:t.u64(),
  // Logical timer intent only; no gameplay reducer or real scheduler in this build.
  interval:t.u64(), armedAt:t.option(t.u64())
});
const db = schema({checkpoint});
export default db;

export const init = db.init(ctx => {
  if (/^0+$/.test(ctx.sender.toHexString())) throw new SenderError('missing publisher');
  ctx.db.checkpoint.insert({
    id:1, publisher:ctx.sender, database:ctx.databaseIdentity, protocol, roomId, seed,
    lease:'', generation:0n, writer:'', moduleSha256:'', phase:'fresh',
    state:undefined, readyAt:0n, recovery:0n, interval:0n, armedAt:undefined
  });
});

export const connected = db.clientConnected(ctx => {
  const row = ctx.db.checkpoint.id.find(1);
  if (!row || !ctx.sender.isEqual(row.publisher)) return;
  if (!ctx.connectionId || !ctx.databaseIdentity.isEqual(row.database) || row.protocol !== protocol ||
      !ctx.senderAuth.hasJWT || row.lease) throw new SenderError('unavailable supervisor');
  ctx.db.checkpoint.id.update({...row,lease:ctx.connectionId.toHexString()});
});

export const disconnected = db.clientDisconnected(ctx => {
  const row = ctx.db.checkpoint.id.find(1);
  if (row && ctx.sender.isEqual(row.publisher) && ctx.connectionId?.toHexString() === row.lease)
    ctx.db.checkpoint.id.update({...row,lease:''});
});

// Only an applied, confirmed SDK read is evidence of a committed generation.
// Do not return any checkpoint or gameplay columns to subscribers.
export const receipt = db.view({public:true}, t.array(t.row('OwnerReceipt', {
  publisher:t.identity(), generation:t.u64(), writer:t.string(),
  protocol:t.string(), database:t.identity(), moduleSha256:t.string()
})), ctx => {
  const row = ctx.db.checkpoint.id.find(1);
  if (!row || row.protocol !== protocol || row.roomId !== roomId || row.seed !== seed ||
      !row.lease || !ctx.sender.isEqual(row.publisher)) return [];
  const { publisher,generation,writer,database,moduleSha256 } = row;
  return [{ publisher,generation,writer,protocol,database,moduleSha256 }];
});

export const transition = db.reducer({
  kind:t.string(), expected:t.u64(), protocol:t.string(), database:t.identity(), moduleSha256:t.string()
}, (ctx, input) => {
  const row = ctx.db.checkpoint.id.find(1);
  const connection = ctx.connectionId?.toHexString();
  if (!row || !connection || !ctx.sender.isEqual(row.publisher) || !ctx.senderAuth.hasJWT ||
      connection !== row.lease) throw new SenderError('not supervisor');
  const { kind, expected, moduleSha256 } = input;
  if (row.protocol !== protocol || input.protocol !== protocol || row.roomId !== roomId || row.seed !== seed ||
      !ctx.databaseIdentity.isEqual(row.database) || !input.database.isEqual(row.database) ||
      !/^[0-9a-f]{64}$/.test(moduleSha256) || /^0+$/.test(moduleSha256) ||
      (kind !== 'create' && kind !== 'suspend' && kind !== 'resume') ||
      expected !== row.generation) throw new SenderError('unsupported or stale checkpoint');

  // The SDK exposes databaseIdentity, not its own deployed bundle digest. Only
  // the authenticated publisher may bind its measured artifact hash at create.
  const fresh = row.phase === 'fresh', active = row.phase === 'active';
  if (fresh) {
    if (kind !== 'create' || expected !== 0n || row.writer || row.moduleSha256 ||
        row.state || row.readyAt || row.recovery || row.interval || row.armedAt !== undefined)
      throw new SenderError('not fresh');
  } else {
    if (!row.state || !expected || moduleSha256 !== row.moduleSha256 ||
        !/^[a-f0-9]{32}$/.test(row.writer) || /^0+$/.test(row.writer))
      throw new SenderError('inconsistent checkpoint');
    if (active) {
      if (row.writer !== connection || row.recovery !== 0n || (!row.interval && row.armedAt !== undefined))
        throw new SenderError('inconsistent active state');
    } else if (row.phase !== 'suspended' || row.readyAt || row.interval || row.armedAt !== undefined)
      throw new SenderError('inconsistent suspended state');
  }

  const boundOwner = row.publisher.toHexString();
  const scope = { boundOwner,moduleSha256,roomId,seed };
  const header = { ...scope,version:1 as const,generation:row.generation };
  const next = {...row};
  const tx: Transaction = {
    authenticatedPeer:()=>({verifiedOwner:ctx.sender.toHexString(),connection}),
    context:()=>({...scope,connection,freshProvision:fresh,now:ctx.timestamp.microsSinceUnixEpoch,
      turnMicros,validEncounter:state=>state.player.x < 10 && state.player.y < 10 &&
        state.entity.x < 10 && state.entity.y < 10}),
    initialEncounter,
    read:()=>({
      slot:fresh ? undefined : active ? {...header,phase:'active',connection:row.writer}
        : {...header,phase:'suspended',saved:row.state!,recovery:row.recovery},
      live:active ? {...row.state!,readyAt:row.readyAt} : null,
      clock:row.interval ? {generation:row.generation,interval:row.interval,armedAt:row.armedAt ?? null} : null
    }),
    writeSlot(slot) {
      next.generation = slot.generation;
      next.phase = slot.phase;
      next.moduleSha256 = slot.moduleSha256;
      next.writer = connection;
      next.recovery = slot.phase === 'suspended' ? slot.recovery : 0n;
      if (slot.phase === 'suspended') next.state = slot.saved;
      return true;
    },
    replaceLive(live) {
      next.readyAt = live?.readyAt ?? 0n;
      if (live) {
        const {player,entity,counterPending} = live;
        next.state = {player,entity,counterPending};
      }
      return true;
    },
    replaceClock(clock) {
      next.interval = clock?.interval ?? 0n;
      next.armedAt = clock?.armedAt ?? undefined;
      return true;
    }
  };
  stageCheckpoint(tx,{...scope,connection,kind,expected});
  ctx.db.checkpoint.id.update(next); // sole write; throw aborts the enclosing reducer
});
