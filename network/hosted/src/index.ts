import { schema, table, t, ScheduleAt, SenderError, type ReducerCtx } from 'spacetimedb/server';
import { seed, availableStart, safe, spawn, step } from './grid';
import * as game from './rules';
import { initialEntity, validLoadout, selectEquipment, equipmentFor, primaryAction, entityStep, turnMicros,
  initialPlayerHealth, counterDamage } from './rules';

const room = table(
  { name: 'room', public: true },
  { id: t.string().primaryKey(), seed: t.u32() }
);

const playerRow = () => ({
  identity: t.identity().primaryKey(), roomId: t.string(), x: t.i32(), y: t.i32(),
  loadout: t.u32(), equipment: t.string(), actionSeq: t.u32().name('action_seq'), health: t.u32(),
  manualEquipment: t.bool().name('manual_equipment')
});
const player = table({name:'player', public:false}, playerRow());

// Keep the server clock and connection ownership out of subscribed rows.
const owner = table({name: 'owner', public: false}, {
  identity: t.identity().primaryKey(), connection: t.connectionId(), readyAt: t.u64()
});
const lastTile = table({name: 'last_tile', public: false}, {
  ...playerRow(), until: t.u64(), readyAt: t.u64()
});
// One interactive entity per room for now. A revision names one observed state.
const entityRow = () => ({
  roomId: t.string().primaryKey(), x: t.i32(), y: t.i32(), health: t.u32(), revision: t.u32()
});
const entity = table({name:'entity', public:false}, entityRow());
const entityClock = table({name:'entity_clock', public:false}, {
  scheduledId:t.u64().primaryKey().autoInc(), scheduledAt:t.scheduleAt(), roomId:t.string().unique()
});
// First eligible hit in server reducer order wins the next turn. Not client writable.
const reaction = table({name:'reaction', public:false}, {
  roomId:t.string().primaryKey(), target:t.identity(), armedAt:t.u64()
});
const db = schema({ room, player, owner, lastTile, entity, entityClock, reaction });
export default db;

// One clock only while a live entity has a live participant. A disconnected
// or downed last player must not leave a periodic job behind.
function syncClock(ctx: ReducerCtx<typeof db.schemaType>, roomId:string) {
  const running = ctx.db.entityClock.roomId.find(roomId);
  const needed = turnMicros > 0n && ctx.db.entity.roomId.find(roomId)?.health &&
    [...ctx.db.player.iter()].some(p => p.roomId === roomId && p.health > 0);
  if (running && !needed) ctx.db.entityClock.roomId.delete(roomId);
  if (!running && needed)
    ctx.db.entityClock.insert({roomId,scheduledId:0n,scheduledAt:ScheduleAt.interval(turnMicros)});
}

export const entityTurn = db.reducer({onSchedule:entityClock}, {clock:entityClock.rowType}, (ctx,{clock}) => {
  if (ctx.connectionId !== null || !ctx.sender.isEqual(ctx.databaseIdentity))
    throw new SenderError('server timer only');
  const {roomId} = clock;
  if (ctx.db.entityClock.roomId.find(roomId)?.scheduledId !== clock.scheduledId) return;
  const current = ctx.db.entity.roomId.find(roomId);
  const players = [...ctx.db.player.iter()].filter(p => p.roomId === roomId);
  if (!current?.health || !players.length) return;
  const pending = ctx.db.reaction.roomId.find(roomId);
  if (pending) {
    if (ctx.timestamp.microsSinceUnixEpoch <= pending.armedAt) return;
    ctx.db.reaction.roomId.delete(roomId);
    const target = ctx.db.player.identity.find(pending.target);
    if (target?.roomId === roomId && target.health && ctx.db.owner.identity.find(target.identity)) {
      const damage = counterDamage(current,target);
      if (damage > 0) {
        const health = Math.max(0,target.health-damage);
        ctx.db.player.identity.update({...target,health});
        if (!health) syncClock(ctx,roomId);
        return; // one reaction or one step, never both
      }
    }
  }
  const dest = entityStep(current,players.filter(p => p.health > 0));
  if (!dest) return;
  const dx = dest.x-current.x, dy = dest.y-current.y;
  if (Math.abs(dx)+Math.abs(dy)!==1 || !step(current,dx,dy) ||
      players.some(p => p.x===dest.x && p.y===dest.y)) return;
  ctx.db.entity.roomId.update({...current,x:dest.x,y:dest.y,revision:current.revision+1});
  for (const p of players) {
    if (!p.health || p.manualEquipment) continue;
    const equipment = equipmentFor(p.loadout,p,dest);
    if (equipment !== p.equipment) ctx.db.player.identity.update({...p,equipment});
  }
});

// Public only as a sender-scoped view: the private authoritative table is
// filtered on the server, never by a client-selected room predicate.
export const playersInMyRoom = db.view(
  { name: 'players_in_my_room', public: true },
  t.array(t.row('PlayerInMyRoom', playerRow())),
  ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return self ? ctx.from.player.where(row => row.roomId.eq(self.roomId)).build() : ctx.from.player.where(row => row.identity.eq(ctx.sender)).build();
  }
);

