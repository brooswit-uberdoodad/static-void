// Hit reactions and Impact: what a landed hit does to its target besides
// taking health. Pure, so the server and the tests share it; index.ts keeps
// each target's reaction in the hit_state table and applies its effects, and
// knockback.ts throws it.
//
// The result of a hit is a force, a whole number with no upper end:
//   0  nothing
//   1  a flinch: interrupts what the target was doing, and doesn't move it
//   2  a stagger: interrupts, and throws it 1 cell back
//   3  a knockdown: puts it down for a while, and throws it 2 cells back
//   4  a harder knockdown: 3 cells, 5: 4 cells and so on (cellsOf)
//
// It starts from a roll of 0 to 3 whose odds come from how much of the target's
// current health the hit took (the damage dealt divided by its health just
// before the hit, not its maximum), so the same hit is more disruptive on a
// wounded target. The game's rules turn that into odds (rules.ts reactionOdds).
// The attack's Impact is then added whole, a tier for each point (forceOf): it
// never deals more damage. Last comes what the target is already reeling from
// (escalate). A lethal hit is a death, never a reaction.

export type Reaction = 'flinch' | 'stagger' | 'knockdown';
/** A target's reaction state: normal, or a reaction that is still running. */
export type State = 'normal' | Reaction;
/** What one hit rolled. */
export type Roll = 'none' | Reaction;

export const reactions: readonly Reaction[] = ['flinch', 'stagger', 'knockdown'];

/** From this force on a target is knocked down. */
export const DOWN = 3;
const rolls: Readonly<Record<Roll, number>> = {none: 0, flinch: 1, stagger: 2, knockdown: DOWN};

/** The force of a fresh hit: what it rolled, and a tier for each point of the
 * attack's Impact. Not capped. */
export const forceOf = (rolled: Roll, impact: number): number => rolls[rolled] + Math.max(0, Math.floor(impact) || 0);

/** How a force shows: everything from a knockdown up is one, harder or not. */
export const shows = (force: number): State => force >= DOWN ? 'knockdown' : force >= 2 ? 'stagger' : force >= 1 ? 'flinch' : 'normal';

/** How far a force throws its target over open ground, in cells: one less than
 * it is, and nothing under 2. */
export const cellsOf = (force: number): number => Math.max(0, force - 1);

/** What is left of a throw as harm, when something is in the way of it: a point of
 * health, or a blow to a block, for each cell, halves up. Under half a cell is a touch. */
export const harmOf = (cells: number): number => Math.floor(Math.max(0, cells) + 0.5);

/** What a fresh hit makes of the force a target still reels from. It never
 * takes from a running reaction, and one at least as hard goes a tier over:
 *
 *   fresh:           0  1  2  3  4  5
 *   normal (0)       0  1  2  3  4  5
 *   flinching (1)    1  2  3  4  5  6
 *   staggered (2)    2  2  3  4  5  6
 *   down (3)         3  3  3  4  5  6
 *   down, harder (4) 4  4  4  4  5  6
 *
 * Once a reaction's recovery window ends the target is normal again and the
 * first row applies. */
export function escalate(running: number, fresh: number): number {
  if (fresh <= 0 || fresh < running) return running;
  return running > 0 ? fresh + 1 : fresh;
}

/** How much of the target's current health a hit took, 0 to 1. damage is the
 * health actually taken; before is the health just before the hit. */
export function ratio(damage: number, before: number): number {
  if (!(before > 0) || !(damage > 0)) return 0;
  return Math.min(1, damage / before);
}

/** The chance of each reaction for one hit, each 0 to 1, together at most 1.
 * What is left over is the chance of no reaction. */
export type Odds = {flinch?: number, stagger?: number, knockdown?: number};
/** What a game's reactionOdds sees about one hit. impact is there to be told
 * by; it is added to what the odds roll (forceOf), so odds that grow with it
 * count it twice. */
export type HitFacts = {ratio: number, impact: number, damage: number, health: number, cause: Cause, weapon: string};
/** What landed the hit: a primary action's swing, a shot, a shield bash, a
 * kick, the creature's counterattack, somebody coming down on the target's head
 * (landing), the ground it fell to (fall), or somebody thrown against it
 * (collision). */
export type Cause = 'swing' | 'shot' | 'bash' | 'kick' | 'counter' | 'landing' | 'fall' | 'collision';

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
 * unknown one reads as normal), its force where that says more than the state,
 * and when it recovers. */
