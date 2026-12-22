// Hit reactions and Impact: what a landed hit does to its target besides
// taking health. Pure, so the server and the tests share it; index.ts keeps
// each target's reaction in the hit_state table and applies its effects.
//
// Every landed hit may roll one reaction: a flinch (interrupts what the target
// was doing), a stagger (interrupts and knocks it back) or a knockdown (puts
// it down for a while). The odds start from how much of the target's current
// health the hit took (the damage dealt divided by its health just before the
// hit, not its maximum), so the same hit is more disruptive on a wounded
// target. An attack's Impact raises the odds without dealing more damage. The
// game's rules turn those two numbers into odds (rules.ts reactionOdds); this
// module only rolls them and decides what the roll does to a reaction that is
// already running. A lethal hit is a death, never a reaction.

export type Reaction = 'flinch' | 'stagger' | 'knockdown';
/** A target's reaction state: normal, or a reaction that is still running. */
export type State = 'normal' | Reaction;
/** What one hit rolled. */
export type Roll = 'none' | Reaction;

export const reactions: readonly Reaction[] = ['flinch', 'stagger', 'knockdown'];

/** How a fresh roll changes the state a target is already in. A roll never
 * overwrites a running reaction with a weaker one:
 *  - normal: the rolled reaction, as it is.
 *  - flinching: a flinch escalates to a stagger; a stagger or knockdown is a knockdown.
 *  - staggered: a flinch is ignored (no downgrade); a stagger or knockdown is a knockdown.
 *  - knocked down: stays knocked down (the cap).
 * A roll of none never changes the state. Once a reaction's recovery window
 * ends the target is normal again and the normal row applies. */
export const transitions: Readonly<Record<State, Readonly<Record<Roll, State>>>> = {
  normal:    {none: 'normal',    flinch: 'flinch',    stagger: 'stagger',   knockdown: 'knockdown'},
  flinch:    {none: 'flinch',    flinch: 'stagger',   stagger: 'knockdown', knockdown: 'knockdown'},
  stagger:   {none: 'stagger',   flinch: 'stagger',   stagger: 'knockdown', knockdown: 'knockdown'},
  knockdown: {none: 'knockdown', flinch: 'knockdown', stagger: 'knockdown', knockdown: 'knockdown'},
};

export const transition = (state: State, roll: Roll): State => transitions[state][roll];

/** How much of the target's current health a hit took, 0 to 1. damage is the
 * health actually taken; before is the health just before the hit. */
export function ratio(damage: number, before: number): number {
  if (!(before > 0) || !(damage > 0)) return 0;
  return Math.min(1, damage / before);
}

/** The chance of each reaction for one hit, each 0 to 1, together at most 1.
 * What is left over is the chance of no reaction. */
export type Odds = {flinch?: number, stagger?: number, knockdown?: number};
/** What a game's reactionOdds sees about one hit. */
export type HitFacts = {ratio: number, impact: number, damage: number, health: number, cause: Cause, weapon: string};
/** What landed the hit: a primary action's swing, a shot, a shield bash, a
 * kick, the creature's counterattack, somebody coming down on the target's head
 * (landing) or the ground it fell to (fall). */
export type Cause = 'swing' | 'shot' | 'bash' | 'kick' | 'counter' | 'landing' | 'fall';

/** A game's odds with their numbers checked, or undefined (no reaction) if
 * any is out of range. */
export function checkOdds(o: Odds | undefined): Required<Odds> | undefined {
  if (!o) return;
  const v = {flinch: o.flinch ?? 0, stagger: o.stagger ?? 0, knockdown: o.knockdown ?? 0};
  for (const p of Object.values(v)) if (!Number.isFinite(p) || p < 0 || p > 1) return;
  if (v.flinch + v.stagger + v.knockdown > 1 + 1e-9) return;
  return v;
}

/** One roll against checked odds, r uniform in [0, 1): the strongest reaction
 * takes the lowest numbers, so raising one chance never changes which other
 * reaction a given r picks below it. */