export const entityInMyRoom = db.view(
  {name:'entity_in_my_room', public:true},
  t.array(t.row('VisibleEntity', entityRow())),
  ctx => {
    const self = ctx.db.player.identity.find(ctx.sender);
    return ctx.from.entity.where(row => row.roomId.eq(self?.roomId ?? '')).build();
  }
);

export const init = db.init(ctx => {
  for (const id of ['alpha', 'beta']) ctx.db.room.insert({ id, seed });
});

export const joinRoom = db.reducer({ roomId: t.string(), intent: t.string() }, (ctx, { roomId, intent }) => {
  const connection = ctx.connectionId;
  if (!connection || !ctx.db.room.id.find(roomId) || !['host','join','resume'].includes(intent))
    throw new SenderError('invalid intent');
  const identity = ctx.sender;
  const lease = ctx.db.owner.identity.find(identity);
  if (lease) {
    if (lease.connection.isEqual(connection) && ctx.db.player.identity.find(identity)?.roomId === roomId) return;
    throw new SenderError('identity already active');
  }
  const active = [...ctx.db.player.iter()].some(p => p.roomId === roomId);
  const saved = ctx.db.lastTile.identity.find(identity);
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const resume = intent === 'resume';
  if (resume ? !saved || saved.roomId !== roomId || saved.until <= now : intent === 'host' ? active : !active)
    throw new SenderError('session unavailable');

  if (intent === 'host') {
    ctx.db.reaction.roomId.delete(roomId);
    for (const row of [...ctx.db.lastTile.iter()]) if (row.roomId === roomId) ctx.db.lastTile.delete(row);
    const old = ctx.db.entity.roomId.find(roomId);
    const next = initialEntity(spawn);
    if (next) {
      if (!safe(next.x,next.y) || (next.x === spawn.x && next.y === spawn.y))
        throw new SenderError('invalid entity spawn');
      const value = {...next,roomId,revision:(old?.revision ?? 0) + 1};
      if (old) ctx.db.entity.roomId.update(value);
      else ctx.db.entity.insert(value);
    }
  }
  if (saved && (intent !== 'host' || saved.roomId !== roomId)) ctx.db.lastTile.delete(saved);
  const obstacle = ctx.db.entity.roomId.find(roomId);
  const point = availableStart(roomId, ctx.db.player.iter(), resume && saved ? saved : undefined,
                               obstacle?.health ? obstacle : undefined);
  if (!point) throw new SenderError('no free spawn in room');
  // A fresh join by the same identity must not reset a live room's selection or sequence.
  const prior = intent !== 'host' && saved?.roomId === roomId && saved.until > now ? saved : undefined;
  ctx.db.owner.insert({identity,connection,readyAt:prior?.readyAt ?? 0n});
  const loadout = prior?.loadout ?? 0;
  const manualEquipment = prior?.manualEquipment ?? false;
  const equipment = prior?.manualEquipment ? prior.equipment : equipmentFor(loadout, point, obstacle ?? undefined);
  ctx.db.player.insert({ identity, roomId, ...point, loadout, equipment, manualEquipment, actionSeq: prior?.actionSeq ?? 0,
    health:prior?.health ?? initialPlayerHealth });
  syncClock(ctx,roomId);
});

// Games can attach a recovery time to a hit. Existing numeric results remain valid.
function effect(result:number | {health:number, cooldownMicros:bigint}) {
  return typeof result === 'number' ? {health:result, cooldownMicros:0n} : result;
}

// Games opt in using their own choice numbers and replay placement. Keep
// identities and other rooms out of the placement hook.
type Tile = {x:number, y:number};
const rules: typeof game & {
  encounterRequest?: (choice:number) => 'recover' | 'next' | undefined
  nextEntity?: (origin:Tile, requester:Tile, occupied:Tile[]) => Tile & {health:number}
} = game;