export type Running = {state: string, force?: number, until: bigint};

/** A stored state, or normal if it isn't one. */
export const stateOf = (s: string): State => (reactions as readonly string[]).includes(s) ? s as State : 'normal';

/** The state a target is in at now: its reaction while it runs, else normal. */
export const active = (r: Running | null | undefined, now: bigint): State => r && r.until > now ? stateOf(r.state) : 'normal';

/** The force it still reels from at now, 0 for none. */
export function reeling(r: Running | null | undefined, now: bigint): number {
  const state = active(r, now);
  return state === 'normal' ? 0 : r!.force ?? rolls[state];
}

/** What a hit of some force does to a target at now. changed is true when it is
 * harder than what already ran (a new reaction or an escalation), which starts
 * its recovery window from now. One that isn't keeps the window it had. */
export function apply(current: Running | null | undefined, now: bigint, fresh: number, durations: Durations) {
  return become(current, now, escalate(reeling(current, now), fresh), durations);
}
/** The same for what comes at a force of its own, whatever already ran: somebody's
 * landing on the target, or somebody thrown against it. */
export function atLeast(current: Running | null | undefined, now: bigint, force: number, durations: Durations) {
  return become(current, now, Math.max(reeling(current, now), force), durations);
}
function become(current: Running | null | undefined, now: bigint, force: number, durations: Durations):
    {force: number, state: State, until: bigint, changed: boolean} {
  const state = shows(force), changed = force > reeling(current, now);
  return {force, state, changed, until: state === 'normal' ? 0n : changed ? now + durations[state] : current!.until};
}

/** Whether a state puts its target down. All of them interrupt it. */
export const putsDown = (s: State) => s === 'knockdown';

// The Bash control: one button. While actively blocking with a shield it is a
// shield bash; otherwise, with both feet on the ground, a forward kick. Neither
// deals damage by default: its Impact alone makes a shield bash at least a
// flinch and a kick at least a stagger, which throws the target a cell back. A
// character's kick skill (skills.ts) adds to its kick's. A
// game may change the numbers (rules.ts bash).
export type BashMove = {
  // Impact added to the attack's own (a shield bash adds the shield's, a kick the kicker's skill).
  impact?: number,
  // Health taken off the target.
  damage?: number,
  // How far from the attacker it reaches, in cells, and how wide its arc is,
  // in degrees either side of the aim.
  reach?: number,
  arc?: number,
  // Recovery after it, landed or not.
  cooldownMicros?: bigint,
  // Whom it meets. true: the nearest character a swing would count (sweepHit,
  // asked with 'shield' or 'kick'), never a friend, with nothing solid between.
  // false: the room's creature alone, whatever stands between.
  foes?: boolean,
};
export type BashKind = 'shield' | 'kick';
export type Bash = Record<BashKind, Required<BashMove>>;
export const defaultBash: Bash = {
  shield: {impact: 1, damage: 0, reach: 1.5, arc: 60, cooldownMicros: 600_000n, foes: false},
  kick:   {impact: 2, damage: 0, reach: 1.5, arc: 45, cooldownMicros: 700_000n, foes: true},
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
    if (!Number.isFinite(m.reach) || m.reach <= 0 || m.reach > 4) throw bad('reach must be above 0 and at most 4 cells');
    if (!Number.isFinite(m.arc) || m.arc <= 0 || m.arc > 180) throw bad('arc must be above 0 and at most 180 degrees');
    if (typeof m.cooldownMicros !== 'bigint' || m.cooldownMicros < 0n) throw bad('cooldownMicros must be a bigint, 0 or more');
    if (typeof m.foes !== 'boolean') throw bad('foes must be true or false');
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

/** The way a hit throws its target: straight away from where it came from,
 * along the larger axis (x on a tie). 0, 0 from its own spot. */
export function wayOff(fromX: number, fromZ: number, x: number, z: number): {x: number, z: number} {
  const dx = x - fromX, dz = z - fromZ;
  if (Math.abs(dx) < 1e-9 && Math.abs(dz) < 1e-9) return {x: 0, z: 0};
  return Math.abs(dx) >= Math.abs(dz) ? {x: Math.sign(dx), z: 0} : {x: 0, z: Math.sign(dz)};
}
