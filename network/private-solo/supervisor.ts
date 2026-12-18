// Internal orchestration only. No renderer entry point, filesystem or child API.
import { validScope, type Scope } from './slot';

type Mode = 'create' | 'resume';
type Lease = {
  // Independent trusted storage decision. Missing/damaged metadata is NOT fresh.
  mode: Mode;
  generation: bigint;
  release(): void;
};
type Session = { verifiedOwner: string; connection: string };
type Command = Readonly<Scope & {
  connection: string;
  kind: Mode | 'suspend';
  expected: bigint;
}>;
type Receipt = Command & { committed: true; generation: bigint };
export type { Command, Receipt, Session };
type OwnedChild = {
  // Authenticated transport, not a claim made by the first loopback client.
  connect(signal: AbortSignal): Promise<Session>;
  // The adapter must revalidate the binding and run planSlot against
  // current rows inside the CAS transaction. Acknowledge only AFTER commit.
  transition(command: Command, signal: AbortSignal): Promise<Receipt>;
  stop(reason: 'orderly' | 'cleanup'): void; // request only; exited confirms termination
  exited: Promise<'clean' | 'failed'>;
};
type Dependencies = {
  acquire(): Lease | undefined; // exclusive across coordinators, or fail
  spawn(): OwnedChild; // return an owned handle immediately or leave no child
};

async function bounded<T>(ms: number, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error('Deadline')), ms);
  });
  try {
    return await Promise.race([operation(controller.signal), deadline]);
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function soloSupervisor(binding: Scope, io: Dependencies, timeoutMs: number) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000)
    throw Error('Invalid Solo deadline');
  const { moduleSha256, roomId, seed, boundOwner } = binding;
  const scope = { moduleSha256, roomId, seed, boundOwner };
  let opening: Promise<void> | undefined, closing: Promise<void> | undefined;
  let child: OwnedChild | undefined, departed = false, exitUnknown = false, released = false;
  let connection: string, generation: bigint;

  async function request<T>(send: (owned: OwnedChild, signal: AbortSignal) => Promise<T>) {
    const owned = child;
    if (!owned || departed || exitUnknown) throw Error('Child unavailable');
    const value = await bounded(timeoutMs, signal => Promise.race([
      send(owned, signal),
      owned.exited.then(() => { throw Error('Early exit'); })
    ]));
    if (departed || exitUnknown) throw Error('Early exit');
    return value;
  }

  async function transition(kind: Command['kind']) {
    const cmd = Object.freeze({ ...scope, connection, kind, expected: generation });
    const ack = await request((owned, signal) => owned.transition(cmd, signal));
    if (ack.committed !== true || ack.kind !== kind || ack.connection !== connection ||
        ack.boundOwner !== boundOwner || ack.moduleSha256 !== moduleSha256 ||
        ack.roomId !== roomId || ack.seed !== seed || ack.expected !== generation ||
        ack.generation !== generation + 1n) throw Error('Unconfirmed transition');
    generation = ack.generation;
  }

  async function stopOwned(reason: 'orderly' | 'cleanup') {
    const owned = child;
    if (!owned || departed) return false;
    try {
      owned.stop(reason);
      return (await bounded(timeoutMs, () => owned.exited)) === 'clean' && released;
    } catch {
      // A missed exit deadline is NOT permission to unlock or start another child.
      return false;
    }
  }

  async function open(mode: Mode) {
    let lease: Lease | undefined;
    try {
      if (!validScope(scope) || (mode !== 'create' && mode !== 'resume')) throw Error();
      lease = io.acquire();
      if (!lease || lease.mode !== mode || typeof lease.generation !== 'bigint' ||
          (mode === 'create' ? lease.generation !== 0n : lease.generation < 1n) ||
          lease.generation > 0xfffffffffffffffdn) throw Error();
      const held = lease;
      generation = held.generation;
      child = io.spawn();
      child.exited.then(() => {
        departed = true;
        try { held.release(); released = true; }
        catch { /* Never acknowledge a clean exit when unlock failed. */ }
      }, () => { exitUnknown = true; }); // unknown liveness: retain lease
      const session = await request((owned, signal) => owned.connect(signal));
      if (session.verifiedOwner !== boundOwner || typeof session.connection !== 'string' ||
          !session.connection) throw Error();
      connection = session.connection;
      await transition(mode);
    } catch {
      if (!child) lease?.release();
      else {
        await stopOwned('cleanup');
        if (!released) throw Error('Solo startup cleanup unconfirmed');
      }
      throw Error('Solo start failed; no fallback');
    }
  }

  async function finish() {
    if (!opening) return;
    await opening; // serialize close during startup; failed opens clean up themselves
    let saved = false;
    try {
      await transition('suspend');
      saved = true;
    } catch { /* A lost receipt is ambiguous. Never retry or replace the slot. */ }
    const stopped = await stopOwned(saved ? 'orderly' : 'cleanup');
    if (!saved) throw Error(released ? 'Solo suspend unconfirmed' : 'Solo suspend and cleanup unconfirmed');
    if (!stopped) throw Error('Solo shutdown unconfirmed');
  }

  return {
    start(mode: Mode) {
      if (opening || closing) return Promise.reject(Error('Solo already started or closed'));
      opening = Promise.resolve().then(() => open(mode));
      return opening;
    },
    close() {
      return closing ??= finish();
    }
  };
}
