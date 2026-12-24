// Compiled beside the world server's generated client (network/world/build.sh
// writes it to <build>/client with observe.ts); tools/build-network-overlay.mjs
// puts the two together. No bindings are committed here.
import { DbConnection, type SubscriptionHandle } from './index';
import { observe } from './observe';

type UnityCallbacks = {
  gameObject: string;
  uri: string;
  database: string;
  pageTemplate?: string;
  onlineAction?: 'host' | 'join' | 'playtest';
  onDisconnected?: () => void;
  onConnected: (info: { identity: string }) => void;
  onSnapshot: (snapshot: { roomId: string; players: unknown[]; entities: unknown[] }) => void;
  // Where everyone in the room stands between cells, and my last applied walk input.
  onMotion?: (frame: { roomId: string; rows: unknown[] }) => void;
  // Shots in flight in the room (arrows): StaticVoidRoomSession.ApplyShots.
  onShots?: (frame: { roomId: string; rows: unknown[] }) => void;
  // NPCs the world pack's spawn lists placed in the room's resident chunks.
  onNpcs?: (frame: { roomId: string; rows: unknown[]; creature?: unknown }) => void;
  // The streamed terrain around this player: StreamedWorld.ApplyWindow / ClearWorld.
  onWindow?: (frame: string) => void;
  onClearWorld?: () => void;
  // Items lying in the room or worn by anyone in it, my own backpack, and
  // every player's weapon stance (active kit, drawn, grip, hands free).
  onItems?: (frame: { roomId: string; items: unknown[]; stances: unknown[] }) => void;
  // Hit reactions in the room (flinch, stagger, knockdown):
  // StaticVoidRoomSession.ApplyHits. seq goes up with each new or harder one.
  // initial: the subscription's first frame, where things stand (not new).
  onHits?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  // Each player's latest confirmed melee swing (side, arc, where it stopped):
  // StaticVoidRoomSession.ApplySwings. seq goes up with each swing; initial as
  // for onHits.
  onSwings?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  // Each player's latest melee strike their raised shield took (who struck,
  // the swing it was, where from): StaticVoidRoomSession.ApplyBlocks. seq goes
  // up with each block; initial as for onHits.
  onBlocks?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  // Who each player's latest swing met and how it went (hit, kill, blocked):
  // StaticVoidRoomSession.ApplyStrikes. Rows carry the swing's seq; initial as
  // for onHits.
  onStrikes?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  // Each fighter's current or latest telegraphed melee attack (a player's
  // wind-up, hold and release, or the room creature's tell): phase windup,
  // release, strike or cancel, the server's wait before it begins (delay, µs)
  // and its wind-up (µs): StaticVoidRoomSession.ApplyAttacks. initial as for
  // onHits.
  onAttacks?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  // Each character's latest gear change (draw, stow, swap, equip, unequip,
  // move), the item, what it took the place of and how long its hands are busy
  // with it (µs): StaticVoidRoomSession.ApplyGear. seq goes up with each;
  // initial as for onAttacks.
  onGear?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  // Each character's latest two melee attacks as they are let go, landed or
  // not: part (main, off, kick, shield or mount), weapon, and outcome ('' while
  // it flies, then hit, kill, blocked, wall or miss):
  // StaticVoidRoomSession.ApplyBlows. initial as for onAttacks.
  onBlows?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  // Every weapon's swing timing, from the world's item data: wind-up, active
  // cut and recovery (µs) by the weapon name swing rows carry ('*' the
  // default, '' the room creature): StaticVoidRoomSession.ApplyMeleeTimings.
  onMeleeTimings?: (frame: { rows: unknown[] }) => void;
  // How sprinting works in this world (the game's rules): speed in cells per
  // second and recovery (µs), and whether it builds up and the player's skills
  // for it, one row or none: StaticVoidRoomSession.ApplySprint.
  onSprint?: (frame: { rows: unknown[] }) => void;
  // How players wallrun in this world (the game's rules): seconds and damper,
  // and how they leap off a wall (0 each where they don't), one row or none: StaticVoidRoomSession.ApplyWallrun.
  onWallrun?: (frame: { rows: unknown[] }) => void;
  // How long players feather for in this world (the game's skills): seconds,
  // one row or none: StaticVoidRoomSession.ApplyFeather.
  onFeather?: (frame: { rows: unknown[] }) => void;
  // What a landing takes in this world (the game's fall rule): safe, full,
  // damage and curve, one row or none: StaticVoidRoomSession.ApplyFall.
  onFall?: (frame: { rows: unknown[] }) => void;
  // What this player has in hand that has to be loaded, if anything: the weapon,
  // the part of their speed they walk at meanwhile, how long it takes and its
  // recovery after a shot (µs), and whether it is being loaded or is loaded, one
  // row or none: StaticVoidRoomSession.ApplyLoading.
  onLoading?: (frame: { rows: unknown[] }) => void;
  // Using items (uses.ts), each on a subscription of its own, whole each time:
  // the charges missing from what this player carries (none listed: full), how
  // their latest request to use something went and the server's time then, each
  // character's latest use, what everybody has for a while, the traps they know
  // of, the areas on the ground, and who is tied to whom. Ids are decimal strings, '' for an item that
  // isn't this player's to know; times are microseconds.
  onCharges?: (frame: { roomId: string; rows: unknown[] }) => void;
  onUseAnswer?: (frame: { roomId: string; now: number; sequence: number; answer: string }) => void;
  onUses?: (frame: { roomId: string; rows: unknown[]; initial: boolean }) => void;
  onConditions?: (frame: { roomId: string; rows: unknown[] }) => void;
  // The NPCs in their room that are somebody's likeness, and whose.
  onLikenesses?: (frame: { roomId: string; rows: unknown[] }) => void;
  onTraps?: (frame: { roomId: string; rows: unknown[] }) => void;
  onFields?: (frame: { roomId: string; rows: unknown[] }) => void;
  onTies?: (frame: { roomId: string; rows: unknown[] }) => void;
  // The kinds of ridable in this world and the ones near this player
  // (ridables.ts): StaticVoidRoomSession.ApplyRidables. Whole each time.
  onRidables?: (frame: { roomId: string; kinds: unknown[]; rows: unknown[] }) => void;
  // Distant land: this player's view (seed, cells, most, tiles), the keys of
  // every coarse square now in it and the squares not sent before, as JSON:
  // StaticVoidRoomSession.ApplyLand. A few squares a frame when there are many.
  onLand?: (frame: string) => void;
  // The towns in that view, as plain boxes of what stands in them: the keys of
  // every work, and those that are new or look different now, as JSON:
  // StaticVoidRoomSession.ApplyDistantWorks. A few a frame when there are many.
  onDistantWorks?: (frame: string) => void;
  // Towns: how each town of the room is doing, the keys of every work (a road,
  // a building, a piece of a wall) near this player, the blueprints not sent
  // before, each section of one whose blocks changed, and every stump near, as
  // JSON: StaticVoidRoomSession.ApplyTowns. A few works a frame when there are many.
  onTowns?: (frame: string) => void;
  // What this player could buy and sell with whoever they are dealing with, each
  // at its price now or with why not: StaticVoidRoomSession.ApplyTrade. All of
  // it each time, and no lines when they are dealing with nobody.
  onTrade?: (frame: { lines: unknown[] }) => void;
  onError: (error: unknown) => void;
};

type Session = {
  connection: DbConnection;
  roomId: string;
  subscription?: SubscriptionHandle;
  // Optional: a world server from before continuous walking has no motion view.
  motion?: SubscriptionHandle;
  // Optional: a world server from before spawn lists has no NPC view.
  npcs?: SubscriptionHandle;
  // Optional too: a world server from before NPCs could walk has no such view.
  npcMotion?: SubscriptionHandle;
  // Optional too: a world server from before movement sounds doesn't say how they move.
  npcMoves?: SubscriptionHandle;
  npcKits?: SubscriptionHandle;
  // Optional too: a world server from before items has no item views.
  items?: SubscriptionHandle;
  // Optional too: a world server from before shooting has no shots view.
  shots?: SubscriptionHandle;
  // Optional too: a world server from before hit reactions has no hit view.
  hits?: SubscriptionHandle;
  // Optional too: a world server from before the melee sweep has no swing view.
  swings?: SubscriptionHandle;
  // Optional too: a world server from before melee blocking has no block view.
  blocks?: SubscriptionHandle;
  // Optional too: a world server from before strike rows has no strike view.
  strikes?: SubscriptionHandle;
  // Optional too: a world server from before telegraphed melee has no attack view.
  attacks?: SubscriptionHandle;
  // Optional too: a world server from before gear changes has no such view.
  gear?: SubscriptionHandle;
  // Optional too: a world server from before blows has no such view.
  blows?: SubscriptionHandle;
  // Optional: a world server from before swing timings has no timing view.
  timings?: SubscriptionHandle;
  sprint?: SubscriptionHandle;
  sprintSkills?: SubscriptionHandle;
  momentum?: SubscriptionHandle;
  wallrun?: SubscriptionHandle;
  walljump?: SubscriptionHandle;
  wallride?: SubscriptionHandle;
  feather?: SubscriptionHandle;
  feathers?: SubscriptionHandle;
  fall?: SubscriptionHandle;
  loading?: SubscriptionHandle;
  // By view: a world server from before usable items has none of them.
  using?: Map<string, SubscriptionHandle>;
  usingWatched?: Set<string>;
  usingQueued?: Set<string>;
  usingInitial?: Set<string>;
  ridables?: SubscriptionHandle;
  // Optional too: a world server from before distant land has no such views.
  land?: SubscriptionHandle;
  landSent?: Set<string>;
  landTimer?: ReturnType<typeof setTimeout>;
  stopLand?: () => void;
  // Optional too: a world server from before distant towns has no such view.
  distantWorks?: SubscriptionHandle;
  distantWorksSent?: Map<string, string>;
  distantWorksTimer?: ReturnType<typeof setTimeout>;
  stopDistantWorks?: () => void;
  // Optional too: a world server from before towns has no such views.
  towns?: SubscriptionHandle;
  worksSent?: Map<string, { blueprint: string; sections: Map<number, string> }>;
  townsTimer?: ReturnType<typeof setTimeout>;
  townsQueued?: boolean;
  stopTowns?: () => void;
  townsLater?: { handle?: SubscriptionHandle; stop?: () => void }[];
  stopWindow?: () => void;
  callbacks: UnityCallbacks;
  watched?: boolean;
  motionQueued?: boolean;
  npcsQueued?: boolean;
  itemsQueued?: boolean;
  itemsWatched?: boolean;
  trade?: { handle?: SubscriptionHandle; stop?: () => void; queued?: boolean };
  // How many units each item is of that is some of a resource: came later than items.
  stacks?: { handle?: SubscriptionHandle; stop?: () => void }[];
  shotsQueued?: boolean;
  hitsQueued?: boolean;
  hitsWatched?: boolean;
  hitsInitial?: boolean;
  swingsQueued?: boolean;
  // This player's row is in roomId (enter).
  inside?: boolean;
  swingsWatched?: boolean;
  swingsInitial?: boolean;
  blocksQueued?: boolean;
  blocksWatched?: boolean;
  blocksInitial?: boolean;
  strikesQueued?: boolean;
  strikesWatched?: boolean;
  strikesInitial?: boolean;
  attacksQueued?: boolean;
  attacksWatched?: boolean;
  attacksInitial?: boolean;
  gearQueued?: boolean;
  gearWatched?: boolean;
  gearInitial?: boolean;
  blowsQueued?: boolean;
  blowsWatched?: boolean;
  blowsInitial?: boolean;
  timingsWatched?: boolean;
  sprintWatched?: boolean;
  sprintSkillsWatched?: boolean;
  momentumWatched?: boolean;
  wallrunWatched?: boolean;
  walljumpWatched?: boolean;
  wallrideWatched?: boolean;
  featherWatched?: boolean;
  feathersWatched?: boolean;
  fallWatched?: boolean;
  loadingWatched?: boolean;
  loadingQueued?: boolean;
  ridablesWatched?: boolean;
  ridablesQueued?: boolean;
  live: () => boolean;
  identity: string;
  ready?: (kind: 'movement' | 'action') => boolean;
  resumed: boolean;
  // This page was reloaded by "Play in this tab": take the player over from
  // another live connection of theirs instead of resuming beside it.
  takeover?: boolean;
  joined: () => void;
  rejected: (error: unknown) => void;
};

const identityText = (value: unknown) => typeof value === 'string' ? value : String((value as { toHexString?: () => string })?.toHexString?.() ?? value);

function emit(session: Session) {
  if (!session.live()) return;
  enter(session);
  const players = [...session.connection.db.playersInMyRoom.iter()].map(row => ({
    identity: identityText(row.identity), roomId: row.roomId, x: row.x, z: row.z,
    loadout: row.loadout, equipment: row.equipment, manualEquipment: row.manualEquipment,
    actionSeq: row.actionSeq, health: row.health,
  }));
  const entities = [...session.connection.db.entityInMyRoom.iter()].map(row => ({
    roomId: row.roomId, x: row.x, z: row.z, health: row.health, revision: row.revision,
  }));
  session.callbacks.onSnapshot({ roomId: session.roomId, players, entities });
}

// The subscriptions are up before the join is, so a room's standing swings,
// strikes, attacks, gear changes and blows arrive with this player's own row, as inserts. They
// happened before it came in: the frame each stream sends for that transaction
// (even an empty one, so the next swing is new) is initial, like a
// subscription's first.
function enter(session: Session) {
  const inside = [...session.connection.db.playersInMyRoom.iter()].some(row =>
    row.roomId === session.roomId && identityText(row.identity) === session.identity);
  if (inside && !session.inside) {
    session.swingsInitial = session.strikesInitial = session.attacksInitial = session.gearInitial = session.blowsInitial = true;
    emitSwings(session); emitStrikes(session); emitAttacks(session); emitGear(session); emitBlows(session);
  }
  session.inside = inside;
}