export function roll(odds: Required<Odds> | undefined, r: number): Roll {
  if (!odds || !(r >= 0) || r >= 1) return 'none';
  let edge = odds.knockdown;
  if (r < edge) return 'knockdown';
  edge += odds.stagger;
  if (r < edge) return 'stagger';
  edge += odds.flinch;
  if (r < edge) return 'flinch';
  return 'none';
}

/** How long each reaction lasts before the target recovers, in microseconds. */
export type Durations = Record<Reaction, bigint>;
export const defaultDurations: Durations = {flinch: 300_000n, stagger: 600_000n, knockdown: 1_500_000n};
const maxDuration = 10_000_000n;

/** A game's durations with the defaults filled in; throws on a bad one, once
 * when the module loads. */
export function checkDurations(d: Partial<Durations> | undefined): Durations {
  const out = {...defaultDurations, ...(d ?? {})};
  for (const r of reactions) {
    const v = out[r];
    if (typeof v !== 'bigint' || v <= 0n || v > maxDuration) throw Error('reactionMicros.' + r + ' must be 1 to ' + maxDuration + ' microseconds');
  }
  return out;
}

/** A target's running reaction: its state (as stored, so any string; an
 * unknown one reads as normal) and when it recovers. */
export type Running = {state: string, until: bigint};

/** A stored state, or normal if it isn't one. */
export const stateOf = (s: string): State => Object.prototype.hasOwnProperty.call(transitions, s) ? s as State : 'normal';

/** The state a target is in at now: its reaction while it runs, else normal. */
export const active = (r: Running | null | undefined, now: bigint): State => r && r.until > now ? stateOf(r.state) : 'normal';

/** What a roll does to a target at now. changed is true when the state moved
 * up the table (a new reaction or an escalation), which starts its recovery
 * window from now. A roll that leaves the state as it is keeps the window it
 * had: how long a repeated knockdown lasts, and whether it refreshes, is not
 * decided yet. */
export function apply(current: Running | null | undefined, now: bigint, rolled: Roll, durations: Durations):
    {state: State, until: bigint, changed: boolean} {
  const from = active(current, now);
  const to = transition(from, rolled);
  if (to === from) return {state: from, until: from === 'normal' ? 0n : current!.until, changed: false};
  // A transition never leads back to normal, so to is a reaction here.
  return {state: to, until: now + durations[to as Reaction], changed: true};
}

/** Whether a state interrupts what the target was doing (all of them), knocks
 * it back (stagger) or puts it down (knockdown). */
export const knocksBack = (s: State) => s === 'stagger';
export const putsDown = (s: State) => s === 'knockdown';

// The Bash control: one button. While actively blocking with a shield it is a
// shield bash; otherwise, with both feet on the ground, a forward kick that
// shoves the target back. Neither deals damage by default: its Impact is what
// gives it a chance to flinch, stagger or knock down. A game may change the
// numbers (rules.ts bash).
export type BashMove = {
  // Impact added to the attack's own (a shield bash adds the shield's).
  impact?: number,
  // Health taken off the target.
  damage?: number,
  // Cells the target is pushed straight back, whatever it rolled.
  shove?: number,
  // How far from the attacker it reaches, in cells, and how wide its arc is,
  // in degrees either side of the aim.
  reach?: number,
  arc?: number,
  // Recovery after it, landed or not.
  cooldownMicros?: bigint,
};
export type BashKind = 'shield' | 'kick';
export type Bash = Record<BashKind, Required<BashMove>>;
export const defaultBash: Bash = {
  shield: {impact: 1, damage: 0, shove: 0, reach: 1.5, arc: 60, cooldownMicros: 600_000n},
  kick:   {impact: 2, damage: 0, shove: 1, reach: 1.5, arc: 45, cooldownMicros: 700_000n},
};
export const maxImpact = 16;

/** What coming down hard does. All speeds are how fast the feet were going down
 * when they landed, in cells per second. */
export type Fall = {
  // Up to this it does nothing.
  safe?: number,
  // From this on it does the most.
  full?: number,
  // The most, in health.
  damage?: number,
  // How it grows between the two: 1 evenly, over 1 slowly at first.
  curve?: number,
};
/** A game's fall numbers with the defaults filled in; throws on a bad one. fastest
 * is the fastest anybody falls (walk.ts FALL_SPEED), the default for full. */
