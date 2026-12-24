// A building has one master of each job it offers. A master is somebody of that
// job who has gone on to be the best of it there: the same person, the same work,
// better gear, and they stand and fight whoever comes.
//
// Theirs is one place, and it is taken by whoever holds it or is on the way to it,
// wherever they are: out on a raid is not gone. It is open once nobody is. Then one
// of those who have the job, from that same building, goes to the master's place in it
// and becomes the master there. Who that is comes out of what is there to be seen, so
// two never go for one place, and nobody has to be told.
//
// Pure: no tables. townsfolk.ts asks here.

/** A master's place: the job it is for, the building, and what whoever takes it becomes. */
export interface Seat {job: string; plot: string; becomes: string}
/** Somebody of the town who lives: what they are, whose building they are of, and what they are on the way to become. */
export interface Person {
  key: string;
  unit: string;
  plot: string;
  going?: string;        // what they are off to become already, if anything
  free: boolean;         // nothing holds them: not hurt, not out on a raid, not taken on for a call
  since: number;         // when they took the job: who has been at it longest goes first
  shun?: readonly string[]; // the seats they found no way to
}
export const seatKey = (s: Seat): string => s.becomes + '@' + s.plot;

/** The places nobody has and nobody is on the way to. */
export const vacant = (seats: readonly Seat[], people: readonly Person[]): Seat[] =>
  seats.filter(s => !people.some(p => p.plot === s.plot && (p.unit === s.becomes || p.going === s.becomes)));

/** Who goes for which, by their key: one each, and never two for one place. */
export function heirs(seats: readonly Seat[], people: readonly Person[]): Map<string, Seat> {
  const out = new Map<string, Seat>();
  for (const s of [...vacant(seats, people)].sort((a, b) => seatKey(a) < seatKey(b) ? -1 : 1)) {
    const next = people.filter(p => p.free && !p.going && p.unit === s.job && p.plot === s.plot && !out.has(p.key) && !p.shun?.includes(seatKey(s)))
      .sort((a, b) => a.since - b.since || (a.key < b.key ? -1 : 1))[0];
    if (next) out.set(next.key, s);
  }
  return out;
}

/** Whether somebody on the way to a place may still have it, once there: nobody else became it, and of those who are
 * off to it, they are the one it falls to. Two can only be when both set off before either was seen. */
export function mayTake(seat: Seat, key: string, people: readonly Person[]): boolean {
  const there = people.filter(p => p.plot === seat.plot);
  if (there.some(p => p.unit === seat.becomes && p.key !== key)) return false;
  const first = there.filter(p => p.going === seat.becomes).sort((a, b) => a.since - b.since || (a.key < b.key ? -1 : 1))[0];
  return !!first && first.key === key;
}
