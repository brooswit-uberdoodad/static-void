// Who sees whom safe, of those who have a job at one building.
//
// An escort (jobs.ts) has no foe of its own to go after and no place in a raid. It
// has a ward: somebody else with a job at the same building, whoever that is by
// the world pack. It goes where they go, and fights whoever comes near them.
//
// It takes one on in its town, and keeps to that one while it is out. When they
// fall out there it goes home, before it goes anywhere with anybody else.
//
// Pure: no tables. townsfolk.ts asks here.

/** How near an escort comes to its ward, so as not to be under their feet, and how far off it is with them still, in cells. */
export const CLOSE = 2, BY = 4;
/** How near its ward a foe has to be for an escort to go for it. One within BY of itself it fights too, ward or none. */
export const THREAT = 7;

/** Somebody at the same building who is no escort. */
export interface Ward {
  key: string;
  marches: boolean;      // has a job that goes to a rival: they come before those who stay
  out?: boolean;         // and is out on a raid now: they come first of all
}
/** Whom one of the escorts of a building looks after. Those out on a raid come first, then those who go on one, and no two escorts take the same one
 * while another is without. escorts: those there to be given somebody. `lost`: whom this one finds no way to. `taken`:
 * who has one with them already, who is out. undefined: nobody. */
export function wardOf(escort: string, escorts: readonly string[], wards: readonly Ward[], lost: (key: string) => boolean = () => false, taken: (key: string) => boolean = () => false): string | undefined {
  const all = wards.filter(w => !lost(w.key)), some = [all.filter(w => w.out), all.filter(w => w.marches), all].find(l => l.length) ?? [];
  const alone = some.filter(w => !taken(w.key)), from = (alone.length ? alone : some).map(w => w.key).sort();
  return from.length ? from[Math.max(0, [...escorts].sort().indexOf(escort)) % from.length] : undefined;
}
/** Whether somebody there is with a ward: near them, off their feet, and not in front of whatever they do. */
export function beside(at: {x: number, z: number}, ward: {x: number, z: number}, facing?: {x: number, z: number}): boolean {
  const dx = at.x - ward.x, dz = at.z - ward.z, d = Math.hypot(dx, dz);
  return d >= CLOSE && d <= BY && !(facing && (facing.x || facing.z) && dx * facing.x + dz * facing.z > 0.5 * d * Math.hypot(facing.x, facing.z));
}
/** Who has a turn, in what order: as they come, but whoever looks after somebody not before them. `minds`: the key of
 * whom one of them looks after, if anybody, and `key` their own. They wait for theirs, and nobody else gives up their
 * place for that: the rest stay in the order they came in. Nobody is left out, and nobody has two. */
export function inStep<T>(due: readonly T[], minds: (one: T) => string | undefined, key: (one: T) => string): T[] {
  const ahead = new Set(due.map(key)), waits = new Map<string, T[]>(), out: T[] = [];
  const goes = (one: T) => { out.push(one); for (const o of waits.get(key(one)) ?? []) goes(o); };
  for (const one of due) {
    const who = minds(one);
    ahead.delete(key(one));
    if (who !== undefined && ahead.has(who)) waits.set(who, [...waits.get(who) ?? [], one]); else goes(one);
  }
  return out;
}
/** How much later the next turn is, of one who has it at `at` and is to have it with the other, at `theirs`, both every `every`: 0 when
 * they fall together, and `most` at the most, so nobody goes without for long, however often the other's turn moves. */
export function lateBy(at: bigint, theirs: bigint, every: bigint, most = every): bigint {
  const late = ((theirs - at) % every + every) % every;
  return late < most ? late : most;
}