// Motion rows change on every walk tick. Send one frame per committed
// transaction, not one per row event.
function emitMotion(session: Session) {
  if (!session.live() || session.motionQueued || !session.callbacks.onMotion) return;
  session.motionQueued = true;
  queueMicrotask(() => {
    session.motionQueued = false;
    if (!session.live()) return;
    const rides = ridesIn(session), feathers = feathersIn(session);
    const rows = [...session.connection.db.motionInMyRoom.iter()].map(row => ({
      identity: identityText(row.identity), roomId: row.roomId, x: row.x, z: row.z,
      y: row.y ?? 0, sequence: row.sequence, jump: row.jump,
      vy: row.vy ?? 0, crouch: row.crouch ?? false, grip: row.grip ?? 0,
      wallran: identityText(row.identity) === session.identity ? wallran(session) : 0,
      kick: identityText(row.identity) === session.identity ? kicked(session) : 0,
      ...rides('player:' + identityText(row.identity)),
      feathered: identityText(row.identity) === session.identity ? feathered(session) : feathers('player:' + identityText(row.identity)),
      ...identityText(row.identity) === session.identity ? rushed(session) : { pace: 0, way: 0, speed: 0, course: 0 },
    }));
    session.callbacks.onMotion?.({ roomId: session.roomId, rows });
  });
}

// Item rows change together in one transaction (a pick up moves one row and
// changes a stance). Send one frame per transaction. Ids are u64: strings for Unity.
function emitItems(session: Session) {
  if (!session.live() || session.itemsQueued || !session.callbacks.onItems) return;
  session.itemsQueued = true;
  queueMicrotask(() => {
    session.itemsQueued = false;
    if (!session.live()) return;
    const { itemsInMyRoom, myBackpack, stanceInMyRoom } = session.connection.db;
    const seen = new Set<string>();
    const items: unknown[] = [];
    // amount: how many units of a resource it is, 0 for what is one piece of its own.
    const amounts = new Map(stackTables(session).flatMap(([table]) => [...table.iter()]).map(row => [String(row.id), row.amount]));
    for (const row of [...itemsInMyRoom.iter(), ...myBackpack.iter()]) {
      const id = String(row.id);
      if (seen.has(id)) continue;
      seen.add(id);
      items.push({ id, roomId: row.roomId, def: row.def, owner: row.owner, slot: row.slot, x: row.x, z: row.z, amount: amounts.get(id) ?? 0 });
    }
    const stances = [...stanceInMyRoom.iter()].map(row => ({
      identity: identityText(row.identity), roomId: row.roomId, activeKit: row.activeKit, drawn: row.drawn,
      gripMask: row.gripMask, twoHanded: row.twoHanded, handsFree: row.handsFree,
      blocking: (row as { blocking?: boolean }).blocking ?? false,
    }));
    session.callbacks.onItems?.({ roomId: session.roomId, items, stances });
  });
}

type StackRow = { id: bigint; roomId: string; amount: number };
type StackTable = LandTable<StackRow> & { onUpdate?(f: () => void): void; removeOnUpdate?(f: () => void): void };
// The views with what each item is some of, and their names; none from a build from before them.
function stackTables(session: Session): [StackTable, string][] {
  const db = session.connection.db as unknown as { stacksInMyRoom?: StackTable; myStacks?: StackTable };
  return db.stacksInMyRoom && db.myStacks ? [[db.stacksInMyRoom, 'stacks_in_my_room'], [db.myStacks, 'my_stacks']] : [];
}
// On a query set of its own: a world server without the views fails only this, and every item is one piece.
function subscribeStacks(session: Session, current: () => boolean) {
  const tables = stackTables(session);
  if (!tables.length) return;
  const changed = () => emitItems(session), later: { handle?: SubscriptionHandle; stop?: () => void } = {};
  session.stacks = [later];
  try {
    later.handle = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current() || later.stop || !session.stacks?.includes(later)) return;
        for (const [table] of tables) { table.onInsert(changed); table.onDelete(changed); table.onUpdate?.(changed); }
        later.stop = () => { for (const [table] of tables) { table.removeOnInsert(changed); table.removeOnDelete(changed); table.removeOnUpdate?.(changed); } };
        changed();
      })
      .onError(() => { /* older world server: no stacks */ })
      .subscribe(tables.map(([, view]) => 'SELECT * FROM ' + view));
  } catch { session.stacks = undefined; }
}

function unsubscribeItems(session?: Session) {
  for (const { handle, stop } of session?.stacks ?? []) {
    stop?.();
    try { if (handle && !handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
  }
  if (session) session.stacks = undefined;
  const handle = session?.items;
  if (!session || !handle) return;
  session.items = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that shows items (onItems), and on its own subscription, so a
// world server without the item views fails only this query set.
function subscribeItems(session: Session, current: () => boolean) {
  unsubscribeItems(session);
  if (!session.callbacks.onItems) return;
  try {
    session.items = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.itemsWatched) {
          session.itemsWatched = true;
          const { itemsInMyRoom, myBackpack, stanceInMyRoom } = session.connection.db;
          const changed = () => emitItems(session);
          for (const table of [itemsInMyRoom, myBackpack, stanceInMyRoom]) {
            table.onInsert(changed);
            table.onDelete(changed);
            table.onUpdate?.(changed);
          }
        }
        emitItems(session);
      })
      .onError(() => { /* older world server: no items */ })
      .subscribe(['SELECT * FROM items_in_my_room', 'SELECT * FROM my_backpack', 'SELECT * FROM stance_in_my_room']);
  } catch { session.items = undefined; }
  subscribeStacks(session, current);
}

// The world server refuses an item request it can't honour (out of reach, a
// slot the item doesn't fit) by doing nothing. Only a failed call ends the session.
function itemCall(sessions: Map<string, Session>, gameObject: string, send: (session: Session) => Promise<void>) {
  const session = sessions.get(gameObject); if (!session?.ready?.('action') || !session.callbacks.onItems) return;
  send(session).catch(error => {
    if (error instanceof Error && error.name === 'SenderError') return;
    if (sessions.get(gameObject) === session) session.callbacks.onError('Room intent rejected');
  });
}

// Unity sends item ids as decimal strings.
const itemId = (id: string) => /^[1-9][0-9]{0,19}$/.test(id) ? BigInt(id) : undefined;

// Shots in flight: one frame per committed transaction, as for motion. Ids
// and times go to Unity as text and numbers (JSON has no 64-bit integers).
function emitShots(session: Session) {
  if (!session.live() || session.shotsQueued || !session.callbacks.onShots) return;
  session.shotsQueued = true;
  queueMicrotask(() => {
    session.shotsQueued = false;
    if (!session.live()) return;
    const rows = [...session.connection.db.projectilesInMyRoom.iter()].map(row => ({
      id: String(row.id), owner: identityText(row.owner), roomId: row.roomId, kind: row.kind,
      x: row.x, y: row.y, z: row.z, vx: row.vx, vy: row.vy, vz: row.vz, gravity: row.gravity,
      stopped: Number(row.stopped), stuck: row.stuck, hits: row.hits, until: Number(row.until ?? 0n),
    }));
    session.callbacks.onShots?.({ roomId: session.roomId, rows });
  });
}

// Hit reactions: one frame per committed transaction. Durations go to Unity
// as numbers of microseconds (JSON has no 64-bit integers).
function emitHits(session: Session) {
  if (!session.live() || session.hitsQueued || !session.callbacks.onHits) return;
  session.hitsQueued = true;
  queueMicrotask(() => {
    session.hitsQueued = false;
    const table = session.connection.db.hitStatesInMyRoom;
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      key: row.key, roomId: row.roomId, target: row.target, who: row.who, by: row.by, state: row.state,
      cause: row.cause, seq: row.seq, duration: Number(row.duration), fromX: row.fromX, fromZ: row.fromZ,
    }));
    const initial = !!session.hitsInitial;
    session.hitsInitial = false;
    session.callbacks.onHits?.({ roomId: session.roomId, rows, initial });
  });
}

// Only for a game that shows reactions (onHits), on its own subscription, so
// a world server without the view fails only this query set.
function unsubscribeHits(session?: Session) {
  const handle = session?.hits;
  if (!session || !handle) return;
  session.hits = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeHits(session: Session, current: () => boolean) {
  unsubscribeHits(session);
  if (!session.callbacks.onHits || !session.connection.db?.hitStatesInMyRoom) return;
  try {
    session.hits = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.hitsWatched) {
          session.hitsWatched = true;
          const table = session.connection.db.hitStatesInMyRoom;
          const changed = () => emitHits(session);
          table.onInsert(changed);
          table.onDelete(changed);
          table.onUpdate?.(changed);
        }
        session.hitsInitial = true;
        emitHits(session);
      })
      .onError(() => { /* older world server: no hit reactions */ })
      .subscribe(['SELECT * FROM hit_states_in_my_room']);
  } catch { session.hits = undefined; }
}

// Melee swings: one frame per committed transaction, like hit reactions.
function emitSwings(session: Session) {
  if (!session.live() || session.swingsQueued || !session.callbacks.onSwings) return;
  session.swingsQueued = true;
  queueMicrotask(() => {
    session.swingsQueued = false;
    const table = session.connection.db.swingsInMyRoom;
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      identity: identityText(row.identity), roomId: row.roomId, seq: row.seq, side: row.side, arc: row.arc,
      stop: row.stop, reason: row.reason, fx: row.fx, fz: row.fz, hits: row.hits, weapon: row.weapon,
    }));
    const initial = !!session.swingsInitial;
    session.swingsInitial = false;
    session.callbacks.onSwings?.({ roomId: session.roomId, rows, initial });
  });
}

function unsubscribeSwings(session?: Session) {
  const handle = session?.swings;
  if (!session || !handle) return;
  session.swings = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that draws swings (onSwings), on its own subscription.
function subscribeSwings(session: Session, current: () => boolean) {
  unsubscribeSwings(session);
  if (!session.callbacks.onSwings || !session.connection.db?.swingsInMyRoom) return;
  try {
    session.swings = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.swingsWatched) {
          session.swingsWatched = true;
          const table = session.connection.db.swingsInMyRoom;
          const changed = () => emitSwings(session);
          table.onInsert(changed);
          table.onDelete(changed);
          table.onUpdate?.(changed);
        }
        session.swingsInitial = true;
        emitSwings(session);
      })
      .onError(() => { /* older world server: no melee sweep */ })
      .subscribe(['SELECT * FROM swings_in_my_room']);
  } catch { session.swings = undefined; }
}

// Blocked strikes: one frame per committed transaction, like swings.
type BlockRow = { identity: unknown; roomId: string; seq: number; by: string; cause: string; swing: number; fromX: number; fromZ: number };
type BlockTable = { iter(): Iterable<BlockRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const blockTable = (session: Session) => (session.connection.db as unknown as { blocksInMyRoom?: BlockTable }).blocksInMyRoom;
function emitBlocks(session: Session) {
  if (!session.live() || session.blocksQueued || !session.callbacks.onBlocks) return;
  session.blocksQueued = true;
  queueMicrotask(() => {
    session.blocksQueued = false;
    const table = blockTable(session);
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      identity: identityText(row.identity), roomId: row.roomId, seq: row.seq,
      by: row.by, cause: row.cause, swing: row.swing, fromX: row.fromX, fromZ: row.fromZ,
    }));
    const initial = !!session.blocksInitial;
    session.blocksInitial = false;
    session.callbacks.onBlocks?.({ roomId: session.roomId, rows, initial });
  });
}

function unsubscribeBlocks(session?: Session) {
  const handle = session?.blocks;
  if (!session || !handle) return;
  session.blocks = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Who swings met: one frame per committed transaction, like swings.
type StrikeRow = { id: string; roomId: string; by: string; swing: number; place: number; target: string; outcome: string; x: number; z: number; y?: number };
type StrikeTable = { iter(): Iterable<StrikeRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const strikeTable = (session: Session) => (session.connection.db as unknown as { strikesInMyRoom?: StrikeTable }).strikesInMyRoom;
function emitStrikes(session: Session) {
  if (!session.live() || session.strikesQueued || !session.callbacks.onStrikes) return;
  session.strikesQueued = true;
  queueMicrotask(() => {
    session.strikesQueued = false;
    const table = strikeTable(session);
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      roomId: row.roomId, by: row.by, swing: row.swing, place: row.place,
      target: row.target, outcome: row.outcome, x: row.x, z: row.z, y: row.y ?? 0,
    }));
    const initial = !!session.strikesInitial;
    session.strikesInitial = false;
    session.callbacks.onStrikes?.({ roomId: session.roomId, rows, initial });
  });
}

function unsubscribeStrikes(session?: Session) {
  const handle = session?.strikes;
  if (!session || !handle) return;
  session.strikes = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that shows strikes (onStrikes), on its own subscription.
function subscribeStrikes(session: Session, current: () => boolean) {
  unsubscribeStrikes(session);
  if (!session.callbacks.onStrikes || !strikeTable(session)) return;
  try {
    session.strikes = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        const table = strikeTable(session);
        if (!session.strikesWatched && table) {
          session.strikesWatched = true;
          const changed = () => emitStrikes(session);
          table.onInsert(changed);
          table.onDelete(changed);
          table.onUpdate?.(changed);
        }
        session.strikesInitial = true;
        emitStrikes(session);
      })
      .onError(() => { /* older world server: no strike rows */ })
      .subscribe(['SELECT * FROM strikes_in_my_room']);
  } catch { session.strikes = undefined; }
}

