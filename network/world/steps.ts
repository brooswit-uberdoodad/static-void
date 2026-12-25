// How one of a town's people goes from one job to another.
//
// There is one way, whatever the job: whoever has one of the jobs it is taken
// `from` speaks for it, a set of gear is put aside for them, they walk to the
// place in the building where it is learnt, what it costs is paid when they get
// there, and once the time is up they are something else: the same person, with
// the same key, where they stand. What they were is open again for somebody else.
//
//   entry     from somebody without a job (the unit of the role 'folk'), which is
//             what a unit that says nothing is taken from
//   advanced  from somebody who has a job. Nobody goes further twice at the same
//             kind of building, however many of those a town has, but to be the
//             master of what they learnt there. With a `cooldown`
//             that building, and no other, takes nobody else for so long after
//   master    one at most in each building that has them, and only from their own
//             trade there: a unit of its own, of the same role. The last who has the job may be: it
//             goes on being done. Whoever rides keeps what they ride
//
// Pure: no tables. townsfolk.ts keeps the rows, and asks here.
import {ROLES, holds, inArms, mounted, offeredAt, placesAt, placesOf, trades, type Job, type JobRole, type Employer} from './jobs';
import type {Loadout} from './goods';

/** What a unit says of how it is come to (towns.ts TownUnit). */
export interface Step {
  creature: string;
  role: JobRole;
  at: string;
  from?: string[];       // the units it is taken from, by creature. Default: those without a job
  kit?: Loadout[];       // what whoever takes it is fitted out with, out of the town's stores: one of these sets
  least?: string[];      // the slots of the first set nobody takes it without, [] for none: who had to go short is fitted out later. Default: a whole set
  cooldown?: number;     // seconds the building it was learnt in takes nobody else for it
  master?: string;       // whom it is the master of: the one unit it is taken from, at the same building
}
/** Whether it is only for those who have a job already. folk: the unit of those who have none. */
export const advanced = (s: Pick<Step, 'from'>, folk: string): boolean => !!s.from?.length && !s.from.includes(folk);
/** The units somebody can come to it from. */
export const sources = (s: Pick<Step, 'from'>, folk: string): readonly string[] => s.from?.length ? s.from : [folk];
/** Whether somebody comes to a job by way of one of these: by what it is taken from, or what that is. */
export const comesFrom = <T extends {creature: string} & Step>(units: readonly T[], u: T, which: (o: T) => boolean, been: readonly T[] = []): boolean =>
  units.some(o => o !== u && !been.includes(o) && !!u.from?.includes(o.creature) && (which(o) || comesFrom(units, o, which, [...been, u])));

/** Somebody who might take it. been: the kinds of building they have already gone further at. */
export interface Hopeful {creature: string; been: readonly string[]}
/** Whether this one may come to it at a building of that name. */
export const may = (who: Hopeful, s: Step, building: string, folk: string): boolean =>
  who.creature !== s.creature && sources(s, folk).includes(who.creature) && !(advanced(s, folk) && !s.master && who.been.includes(building));
/** What a town has, as `spares` asks. */
export interface Muster {
  same: number;          // how many have the job somebody would leave, that one included, and not those already on the way out of it
  workers: number;       // workers, the same way
  hands: number;         // how many of those it cannot do without (jobs.ts FolkDef)
  holding: number;       // everybody who stays to defend it
}
/** Whether a town can spare one of these for something else. Going further never empties a job: the last who has it stays, but to be
 * the master of it, and it never goes below the workers it cannot do without, and the last who hold it never go for a job that doesn't. */
export const spares = (from: JobRole, to: JobRole, town: Muster, master = false): boolean =>
  (master || town.same > 1) && !(ROLES[from].works && !ROLES[to].works && town.workers <= town.hands) && !(holds(from) && !holds(to) && town.holding <= 1);

/** The jobs somebody can come to in a town with all of its places filled that can be, by whoever steps up and whoever takes the place they
 * leave: by the same rules as above, and by who a town takes on first (jobs.ts). A guard who was a militia member is out of
 * reach with one place for militia, since the last of them stays. home: in the town. out: at its outposts, where only those already there go further. */
