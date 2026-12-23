// How a town takes what one player does to it and to those it is at war with: a
// score for each of them, kept by whoever calls this (index.ts reputation). It
// begins at 0. Below that the town is after them, at 0 or above it leaves them
// be. A score below 0 climbs back by the server's clock, one above 0 stays.
// Only numbers here: no tables, no names.

/** What a deed takes off the score with the town it was done to, and adds to
 * that with each town at war with it. */
export interface Weight {loss: number; gain: number}
/** kill: one of its people killed. block: each point of health a block of it
 * really lost. fade: seconds for each point a score below 0 climbs back.
 * least, most: how far a score can go, below 0 and above it. */
export interface ReputationDef {kill: Weight; block: Weight; fade: number; least: number; most: number}
/** A score, and when it was that: what it climbs back is counted from there (microseconds). */
export interface Standing {score: number; at: bigint}

const MOST = 1_000_000;
/** What is wrong with a game's numbers, if anything. */
export function badReputation(def: ReputationDef): string | undefined {
  const whole = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  if (typeof def !== 'object' || !def) return 'reputation needs kill, block, fade, least and most';
  for (const of of ['kill', 'block'] as const)
    if (!whole(def[of]?.loss, 0, MOST) || !whole(def[of]?.gain, 0, MOST)) return 'reputation ' + of + ' needs a loss and a gain, whole numbers of 0..' + MOST;
  if (!whole(def.fade, 1, 86400)) return 'reputation fade must be 1..86400 whole seconds for each point';
  if (!whole(def.least, -MOST, -1) || !whole(def.most, 0, MOST)) return 'reputation goes from a least below 0 to a most of 0 or more';
}

const within = (def: ReputationDef, score: number) => Math.max(def.least, Math.min(def.most, score));

/** A score as it is by now. */
export function faded(def: ReputationDef, was: Standing, now: bigint): Standing {
  if (was.score >= 0 || now <= was.at) return was;
  const each = BigInt(def.fade) * 1_000_000n, points = Number((now - was.at) / each);
  return points >= -was.score ? {score: 0, at: now} : points ? {score: was.score + points, at: was.at + BigInt(points) * each} : was;
}
/** The same once something changed it. Time already served toward the next point is kept. */
export function shifted(def: ReputationDef, was: Standing | undefined, now: bigint, by: number): Standing {
  const is = was ? faded(def, was, now) : {score: 0, at: now};
  return {score: within(def, is.score + by), at: is.score < 0 ? is.at : now};
}
/** What a grudge that had so many seconds to go comes to: a score that is back at 0 when it would have ended, or as low as one goes. */
export const owed = (def: ReputationDef, seconds: number) => Math.min(0, within(def, -Math.ceil(Math.max(0, seconds) / def.fade)));

/** The highest score first; those with exactly the same one in an order drawn by lot (random: 0 up to 1). */
export function ranked<T>(all: readonly T[], score: (t: T) => number, random: () => number): T[] {
  const left = [...all].sort((a, b) => score(b) - score(a)), out: T[] = [];
  while (left.length) {
    const same = left.filter(t => score(t) === score(left[0])).length;
    out.push(...left.splice(same > 1 ? Math.min(same - 1, Math.floor(random() * same)) : 0, 1));
  }
  return out;
}