// Telegraphed melee: one frame per committed transaction, like swings.
type AttackRow = { key: string; roomId: string; target: string; who: string; seq: number; phase: string; delay: bigint | number; windup: bigint | number; weapon: string; side: string; arc: number };
type AttackTable = { iter(): Iterable<AttackRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const attackTable = (session: Session) => (session.connection.db as unknown as { attacksInMyRoom?: AttackTable }).attacksInMyRoom;
function emitAttacks(session: Session) {
  if (!session.live() || session.attacksQueued || !session.callbacks.onAttacks) return;
  session.attacksQueued = true;
  queueMicrotask(() => {
    session.attacksQueued = false;
    const table = attackTable(session);
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      key: row.key, roomId: row.roomId, target: row.target, who: row.who, seq: row.seq,
      phase: row.phase, delay: Number(row.delay), windup: Number(row.windup),
      weapon: row.weapon, side: row.side, arc: row.arc,
    }));
    const initial = !!session.attacksInitial;
    session.attacksInitial = false;
    session.callbacks.onAttacks?.({ roomId: session.roomId, rows, initial });
  });
}

function unsubscribeAttacks(session?: Session) {
  const handle = session?.attacks;
  if (!session || !handle) return;
  session.attacks = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that shows attacks (onAttacks), on its own subscription.
function subscribeAttacks(session: Session, current: () => boolean) {
  unsubscribeAttacks(session);
  if (!session.callbacks.onAttacks || !attackTable(session)) return;
  try {
    session.attacks = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        const table = attackTable(session);
        if (!session.attacksWatched && table) {
          session.attacksWatched = true;
          const changed = () => emitAttacks(session);
          table.onInsert(changed);
          table.onDelete(changed);
          table.onUpdate?.(changed);
        }
        session.attacksInitial = true;
        emitAttacks(session);
      })
      .onError(() => { /* older world server: no attack rows */ })
      .subscribe(['SELECT * FROM attacks_in_my_room']);
  } catch { session.attacks = undefined; }
}

// Gear changes: one frame per committed transaction, like attacks.
type GearRow = { key: string; roomId: string; target: string; who: string; seq: number; kind: string; item: string; other: string; takes: bigint | number };
type GearTable = { iter(): Iterable<GearRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const gearTable = (session: Session) => (session.connection.db as unknown as { gearInMyRoom?: GearTable }).gearInMyRoom;
function emitGear(session: Session) {
  if (!session.live() || session.gearQueued || !session.callbacks.onGear) return;
  session.gearQueued = true;
  queueMicrotask(() => {
    session.gearQueued = false;
    const table = gearTable(session);
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      key: row.key, roomId: row.roomId, target: row.target, who: row.who, seq: row.seq,
      kind: row.kind, item: row.item, other: row.other, takes: Number(row.takes),
    }));
    const initial = !!session.gearInitial;
    session.gearInitial = false;
    session.callbacks.onGear?.({ roomId: session.roomId, rows, initial });
  });
}

function unsubscribeGear(session?: Session) {
  const handle = session?.gear;
  if (!session || !handle) return;
  session.gear = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that shows gear changes (onGear), on its own subscription.
function subscribeGear(session: Session, current: () => boolean) {
  unsubscribeGear(session);
  if (!session.callbacks.onGear || !gearTable(session)) return;
  try {
    session.gear = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        const table = gearTable(session);
        if (!session.gearWatched && table) {
          session.gearWatched = true;
          const changed = () => emitGear(session);
          table.onInsert(changed);
          table.onDelete(changed);
          table.onUpdate?.(changed);
        }
        session.gearInitial = true;
        emitGear(session);
      })
      .onError(() => { /* older world server: no gear rows */ })
      .subscribe(['SELECT * FROM gear_in_my_room']);
  } catch { session.gear = undefined; }
}

// Blows: one frame per committed transaction, like attacks.
type BlowRow = { id: string; key: string; roomId: string; target: string; who: string; seq: number; part: string; weapon: string; outcome: string; swing: number };
type BlowTable = { iter(): Iterable<BlowRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const blowTable = (session: Session) => (session.connection.db as unknown as { blowsInMyRoom?: BlowTable }).blowsInMyRoom;
function emitBlows(session: Session) {
  if (!session.live() || session.blowsQueued || !session.callbacks.onBlows) return;
  session.blowsQueued = true;
  queueMicrotask(() => {
    session.blowsQueued = false;
    const table = blowTable(session);
    if (!session.live() || !table) return;
    const rows = [...table.iter()].map(row => ({
      id: row.id, key: row.key, roomId: row.roomId, target: row.target, who: row.who, seq: row.seq,
      part: row.part, weapon: row.weapon, outcome: row.outcome, swing: row.swing,
    }));
    const initial = !!session.blowsInitial;
    session.blowsInitial = false;
    session.callbacks.onBlows?.({ roomId: session.roomId, rows, initial });
  });
}

function unsubscribeBlows(session?: Session) {
  const handle = session?.blows;
  if (!session || !handle) return;
  session.blows = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that poses blows (onBlows), on its own subscription.
function subscribeBlows(session: Session, current: () => boolean) {
  unsubscribeBlows(session);
  if (!session.callbacks.onBlows || !blowTable(session)) return;
  try {
    session.blows = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        const table = blowTable(session);
        if (!session.blowsWatched && table) {
          session.blowsWatched = true;
          const changed = () => emitBlows(session);
          table.onInsert(changed);
          table.onDelete(changed);
          table.onUpdate?.(changed);
        }
        session.blowsInitial = true;
        emitBlows(session);
      })
      .onError(() => { /* older world server: no blow rows */ })
      .subscribe(['SELECT * FROM blows_in_my_room']);
  } catch { session.blows = undefined; }
}

// Swing timings: fixed by the world's item data, sent whole whenever they
// arrive (each room join), like the other optional views.
type MeleeTimingRow = { weapon: string; windup: bigint | number; active: bigint | number; recovery: bigint | number };
type MeleeTimingTable = { iter(): Iterable<MeleeTimingRow>; onInsert(f: () => void): void; onDelete(f: () => void): void };
const timingTable = (session: Session) => (session.connection.db as unknown as { meleeTimingsView?: MeleeTimingTable }).meleeTimingsView;
function emitTimings(session: Session) {
  const table = timingTable(session);
  if (!session.live() || !table) return;
  const rows = [...table.iter()].map(row => ({
    weapon: row.weapon, windup: Number(row.windup), active: Number(row.active), recovery: Number(row.recovery),
  }));
  session.callbacks.onMeleeTimings?.({ rows });
}

function unsubscribeTimings(session?: Session) {
  const handle = session?.timings;
  if (!session || !handle) return;
  session.timings = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that times its swings (onMeleeTimings), on its own subscription.
function subscribeTimings(session: Session, current: () => boolean) {
  unsubscribeTimings(session);
  if (!session.callbacks.onMeleeTimings || !timingTable(session)) return;
  try {
    session.timings = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        const table = timingTable(session);
        if (!session.timingsWatched && table) {
          session.timingsWatched = true;
          const changed = () => queueMicrotask(() => emitTimings(session));
          table.onInsert(changed);
          table.onDelete(changed);
        }
        emitTimings(session);
      })
      .onError(() => { /* older world server: no swing timings */ })
      .subscribe(['SELECT * FROM melee_timings']);
  } catch { session.timings = undefined; }
}

// Sprinting: fixed by the game's rules, sent whole whenever it arrives, like
// the swing timings. An older server has no such view, so its players are never
// told they can sprint and never send it a sprinting step it would refuse.
// The generated client names a table after the view's export in
// network/world/index.ts (sprintRulesView), not after its SQL name (sprint_rules).
type SprintRow = { speed: number; recovery: bigint | number };
type SprintTable = { iter(): Iterable<SprintRow>; onInsert(f: () => void): void; onDelete(f: () => void): void };
const sprintTable = (session: Session) => (session.connection.db as unknown as { sprintRulesView?: SprintTable }).sprintRulesView;
// Sprints that build up speed: the player's skills for it, one row or none,
// and their own pace and way (walk.ts), which go into their motion row (emitMotion).
// A subscription of their own: a server from before them sprints at one speed.
// So do their speed and course, with one of their own too: a server from before
// slides along the ground has no such view, and still says how a sprint builds up.
type RushTable<Row> = { iter(): Iterable<Row>; onInsert(f: () => void): void; onDelete(f: () => void): void };
const rushTables = (session: Session) => session.connection.db as unknown as {
  sprintSkillsView?: RushTable<{ sprint: number; acceleration: number; juke: number; turnRate: number }>; mySprint?: RushTable<{ pace: number; way: number }>;
  myMomentum?: RushTable<{ speed: number; course: number }> };
function rushed(session: Session) {
  const { mySprint, myMomentum } = rushTables(session), row = [...mySprint?.iter() ?? []][0], last = [...myMomentum?.iter() ?? []][0];
  return { pace: row?.pace ?? 0, way: row?.way ?? 0, speed: last?.speed ?? 0, course: last?.course ?? 0 };
}
function emitSprint(session: Session) {
  const table = sprintTable(session), skills = [...rushTables(session).sprintSkillsView?.iter() ?? []][0];
  if (!session.live() || !table) return;
  session.callbacks.onSprint?.({ rows: [...table.iter()].map(row => ({ speed: row.speed, recovery: Number(row.recovery),
    builds: !!skills, sprint: skills?.sprint ?? 0, acceleration: skills?.acceleration ?? 0, juke: skills?.juke ?? 0, turnRate: skills?.turnRate ?? 0 })) });
}

function unsubscribeSprint(session?: Session) {
  const handle = session?.sprint;
  if (!session || !handle) return;
  session.sprint = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeSprint(session: Session, current: () => boolean) {
  unsubscribeSprint(session);
  if (!session.callbacks.onSprint || !sprintTable(session)) return;
  try {
    session.sprint = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        const table = sprintTable(session);
        if (!session.sprintWatched && table) {
          session.sprintWatched = true;
          const changed = () => queueMicrotask(() => emitSprint(session));
          table.onInsert(changed);
          table.onDelete(changed);
        }
        emitSprint(session);
      })
      .onError(() => { /* older world server: nobody sprints */ })
      .subscribe(['SELECT * FROM sprint_rules']);
  } catch { session.sprint = undefined; }
}

function unsubscribeSprintSkills(session?: Session) {
  const handle = session?.sprintSkills;
  if (!session || !handle) return;
  session.sprintSkills = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeSprintSkills(session: Session, current: () => boolean) {
  unsubscribeSprintSkills(session);
  const { sprintSkillsView, mySprint } = rushTables(session);
  if (!session.callbacks.onSprint || !sprintSkillsView || !mySprint) return;
  try {
    session.sprintSkills = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.sprintSkillsWatched) {
          session.sprintSkillsWatched = true;
          const changed = () => queueMicrotask(() => emitSprint(session)), moved = () => emitMotion(session);
          sprintSkillsView.onInsert(changed); sprintSkillsView.onDelete(changed);
          mySprint.onInsert(moved); mySprint.onDelete(moved);
        }
        emitSprint(session);
        emitMotion(session);
      })
      .onError(() => { /* older world server: a sprint is one speed */ })
      .subscribe(['SELECT * FROM sprint_skills', 'SELECT * FROM my_sprint']);
  } catch { session.sprintSkills = undefined; }
}

function unsubscribeMomentum(session?: Session) {
  const handle = session?.momentum;
  if (!session || !handle) return;
  session.momentum = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeMomentum(session: Session, current: () => boolean) {
  unsubscribeMomentum(session);
  const { myMomentum } = rushTables(session);
  if (!session.callbacks.onSprint || !myMomentum) return;
  try {
    session.momentum = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.momentumWatched) {
          session.momentumWatched = true;
          const moved = () => emitMotion(session);
          myMomentum.onInsert(moved); myMomentum.onDelete(moved);
        }
        emitMotion(session);
      })
      .onError(() => { /* older world server: nobody slides along the ground */ })
      .subscribe(['SELECT * FROM my_momentum']);
  } catch { session.momentum = undefined; }
}

// Wallrunning, the same way: the game's rule for players, one row or none, and
// this player's own used ticks, which go into its motion row (emitMotion). The
// leaps off a wall have a subscription of their own, so a server from before
// them still says how to wallrun.
type WallrunTable<Row> = { iter(): Iterable<Row>; onInsert(f: () => void): void; onDelete(f: () => void): void };
const wallrunTables = (session: Session) => session.connection.db as unknown as {
  wallrunRulesView?: WallrunTable<{ seconds: number; damper: number }>; myWallrun?: WallrunTable<{ used: number }>;
  walljumpRulesView?: WallrunTable<{ up: number; out: number; push: number; grace: number }>; myWalljump?: WallrunTable<{ kick: number }> };
const wallran = (session: Session) => [...wallrunTables(session).myWallrun?.iter() ?? []][0]?.used ?? 0;
const kicked = (session: Session) => [...wallrunTables(session).myWalljump?.iter() ?? []][0]?.kick ?? 0;
function emitWallrun(session: Session) {
  const { wallrunRulesView: table, walljumpRulesView: leaps } = wallrunTables(session);
  if (!session.live() || !table) return;
  const leap = [...leaps?.iter() ?? []][0];
  session.callbacks.onWallrun?.({ rows: [...table.iter()].map(row => ({ seconds: row.seconds, damper: row.damper,
    leapUp: leap?.up ?? 0, leapOut: leap?.out ?? 0, leapPush: leap?.push ?? 0, leapGrace: leap?.grace ?? 0 })) });
}