export function attainable(units: readonly (Job & Step)[], town: Employer, folk: string): {home: Set<string>, out: Set<string>} {
  const home = new Set<string>(), out = new Set<string>(), met = units.filter(u => u.role !== 'folk' && (u.needs ?? []).every(town.met));
  // Somebody as they can be by now: what they do, where, and the kinds of building they have gone further at.
  const seen = new Set<string>(), people: (Hopeful & {post: boolean})[] = [];
  const reached = (who: Hopeful & {post: boolean}) => { const key = [who.post, who.creature, ...[...who.been].sort()].join('/'); return !seen.has(key) && !!seen.add(key) && !!people.push(who); };
  const roleOf = new Map(units.map(u => [u.creature, u.role])), works = (u: Job) => ROLES[u.role].works;
  /** How many may have it at once, wherever: workers no more than the town keeps, but for those at its outposts. */
  const some = (c: string) => met.filter(u => u.creature === c).reduce((n, u) => n + (home.has(c) ? Math.min(placesOf(u, town), works(u) ? town.workers : Infinity) : 0) + (out.has(c) ? town.posts * town.places[c] : 0), 0);
  // Each round may open the way to more: enough workers, somebody in arms to run to, a second to leave a job.
  for (let more = true; more;) {
    more = false;
    const workers = Math.min(town.workers, met.filter(u => works(u) && home.has(u.creature)).reduce((n, u) => n + placesOf(u, town), 0));
    const armed = met.some(u => inArms(u.role) && home.has(u.creature)), ready = workers >= town.hands;
    for (const u of met) for (const post of [false, true]) {
      if (post ? !ready : !ready && !(works(u) && !u.master) || trades(u.role) && !armed) continue;
      const at = post ? town.posts && town.places[u.creature] ? [''] : [] : offeredAt(u).filter(b => town.offered(u, b) && placesAt(u, b));
      for (const b of at) for (const who of advanced(u, folk) ? [...people] : [{creature: folk, been: [], post}]) {
        if (who.post !== post || !may(who, u, b, folk)) continue;
        if (who.creature !== folk && !spares(roleOf.get(who.creature)!, u.role, {same: some(who.creature), workers, hands: town.hands, holding: some(who.creature)}, !!u.master)) continue;
        (post ? out : home).add(u.creature);
        more = reached({creature: u.creature, been: advanced(u, folk) ? [...who.been, b] : [], post}) || more;
      }
    }
  }
  return {home, out};
}

/** Why these steps are no good together, as data, if they aren't: from nobody, or round in a circle. */
export function noSteps(units: readonly Step[]): string | undefined {
  const folk = units.find(u => u.role === 'folk')?.creature, by = new Map(units.map(u => [u.creature, u]));
  for (const u of units) {
    if (u.role === 'folk' && (u.from || u.kit || u.master || u.least)) return u.creature + ' has no job, and comes from nobody';
    if (u.from !== undefined && (!Array.isArray(u.from) || !u.from.length || new Set(u.from).size !== u.from.length || u.from.some(f => !by.has(f) || f === u.creature)))
      return u.creature + ' from must list other units of the town';
    if (u.from?.includes(folk!) && u.from.length > 1) return u.creature + ' is taken either from those without a job or from those who have one';
    if (u.master !== undefined && !(u.from?.length === 1 && u.from[0] === u.master && by.get(u.master)!.role === u.role && by.get(u.master)!.at === u.at))
      return u.creature + ' is a master, and from must name the one unit it is the master of, of the same role at the same building';
    if (u.kit !== undefined && (!Array.isArray(u.kit) || !u.kit.length || u.kit.length > 8 || u.kit.some(k => !k || !Object.keys(k).length))) return u.creature + ' kit must list 1..8 sets';
    if (u.least !== undefined && (!u.kit || !Array.isArray(u.least) || u.least.some(s => !u.kit![0][s]))) return u.creature + ' least must name slots of its first set';
    const rider = !u.master && u.from?.find(f => mounted(by.get(f)!.role));
    if (rider) return u.creature + ' is taken from ' + rider + ', who rides, and nobody gets off for good';
    if (u.cooldown !== undefined && !(Number.isInteger(u.cooldown) && u.cooldown >= 1 && u.cooldown <= 86400 && advanced(u, folk ?? ''))) return u.creature + ' cooldown must be 1..86400 seconds, for those who had a job before';
  }
  const done = new Set<string>(), on = new Set<string>();
  const round = (c: string): boolean => {
    if (done.has(c)) return false;
    if (on.has(c)) return true;
    on.add(c);
    const found = (by.get(c)!.from ?? []).some(round);
    on.delete(c); done.add(c);
    return found;
  };
  const loop = units.find(u => round(u.creature));
  return loop && loop.creature + ' can be come to from itself';
}
