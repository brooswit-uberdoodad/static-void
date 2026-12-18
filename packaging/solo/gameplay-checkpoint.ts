// Private, synchronous reducer body. Import the existing row types only:
// this adapter registers no schema, reducer, admission route or disconnect hook.
import { ScheduleAt, type InferSchema, type ReducerCtx } from 'spacetimedb/server';
import type hosted from '../hosted/src/index';
import { safe, seed, spawn } from '../hosted/src/grid';
import { equipmentFor, initialEntity, initialPlayerHealth, turnMicros } from '../hosted/src/rules';
import { stageCheckpoint } from './transaction';
import type { Encounter, Scope, Slot } from './slot';

type Context = ReducerCtx<InferSchema<typeof hosted>>;
type Identity = Context['sender'];
type Connection = NonNullable<Context['connectionId']>;
type Binding = {
  scope: Readonly<Scope>;
  database: Identity;
  supervisor: Connection;
  player: Identity; // durable, publisher-authorized gameplay role, never the publisher
  fresh: boolean;
  slot: Slot | undefined;
};

// Read all three ports from private server rows inside the SAME reducer.
// No request-supplied player, connection, checkpoint, lease or gameplay state.
export type Lifecycle = {
  read(): Binding;
  authenticatedPlayer(): {identity: Identity; connection: Connection} | undefined;
  // Compare the same generation and role binding; stage the slot, writer and
  // consumed fresh flag atomically. A throw aborts all gameplay mutations too.
  replace(previous: Binding, next: Slot): boolean;
};

function initialEncounter(): Encounter {
  const unit = initialEntity(spawn);
  if (!unit) throw Error('Solo encounter required');
  return {
    player:{...spawn,health:initialPlayerHealth,loadout:0,actionSeq:0,manualEquipment:false,
      equipment:equipmentFor(0,spawn,unit)},
    entity:{...unit,revision:1},counterPending:false
  };
}

export function stageGameplay(ctx: Context, lifecycle: Lifecycle,
  request: { kind:'create'|'suspend'|'resume'; expected:bigint },
  validEncounter: (state: Encounter)=>boolean) {
  const binding = lifecycle.read();
  const { scope, slot, player:identity } = binding;
  const admitted = lifecycle.authenticatedPlayer();
  const { db, sender, connectionId } = ctx;
  const { roomId } = scope;
  if (!connectionId || !ctx.senderAuth.hasJWT || !binding.supervisor.isEqual(connectionId) ||
      sender.toHexString() !== scope.boundOwner || !binding.database.isEqual(ctx.databaseIdentity) ||
      !admitted || !identity.isEqual(admitted.identity) || identity.isEqual(sender) ||
      admitted.connection.isEqual(connectionId) || binding.fresh !== (slot === undefined) ||
      scope.seed !== seed || db.room.id.find(roomId)?.seed !== seed)
    throw Error('Invalid private Solo binding');

  const actor = db.player.identity.find(identity);
  const owner = db.owner.identity.find(identity);
  const entity = db.entity.roomId.find(roomId);
  const clock = db.entityClock.roomId.find(roomId);
  const counter = db.reaction.roomId.find(roomId);
  const active = slot?.phase === 'active';
  if (db.lastTile.identity.find(identity) ||
      [...db.player.iter()].some(p=>p.roomId===roomId && !identity.isEqual(p.identity)) ||
      (active ? actor?.roomId !== roomId || !owner?.connection.isEqual(admitted.connection) ||
        !entity || (counter && (!clock || !counter.target.isEqual(identity))) ||
        (clock && clock.scheduledAt.tag !== 'Interval')
        : actor || owner || entity || clock || counter))
    throw Error('Inconsistent private Solo room');

  const connection = connectionId.toHexString();
  let staged: Slot | undefined;
  const result = stageCheckpoint({
    authenticatedPeer:()=>({verifiedOwner:sender.toHexString(),connection}),
    context:()=>({...scope,connection,freshProvision:binding.fresh,
      now:ctx.timestamp.microsSinceUnixEpoch,turnMicros,
      validEncounter:s=>safe(s.player.x,s.player.y) && safe(s.entity.x,s.entity.y) && validEncounter(s)}),
    initialEncounter,
    read:()=>({
      slot,
      live:actor && owner && entity ?
        {player:actor,entity,readyAt:owner.readyAt,counterPending:!!counter} : null,
      clock:clock && clock.scheduledAt.tag === 'Interval' && slot ?
        {generation:slot.generation,interval:clock.scheduledAt.value.micros,armedAt:counter?.armedAt ?? null} : null
    }),
    writeSlot(next) { staged=next; return true; },
    replaceLive(live) {
      if (!live) return !!actor && !!owner && !!entity &&
        db.owner.delete(owner) && db.player.delete(actor) && db.entity.delete(entity);
      db.owner.insert({identity,connection:admitted.connection,readyAt:live.readyAt});
      db.player.insert({...live.player,identity,roomId});
      db.entity.insert({...live.entity,roomId});
      return true;
    },
    replaceClock(next) {
      if (counter && !db.reaction.delete(counter)) return false;
      if (clock && !db.entityClock.delete(clock)) return false;
      if (next) {
        db.entityClock.insert({roomId,scheduledId:0n,scheduledAt:ScheduleAt.interval(next.interval)});
        if (next.armedAt !== null)
          db.reaction.insert({roomId,target:identity,armedAt:next.armedAt});
      }
      return true;
    }
  }, {...scope,connection,kind:request.kind,expected:request.expected});
  if (!staged || lifecycle.replace(binding,staged) !== true) throw Error('Solo checkpoint refused');
  return result; // proposed only; actual acknowledgement is the confirmed receipt
}