function unsubscribeWallrun(session?: Session) {
  const handle = session?.wallrun;
  if (!session || !handle) return;
  session.wallrun = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function unsubscribeWalljump(session?: Session) {
  const handle = session?.walljump;
  if (!session || !handle) return;
  session.walljump = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeWallrun(session: Session, current: () => boolean) {
  unsubscribeWallrun(session);
  const { wallrunRulesView, myWallrun } = wallrunTables(session);
  if (!session.callbacks.onWallrun || !wallrunRulesView || !myWallrun) return;
  try {
    session.wallrun = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.wallrunWatched) {
          session.wallrunWatched = true;
          const changed = () => queueMicrotask(() => emitWallrun(session)), moved = () => emitMotion(session);
          wallrunRulesView.onInsert(changed); wallrunRulesView.onDelete(changed);
          myWallrun.onInsert(moved); myWallrun.onDelete(moved);
        }
        emitWallrun(session);
        emitMotion(session);
      })
      .onError(() => { /* older world server: nobody wallruns */ })
      .subscribe(['SELECT * FROM wallrun_rules', 'SELECT * FROM my_wallrun']);
  } catch { session.wallrun = undefined; }
}

function subscribeWalljump(session: Session, current: () => boolean) {
  unsubscribeWalljump(session);
  const { walljumpRulesView, myWalljump } = wallrunTables(session);
  if (!session.callbacks.onWallrun || !walljumpRulesView || !myWalljump) return;
  try {
    session.walljump = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.walljumpWatched) {
          session.walljumpWatched = true;
          const changed = () => queueMicrotask(() => emitWallrun(session)), moved = () => emitMotion(session);
          walljumpRulesView.onInsert(changed); walljumpRulesView.onDelete(changed);
          myWalljump.onInsert(moved); myWalljump.onDelete(moved);
        }
        emitWallrun(session);
        emitMotion(session);
      })
      .onError(() => { /* older world server: nobody leaps off a wall */ })
      .subscribe(['SELECT * FROM walljump_rules', 'SELECT * FROM my_walljump']);
  } catch { session.walljump = undefined; }
}

// What each character in the room does on a wall (wallride_in_my_room), by its
// key, which goes into its motion row: ride 0 none, 1 running or 2 sliding,
// rideWall the way to the wall, 1 to 4 for +x, -x, +z and -z, and leaps, which
// goes up with every leap off one until it stands on the ground again. All 0 from
// an older server.
type WallrideTable = WallrunTable<{ key: string; ride: number; wall: number; leaps: number }> & { onUpdate?(f: () => void): void };
const wallrideTable = (session: Session) => (session.connection.db as unknown as { wallrideInMyRoom?: WallrideTable }).wallrideInMyRoom;
function ridesIn(session: Session) {
  const rows = new Map([...(session.wallride && wallrideTable(session)?.iter() || [])].map(r => [r.key, r]));
  return (key: string) => { const r = rows.get(key); return { ride: r?.ride ?? 0, rideWall: r?.wall ?? 0, leaps: r?.leaps ?? 0 }; };
}

function unsubscribeWallride(session?: Session) {
  const handle = session?.wallride;
  if (!session || !handle) return;
  session.wallride = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeWallride(session: Session, current: () => boolean) {
  unsubscribeWallride(session);
  const table = wallrideTable(session);
  if (!table) return;
  const moved = () => { emitMotion(session); emitNpcs(session); };
  try {
    session.wallride = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.wallrideWatched) {
          session.wallrideWatched = true;
          table.onInsert(moved); table.onDelete(moved); table.onUpdate?.(moved);
        }
        moved();
      })
      .onError(() => { /* older world server: nobody says what they do on a wall */ })
      .subscribe(['SELECT * FROM wallride_in_my_room']);
  } catch { session.wallride = undefined; }
}

// Ridables: the kinds, fixed by the world's data, and the ones near this
// player, one frame per committed transaction. rider is who is up, named as
// attack rows name them ('npc:KEY', 'player:HEX').
type RidableKindRow = { kind: string; pace: number; seat: number; tall: number; health: number; weapon: string };
type RidableRow = { key: string; kind: string; x: number; z: number; y: number; fx: number; fz: number; health: number; rider: string; faction: string; mine: boolean; refuses: string; revision: number };
type RidableTable<T> = { iter(): Iterable<T>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const ridableTables = (session: Session) => session.connection.db as unknown as {
  ridableRulesView?: RidableTable<RidableKindRow>; ridablesInMyRoom?: RidableTable<RidableRow> };
function emitRidables(session: Session) {
  if (!session.live() || session.ridablesQueued || !session.callbacks.onRidables) return;
  session.ridablesQueued = true;
  queueMicrotask(() => {
    session.ridablesQueued = false;
    const { ridableRulesView, ridablesInMyRoom } = ridableTables(session);
    if (!session.live() || !ridableRulesView || !ridablesInMyRoom) return;
    session.callbacks.onRidables?.({
      roomId: session.roomId,
      kinds: [...ridableRulesView.iter()].map(({ kind, pace, seat, tall, health, weapon }) => ({ kind, pace, seat, tall, health, weapon })),
      rows: [...ridablesInMyRoom.iter()].map(({ key, kind, x, z, y, fx, fz, health, rider, faction, mine, refuses, revision }) =>
        ({ key, kind, x, z, y, fx, fz, health, rider, faction, mine, refuses, revision })),
    });
  });
}

function unsubscribeRidables(session?: Session) {
  const handle = session?.ridables;
  if (!session || !handle) return;
  session.ridables = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeRidables(session: Session, current: () => boolean) {
  unsubscribeRidables(session);
  const { ridableRulesView, ridablesInMyRoom } = ridableTables(session);
  if (!session.callbacks.onRidables || !ridableRulesView || !ridablesInMyRoom) return;
  try {
    session.ridables = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.ridablesWatched) {
          session.ridablesWatched = true;
          const changed = () => emitRidables(session);
          for (const table of [ridableRulesView, ridablesInMyRoom]) {
            table.onInsert(changed);
            table.onDelete(changed);
            table.onUpdate?.(changed);
          }
        }
        emitRidables(session);
      })
      .onError(() => { /* older world server: nothing to ride */ })
      .subscribe(['SELECT * FROM ridable_rules', 'SELECT * FROM ridables_in_my_room']);
  } catch { session.ridables = undefined; }
}

// Feathering, the same way again: the players' seconds and this player's own
// used ticks, on a subscription of their own.
const featherTables = (session: Session) => session.connection.db as unknown as {
  featherRulesView?: WallrunTable<{ seconds: number }>; myFeather?: WallrunTable<{ used: number }> };
const feathered = (session: Session) => [...featherTables(session).myFeather?.iter() ?? []][0]?.used ?? 0;
function emitFeather(session: Session) {
  const { featherRulesView: table } = featherTables(session);
  if (!session.live() || !table) return;
  session.callbacks.onFeather?.({ rows: [...table.iter()].map(row => ({ seconds: row.seconds })) });
}

function unsubscribeFeather(session?: Session) {
  const handle = session?.feather;
  if (!session || !handle) return;
  session.feather = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeFeather(session: Session, current: () => boolean) {
  unsubscribeFeather(session);
  const { featherRulesView, myFeather } = featherTables(session);
  if (!session.callbacks.onFeather || !featherRulesView || !myFeather) return;
  try {
    session.feather = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.featherWatched) {
          session.featherWatched = true;
          const changed = () => queueMicrotask(() => emitFeather(session)), moved = () => emitMotion(session);
          featherRulesView.onInsert(changed); featherRulesView.onDelete(changed);
          myFeather.onInsert(moved); myFeather.onDelete(moved);
        }
        emitFeather(session);
        emitMotion(session);
      })
      .onError(() => { /* older world server: nobody feathers */ })
      .subscribe(['SELECT * FROM feather_rules', 'SELECT * FROM my_feather']);
  } catch { session.feather = undefined; }
}

// The ticks everybody in the room has used (feathers_in_my_room), by the same
// keys as wallride_in_my_room, for others' motion rows and the NPCs' rows: what
// is heard and drawn of them. This player's own come from my_feather, in step
// with its prediction. 0 from an older server.
type FeathersTable = WallrunTable<{ key: string; used: number }> & { onUpdate?(f: () => void): void };
const feathersTable = (session: Session) => (session.connection.db as unknown as { feathersInMyRoom?: FeathersTable }).feathersInMyRoom;
function feathersIn(session: Session) {
  const rows = new Map([...(session.feathers && feathersTable(session)?.iter() || [])].map(r => [r.key, r.used]));
  return (key: string) => rows.get(key) ?? 0;
}

function unsubscribeFeathers(session?: Session) {
  const handle = session?.feathers;
  if (!session || !handle) return;
  session.feathers = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeFeathers(session: Session, current: () => boolean) {
  unsubscribeFeathers(session);
  const table = feathersTable(session);
  if (!table) return;
  const moved = () => { emitMotion(session); emitNpcs(session); };
  try {
    session.feathers = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.feathersWatched) {
          session.feathersWatched = true;
          table.onInsert(moved); table.onDelete(moved); table.onUpdate?.(moved);
        }
        moved();
      })
      .onError(() => { /* older world server: nobody says that they feather */ })
      .subscribe(['SELECT * FROM feathers_in_my_room']);
  } catch { session.feathers = undefined; }
}

// What a landing takes, the same way: how loud the air is past whoever falls.
type FallRow = { safe: number; full: number; damage: number; curve: number };
const fallTable = (session: Session) => (session.connection.db as unknown as { fallRulesView?: WallrunTable<FallRow> }).fallRulesView;
function emitFall(session: Session) {
  const table = fallTable(session);
  if (!session.live() || !table) return;
  session.callbacks.onFall?.({ rows: [...table.iter()].map(({ safe, full, damage, curve }) => ({ safe, full, damage, curve })) });
}

function unsubscribeFall(session?: Session) {
  const handle = session?.fall;
  if (!session || !handle) return;
  session.fall = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeFall(session: Session, current: () => boolean) {
  unsubscribeFall(session);
  const table = fallTable(session);
  if (!session.callbacks.onFall || !table) return;
  try {
    session.fall = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.fallWatched) {
          session.fallWatched = true;
          const changed = () => queueMicrotask(() => emitFall(session));
          table.onInsert(changed); table.onDelete(changed);
        }
        emitFall(session);
      })
      .onError(() => { /* older world server: nobody says what a fall takes */ })
      .subscribe(['SELECT * FROM fall_rules']);
  } catch { session.fall = undefined; }
}

// What this player has in hand that has to be loaded, on a subscription of its
// own too. Sent once per transaction and before Unity's next frame, so that it
// goes with the motion row of the same one.
type LoadingRow = { weapon: string; part: number; takes: bigint; cools: bigint; loading: boolean; loaded: boolean };
const loadingTable = (session: Session) => (session.connection.db as unknown as { myLoading?: WallrunTable<LoadingRow> }).myLoading;
function emitLoading(session: Session) {
  const table = loadingTable(session);
  if (!session.live() || session.loadingQueued || !table) return;
  session.loadingQueued = true;
  queueMicrotask(() => {
    session.loadingQueued = false;
    if (!session.live()) return;
    session.callbacks.onLoading?.({ rows: [...table.iter()].map(row => ({ weapon: row.weapon, part: row.part,
      takes: Number(row.takes), cools: Number(row.cools), loading: row.loading, loaded: row.loaded })) });
  });
}

function unsubscribeLoading(session?: Session) {
  const handle = session?.loading;
  if (!session || !handle) return;
  session.loading = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeLoading(session: Session, current: () => boolean) {
  unsubscribeLoading(session);
  const table = loadingTable(session);
  if (!session.callbacks.onLoading || !table) return;
  try {
    session.loading = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        if (!session.loadingWatched) {
          session.loadingWatched = true;
          const changed = () => emitLoading(session);
          table.onInsert(changed); table.onDelete(changed);
        }
        emitLoading(session);
      })
      .onError(() => { /* older world server: nothing is loaded */ })
      .subscribe(['SELECT * FROM my_loading']);
  } catch { session.loading = undefined; }
}

// Using items (network/world/uses.ts): seven sender-scoped views, each on a
// subscription of its own, so that a server with only some of them still sends
// those. Sent once per transaction.
type UseRow = { who: string; seq: number; item: bigint; slot: string; def: string; motion: string; phase: string;
  castMicros: bigint; recoverMicros: bigint; x: number; y: number; z: number };
type UseTables = {
  myCharges?: WallrunTable<{ id: bigint; max: number; every: bigint; full: bigint }>;
  myUse?: WallrunTable<{ now: bigint; sequence: number; answer: string }>;
  usesInMyRoom?: WallrunTable<UseRow>;
  likenessesInMyRoom?: WallrunTable<{ key: string; of: string }>;
  conditionsInMyRoom?: WallrunTable<{ who: string; is: string; until: bigint; left: number }>;
  trapsInMyRoom?: WallrunTable<{ id: bigint; def: string; who: string; x: number; y: number; z: number; arms: bigint }>;
  fieldsInMyRoom?: WallrunTable<{ id: bigint; kind: string; def: string; who: string; x: number; y: number; z: number; dx: number; dz: number;
    radius: number; length: number; at: bigint; until: bigint }>;
  tiesInMyRoom?: WallrunTable<{ id: bigint; def: string; who: string; other: string; until: bigint }> };