// One sequence stream per actor. Only zero can trigger a primary action.
export const actionIntent = db.reducer({sequence:t.u32(), choice:t.u32()}, (ctx, {sequence,choice}) => {
  const actor = ctx.db.player.identity.find(ctx.sender);
  const lease = ctx.db.owner.identity.find(ctx.sender);
  if (!actor || !ctx.connectionId || !lease?.connection.isEqual(ctx.connectionId))
    throw new SenderError('not an active player');
  if (sequence !== actor.actionSeq + 1) return;
  const {roomId} = actor;
  const current = ctx.db.entity.roomId.find(roomId);
  if (!current) return;
  const request = choice ? rules.encounterRequest?.(choice) : undefined;
  if (request === 'recover') {
    if (actor.health) return;
    const others = [...ctx.db.player.iter()].filter(p => !p.identity.isEqual(actor.identity));
    const point = availableStart(roomId,others,undefined,current.health ? current : undefined);
    if (!point) return;
    const equipment = actor.manualEquipment ? actor.equipment : equipmentFor(actor.loadout,point,current);
    ctx.db.player.identity.update({...actor,...point,equipment,health:initialPlayerHealth,actionSeq:sequence});
    syncClock(ctx,roomId);
    return;
  }
  if (!actor.health) return;
  if (request === 'next') {
    if (current.health) return;
    const players = [...ctx.db.player.iter()].filter(p => p.roomId === roomId);
    const next = rules.nextEntity
      ? rules.nextEntity(spawn,{x:actor.x,y:actor.y},players.map(({x,y}) => ({x,y})))
      : initialEntity(spawn);
    if (!next?.health || !safe(next.x,next.y)) return;
    const point = availableStart(roomId,players,{roomId,x:next.x,y:next.y});
    if (!point) return;
    // Replace only the defeated entity. Never re-host, heal the room,
    // clear reconnect records or reset anyone's recovery deadline.
    ctx.db.reaction.roomId.delete(roomId);
    ctx.db.entity.roomId.update({...point,roomId,health:next.health,revision:current.revision+1});
    for (const p of players) {
      const actionSeq = p.identity.isEqual(actor.identity) ? sequence : p.actionSeq;
      const equipment = !p.health || p.manualEquipment ? p.equipment : equipmentFor(p.loadout,p,point);
      if (actionSeq !== p.actionSeq || equipment !== p.equipment)
        ctx.db.player.identity.update({...p,equipment,actionSeq});
    }
    syncClock(ctx,roomId);
    return;
  }
  if (!current.health) return;
  if (choice) {
    if (!actor.loadout) {
      if (!validLoadout(choice)) return;
      const equipment = equipmentFor(choice, actor, current);
      ctx.db.player.identity.update({...actor, loadout:choice, equipment, actionSeq:sequence});
    } else {
      const equipment = selectEquipment(actor.loadout, choice);
      if (!equipment || (actor.manualEquipment && equipment === actor.equipment)) return;
      ctx.db.player.identity.update({...actor, equipment, manualEquipment:true, actionSeq:sequence});
    }
    return; // selection never spends or resets attack recovery
  }
  if (!actor.loadout) return;
  // Both movement reducers keep automatic equipment current. Manual choices
  // persist even when out of range; the game resolves misses normally.
  ctx.db.player.identity.update({...actor, actionSeq:sequence});
  const now = ctx.timestamp.microsSinceUnixEpoch;
  if (now < lease.readyAt) return;
  const {health,cooldownMicros} = effect(primaryAction(actor, current));
  if (health === current.health) return;
  if (cooldownMicros > 0n)
    ctx.db.owner.identity.update({...lease,readyAt:now + cooldownMicros});
  ctx.db.entity.roomId.update({...current, health, revision:current.revision + 1});
  if (!health) {
    ctx.db.reaction.roomId.delete(actor.roomId);
    ctx.db.entityClock.roomId.delete(actor.roomId);
  } else if (health < current.health && turnMicros > 0n && counterDamage(current,actor)>0 &&
             !ctx.db.reaction.roomId.find(actor.roomId)) {
    ctx.db.reaction.insert({roomId:actor.roomId,target:actor.identity,armedAt:now});
  }
});

export const moveIntent = db.reducer(
  { dx: t.i32(), dy: t.i32() },
  (ctx, { dx, dy }) => {
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || (dx === 0 && dy === 0))
      throw new SenderError('invalid movement intent');
    const existing = ctx.db.player.identity.find(ctx.sender);
    const lease = ctx.db.owner.identity.find(ctx.sender);
    if (!existing || !ctx.connectionId || !lease?.connection.isEqual(ctx.connectionId)) throw new SenderError('join a room before moving');
    if (!existing.health) return;
    const next = step(existing, dx, dy);
    const obstacle = ctx.db.entity.roomId.find(existing.roomId);
    if (next && obstacle?.health && next.x === obstacle.x && next.y === obstacle.y) return;
    if (next) ctx.db.player.identity.update({ ...existing, ...next, equipment:existing.manualEquipment ?
      existing.equipment : equipmentFor(existing.loadout, next, obstacle ?? undefined) });
  }
);

export const clientDisconnected = db.clientDisconnected(ctx => {
  const existing = ctx.db.player.identity.find(ctx.sender);
  const lease = ctx.db.owner.identity.find(ctx.sender);
  if (!existing || !ctx.connectionId || !lease?.connection.isEqual(ctx.connectionId)) return;
  ctx.db.owner.delete(lease);
  ctx.db.player.delete(existing);
  if (ctx.db.reaction.roomId.find(existing.roomId)?.target.isEqual(ctx.sender))
    ctx.db.reaction.roomId.delete(existing.roomId);
  syncClock(ctx,existing.roomId);
  const now = ctx.timestamp.microsSinceUnixEpoch;
  const rows = [...ctx.db.lastTile.iter()];
  for (const row of rows) if (row.until <= now) ctx.db.lastTile.delete(row);
  const alive = rows.filter(row => row.until > now);
  if (alive.length >= 64)
    ctx.db.lastTile.delete(alive.reduce((a,b) => a.until <= b.until ? a : b));
  ctx.db.lastTile.insert({...existing, until: now + 600_000_000n, readyAt:lease.readyAt});
});
