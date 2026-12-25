// A building has one master of each job it offers that has any (steps.ts `master`).
// A master is somebody of that job who has gone on to be the best of it there: the
// same person, the same work, better gear, and they stand and fight whoever comes.
//
// Theirs is one place, and it is taken by whoever holds it or is on the way to it,
// wherever they are: out on a raid is not gone. It is open once nobody living is
// either. Then one of those who have the job, from that same building, goes to the
// master's place in it and becomes the master there. Who that is comes out of what is
// there to be seen, whoever asks and in whatever order, so two never go for one place.
//
// Pure: no tables. townsfolk.ts asks here, and speaks for the place in the same go.
import {ROLES, fights, type JobRole} from './jobs';

/** The place: the job it is for, what whoever takes it becomes, and the building, by its key. */
export interface Seat {from: string; becomes: string; work: string}
/** Somebody of the town who lives: what they are, the building they have it at, and what they are on the way to become. */
export interface Person {
  key: string;           // ends in #N, N from the first who came to the town upwards
  unit: string;
  work: string;
  going?: string;
  free: boolean;         // could go now: at home and well, not on a raid or a call, not one who found no way there a moment ago
}
/** Whether nobody has it, or is on the way to it. */
export const vacant = (seat: Seat, people: readonly Person[]): boolean =>
  !people.some(p => p.work === seat.work && (p.unit === seat.becomes || p.going === seat.becomes));

const came = (key: string) => Number(/#(\d+)$/.exec(key)?.[1] ?? 0);
/** Who goes for it: whoever has been in the town longest. Nobody while somebody has it. */
export function heir(seat: Seat, people: readonly Person[]): string | undefined {
  if (!vacant(seat, people)) return undefined;
  return people.filter(p => p.free && !p.going && p.unit === seat.from && p.work === seat.work)
    .sort((a, b) => came(a.key) - came(b.key) || (a.key < b.key ? -1 : 1))[0]?.key;
}

/** Whether somebody goes after a foe they see instead of running from it: those whose job it is, and a master among those who
 * work. A healer never runs either, and mends; whoever deals in what the town has runs, master or not (jobs.ts `shy`). */
export const brave = (unit?: {role: JobRole; master?: string}): boolean =>
  !!unit && (fights(unit.role) || !!unit.master && ROLES[unit.role].works);