const useTables = (session: Session) => session.connection.db as unknown as UseTables;
const useViews: readonly { view: string; table: keyof UseTables; wanted: keyof UnityCallbacks; send(session: Session, initial: boolean): void }[] = [
  { view: 'my_charges', table: 'myCharges', wanted: 'onCharges', send(session) {
    session.callbacks.onCharges?.({ roomId: session.roomId, rows: [...useTables(session).myCharges!.iter()].map(row =>
      ({ id: String(row.id), max: row.max, every: Number(row.every), full: Number(row.full) })) });
  } },
  { view: 'my_use', table: 'myUse', wanted: 'onUseAnswer', send(session) {
    for (const row of useTables(session).myUse!.iter())
      session.callbacks.onUseAnswer?.({ roomId: session.roomId, now: Number(row.now), sequence: row.sequence, answer: row.answer });
  } },
  { view: 'uses_in_my_room', table: 'usesInMyRoom', wanted: 'onUses', send(session, initial) {
    session.callbacks.onUses?.({ roomId: session.roomId, initial, rows: [...useTables(session).usesInMyRoom!.iter()].map(row =>
      ({ who: row.who, seq: row.seq, item: row.slot ? String(row.item) : '', slot: row.slot, def: row.def, motion: row.motion, phase: row.phase,
        castMicros: Number(row.castMicros), recoverMicros: Number(row.recoverMicros), x: row.x, y: row.y, z: row.z })) });
  } },
  { view: 'likenesses_in_my_room', table: 'likenessesInMyRoom', wanted: 'onLikenesses', send(session) {
    session.callbacks.onLikenesses?.({ roomId: session.roomId, rows: [...useTables(session).likenessesInMyRoom!.iter()].map(row => ({ key: row.key, of: row.of })) });
  } },
  { view: 'conditions_in_my_room', table: 'conditionsInMyRoom', wanted: 'onConditions', send(session) {
    session.callbacks.onConditions?.({ roomId: session.roomId, rows: [...useTables(session).conditionsInMyRoom!.iter()].map(row =>
      ({ who: row.who, is: row.is, until: Number(row.until), left: row.left })) });
  } },
  { view: 'traps_in_my_room', table: 'trapsInMyRoom', wanted: 'onTraps', send(session) {
    session.callbacks.onTraps?.({ roomId: session.roomId, rows: [...useTables(session).trapsInMyRoom!.iter()].map(row =>
      ({ id: String(row.id), def: row.def, who: row.who, x: row.x, y: row.y, z: row.z, arms: Number(row.arms) })) });
  } },
  { view: 'fields_in_my_room', table: 'fieldsInMyRoom', wanted: 'onFields', send(session) {
    session.callbacks.onFields?.({ roomId: session.roomId, rows: [...useTables(session).fieldsInMyRoom!.iter()].map(row =>
      ({ id: String(row.id), kind: row.kind, def: row.def, who: row.who, x: row.x, y: row.y, z: row.z, dx: row.dx, dz: row.dz,
        radius: row.radius, length: row.length, at: Number(row.at), until: Number(row.until) })) });
  } },
  { view: 'ties_in_my_room', table: 'tiesInMyRoom', wanted: 'onTies', send(session) {
    session.callbacks.onTies?.({ roomId: session.roomId, rows: [...useTables(session).tiesInMyRoom!.iter()].map(row =>
      ({ id: String(row.id), def: row.def, who: row.who, other: row.other, until: Number(row.until) })) });
  } },
];

function emitUsing(session: Session, at: typeof useViews[number]) {
  const queued = session.usingQueued ??= new Set();
  if (!session.live() || queued.has(at.view)) return;
  queued.add(at.view);
  queueMicrotask(() => {
    queued.delete(at.view);
    if (!session.live() || !session.using?.has(at.view)) return;
    at.send(session, session.usingInitial?.delete(at.view) ?? false);
  });
}

function unsubscribeUsing(session?: Session) {
  const handles = session?.using;
  if (!session || !handles) return;
  session.using = undefined;
  for (const handle of handles.values()) try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeUsing(session: Session, current: () => boolean) {
  unsubscribeUsing(session);
  const using = session.using = new Map<string, SubscriptionHandle>();
  for (const at of useViews) {
    const table = useTables(session)[at.table];
    if (!session.callbacks[at.wanted] || !table) continue;
    try {
      using.set(at.view, session.connection.subscriptionBuilder()
        .onApplied(() => {
          if (!current()) return;
          const watched = session.usingWatched ??= new Set();
          if (!watched.has(at.view)) {
            watched.add(at.view);
            const changed = () => emitUsing(session, at);
            table.onInsert(changed); table.onDelete(changed);
          }
          (session.usingInitial ??= new Set()).add(at.view);
          emitUsing(session, at);
        })
        .onError(() => { /* older world server: nobody uses anything there */ })
        .subscribe(['SELECT * FROM ' + at.view]));
    } catch { using.delete(at.view); }
  }
}

// Distant land (network/world/horizon.ts): two sender-scoped views that change
// together. A square never changes, so each is sent to the page once while it
// stays in view, and a whole new view goes over a few animation frames.
type LandRow = { key: string; payload: string };
type ViewRow = { seed: bigint | number; cells: number; most: number; tiles: number };
type LandTable<Row> = { iter(): Iterable<Row>; onInsert(f: () => void): void; onDelete(f: () => void): void;
  removeOnInsert(f: () => void): void; removeOnDelete(f: () => void): void };
const landTables = (session: Session) => {
  const db = session.connection.db as unknown as { distantLand?: LandTable<LandRow>; viewDistance?: LandTable<ViewRow> };
  return db.distantLand && db.viewDistance ? { tiles: db.distantLand, view: db.viewDistance } : undefined;
};
const LAND_PER_FRAME = 4;
function emitLand(session: Session) {
  const tables = landTables(session);
  if (!session.live() || !session.land || !tables) return;
  const [view] = [...tables.view.iter()], rows = [...tables.tiles.iter()];
  const sent = session.landSent ??= new Set<string>(), here = new Set(rows.map(row => row.key));
  for (const key of sent) if (!here.has(key)) sent.delete(key);
  const add = rows.filter(row => !sent.has(row.key)).slice(0, LAND_PER_FRAME);
  for (const row of add) sent.add(row.key);
  // Payloads are JSON already: joined, not parsed and printed again.
  const head = { seed: Number(view?.seed ?? 0), cells: view?.cells ?? 0, most: view?.most ?? 0, tiles: view?.tiles ?? 0, keys: [...here] };
  session.callbacks.onLand?.(JSON.stringify(head).slice(0, -1) + ',"add":[' +
    add.map(row => '{"key":' + JSON.stringify(row.key) + ',"tile":' + row.payload + '}').join(',') + ']}');
  if (rows.some(row => !sent.has(row.key)) && session.landTimer === undefined)
    session.landTimer = setTimeout(() => { session.landTimer = undefined; emitLand(session); }, 16);
}

function unsubscribeLand(session?: Session) {
  if (!session) return;
  session.stopLand?.();
  session.stopLand = undefined;
  if (session.landTimer !== undefined) clearTimeout(session.landTimer);
  session.landTimer = undefined;
  session.landSent = undefined;
  const handle = session.land;
  session.land = undefined;
  try { if (handle && !handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that draws distant land (onLand), on its own subscription.
function subscribeLand(session: Session, current: () => boolean) {
  unsubscribeLand(session);
  const tables = landTables(session);
  if (!session.callbacks.onLand || !tables) return;
  let queued = false;
  // The committed transaction as a whole: a view and its squares swap together.
  const changed = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; if (current()) emitLand(session); });
  };
  try {
    session.land = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current() || session.stopLand) return;
        for (const table of [tables.tiles, tables.view]) { table.onInsert(changed); table.onDelete(changed); }
        session.stopLand = () => {
          for (const table of [tables.tiles, tables.view]) { table.removeOnInsert(changed); table.removeOnDelete(changed); }
        };
        changed();
      })
      .onError(() => { /* older world server: no distant land */ })
      .subscribe(['SELECT * FROM distant_land', 'SELECT * FROM view_distance']);
  } catch { session.land = undefined; }
}

// Distant towns (network/world/index.ts distantWorks): one sender-scoped view, a
// row a work. Each goes to the page once, and again when what stands of it has
// changed or it is near enough, or far enough, to be drawn differently.
const distantWorksTable = (session: Session) =>
  (session.connection.db as unknown as { distantWorks?: LandTable<LandRow> }).distantWorks;
function emitDistantWorks(session: Session) {
  const table = distantWorksTable(session);
  if (!session.live() || !session.distantWorks || !table) return;
  const rows = [...table.iter()], sent = session.distantWorksSent ??= new Map(), here = new Set(rows.map(row => row.key));
  for (const key of sent.keys()) if (!here.has(key)) sent.delete(key);
  const stale = rows.filter(row => sent.get(row.key) !== row.payload), add: string[] = [];
  let room = WORK_TEXT_PER_FRAME, waiting = false;
  for (const row of stale) {
    if (room <= 0) { waiting = true; break; }
    room -= row.payload.length;
    sent.set(row.key, row.payload);
    add.push('{"key":' + JSON.stringify(row.key) + ',"work":' + row.payload + '}');
  }
  session.callbacks.onDistantWorks?.(JSON.stringify({ keys: [...here] }).slice(0, -1) + ',"add":[' + add.join(',') + ']}');
  if (waiting && session.distantWorksTimer === undefined)
    session.distantWorksTimer = setTimeout(() => { session.distantWorksTimer = undefined; emitDistantWorks(session); }, 16);
}

function unsubscribeDistantWorks(session?: Session) {
  if (!session) return;
  session.stopDistantWorks?.();
  session.stopDistantWorks = undefined;
  if (session.distantWorksTimer !== undefined) clearTimeout(session.distantWorksTimer);
  session.distantWorksTimer = undefined;
  session.distantWorksSent = undefined;
  const handle = session.distantWorks;
  session.distantWorks = undefined;
  try { if (handle && !handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// Only for a game that draws them (onDistantWorks), on a subscription of its
// own: a server without the view refuses this one and keeps the land's.
function subscribeDistantWorks(session: Session, current: () => boolean) {
  unsubscribeDistantWorks(session);
  const table = distantWorksTable(session);
  if (!session.callbacks.onDistantWorks || !table) return;
  let queued = false;
  const changed = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; if (current()) emitDistantWorks(session); });
  };
  try {
    session.distantWorks = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current() || session.stopDistantWorks) return;
        table.onInsert(changed); table.onDelete(changed);
        session.stopDistantWorks = () => { table.removeOnInsert(changed); table.removeOnDelete(changed); };
        changed();
      })
      .onError(() => { /* older world server: no distant towns */ })
      .subscribe(['SELECT * FROM distant_works']);
  } catch { session.distantWorks = undefined; }
}

// Dealing with a shopkeeper or a fence (network/world/stalls.ts), only for a game
// with a screen for it (onTrade). A subscription of its own: a world server
// without it fails only that, and there is nobody to deal with.
type TradeRow = { key: string; trader: string; side: string; kind: string; what: string; def: string; n: number; gold: number; have: number; want: number; why: string };
const tradeTable = (session: Session) => (session.connection.db as unknown as { tradeLines?: LandTable<TradeRow> }).tradeLines;
function unsubscribeTrade(session?: Session) {
  const trade = session?.trade;
  if (!session || !trade) return;
  session.trade = undefined;
  trade.stop?.();
  try { if (trade.handle && !trade.handle.isEnded()) trade.handle.unsubscribe(); } catch { /* already ended */ }
}
function subscribeTrade(session: Session, current: () => boolean) {
  unsubscribeTrade(session);
  const table = tradeTable(session);
  if (!session.callbacks.onTrade || !table) return;
  const trade: NonNullable<Session['trade']> = session.trade = {}, here = () => current() && session.live() && session.trade === trade;
  // One frame for all that a deal changes at once.
  const changed = () => {
    if (trade.queued) return;
    trade.queued = true;
    queueMicrotask(() => {
      trade.queued = false;
      if (here()) session.callbacks.onTrade?.({ lines: [...table.iter()].map(({ key, trader, side, kind, what, def, n, gold, have, want, why }) =>
        ({ key, trader, side, kind, what, def, n, gold, have, want, why })) });
    });
  };
  try {
    trade.handle = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!here() || trade.stop) return;
        table.onInsert(changed); table.onDelete(changed);
        trade.stop = () => { table.removeOnInsert(changed); table.removeOnDelete(changed); };
        changed();
      })
      .onError(() => { /* older world server: nobody to deal with */ })
      .subscribe(['SELECT * FROM trade_lines']);
  } catch { session.trade = undefined; }
}

