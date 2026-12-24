// One lifecycle for every server projectile: a bow's arrow (arrow.ts) and a
// melee swing's crescent (sweep.ts) alike.
//
//   launch descriptor → advance → ordered contacts → stop or expire → replicate / clean up
//
// Launch: a kind describes the shot (Launch). index.ts writes it as two rows:
// the projectile row the room draws, which changes only when the shot stops
// or its hit count does, and the server's flight row (when it left, how far
// the room's tick has flown it, when it is spent, its Pierce, its damage and
// Impact, and who it has met). A kind may keep a row of its own beside them
// (the crescent row).
// Advance: each tick of the room's shot clock flies every shot up to now
// (advance below). The kind's shape strategy says what the shot meets
// between where the last tick left it and now, in the order it meets each
// target, and where it stops by itself (geometry, the end of its flight, an
// owner it can't fly without). The shape is all that differs between kinds:
// an arrow is a point on a straight or falling path (arrow.ts fly), a
// crescent an expanding arc front (sweep.ts crescentLeg).
// Contacts: this file owns what is common to every kind. A target is met at
// most once per shot. Each contact goes to the game's handler (damage,
// reactions, blocking, attribution stay in index.ts and the game's rules),
// which says whether it counts against Pierce or passes through, as a
// crescent passes a friendly NPC; one that passes is kept, marked, so it is
// never asked about again. Pierce N stops the shot on the (N+1)th counted
// contact, at the moment it meets it.
// Stop: the first of that Pierce stop and the shape's own stop, and no
// contact after the shape's stop counts; a shot whose shape reports no stop
// by its end is spent there, so none flies (or keeps its room's clock
// running) forever. A stopped
// shot is written once (its stopped time, whether it stuck, its hit count)
// and never flies again.
// Expire: a stopped shot stays for clients to see where it stopped, longer
// when stuck in geometry (expired), then its rows are cleared away, and the
// room's clock stops once it has none.
//
// A new kind supplies only its launch descriptor, its shape strategy and its
// contact handling (index.ts shotKinds); see the world README.
//
// Pure: no tables and no imports, so it can be checked on its own.

export type Vec = {x:number, y:number, z:number};

// What a kind launches. end is the longest it can fly, in microseconds (when
// it is spent); until is the bound clients hold it at while the update that
// stops it is on its way (0: none known at launch).
export type Launch<Owner> = {
  roomId:string, owner:Owner, kind:string, origin:Vec, velocity:Vec, gravity:number,
  end:bigint, until:bigint, pierce:number, damage:number, impact:number
};

// What the lifecycle keeps of a shot's flight row between ticks: when it
// left, how far it has flown (microseconds since launch), when it is spent,
// its Pierce, and who it has met, space separated (PASSED marks one that
// passed through).
export type Progress = {launchedAt:bigint, flown:bigint, end:bigint, pierce:number, struck:string};

// What a shape strategy is asked: fly from `from` to `to` (microseconds
// since launch, never past end), meeting none of `skip`.
export type Window = {from:bigint, to:bigint, end:bigint, skip:ReadonlySet<string>};
// What it answers: each target it meets in the window, in the order it meets
// them, with the flight time (seconds) where it does; and where it stops by
// itself in the window, if it does: when (microseconds since launch), why
// ('wall', 'end', 'spent', ...) and whether it stuck in geometry.
export type Contact = {key:string, t:number};
export type Stop = {at:bigint, reason:string, stuck:boolean};
export type Leg = {contacts:readonly Contact[], stop?:Stop};

// The game's answer for one contact: it counts against Pierce, or passes
// through untouched, or is where the shot ends, whatever Pierce it has left.
export type Resolution = 'counted' | 'passed' | 'stopped';
export const PASSED = '~';

// One tick's result, for index.ts to write: the flight row's flown and
// struck, the projectile row's hit count and stopped time (0: still flying),
// and the stop, if it stopped (Pierce's stop is reason 'pierce').
export type Advanced = {flown:bigint, struck:string, hits:number, stopped:bigint, stop?:Stop};

export const seconds = (micros:bigint) => Number(micros) / 1e6;
export const micros = (s:number) => BigInt(Math.round(s * 1e6));

// Fly one shot up to now. Undefined when the clock hasn't moved it.
// resolve is asked once for each new contact, in order, with how many have
// counted before it (its place), until Pierce is used up.
export function advance(p:Progress, now:bigint, shape:(w:Window) => Leg,
    resolve:(contact:Contact, place:number) => Resolution):Advanced | undefined {
  const elapsed = now > p.launchedAt ? now - p.launchedAt : 0n;
  const to = elapsed < p.end ? elapsed : p.end;
  if (to <= p.flown && to < p.end) return undefined;
  const struck = p.struck ? p.struck.split(' ') : [];
  const skip = new Set(struck.map(key => key.startsWith(PASSED) ? key.slice(PASSED.length) : key));
  let hits = struck.filter(key => !key.startsWith(PASSED)).length;
  const limit = p.pierce + 1;
  let stop:Stop | undefined;
  if (hits >= limit) stop = {at:p.flown, reason:'pierce', stuck:false};
  else {
    const leg = shape({from:p.flown, to, end:p.end, skip});
    for (const contact of leg.contacts) {
      // Nothing past where the shape stops by itself; one met at that very
      // moment still counts.
      if (leg.stop && micros(contact.t) > leg.stop.at) continue;
      if (skip.has(contact.key)) continue;
      skip.add(contact.key);
      const answer = resolve(contact, hits);
      if (answer === 'passed') { struck.push(PASSED + contact.key); continue; }
      struck.push(contact.key);
      if (++hits >= limit || answer === 'stopped') { stop = {at:micros(contact.t), reason:'pierce', stuck:false}; break; }
    }
    stop ??= leg.stop;
    // Every shot is spent at its end, whatever its shape reports.
    if (!stop && to >= p.end) stop = {at:p.end, reason:'spent', stuck:false};
  }
  if (stop && stop.at < 1n) stop = {...stop, at:1n};
  const stopped = stop?.at ?? 0n;
  return {flown:stopped || to, struck:struck.join(' '), hits, stopped, stop};
}

// How long a stopped shot stays: stuck in geometry for a while, else just
// long enough for clients to see where it stopped.
export const STUCK_MICROS = 3_000_000n, SPENT_MICROS = 300_000n;
export const expired = (launchedAt:bigint, stopped:bigint, stuck:boolean, now:bigint) =>
  stopped > 0n && now >= launchedAt + stopped + (stuck ? STUCK_MICROS : SPENT_MICROS);
