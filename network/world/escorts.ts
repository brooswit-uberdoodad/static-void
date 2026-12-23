// Who sees whom safe, of those who have a job at one building.
//
// An escort (jobs.ts) has no foe of its own to go after and no place in a raid. It
// has a ward: somebody else with a job at the same building, whoever that is by
// the world pack. It goes where they go, and fights whoever comes near them.
//
// Nothing is kept: who has whom follows from who is there. When a ward falls, or
// there is no way to them, the next one is there to be had in the same look.
//
// Pure: no tables. townsfolk.ts asks here.

/** How near an escort comes to its ward, so as not to be under their feet, and how far off it is with them still, in cells. */
export const CLOSE = 2, BY = 4;
/** How near its ward a foe has to be for an escort to go for it. */
export const THREAT = 7;

/** Somebody at the same building who is no escort. */
export interface Ward {
  key: string;
  marches: boolean;      // goes to a rival: they come first
}
/** Whom one of the escorts of a building looks after. Those who go out come first, and no two escorts take the same one
 * while another is without. `lost`: whom this one finds no way to. undefined: nobody. */
export function wardOf(escort: string, escorts: readonly string[], wards: readonly Ward[], lost: (key: string) => boolean = () => false): string | undefined {
  const all = wards.filter(w => !lost(w.key)), out = all.filter(w => w.marches), from = (out.length ? out : all).map(w => w.key).sort();
  return from.length ? from[Math.max(0, [...escorts].sort().indexOf(escort)) % from.length] : undefined;
}
/** Whether somebody there is with a ward: near them, off their feet, and not in front of whatever they do. */
export function beside(at: {x: number, z: number}, ward: {x: number, z: number}, facing?: {x: number, z: number}): boolean {
  const dx = at.x - ward.x, dz = at.z - ward.z, d = Math.hypot(dx, dz);
  return d >= CLOSE && d <= BY && !(facing && (facing.x || facing.z) && dx * facing.x + dz * facing.z > 0.5 * d * Math.hypot(facing.x, facing.z));
}