// Towns (network/world/townsfolk.ts): four sender-scoped views, a fifth with
// what the towns make of this player, and a sixth with what they have besides gold and wood. A blueprint goes
// to the page once while its work is near; after that only the sections in which
// a block was placed, damaged or knocked out.
type WorkRow = { key: string; town: string; name: string; index: number; blocks: string; full: string };
type SectionRow = { key: string; work: string; section: number; state: string };
type StumpRow = { key: string; object: number; x: number; z: number; base: number };
type TownRow = { key: string; name: string };
type ReputationRow = { town: string; score: number; least: number; most: number };
type StoreRow = { key: string; town: string; resource: string; amount: number; war: number };
const townTables = (session: Session) => {
  const db = session.connection.db as unknown as { worksInMyWindow?: LandTable<WorkRow>; masonryInMyWindow?: LandTable<SectionRow>;
    stumpsInMyWindow?: LandTable<StumpRow>; townsInMyRoom?: LandTable<TownRow>; myReputation?: LandTable<ReputationRow>;
    storesInMyRoom?: LandTable<StoreRow> };
  return db.worksInMyWindow && db.masonryInMyWindow && db.stumpsInMyWindow && db.townsInMyRoom
    ? { works: db.worksInMyWindow, masonry: db.masonryInMyWindow, stumps: db.stumpsInMyWindow, towns: db.townsInMyRoom, scores: db.myReputation, stores: db.storesInMyRoom } : undefined;
};
const WORK_TEXT_PER_FRAME = 60_000;
function emitTowns(session: Session) {
  const tables = townTables(session);
  if (!session.live() || !session.towns || !tables) return;
  const works = [...tables.works.iter()], sent = session.worksSent ??= new Map(), keys = new Set(works.map(w => w.key));
  for (const key of sent.keys()) if (!keys.has(key)) sent.delete(key);
  const add: string[] = [], masonry: { work: string; section: number; state: string }[] = [];
  let room = WORK_TEXT_PER_FRAME, waiting = false;
  for (const w of works) {
    // The same place on another day, or in another world, is another work.
    if (sent.get(w.key)?.blueprint === w.blocks) continue;
    if (room <= 0) { waiting = true; continue; }
    room -= w.blocks.length;
    sent.set(w.key, { blueprint: w.blocks, sections: new Map() });
    add.push(JSON.stringify({ key: w.key, town: w.town, name: w.name, index: w.index, full: w.full }).slice(0, -1) + ',"blocks":' + w.blocks + '}');
  }
  const standing = new Set<string>();
  for (const m of tables.masonry.iter()) {
    const work = sent.get(m.work);
    if (!work) continue;
    standing.add(m.key);
    if (work.sections.get(m.section) === m.state) continue;
    work.sections.set(m.section, m.state);
    masonry.push({ work: m.work, section: m.section, state: m.state });
  }
  for (const [key, { sections }] of sent) for (const section of [...sections.keys()]) if (!standing.has(key + '/' + section)) {
    sections.delete(section);
    masonry.push({ work: key, section, state: '' });
  }
  // What each town makes of this player, beside how it is doing.
  const scores = new Map([...tables.scores?.iter() ?? []].map(({ town, score, least, most }) => [town, { score, least, most }]));
  // And its stock, under the names StaticVoidTown gives it: metal, and warMetal for what is put by. Without a word
  // of it from the server it isn't `stocked`, which is not the same as having none. Nor is a resource it `deals` in and is out of
  // the same as one its game has no use for.
  const stores = new Map<string, Record<string, number | boolean | string[]> & { deals: string[] }>();
  for (const { town, resource, amount, war } of tables.stores?.iter() ?? [])
    stores.set(town, { ...stores.get(town), stocked: true, deals: [...stores.get(town)?.deals ?? [], resource], [resource]: amount, ['war' + resource[0]!.toUpperCase() + resource.slice(1)]: war });
  const rest = { masonry, stumps: [...tables.stumps.iter()].map(({ object, x, z, base }) => ({ object, x, z, base })), towns: [...tables.towns.iter()].map(t => ({ ...t, ...stores.get(t.key), ...scores.get(t.name) })) };
  session.callbacks.onTowns?.('{"keys":' + JSON.stringify([...keys]) + ',"add":[' + add.join(',') + '],' + JSON.stringify(rest).slice(1));
  if (waiting && session.townsTimer === undefined)
    session.townsTimer = setTimeout(() => { session.townsTimer = undefined; emitTowns(session); }, 16);
}

function unsubscribeTowns(session?: Session) {
  if (!session) return;
  session.stopTowns?.();
  session.stopTowns = undefined;
  if (session.townsTimer !== undefined) clearTimeout(session.townsTimer);
  session.townsTimer = undefined;
  session.worksSent = undefined;
  for (const { stop } of session.townsLater ?? []) stop?.();
  const handles = [...(session.townsLater ?? []).map(l => l.handle), session.towns];
  session.townsLater = session.towns = undefined;
  for (const handle of handles) try { if (handle && !handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

// One frame for all that changes at once, and none before the towns themselves are here.
const townsChanged = (session: Session, current: () => boolean) => () => {
  if (session.townsQueued) return;
  session.townsQueued = true;
  queueMicrotask(() => { session.townsQueued = false; if (current() && session.stopTowns) emitTowns(session); });
};

// What a town makes of this player, and what it has besides gold and wood, came later. The generated client has a
// table for every view it was built with, whatever the server has, so each of these is on its own: a world server
// without it fails only that query set, and the towns, their blocks and the other still come.
function subscribeLater(session: Session, current: () => boolean, table: LandTable<unknown> | undefined, view: string) {
  if (!session.towns || !table) return;
  const changed = townsChanged(session, current), later: { handle?: SubscriptionHandle; stop?: () => void } = {};
  (session.townsLater ??= []).push(later);
  try {
    later.handle = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current() || later.stop || !session.townsLater?.includes(later)) return;
        table.onInsert(changed); table.onDelete(changed);
        later.stop = () => { table.removeOnInsert(changed); table.removeOnDelete(changed); };
        changed();
      })
      .onError(() => { /* older world server: nothing said of it */ })
      .subscribe(['SELECT * FROM ' + view]);
  } catch { later.handle = undefined; }
}

// Only for a game that shows towns (onTowns), on its own subscription.
function subscribeTowns(session: Session, current: () => boolean) {
  unsubscribeTowns(session);
  const tables = townTables(session);
  if (!session.callbacks.onTowns || !tables) return;
  const changed = townsChanged(session, current);
  const all = [tables.works, tables.masonry, tables.stumps, tables.towns];
  try {
    session.towns = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current() || session.stopTowns) return;
        for (const table of all) { table.onInsert(changed); table.onDelete(changed); }
        session.stopTowns = () => { for (const table of all) { table.removeOnInsert(changed); table.removeOnDelete(changed); } };
        changed();
      })
      .onError(() => { /* older world server: no towns */ })
      .subscribe(['SELECT * FROM works_in_my_window', 'SELECT * FROM masonry_in_my_window',
        'SELECT * FROM stumps_in_my_window', 'SELECT * FROM towns_in_my_room']);
  } catch { session.towns = undefined; }
  subscribeLater(session, current, tables.scores, 'my_reputation');
  subscribeLater(session, current, tables.stores, 'stores_in_my_room');
}

// Only for a game that shows blocks (onBlocks), on its own subscription.
function subscribeBlocks(session: Session, current: () => boolean) {
  unsubscribeBlocks(session);
  if (!session.callbacks.onBlocks || !blockTable(session)) return;
  try {
    session.blocks = session.connection.subscriptionBuilder()
      .onApplied(() => {
        if (!current()) return;
        const table = blockTable(session);
        if (!session.blocksWatched && table) {
          session.blocksWatched = true;
          const changed = () => emitBlocks(session);
          table.onInsert(changed);
          table.onDelete(changed);
          table.onUpdate?.(changed);
        }
        session.blocksInitial = true;
        emitBlocks(session);
      })
      .onError(() => { /* older world server: no melee blocking */ })
      .subscribe(['SELECT * FROM blocks_in_my_room']);
  } catch { session.blocks = undefined; }
}

// The motion view arrived with continuous walking. Subscribe to it on its own
// so a world server without it fails only this query set: admission, terrain
// and cell steps still run on the required players/entities subscription, and
// Unity keeps its legacy cell movement until a motion row appears.
function unsubscribeMotion(session?: Session) {
  const handle = session?.motion;
  if (!session || !handle) return;
  session.motion = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeMotion(session: Session, current: () => boolean) {
  unsubscribeMotion(session);
  try {
    session.motion = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitMotion(session); })
      .onError(() => { /* older world server: stay on cell steps */ })
      .subscribe(['SELECT * FROM motion_in_my_room']);
  } catch { session.motion = undefined; }
}

// The shots view arrived with shooting, and is subscribed on its own for the
// same reason as motion: an older world server fails only this query set.
function unsubscribeShots(session?: Session) {
  const handle = session?.shots;
  if (!session || !handle) return;
  session.shots = undefined;
  try { if (!handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeShots(session: Session, current: () => boolean) {
  unsubscribeShots(session);
  try {
    session.shots = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitShots(session); })
      .onError(() => { /* older world server: no shots */ })
      .subscribe(['SELECT * FROM projectiles_in_my_room']);
  } catch { session.shots = undefined; }
}

// What an NPC that walks adds to its row: where it is between cells, as motion
// rows have players, the way it faces, its faction and the foe it is after. A
// server or client build from before NPCs could walk lacks the view.
type NpcMotionRow = { key: string; x: number; z: number; y: number; faction: string; foe: string; fx: number; fz: number };
type NpcMotionTable = { iter(): Iterable<NpcMotionRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const npcMotionTable = (session: Session) => (session.connection.db as unknown as { npcMotionInMyRoom?: NpcMotionTable }).npcMotionInMyRoom;
// How those jumping, falling, crouched or holding on do so, as motion rows have
// players; nobody else has a row. A server or client build may lack this too.
type NpcMovesRow = { key: string; vy: number; crouch: boolean; grip: number };
type NpcMovesTable = { iter(): Iterable<NpcMovesRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const npcMovesTable = (session: Session) => (session.connection.db as unknown as { npcMovesInMyRoom?: NpcMovesTable }).npcMovesInMyRoom;
type NpcKitRow = { key: string; activeKit: number; disarmed: boolean };
type NpcKitsTable = { iter(): Iterable<NpcKitRow>; onInsert(f: () => void): void; onDelete(f: () => void): void; onUpdate?(f: () => void): void };
const npcKitsTable = (session: Session) => (session.connection.db as unknown as { npcKitsInMyRoom?: NpcKitsTable }).npcKitsInMyRoom;

// NPC rows change in batches as chunks arrive and leave, or as NPCs
// walk: one frame per committed transaction.
function emitNpcs(session: Session) {
  if (!session.live() || session.npcsQueued || !session.callbacks.onNpcs) return;
  session.npcsQueued = true;
  queueMicrotask(() => {
    session.npcsQueued = false;
    const table = session.connection.db.npcsInMyRoom;
    if (!session.live() || !table) return;
    const rides = ridesIn(session), feathers = feathersIn(session);
    const motion = new Map([...(session.npcMotion && npcMotionTable(session)?.iter() || [])].map(m => [m.key, m]));
    const moves = new Map([...(session.npcMoves && npcMovesTable(session)?.iter() || [])].map(m => [m.key, m]));
    const kits = new Map([...(session.npcKits && npcKitsTable(session)?.iter() || [])].map(k => [k.key, k]));
    const rows = [...table.iter()].map(row => {
      const m = motion.get(row.key), how = moves.get(row.key), kit = kits.get(row.key);
      return {
        key: row.key, roomId: row.roomId, creature: row.creature, stance: row.stance,
        x: row.x, z: row.z, health: row.health, revision: row.revision,
        walks: !!m, px: m?.x ?? 0, pz: m?.z ?? 0, y: m?.y ?? 0, fx: m?.fx ?? 0, fz: m?.fz ?? 0,
        faction: m?.faction ?? '', foe: m?.foe ?? '',
        vy: how?.vy ?? 0, crouch: how?.crouch ?? false, grip: how?.grip ?? 0,
        activeKit: kit?.activeKit ?? 0, kitDisarmed: kit?.disarmed ?? false,
        ...rides('npc:' + row.key), feathered: feathers('npc:' + row.key),
      };
    });
    // The room's creature walks like them, by its own key; its cell and health
    // are its entity row's (emit). An older server has no such row.
    const beast = motion.get('creature:' + session.roomId), how = moves.get('creature:' + session.roomId);
    const creature = beast && { key: beast.key, roomId: session.roomId, walks: true, px: beast.x, pz: beast.z, y: beast.y,
      vy: how?.vy ?? 0, crouch: how?.crouch ?? false, grip: how?.grip ?? 0 };
    session.callbacks.onNpcs?.({ roomId: session.roomId, rows, ...creature && { creature } });
  });
}

// Spawned NPCs arrived after continuous walking. Like motion, they have their
// own query set, so a world server without the view fails only this one.
function unsubscribeNpcs(session?: Session) {
  if (!session) return;
  const handles = [session.npcs, session.npcMotion, session.npcMoves, session.npcKits];
  session.npcs = session.npcMotion = session.npcMoves = session.npcKits = undefined;
  for (const handle of handles) try { if (handle && !handle.isEnded()) handle.unsubscribe(); } catch { /* already ended */ }
}

function subscribeNpcs(session: Session, current: () => boolean) {
  unsubscribeNpcs(session);
  if (!session.callbacks.onNpcs || !session.connection.db?.npcsInMyRoom) return;
  try {
    session.npcs = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitNpcs(session); })
      .onError(() => { /* older world server: no spawned NPCs */ })
      .subscribe(['SELECT * FROM npcs_in_my_room']);
  } catch { session.npcs = undefined; }
  if (!npcMotionTable(session)) return;
  try {
    session.npcMotion = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitNpcs(session); })
      .onError(() => { /* older world server: no NPC walks */ })
      .subscribe(['SELECT * FROM npc_motion_in_my_room']);
  } catch { session.npcMotion = undefined; }
  if (!npcMovesTable(session)) return;
  try {
    session.npcMoves = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitNpcs(session); })
      .onError(() => { /* older world server: they only walk */ })
      .subscribe(['SELECT * FROM npc_moves_in_my_room']);
  } catch { session.npcMoves = undefined; }
  if (!npcKitsTable(session)) return;
  try {
    session.npcKits = session.connection.subscriptionBuilder()
      .onApplied(() => { if (current()) emitNpcs(session); })
      .onError(() => { /* older world server: NPCs use the first kit */ })
      .subscribe(['SELECT * FROM npc_kits_in_my_room']);
  } catch { session.npcKits = undefined; }
}

// One window stream per session, started once the room subscription applies.
function stream(session: Session) {
  if (!session.live() || session.stopWindow) return;
  const { onWindow, onClearWorld } = session.callbacks;
  session.stopWindow = observe(session.connection, (method, json) => {
    if (!session.live() && method === 'ApplyWindow') return;
    if (method === 'ApplyWindow') onWindow?.(json); else onClearWorld?.();
  });
}

function unstream(session?: Session) {
  const stop = session?.stopWindow;
  if (!session || !stop) return;
  session.stopWindow = undefined;
  stop();
}

