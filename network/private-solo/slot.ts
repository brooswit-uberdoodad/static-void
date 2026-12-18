// Private server state planner only. Not part of hosted/src or a reducer.
// A future adapter must authenticate the supervisor binding independently of
// the gameplay connection, then read, plan and replace ALL rows in one transaction.
// Neither the context nor the live state is a client request payload.
type Point = { x: number; y: number };
type Encounter = {
  player: Point & { health: number; loadout: number; equipment: string;
    manualEquipment: boolean; actionSeq: number };
  entity: Point & { health: number; revision: number };
  counterPending: boolean; // The single slot's player is the only possible target.
};
type Live = Encounter & { readyAt: bigint };
export type Scope = { moduleSha256: string; roomId: string; seed: number; boundOwner: string };
type Context = Scope & {
  // Non-secret fingerprints, not bearer tokens. No first-connection enrollment.
  verifiedOwner: string | undefined;
  connection: string;
  freshProvision: boolean;
  now: bigint;
  turnMicros: bigint;
  validEncounter: (state: Encounter) => boolean; // game/grid invariants
};
type Header = Scope & { version: 1; generation: bigint };
type Active = Header & { phase: 'active'; connection: string };
type Suspended = Header & { phase: 'suspended'; saved: Encounter; recovery: bigint };
type Slot = Active | Suspended;
export type { Context, Encounter, Live, Slot };
type Request =
  | { kind: 'create'; initial: Encounter }
  | { kind: 'suspend'; generation: bigint; live: Live }
  | { kind: 'resume'; generation: bigint };

// Desired replacements, not commands to append timers. A null clock means no
// schedule. On resume use a fresh scheduled ID and arm a pending counter for
// the next full turn, never replay elapsed offline ticks or old connection IDs.
type Plan =
  | { slot: Active; live: Live; clock: bigint | null; armedAt: bigint | null }
  | { slot: Suspended; live: null; clock: null; armedAt: null };

const digest = (v: string) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const u32 = (n: number) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const u64 = (n: bigint) => typeof n === 'bigint' && n >= 0n && n <= 0xffffffffffffffffn;

export function validScope(scope: Scope): boolean {
  return digest(scope.boundOwner) && digest(scope.moduleSha256) && u32(scope.seed) &&
    typeof scope.roomId === 'string' && scope.roomId.length > 0;
}

function snapshot(ctx: Context, state: Encounter): Encounter | undefined {
  const p = state?.player, e = state?.entity;
  if (!p || !e || ![p.x,p.y,p.health,p.loadout,p.actionSeq,e.x,e.y,e.health,e.revision].every(u32) ||
      typeof p.equipment !== 'string' || typeof p.manualEquipment !== 'boolean' ||
      typeof state.counterPending !== 'boolean' ||
      (e.health && p.x === e.x && p.y === e.y) ||
      (state.counterPending && (!e.health || !p.health || !ctx.turnMicros))) return;
  // Project only the durable columns; never retain mutable live rows or leases.
  const { x,y,health,loadout,equipment,manualEquipment,actionSeq } = p;
  const copy = {
    player: { x,y,health,loadout,equipment,manualEquipment,actionSeq },
    entity: { x:e.x, y:e.y, health:e.health, revision:e.revision },
    counterPending: state.counterPending
  };
  if (ctx.validEncounter(copy) === true) return copy;
}

// undefined => reject, with NO writes. The store must compare the current
// generation inside the transaction, including when retrying a failed commit.
export function planSlot(slot: Slot | undefined, ctx: Context, request: Request): Plan | undefined {
  const { boundOwner, moduleSha256, roomId, seed, connection, now, turnMicros } = ctx;
  if (!validScope(ctx) || ctx.verifiedOwner !== boundOwner || typeof connection !== 'string' ||
      !connection || !u64(now) || !u64(turnMicros) || typeof ctx.validEncounter !== 'function') return;

  let generation = 1n;
  let live: Live;
  if (request.kind === 'create') {
    if (slot !== undefined || ctx.freshProvision !== true || request.initial?.counterPending !== false) return;
    const initial = snapshot(ctx, request.initial);
    if (!initial) return;
    live = { ...initial, readyAt: now };
  } else {
    if (ctx.freshProvision !== false || !slot || slot.version !== 1 ||
        slot.boundOwner !== boundOwner || slot.moduleSha256 !== moduleSha256 ||
        slot.roomId !== roomId || slot.seed !== seed ||
        !u64(slot.generation) || !slot.generation || slot.generation !== request.generation) return;
    generation = slot.generation + 1n;
    if (!u64(generation)) return;
    if (request.kind === 'suspend') {
      if (slot.phase !== 'active' || slot.connection !== connection || !u64(request.live?.readyAt)) return;
      const saved = snapshot(ctx, request.live);
      if (!saved) return;
      const recovery = request.live.readyAt > now ? request.live.readyAt - now : 0n;
      return {
        slot: { version:1, generation, boundOwner, moduleSha256, roomId, seed,
          phase:'suspended', saved, recovery },
        live:null, clock:null, armedAt:null
      };
    }
    if (request.kind !== 'resume' || slot.phase !== 'suspended' || !u64(slot.recovery) ||
        !u64(now + slot.recovery)) return;
    const saved = snapshot(ctx, slot.saved);
    if (!saved) return;
    live = { ...saved, readyAt: now + slot.recovery };
  }
  return {
    slot: { version:1, generation, boundOwner, moduleSha256, roomId, seed, phase:'active', connection },
    live, clock:live.entity.health && turnMicros ? turnMicros : null,
    armedAt:live.counterPending ? now : null
  };
}