export function checkFall(f: Fall, fastest: number): Required<Fall> {
  const out = {safe: 10, full: fastest, damage: 3, curve: 1, ...f}, bad = (what: string) => Error('fall.' + what);
  if (!(Number.isFinite(out.safe) && out.safe >= 0 && out.safe < fastest)) throw bad('safe must be 0 or more and below ' + fastest);
  if (!(out.full > out.safe && out.full <= fastest)) throw bad('full must be over safe and at most ' + fastest);
  if (!Number.isInteger(out.damage) || out.damage < 0 || out.damage > 0xffff) throw bad('damage must be a whole number');
  if (!(out.curve >= 0.25 && out.curve <= 4)) throw bad('curve must be 0.25 to 4');
  return out;
}
/** The health a landing at some speed takes. */
export function fallDamage(f: Required<Fall>, speed: number): number {
  const part = Math.min(1, (speed - f.safe) / (f.full - f.safe));
  return part > 0 ? Math.round(f.damage * part ** f.curve) : 0;
}

/** A game's bash numbers with the defaults filled in; throws on a bad one. */
export function checkBash(b: Partial<Record<BashKind, BashMove>> | undefined): Bash {
  const out = {shield: {...defaultBash.shield, ...(b?.shield ?? {})}, kick: {...defaultBash.kick, ...(b?.kick ?? {})}};
  for (const kind of ['shield', 'kick'] as const) {
    const m = out[kind], bad = (what: string) => Error('bash.' + kind + '.' + what);
    if (!Number.isInteger(m.impact) || m.impact < 0 || m.impact > maxImpact) throw bad('impact must be a whole number 0 to ' + maxImpact);
    if (!Number.isInteger(m.damage) || m.damage < 0 || m.damage > 0xffff) throw bad('damage must be a whole number');
    if (!Number.isInteger(m.shove) || m.shove < 0 || m.shove > 3) throw bad('shove must be 0 to 3 cells');
    if (!Number.isFinite(m.reach) || m.reach <= 0 || m.reach > 4) throw bad('reach must be above 0 and at most 4 cells');
    if (!Number.isFinite(m.arc) || m.arc <= 0 || m.arc > 180) throw bad('arc must be above 0 and at most 180 degrees');
    if (typeof m.cooldownMicros !== 'bigint' || m.cooldownMicros < 0n) throw bad('cooldownMicros must be a bigint, 0 or more');
  }
  return out;
}

/** Which bash the button does: a shield bash while blocking with a shield, a
 * kick with both feet on the ground, or nothing in the air. */
export function bashKind(blocking: boolean, grounded: boolean): BashKind | undefined {
  if (blocking) return 'shield';
  return grounded ? 'kick' : undefined;
}

/** Whether a target stands within a move's reach and arc of an attacker who
 * faces along (fx, fz). A target on the attacker's own spot counts. */
export function inFront(ax: number, az: number, fx: number, fz: number, tx: number, tz: number, reach: number, arc: number): boolean {
  const dx = tx - ax, dz = tz - az, d = Math.hypot(dx, dz), f = Math.hypot(fx, fz);
  if (d > reach + 1e-9) return false;
  if (d < 1e-9 || f < 1e-9) return true;
  return (dx * fx + dz * fz) / (d * f) >= Math.cos(arc * Math.PI / 180) - 1e-9;
}

/** The cell a knockback pushes a target to: one step straight away from where
 * the hit came from, along the larger axis (x on a tie). */
export function awayStep(fromX: number, fromZ: number, x: number, z: number): {x: number, z: number} {
  const dx = x - fromX, dz = z - fromZ;
  if (Math.abs(dx) < 1e-9 && Math.abs(dz) < 1e-9) return {x, z};
  return Math.abs(dx) >= Math.abs(dz) ? {x: x + Math.sign(dx), z} : {x, z: z + Math.sign(dz)};
}