function watch(session: Session) {
  if (!session.live() || session.watched) return;
  session.watched = true;
  const { playersInMyRoom, entityInMyRoom } = session.connection.db;
  const refresh = () => emit(session);
  for (const table of [playersInMyRoom, entityInMyRoom]) {
    table.onInsert(refresh);
    table.onDelete(refresh);
    table.onUpdate?.(refresh);
  }
  const { motionInMyRoom } = session.connection.db;
  const moved = () => emitMotion(session);
  motionInMyRoom.onInsert(moved);
  motionInMyRoom.onDelete(moved);
  motionInMyRoom.onUpdate?.(moved);
  const { projectilesInMyRoom } = session.connection.db;
  const shot = () => emitShots(session);
  projectilesInMyRoom.onInsert(shot);
  projectilesInMyRoom.onDelete(shot);
  projectilesInMyRoom.onUpdate?.(shot);
  const { npcsInMyRoom } = session.connection.db;
  if (npcsInMyRoom) {
    const spawned = () => emitNpcs(session);
    npcsInMyRoom.onInsert(spawned);
    npcsInMyRoom.onDelete(spawned);
    npcsInMyRoom.onUpdate?.(spawned);
    for (const table of [npcMotionTable(session), npcMovesTable(session), npcKitsTable(session)]) {
      table?.onInsert(spawned);
      table?.onDelete(spawned);
      table?.onUpdate?.(spawned);
    }
  }
}

type AttackReducers = {
  windUp?: (args: { sequence: number; ax: number; az: number; strafe: number }) => Promise<void>;
  releaseAttack?: (args: { ax: number; az: number; strafe: number }) => Promise<void>;
  cancelAttack?: (args: Record<string, never>) => Promise<void>;
};
const attackReducers = (session: Session) => session.connection.reducers as unknown as AttackReducers;

