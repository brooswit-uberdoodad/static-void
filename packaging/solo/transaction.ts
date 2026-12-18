// Internal, single-slot server boundary. Commands carry correlation fields,
// not authority. No transport, persistence or reducer is registered here.
import { planSlot, validScope, type Context, type Encounter, type Live, type Slot } from './slot';
import type { Command, Receipt, Session } from './supervisor';

export type Clock = { generation: bigint; interval: bigint; armedAt: bigint | null };
type Result = Readonly<{ generation: bigint }>;
export type Transaction = {
  // Independently authenticated caller and the currently authorized supervisor
  // lease. Both must remain current through commit, including after queueing.
  authenticatedPeer(): Session | undefined;
  context(): Omit<Context, 'verifiedOwner'>;
  read(): { slot: Slot | undefined; live: Live | null; clock: Clock | null };
  initialEncounter(): Encounter;
  // Synchronous, confirm each staged write. Writing the slot consumes fresh provision.
  writeSlot(slot: Slot): boolean;
  replaceLive(live: Live | null): boolean;
  replaceClock(clock: Clock | null): boolean; // replace, never append
};

// Serialize on the slot (including absence) and its lease. Run work once.
// Roll back every row on throw, cancellation before commit, or write failure.
// Resolve with the exact local callback result only AFTER commit, never a
// cached result for a similarly numbered transaction. Lost outcome => reject.
type Store = {
  transaction(signal: AbortSignal, work: (tx: Transaction) => Result): Promise<Result>;
};

function validClock(clock: Clock | null, live: Live, generation: bigint,
                    ctx: Pick<Context, 'now' | 'turnMicros'>): boolean {
  if (!live.entity.health || !ctx.turnMicros) return clock === null;
  if (!clock || clock.generation !== generation || clock.interval !== ctx.turnMicros) return false;
  if (!live.counterPending) return clock.armedAt === null;
  return typeof clock.armedAt === 'bigint' && clock.armedAt >= 0n && clock.armedAt <= ctx.now;
}

// Synchronous transaction body shared with SpacetimeDB reducers. This is
// only a proposed generation. The caller must abort on throw; it must never
// acknowledge from inside a reducer or before the store commits.
export function stageCheckpoint(tx: Transaction, command: Command): Result {
  const { kind, expected, connection, boundOwner, moduleSha256, seed, roomId } = command;
  const peer = tx.authenticatedPeer();
  const ctx = tx.context();
  if (!peer || !validScope(ctx) || peer.verifiedOwner !== ctx.boundOwner ||
      peer.connection !== ctx.connection || !connection || connection !== ctx.connection ||
      boundOwner !== ctx.boundOwner || moduleSha256 !== ctx.moduleSha256 ||
      roomId !== ctx.roomId || seed !== ctx.seed) throw Error('Unverified Solo binding');

  const { slot, live, clock } = tx.read();
  const trusted = { ...ctx, verifiedOwner: peer.verifiedOwner };
  let plan;
  if (kind === 'create') {
    if (expected !== 0n || slot !== undefined || live !== null || clock !== null ||
        ctx.freshProvision !== true) throw Error('Not a fresh Solo slot');
    plan = planSlot(slot, trusted, {kind, initial:tx.initialEncounter()});
  } else {
    if (!slot || slot.generation !== expected) throw Error('Stale Solo generation');
    if (kind === 'resume') {
      if (live !== null || clock !== null) throw Error('Solo already active');
      plan = planSlot(slot, trusted, {kind, generation:expected});
    } else if (kind === 'suspend') {
      if (!live || !validClock(clock, live, expected, ctx)) throw Error('Inconsistent Solo state');
      plan = planSlot(slot, trusted, {kind, generation:expected, live});
    }
  }
  if (!plan) throw Error('Invalid Solo transition');
  const next = plan.slot.generation;
  const timer = plan.clock === null ? null :
    { generation:next, interval:plan.clock, armedAt:plan.armedAt };
  if (tx.writeSlot(plan.slot) !== true || tx.replaceLive(plan.live) !== true ||
      tx.replaceClock(timer) !== true) throw Error('Solo write failed');
  return Object.freeze({ generation:next });
}

export function slotAdapter(store: Store) {
  return async (command: Command, signal: AbortSignal): Promise<Receipt> => {
    // Freeze the intended operation before waiting for the transaction lock.
    const { kind, expected, connection, boundOwner, moduleSha256, seed, roomId } = command;
    signal.throwIfAborted();
    let attempted = false;
    let staged: Result | undefined;
    const result = await store.transaction(signal, tx => {
      signal.throwIfAborted();
      if (attempted) throw Error('Solo transaction replay');
      attempted = true;
      staged = stageCheckpoint(tx, { kind, expected, connection, boundOwner, moduleSha256, seed, roomId });
      signal.throwIfAborted();
      return staged;
    });
    signal.throwIfAborted();
    if (!staged || result !== staged || result.generation !== expected + 1n)
      throw Error('Unconfirmed Solo commit');
    return { kind, expected, connection, boundOwner, moduleSha256, seed, roomId,
      committed:true, generation:result.generation };
  };
}