export function createStaticVoidSpacetimeBridge(ConnectionType: typeof DbConnection) {
  const sessions = new Map<string, Session>();
  const active = new Map<string, () => void>();
  function connect(options: UnityCallbacks) {
    const key = options.gameObject;
    if (active.has(key)) return;
    // Only the dedicated, same-origin hosted game, or the desktop app's own page,
    // may persist an anonymous session. On the web the path scopes reuse, not
    // access: no untrusted scripts on this origin. On the desktop the server
    // address scopes it, so each local or LAN server keeps its own player.
    const parts = (options.pageTemplate ?? '').split('{revision}');
    const version = (path: string) => parts.length === 2 && parts[0].startsWith('/') &&
      parts[1].startsWith('/') && path.startsWith(parts[0]) && path.endsWith(parts[1]) &&
      /^[0-9a-f]{40}$/.test(path.slice(parts[0].length, -parts[1].length));
    const desktop = location.protocol === 'staticvoid:' && location.host === 'app' &&
      location.pathname === '/index.html' && /^ws:\/\/[a-z0-9.-]+:[1-9][0-9]{0,4}$/.test(options.uri);
    // The playtest room's player belongs to this tab alone, so two tabs are two
    // players, and neither is the one this browser plays the game with: that one
    // is in localStorage, which a playtest never reads or writes.
    const playtest = options.onlineAction === 'playtest';
    const store = () => playtest ? sessionStorage : localStorage;
    const prefix = (playtest ? 'sv.playtest.1:' : 'sv.session.1:') + options.database + ':';
    const storageKey = prefix + (desktop ? options.uri : location.pathname);
    const persist = (desktop || (location.protocol === 'https:' && options.uri === 'wss://' + location.host &&
      version(location.pathname))) && /^[a-z0-9-]+$/.test(options.database) &&
      (options.onlineAction === 'host' || options.onlineAction === 'join' || playtest && !desktop);
    if (persist && playtest && typeof document !== 'undefined') document.title = 'Playtest room';
    const windowMs = 600_000, tick = 30_000;
    type Saved = { owner: string; token: string; until: number };
    let saved: Saved | undefined, stored: string | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let retried = false;
    let checking: AbortController | undefined;
    // Tells the world server this connection is still here (its heartbeat
    // reducer), so a closed tab whose disconnect never arrived can be let go.
    let pulse: ReturnType<typeof setInterval> | undefined;
    // Set by "Play in this tab" just before it reloads the page; used once.
    const takeoverKey = 'sv.takeover.1:' + storageKey;
    let takeover = false;
    if (persist) try {
      takeover = sessionStorage.getItem(takeoverKey) === '1';
      sessionStorage.removeItem(takeoverKey);
    } catch {} // Storage denied: no takeover, the player resumes as before.
    function read(name: string) {
      const raw = store().getItem(name);
      if (raw === null) return;
      try {
        const v = JSON.parse(raw);
        if (v && typeof v.owner === 'string' && v.owner && typeof v.token === 'string' &&
            v.token && v.token.length <= 4096 && Number.isSafeInteger(v.until) && v.until > Date.now()) {
          if (name === storageKey) { stored = raw; saved = v; }
          return;
        }
      } catch {}
      if (store().getItem(name) === raw) store().removeItem(name);
    }
    if (persist) try {
      read(storageKey);
      for (let i = store().length - 1; i >= 0; --i) {
        const name = store().key(i);
        if (!desktop && name && name !== storageKey && name.startsWith(prefix) && version(name.slice(prefix.length))) read(name);
      }
    } catch {} // Storage denied: only in-memory retry is possible.
    function write(value?: Saved) {
      saved = value;
      if (!persist) return;
      try {
        // A superseded tab must not overwrite or remove a newer browser session.
        if (store().getItem(storageKey) !== stored) return;
        if (value) {
          const next = JSON.stringify(value);
          store().setItem(storageKey, next);
          stored = next;
        } else if (stored !== null) {
          store().removeItem(storageKey);
          stored = null;
        }
      } catch {}
    }
    function renew() {
      // Allow one heartbeat of slack on an abrupt crash; the server decides expiry.
      if (saved) write({...saved, until: Date.now() + windowMs + tick});
    }
    function departed() {
      if (heartbeat === undefined) return;
      clearInterval(heartbeat);
      heartbeat = undefined;
      globalThis.removeEventListener('pagehide', departed);
      if (saved) write({...saved, until: Date.now() + windowMs});
    }
    function remember(owner: string, token: string) {
      saved = {owner, token, until: 0};
      if (!persist) return;
      renew();
      heartbeat = setInterval(renew, tick);
      globalThis.addEventListener('pagehide', departed);
    }
    function notice(text: string, play?: () => void) {
      if (!persist || typeof document === 'undefined') return;
      const dialog = document.createElement('dialog');
      dialog.textContent = text + ' ';
      if (play) {
        const here = document.createElement('button');
        here.textContent = 'Play in this tab';
        here.onclick = play;
        dialog.append(here);
      }
      const back = document.createElement('button');
      back.textContent = 'Return to menu';
      back.onclick = () => location.replace('../');
      dialog.append(back);
      document.body.append(dialog);
      dialog.showModal();
    }
    // Reload this page to take the player over from the other tab. Only this
    // player's connection is replaced; the other tab is told it was.
    function playHere() {
      try { sessionStorage.setItem(takeoverKey, '1'); } catch { return; }
      location.reload();
    }
    function beat(connection: DbConnection) {
      clearInterval(pulse);
      const reducers = connection.reducers as typeof connection.reducers & {
        heartbeat?: (args: Record<string, never>) => Promise<void> };
      // A world server from before heartbeats has none: nothing to send.
      if (typeof reducers.heartbeat !== 'function') return;
      pulse = setInterval(() => {
        reducers.heartbeat!({}).catch(error => {
          if (!(error instanceof Error) || error.name !== 'SenderError' || error.message !== 'Replaced') return;
          if (active.get(key) !== stop || sessions.get(key)?.connection !== connection) return;
          try { notice('This player is now playing in another tab.'); } catch { /* Unity shows its failure panel. */ }
          stop();
          options.onError('Playing in another tab');
        });
      }, tick);
    }
    function invalid() {
      write();
      notice(playtest ? 'Your place in the playtest room is gone, or the room is full. Reload this page to open it again.'
        : 'Saved player no longer valid. Local resume data cleared. Choose Host or Join again.');
    }
    let socket: DbConnection | undefined;
    function stop() {
      clearTimeout(retry);
      clearInterval(pulse);
      pulse = undefined;
      checking?.abort();
      departed();
      active.delete(key);
      const session = sessions.get(key);
      sessions.delete(key);
      try { unstream(session); unsubscribeMotion(session); unsubscribeNpcs(session); unsubscribeItems(session); unsubscribeShots(session); unsubscribeHits(session); unsubscribeSwings(session); unsubscribeBlocks(session); unsubscribeStrikes(session); unsubscribeAttacks(session); unsubscribeGear(session); unsubscribeBlows(session); unsubscribeTimings(session); unsubscribeSprint(session); unsubscribeSprintSkills(session); unsubscribeMomentum(session); unsubscribeWallrun(session); unsubscribeWalljump(session); unsubscribeWallride(session); unsubscribeFeather(session); unsubscribeFeathers(session); unsubscribeLoading(session); unsubscribeUsing(session); unsubscribeRidables(session); unsubscribeLand(session); unsubscribeDistantWorks(session); unsubscribeTowns(session); unsubscribeTrade(session); session?.subscription?.unsubscribe(); }
      finally { socket?.disconnect(); }
    }
    active.set(key, stop);
    function open() {
      const prior = saved;
      let closed = false, joined = false;
      const live = () => !closed && active.get(key) === stop;
      function end() {
        if (!live()) return;
        closed = true;
        clearInterval(pulse);
        pulse = undefined;
        departed();
        try { unstream(sessions.get(key)); unsubscribeLand(sessions.get(key)); unsubscribeDistantWorks(sessions.get(key)); unsubscribeTowns(sessions.get(key)); } catch { /* the socket is already gone */ }
        sessions.delete(key);
        socket = undefined;
        options.onDisconnected?.();
        if (active.get(key) !== stop) return;
        if (joined && saved && !retried) {
          retried=true;
          retry=setTimeout(open,1000);
          return;
        }
        active.delete(key);
        options.onError('Room connection closed');
      }
      async function failedResume() {
        if (!live() || checking) return;
        if (!persist || !prior || joined || sessions.has(key)) { end(); return; }
        // SDK 2.8.3 hides HTTP headers. Ask the same signer once, without
        // following redirects, issuing another ticket or trusting status text.
        const check = checking = new AbortController();
        const timeout = setTimeout(() => check.abort(), 2000);
        let reset = false;
        try {
          const response = await fetch(new URL('/v1/identity/websocket-token', 'https://' + location.host), {
            method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store',
            redirect: 'error', signal: check.signal,
            headers: {Authorization: 'Bearer ' + prior.token, 'X-StaticVoid-Check': 'room-v1'},
          });
          if (live() && !check.signal.aborted && response.status === 401 &&
              response.headers.get('X-StaticVoid-Identity') === 'invalid-room-v1' &&
              stored !== null && store().getItem(storageKey) === stored) {
            store().removeItem(storageKey);
            stored = null;
            saved = undefined;
            reset = true;
          }
        } catch { /* Unconfirmed, unavailable or superseded: retain the saved player. */ }
        finally { clearTimeout(timeout); checking = undefined; }
        if (!live()) return;
        if (!reset || retried) { end(); return; }
        // Share the existing single retry budget with a post-join disconnect.
        retried = true;
        closed = true;
        socket?.disconnect();
        socket = undefined;
        open();
      }
      try {
        const builder = ConnectionType.builder().withUri(options.uri).withDatabaseName(options.database)
          .onConnect((connection, identity, issued) => {
            if (!live()) { connection.disconnect(); return; }
            const id = identityText(identity);
            if (prior && id !== prior.owner) { invalid(); connection.disconnect(); end(); return; }
            socket = connection;
            // Only the page load that "Play in this tab" asked for takes over.
            const taking = takeover && !!prior;
            takeover = false;
            sessions.set(key, { connection, roomId: '', callbacks: options, live, identity: id,
              resumed: !!prior, takeover: taking,
              joined() { joined=true; remember(id,issued); beat(connection); },
              rejected(error) {
                if (!prior && persist) {
                  // Only a fresh, explicit browser entry can infer availability
                  // from this reducer. Never echo arbitrary server error text.
                  const reason = error instanceof Error && error.name === 'SenderError' ? error.message : '';
                  const hosting = options.onlineAction === 'host';
                  // The world server says only 'Unavailable': for Host, a game is
                  // already running; for Join, none is running or the room is full.
                  const message = playtest ? 'Could not open the playtest room. It may be full, or this server has none.'
                    : reason === 'Unavailable'
                    ? (hosting ? 'A game is already running. Choose Join from the menu.'
                               : 'No game is running, or it is full. Ask your host, or choose Host yourself.')
                    : (hosting ? 'Could not host this game.' : 'Could not join this game.') + ' Try again from the menu.';
                  // A missing dialog API must not prevent Unity's disconnect.
                  try { notice(message); } catch { /* Unity retains its failure panel. */ }
                  return;
                }
                if (!prior || !(error instanceof Error) || error.name !== "SenderError") return;
                if (error.message === "Unavailable") invalid();
                else if (error.message === "Already active")
                  notice("This player is already playing in another tab.", playHere);
              } });
            options.onConnected({ identity: id });
          })
          .onConnectError(() => { void failedResume(); }).onDisconnect(end);
        if (prior) builder.withToken(prior.token);
        const pending = builder.build();
        if (live() && !socket) socket = pending;
      } catch { end(); }
    }
    open();
  }
  return {
    connect,
    joinRoom(gameObject: string, roomId: string) {
      const session = sessions.get(gameObject); if (!session) return;
      if (session.roomId === roomId) return;
      session.roomId = roomId;
      session.inside = false;
      let applied = false, joined = false;
      const current = () => session.live() && session.ready === ready;
      const ready = (kind: 'movement' | 'action'): boolean => applied && joined && current() &&
        [...session.connection.db.playersInMyRoom.iter()].some(row =>
          identityText(row.identity) === session.identity && row.roomId === roomId &&
          (kind === 'action' || row.health > 0));
      session.ready = ready;
      unstream(session);
      unsubscribeMotion(session);
      unsubscribeNpcs(session);
      unsubscribeItems(session); unsubscribeShots(session); unsubscribeHits(session); unsubscribeSwings(session);
      unsubscribeBlocks(session);
      unsubscribeStrikes(session);
      unsubscribeAttacks(session);
      unsubscribeGear(session);
      unsubscribeBlows(session);
      unsubscribeTimings(session);
      unsubscribeSprint(session);
      unsubscribeSprintSkills(session);
      unsubscribeMomentum(session);
      unsubscribeWallrun(session);
      unsubscribeWalljump(session);
      unsubscribeWallride(session);
      unsubscribeFeather(session);
      unsubscribeFeathers(session);
      unsubscribeFall(session);
      unsubscribeLoading(session);
      unsubscribeUsing(session);
      unsubscribeRidables(session);
      unsubscribeLand(session); unsubscribeDistantWorks(session);
      unsubscribeTowns(session); unsubscribeTrade(session);
      session.subscription?.unsubscribe();
      session.subscription = session.connection.subscriptionBuilder().onApplied(() => {
        if (!current()) return;
        applied = true;
        watch(session);
        emit(session);
        stream(session);
      })
        .subscribe(['SELECT * FROM players_in_my_room', 'SELECT * FROM entity_in_my_room']);
      subscribeMotion(session, current);
      subscribeNpcs(session, current);
      subscribeItems(session, current);
      subscribeShots(session, current);
      subscribeHits(session, current);
      subscribeSwings(session, current);
      subscribeBlocks(session, current);
      subscribeStrikes(session, current);
      subscribeAttacks(session, current);
      subscribeGear(session, current);
      subscribeBlows(session, current);
      subscribeTimings(session, current);
      subscribeSprint(session, current);
      subscribeSprintSkills(session, current);
      subscribeMomentum(session, current);
      subscribeWallrun(session, current);
      subscribeWalljump(session, current);
      subscribeWallride(session, current);
      subscribeFeather(session, current);
      subscribeFeathers(session, current);
      subscribeFall(session, current);
      subscribeLoading(session, current);
      subscribeUsing(session, current);
      subscribeRidables(session, current);
      subscribeLand(session, current);
      subscribeDistantWorks(session, current);
      subscribeTowns(session, current);
      subscribeTrade(session, current);
      // Everyone joins the playtest room: the server makes it for the first.
      const wanted = session.callbacks.onlineAction ?? 'join';
      const intent = session.resumed ? 'resume' : wanted === 'playtest' ? 'join' : wanted;
      const reducers = session.connection.reducers as typeof session.connection.reducers & {
        playHere?: (args: { roomId: string }) => Promise<void> };
      const entry = session.takeover && typeof reducers.playHere === 'function'
        ? reducers.playHere({ roomId }) : reducers.joinRoom({ roomId, intent });
      entry.then(() => {
        if (current()) { joined = true; session.joined(); }
      }, error => {
        if (current()) {
          session.rejected(error);
          session.callbacks.onError(session.resumed ? 'Resume unavailable' : 'Room intent rejected');
        }
      });
    },
    moveIntent(gameObject: string, dx: number, dy: number) {
      const session = sessions.get(gameObject); if (!session?.ready?.('movement')) return;
      session.connection.reducers.moveIntent({ dx, dy }).catch(error => {
        // A refused step (blocked, too soon, downed) leaves the player where the
        // server has them; only a failed call ends the session.
        if (error instanceof Error && error.name === 'SenderError') return;
        if (sessions.get(gameObject) === session) session.callbacks.onError('Room intent rejected');
      });
    },
    // One 50 ms tick of continuous walking: a world-frame direction scaled to
    // 1000. The server applies it in order and publishes where it put us.
    walkIntent(gameObject: string, sequence: number, mx: number, mz: number) {
      const session = sessions.get(gameObject); if (!session?.ready?.('movement')) return;
      session.connection.reducers.walkIntent({ sequence, mx, mz }).catch(error => {
        // A refused input (malformed, not in the room) leaves us where the
        // server has us; only a failed call ends the session.
        if (error instanceof Error && error.name === 'SenderError') return;
        if (sessions.get(gameObject) === session) session.callbacks.onError('Room intent rejected');
      });
    },
    // A tick that may also jump (act 1), crouch (act 2) and hold jump to
    // mantle (act 4), and more (stepIntent in index.ts); the input may be still. A server from before jumping
    // has no stepIntent: a moving tick walks instead, and a still one is dropped.
    stepIntent(gameObject: string, sequence: number, mx: number, mz: number, act: number) {
      const session = sessions.get(gameObject); if (!session?.ready?.('movement')) return;
      const reducers = session.connection.reducers as typeof session.connection.reducers & {
        stepIntent?: (args: { sequence: number, mx: number, mz: number, act: number }) => Promise<void> };
      const call = reducers.stepIntent ? reducers.stepIntent({ sequence, mx, mz, act })
        : mx || mz ? reducers.walkIntent({ sequence, mx, mz }) : undefined;
      call?.catch(error => {
        if (error instanceof Error && error.name === 'SenderError') return;
        if (sessions.get(gameObject) === session) session.callbacks.onError('Room intent rejected');
      });
    },
    actionIntent(gameObject: string, sequence: number, choice = 0) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      session.connection.reducers.actionIntent({ sequence, choice }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    pickUp(gameObject: string, id: string) {
      const value = itemId(id); if (value === undefined) return;
      itemCall(sessions, gameObject, s => s.connection.reducers.pickUp({ itemId: value }));
    },
    // to: an armour slot, kit0.mainHand / kit0.offHand / kit1..., or pack:N.
    moveItem(gameObject: string, id: string, to: string) {
      const value = itemId(id); if (value === undefined || typeof to !== 'string' || to.length > 64) return;
      itemCall(sessions, gameObject, s => s.connection.reducers.moveItem({ itemId: value, to }));
    },
    dropItem(gameObject: string, id: string) {
      const value = itemId(id); if (value === undefined) return;
      itemCall(sessions, gameObject, s => s.connection.reducers.dropItem({ itemId: value }));
    },
    // How far this player's distant land is drawn, in cells (0 off). Older
    // world servers have no such reducer, and no distant land.
    setViewDistance(gameObject: string, cells: number) {
      const session = sessions.get(gameObject); if (!session?.live()) return;
      const reducers = session.connection.reducers as typeof session.connection.reducers & {
        setViewDistance?: (args: { cells: number }) => Promise<void> };
      if (Number.isInteger(cells) && cells >= 0) reducers.setViewDistance?.({ cells }).catch(() => { /* the view stays as it is */ });
    },
    setKit(gameObject: string, kit: number) {
      if (kit !== 0 && kit !== 1) return;
      itemCall(sessions, gameObject, s => s.connection.reducers.setKit({ kit }));
    },
    setDrawn(gameObject: string, drawn: boolean) {
      itemCall(sessions, gameObject, s => s.connection.reducers.setDrawn({ drawn: !!drawn }));
    },
    setGrip(gameObject: string, twoHanded: boolean) {
      itemCall(sessions, gameObject, s => s.connection.reducers.setGrip({ twoHanded: !!twoHanded }));
    },
    // Release a shot (an arrow) toward a world-frame aim, each axis scaled to
    // at most 1000000. Shares the action sequence with actionIntent.
    shootIntent(gameObject: string, sequence: number, ax: number, ay: number, az: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      session.connection.reducers.shootIntent({ sequence, ax, ay, az }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // Use what is in this quick slot, at this aim (as for shootIntent). item: the
    // id of the one that was shown there, as a decimal string; the server uses no
    // other. How it went comes with onUseAnswer. Shares the action sequence with
    // actionIntent. A server from before usable items has no such reducer.
    useIntent(gameObject: string, sequence: number, slot: number, item: string, ax: number, ay: number, az: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action') || !/^\d{1,20}$/.test(item)) return;
      const { useIntent } = session.connection.reducers as unknown as { useIntent?(p: { sequence: number; slot: number; item: bigint; ax: number; ay: number; az: number }): Promise<void> };
      useIntent?.call(session.connection.reducers, { sequence, slot, item: BigInt(item), ax, ay, az }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // Get on the ridable with this key, and off whatever this player is on. Both
    // share the action sequence with actionIntent. A server from before
    // ridables has neither.
    mountIntent(gameObject: string, sequence: number, ridable: string) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const { mountIntent } = session.connection.reducers as unknown as { mountIntent?(p: { sequence: number; ridable: string }): Promise<void> };
      mountIntent?.call(session.connection.reducers, { sequence, ridable }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    dismountIntent(gameObject: string, sequence: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const { dismountIntent } = session.connection.reducers as unknown as { dismountIntent?(p: { sequence: number }): Promise<void> };
      dismountIntent?.call(session.connection.reducers, { sequence }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // One stroke at the tree, mine or deposit in reach that lies most the way
    // the player faces (ax, az as for bashIntent). What comes off it goes into
    // the backpack, as items. Shares the action sequence with actionIntent. A
    // server from before gathering hasn't it.
    gatherIntent(gameObject: string, sequence: number, ax: number, az: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const { gatherIntent } = session.connection.reducers as unknown as { gatherIntent?(p: { sequence: number; ax: number; az: number }): Promise<void> };
      gatherIntent?.call(session.connection.reducers, { sequence, ax, az }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // Turn to a shopkeeper or a fence by their key, or away from whoever it was
    // (''), and take up a line of onTrade as it was shown, for any number of
    // units of a resource. Both share the action sequence with actionIntent. A
    // server from before trading has neither.
    tradeWith(gameObject: string, sequence: number, trader: string) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const { tradeWith } = session.connection.reducers as unknown as { tradeWith?(p: { sequence: number; trader: string }): Promise<void> };
      tradeWith?.call(session.connection.reducers, { sequence, trader }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    tradeIntent(gameObject: string, sequence: number, what: string, side: string, n: number, gold: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const { tradeIntent } = session.connection.reducers as unknown as {
        tradeIntent?(p: { sequence: number; what: string; side: string; n: number; gold: number }): Promise<void> };
      tradeIntent?.call(session.connection.reducers, { sequence, what, side, n, gold }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // The Bash control: a shield bash while blocking with a shield, else a
    // kick. ax, az: the way the player faces, world frame, each at most
    // 1000000. Shares the action sequence with actionIntent.
    bashIntent(gameObject: string, sequence: number, ax: number, az: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      session.connection.reducers.bashIntent({ sequence, ax, az }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // A melee swing (the front-arc sweep). ax, az: the way the player faces,
    // world frame, each at most 1000000; strafe: -1 left, 1 right, 0 neither
    // (an older server's side; a current one alternates sides whatever the
    // movement). The server picks the side and the targets. Shares the action sequence.
    swingIntent(gameObject: string, sequence: number, ax: number, az: number, strafe: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      session.connection.reducers.swingIntent({ sequence, ax, az, strafe }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // Telegraphed melee. Mouse down: begin a wind-up (or, during a swing's
    // recovery, buffer one next attack). Shares the action sequence. A server
    // from before wind-ups has no windUp: the press does nothing, and the
    // release swings at once with swingIntent instead.
    windUp(gameObject: string, sequence: number, ax: number, az: number, strafe: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const reducers = attackReducers(session);
      if (typeof reducers.windUp !== 'function') return;
      reducers.windUp({ sequence, ax, az, strafe }).catch(() => {
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // Mouse up: commit the held (or buffered) attack, exactly one swing.
    // Refused quietly when nothing is held. sequence is only for the fallback
    // swingIntent on a server from before wind-ups.
    releaseAttack(gameObject: string, sequence: number, ax: number, az: number, strafe: number) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const reducers = attackReducers(session);
      if (typeof reducers.releaseAttack !== 'function') {
        session.connection.reducers.swingIntent({ sequence, ax, az, strafe }).catch(() => {
          if (session.live()) session.callbacks.onError('Action unavailable');
        });
        return;
      }
      reducers.releaseAttack({ ax, az, strafe }).catch(error => {
        if (error instanceof Error && error.name === 'SenderError') return;
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // Focus or pointer-lock loss, a panel, a weapon change: drop a held or
    // buffered attack so no stale press fires later.
    cancelAttack(gameObject: string) {
      const session = sessions.get(gameObject);
      if (!session?.ready?.('action')) return;
      const reducers = attackReducers(session);
      if (typeof reducers.cancelAttack !== 'function') return;
      reducers.cancelAttack({}).catch(error => {
        if (error instanceof Error && error.name === 'SenderError') return;
        if (session.live()) session.callbacks.onError('Action unavailable');
      });
    },
    // Raise or lower a blocking item (a shield) in the drawn kit. Refused,
    // without ending the session, when nothing drawn can block or a hit
    // reaction broke the guard. ax, az: where the shield faces, world frame,
    // each at most 1000000 (0, 0: no facing). Raising sends the facing with
    // setGuard; lowering, or a server from before setGuard, uses the
    // one-argument setBlocking that every client version calls.
    setBlocking(gameObject: string, blocking: boolean, ax = 0, az = 0) {
      itemCall(sessions, gameObject, s => {
        const reducers = s.connection.reducers as typeof s.connection.reducers & {
          setGuard?: (args: { blocking: boolean; ax: number; az: number }) => Promise<void>;
        };
        return blocking && typeof reducers.setGuard === 'function'
          ? reducers.setGuard({ blocking: true, ax: ax | 0, az: az | 0 })
          : reducers.setBlocking({ blocking: !!blocking });
      });
    },
    disconnect(gameObject: string) {
      active.get(gameObject)?.();
    },
  };
}

export function installStaticVoidSpacetimeBridge(target: Record<string, unknown> = globalThis as unknown as Record<string, unknown>, ConnectionType: typeof DbConnection = DbConnection) {
  target.StaticVoidSpacetimeBridge = createStaticVoidSpacetimeBridge(ConnectionType);
}
