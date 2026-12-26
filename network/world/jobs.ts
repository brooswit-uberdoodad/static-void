// Who does what in a town, and how somebody comes to do it.
//
// A job is offered by a building. The world pack says so on the units of a town
// (towns.ts TownUnit): `at` is the building, `role` what the job is, `cost` and
// `seconds` what learning it takes, `needs` the other buildings it takes,
// `places` how many may hold it for each such building, and `share` how many of
// them for each of the others. Another building may offer some of the same job
// (towns.ts TownBuilding `jobs`), as a hall does guards.
//
// Where a town has a unit of the role 'folk', that is the only way in:
//
//   homes     raise townsfolk, for food, as long as there is a bed and a job for them
//   townsfolk have no job. The nearest of them within hearing of a building with
//             a job to give speaks for it, and walks there
//   the job   is paid for when they get there, once, and learnt inside. Then the
//             same person is a worker, a guard, whatever it was: same key, same
//             place, another unit. Nobody comes out of nothing
//
// They keep their job until they die. A place somebody leaves is open again.
//
// Who holds the town, and what with: guards and militia stay and defend it, and
// soldiers are the ones who raid. So are riders and pilots, who are taken on for a
// mount or a machine that stands ready for them. An escort goes with one of those
// who have a job at the same building. Training any of them takes gold. Guards
// and soldiers take metal as well; militia have wooden clubs, and never do. So a
// town has somebody to defend it before it has smelted anything.
//
// Pure: no tables. townsfolk.ts keeps the rows, and asks here.
import {covers, parts, plus, type Price, type Resource} from './ledger';

/** What each kind of job does; whoever adds one says all of it here, and nobody
 * asks for a role by name to find out. */
interface Role {
  works: boolean;        // gathers, carries, builds and mends
  fights: boolean;       // goes after foes, and is one of those who hold the town
  raids: boolean;        // goes out to a rival; who fights as well counts towards the size of a raid, escorts aside
  mends: boolean;        // sees to the hurt
  rides?: 'mount' | 'machine'; // on one of those, made for the job (towns.ts BuiltRide): a machine is what holds a weapon of its own
  wards?: boolean;       // goes with somebody else of its building, wherever they go, and fights whoever comes near them (escorts.ts)
  rounds?: boolean;      // goes round the town while there is nothing else (guards.ts)
  shy?: boolean;         // no match for any foe: runs from one who comes near to whoever defends the town
  purse: 'town' | 'war'; // whose stock pays for them: what is put by for soldiers, or the rest
  takes?: readonly Resource[]; // what learning it always costs some of (noJob)
  spares?: readonly Resource[]; // and what it never does
  trades?: 'shop' | 'fence' | 'finds'; // keeps a counter and sells what the town can spare; goes about buying and selling what is left over; or brings that in off the ground
}
export const ROLES = {
  folk: {works: false, fights: false, raids: false, mends: false, purse: 'town'},
  worker: {works: true, fights: false, raids: false, mends: false, purse: 'town'},
  guard: {works: false, fights: true, raids: false, mends: false, rounds: true, purse: 'war', takes: ['gold', 'metal']},
  militia: {works: false, fights: true, raids: false, mends: false, purse: 'war', takes: ['gold', 'wood'], spares: ['metal']},
  soldier: {works: false, fights: true, raids: true, mends: false, purse: 'war', takes: ['gold', 'metal']},
  rider: {works: false, fights: true, raids: true, mends: false, rides: 'mount', purse: 'war', takes: ['gold', 'metal']},
  pilot: {works: false, fights: true, raids: true, mends: false, rides: 'machine', purse: 'war', takes: ['gold', 'metal']},
  escort: {works: false, fights: true, raids: true, mends: false, wards: true, purse: 'war', takes: ['gold', 'metal']},
  healer: {works: false, fights: false, raids: true, mends: true, purse: 'war'},
  shopkeeper: {works: false, fights: false, raids: false, mends: false, trades: 'shop', shy: true, purse: 'town'},
  fence: {works: false, fights: false, raids: false, mends: false, trades: 'fence', shy: true, purse: 'town'},
  custodian: {works: false, fights: false, raids: false, mends: false, trades: 'finds', shy: true, purse: 'town'}
} as const satisfies Record<string, Role>;
export type JobRole = keyof typeof ROLES;
export const isRole = (r: unknown): r is JobRole => typeof r === 'string' && Object.prototype.hasOwnProperty.call(ROLES, r);
/** Neither a worker nor without a job: whoever is paid from what was put by for soldiers. */
export const inArms = (r: JobRole): boolean => ROLES[r].purse === 'war';

/** Goes after foes. */
export const fights = (r: JobRole): boolean => ROLES[r].fights;
/** Fights, and stays at home to do it: what guards.ts is about. */
export const holds = (r: JobRole): boolean => fights(r) && !ROLES[r].raids;
/** Sees somebody else of their building safe (escorts.ts). */
export const escorts = (r: JobRole): boolean => !!(ROLES[r] as Role).wards;
/** One of those a raid is made of: with too few of them there is none, and with all of them gone it is over. */
export const marches = (r: JobRole): boolean => fights(r) && ROLES[r].raids && !escorts(r);
/** What has to be made for them before they are taken on, if anything. */
export const mounted = (r: JobRole): 'mount' | 'machine' | undefined => (ROLES[r] as Role).rides;
/** Goes the rounds of the town. */
export const patrols = (r: JobRole): boolean => !!(ROLES[r] as Role).rounds;
/** Neither works nor fights, but deals in what the town has. */
export const trades = (r: JobRole): Role['trades'] => (ROLES[r] as Role).trades;
/** Runs from a foe whatever a pack says of those without a job and of workers (FolkDef `shelters`, `flees`). */
export const shy = (r: JobRole): boolean => !!(ROLES[r] as Role).shy;
/** Has a use for what a smith makes: not those who never cost any metal. */
export const smithed = (r: JobRole): boolean => !ROLES[r].works && !trades(r) && !(ROLES[r] as Role).spares?.includes('metal');

/** What a unit says of its job. */
export interface Job {
  creature: string;      // the unit; what somebody is once they have the job
  role: JobRole;
  at: string;            // the building that offers it
  needs?: string[];      // other buildings it takes
  cost: Price;
  seconds: number;       // to learn it, once there and paid for
  places?: number;       // how many may hold it for each such building in use; as many as its share allows if not said
  share?: number;        // how many of these for each of the others in arms (default 1)
  also?: Readonly<Record<string, number>>; // the other buildings that offer it, and how many may hold it from each such building
  master?: string;       // whom it is the master of (steps.ts)
  mounts?: boolean;      // each who has it rides one that was made for it: its places are for those, and its master has one of them
}
/** Why a town with townsfolk can't offer this job at its price, if it can't. */
export function noJob({role, cost}: Pick<Job, 'role' | 'cost'>): string | undefined {
  const {takes = [], spares = []}: Role = ROLES[role], lacks = takes.find(r => !cost[r]), has = spares.find(r => cost[r]);
  return lacks ? 'is a ' + role + ', and must cost some ' + lacks : has ? 'is a ' + role + ', and must cost no ' + has : undefined;
}
/** How a town with townsfolk goes about it (towns.ts TownsDef folk). */
export interface FolkDef {
  start: number;         // how many of them are there on the first day
  hands: number;         // while there are fewer workers than this, nobody takes any other job
  near: number;          // how far off a building's jobs are heard of, in cells, straight over
  idle: number;          // no more are raised while so many are without a job, nor ever more than there are jobs for (employs)
  /** How many people's food a town lays by while its fields bear, 3 or more, and half that while fewer than
   * `hands` of them work. Without it a town keeps enough for the next two or three, and one whose workers are killed soon
   * has nobody to raise. */
  meals?: number;
  /** How many workers' pay a town keeps by, 1 if not said: nothing is built with it, no ground bought, and none of it goes
   * to war, so that it can take on others for those who fall together. A town that says it raises no more than one beyond
   * those it can pay, and earns the pay of the next worker it can't do without before it repairs. */
  wages?: number;
  /** Nobody is raised, comes out or is taken on to work while a foe is this near the building's door, in cells. Who was on
   * the way has eaten, and waits. Without it a home goes on sending them out, and the food goes with them. */
  quiet?: number;
  /** With nobody at work and too little gold in all the town to pay the first who would be, those without a job dig for it
   * themselves and bring it home. Without it such a town has people and nothing for them to do, for good. */
  digs?: boolean;
  /** With more foes in the town or near it than its own fighters there can hold off, whoever can't fight leaves for its mine
   * or its forest, and comes back when it is clear. Without it they stay at their work and fall with it. */
  flees?: boolean;
  /** Those without a job walk about, from one corner of a building that stands to one of another, their town's outposts and what
   * stands round those too, until there is a job for them: they hear of it wherever they are. Without it they wait inside the gate. */
  wanders?: boolean;
  /** Those without a job run from a foe who comes near, before they go for a job or anywhere: to somebody of their town in arms
   * whom they can get to, or, with nobody, wherever is farthest from it. Without it they take no notice. */
  shelters?: boolean;
  /** What its shops are known for (`staple`) and are out of is made before the next thing is built, by one of its people at a time,
   * for the whole price. Never while something is to be mended, a foe is about or needed gear can be made, up to the moment it is paid
   * for, nor out of what any of that takes. Without it shops wait until there is nothing left to build and gear for everybody lies ready. */
  shops?: boolean;
  /** An emergency: a town with nobody left raises one more even with nothing to feed them, and one with fewer than half its
   * hands takes a worker on for less than their price. In a game with beds to walk up to it is only the second. Off unless a
   * pack says so: then nobody ever comes without the food for them, and a town that has lost everybody and what it kept by is gone. */
  relief?: boolean;
}

/** A town as those who hand out jobs see it. */
export interface Hiring {
  jobs: readonly Job[];
  stands(building: string): number;        // how many of them are in use
  met(building: string): boolean;          // whether one of the `needs` is
  count(creature: string): number;         // who has the job, is learning it or on their way to it
  lacks?(creature: string): Price | undefined; // nothing stands ready for one more to ride: what one costs (default: they ride nothing that is made)
  workers: number;                         // the most workers a town keeps
  hands: number;
  purse: Record<'town' | 'war', Price>;    // what may be spent, those on their way counted as spent
  /** Who has the job from the one building that is asked, is learning it there or on the way. Without it only the town's number counts. */
  here?(creature: string): number;
  /** Whether there is somebody to take it here now, a place for them and a set of what it takes (steps.ts). Nobody else waits for
   * one that can't be had. Without it anybody can take any. */
  can?(creature: string): boolean;
  /** Put off for now, though the town could have it: nobody is taken on for it, and nobody who has a place to hold waits
   * their turn behind it (waitingFor). Without it nothing is. */
  later?(creature: string): boolean;
}
/** How many may hold a job from one building of this name: none where it isn't offered. */
export const placesAt = (j: Job, building: string): number => building === j.at ? j.places ?? Infinity : j.also?.[building] ?? 0;
/** The buildings that offer it, its own first. */
export const offeredAt = (j: Pick<Job, 'at' | 'also'>): string[] => [j.at, ...Object.keys(j.also ?? {})];
/** The jobs there are to have at one building of this name, the first to fill
 * first: workers while the town is short of them, and then whichever of the
 * rest is furthest behind its share. Only what can be paid for now. */
export function openings(h: Hiring, building: string): Job[] {
  const {open, wanted, pays, part, works} = asked(h);
  return h.jobs.filter(j => taken(h, j, c => h.here?.(c) ?? 0) < placesAt(j, building) && open(j) && wanted(j) && pays(j) && !h.later?.(j.creature))
    .sort((a, b) => Number(works(b)) - Number(works(a)) || part(a) - part(b) || h.jobs.indexOf(a) - h.jobs.indexOf(b));
}
/** What the town would take somebody on for now, whichever building of it, if it could pay: nobody goes further on what these cost. */
export function unpaid(h: Hiring): Job[] {
  const {open, wanted, pays} = asked(h);
  return h.jobs.filter(j => open(j) && wanted(j) && !pays(j) && !h.later?.(j.creature));
}
/** How many places of a job are taken, by who is there. */
const taken = (h: Hiring, j: Job, who: (creature: string) => number): number =>
  who(j.creature) + (j.mounts ? h.jobs.reduce((n, o) => n + (o.master === j.creature ? who(o.creature) : 0), 0) : 0);
/** How many may hold a job from all the buildings that offer it together. */
const roomFor = (j: Job, stands: (building: string) => number): number => offeredAt(j).reduce((n, b) => n + (stands(b) && placesAt(j, b) * stands(b)), 0);
function asked(h: Hiring) {
  const room = (j: Job) => roomFor(j, h.stands);
  const open = (j: Job) => j.role !== 'folk' && (j.needs ?? []).every(h.met) && taken(h, j, h.count) < room(j) && (h.can?.(j.creature) ?? true);
  const lacks = (j: Job) => h.lacks?.(j.creature);
  const part = (j: Job) => h.count(j.creature) / (j.share ?? 1);
  const works = (j: Job) => ROLES[j.role].works, workers = h.jobs.filter(works).reduce((n, j) => n + h.count(j.creature), 0);
  const armed = h.jobs.filter(j => inArms(j.role)).reduce((n, j) => n + h.count(j.creature), 0);
  // One whose mount is still to be made is not taken on yet, but is saved up for like any other.
  const purse = (j: Job) => h.purse[ROLES[j.role].purse], pays = (j: Job) => !lacks(j) && covers(purse(j), j.cost);
  // Nobody gets a whole share ahead of those the town has fewest of, so what is put by adds up for the dearer ones.
  // But only where it does: whoever wants something this one doesn't cost, metal say, is no nearer to it for their
  // waiting. Then they may go on past their share, up to the places there are; a job that says none keeps to it.
  const arms = h.jobs.filter(j => !works(j) && !trades(j.role) && open(j)), fewest = (of: Job[]) => Math.min(Infinity, ...of.map(part));
  const saving = (o: Job, j: Job) => parts(lacks(o) ?? o.cost).every(([r, n]) => (purse(o)[r] ?? 0) >= n || !!j.cost[r]);
  // Nor do they wait for whoever only waits their own turn, behind somebody the town can't have yet: nothing is put by for those.
  const turn = (j: Job) => part(j) < fewest(arms) + 1;
  const due = (j: Job) => j.places === undefined ? turn(j) : part(j) < fewest(arms.filter(o => !h.later?.(o.creature) && saving(o, j) && (o.places !== undefined || turn(o)))) + 1;
  const wanted = (j: Job) => {
    // A master was one of the same trade: the town has as many at work and in arms as before.
    if (j.master) return workers >= h.hands;
    // Nobody minds a town's trade before it has its hands, and somebody to run to.
    if (trades(j.role)) return workers >= h.hands && armed > 0;
    if (!works(j)) return workers >= h.hands && due(j);
    if (workers < h.hands) return true;
    // Past the hands it cannot do without, turn and turn about with those in arms, where any of them can be had.
    return workers < h.workers && (workers <= armed || !arms.some(j => due(j) && pays(j)));
  };
  return {open, wanted, pays, part, works};
}
/** The first job there is to have at an outpost that has so many places of each kind, in the order it lists them:
 * nobody goes out there before the town has the hands it cannot do without. there: who has a place at it, or is on the way. */
export function posting(h: Hiring, places: Readonly<Record<string, number>>, there: (creature: string) => number): Job | undefined {
  const hands = h.jobs.filter(j => ROLES[j.role].works).reduce((n, j) => n + h.count(j.creature), 0);
  return hands < h.hands ? undefined : Object.keys(places).flatMap(c => h.jobs.filter(j => j.creature === c))
    .find(j => (j.needs ?? []).every(h.met) && there(j.creature) < places[j.creature] && (h.can?.(j.creature) ?? true) && !h.lacks?.(j.creature) && covers(h.purse[ROLES[j.role].purse], j.cost));
}
/** How many people an outpost will still ask for until it has whoever deals there, a fence or a custodian: the places nobody
 * has yet or is on the way to, up to the last of those, since the ones it lists first are filled first (posting). None at one with
 * no such place. takes: whether somebody without a job can have it. there: as for posting. */
export function waitingFor(jobs: readonly Job[], places: Readonly<Record<string, number>>, there: (creature: string) => number, takes: (j: Job) => boolean): number {
  const all = Object.keys(places).flatMap(c => jobs.filter(j => j.creature === c && takes(j))).map(j => ({deals: !!trades(j.role), left: Math.max(0, places[j.creature] - there(j.creature))}));
  const last = all.reduce((n, o, i) => o.deals && o.left ? i : n, -1);
  return all.slice(0, last + 1).reduce((n, o) => n + o.left, 0);
}
/** What a town has to give out jobs with, whoever has them now. */
export interface Employer {
  offered(j: Job, building: string): number; // how many buildings of that name offer that job now
  met(building: string): boolean;            // whether one of the `needs` is
  workers: number;                           // the most workers it keeps
  hands: number;                             // and how many it cannot do without
  posts: number;                             // how many outposts stand or are being built
  places: Readonly<Record<string, number>>;  // what each of those has places for
}
/** How many may hold a job in the town itself, its outposts left out. */
export const placesOf = (j: Job, town: Pick<Employer, 'offered'>): number => roomFor(j, b => town.offered(j, b));
/** How many people a town has work for, whoever has it now: every place of every job at the buildings that offer it, workers up to
 * the most it keeps, and what its outposts have places for besides. No end to it where a job says no number of places, a soldier's
 * say: whoever wants a town to stop there says how many each building has.
 * reach: the jobs somebody can come to, in the town and at its outposts (steps.ts attainable). Places nobody can ever fill are no work.
 * have: what those who live there do already. Whoever has a job nobody could come to now keeps it, and takes no place from the next one. */
export function employs(jobs: readonly Job[], town: Employer, reach: {home: ReadonlySet<string>, out: ReadonlySet<string>}, have: readonly {creature: string, out: boolean}[] = []): number {
  const sum = (of: Job[]) => of.reduce((n, j) => n + placesOf(j, town), 0), works = (j: Job) => ROLES[j.role].works;
  // Whoever is the master of those who ride has one of their places, and is nobody more.
  const own = jobs.filter(j => reach.home.has(j.creature) && !jobs.some(o => o.mounts && o.creature === j.master));
  return Math.min(town.workers, sum(own.filter(works))) + sum(own.filter(j => !works(j))) + town.posts * [...reach.out].reduce((n, c) => n + (town.places[c] ?? 0), 0)
    + have.filter(h => !(h.out ? reach.out : reach.home).has(h.creature) && jobs.some(j => j.creature === h.creature && j.role !== 'folk')).length;
}
/** How many beds a town keeps from those it takes on for one kind of job, so that there is one for whoever it needs more: they are taken on
 * out of the beds that are over. In any of them somebody lives for good.
 * from its workers, past the hands it cannot do without: one for each place to hold it, for its fence and its custodian, and for as many as go on a raid, before it has any.
 * from whoever deals: one for each place to hold it, for as many as go on a raid, and for the workers it has, not for those it may still take on.
 * from its shopkeepers: one for all of those, for every worker it keeps, and for everybody its outposts have places for. A job that says no number of places counts for those who have it.
 * reach: as for employs. A place nobody of the town can come to keeps no bed, nor does one an outpost has for the people of another town.
 * raid: how many go on one. count: who has the job in the town, is learning it or on the way. */
export function bedsKept(from: 'works' | 'deals' | 'shops', jobs: readonly Job[], town: Employer, reach: {home: ReadonlySet<string>, out: ReadonlySet<string>}, raid: number, count: (creature: string) => number): number {
  const own = jobs.filter(j => reach.home.has(j.creature)), works = own.filter(j => ROLES[j.role].works), sum = (of: Job[], each: (j: Job) => number) => of.reduce((n, j) => n + each(j), 0);
  const kept = sum(own.filter(j => holds(j.role) || from !== 'deals' && trades(j.role) && trades(j.role) !== 'shop'), j => { const all = placesOf(j, town); return all < Infinity ? all : count(j.creature); });
  return kept + (jobs.some(j => marches(j.role)) ? raid : 0) + (from === 'works' ? 0 : from === 'deals' ? sum(works, j => count(j.creature)) : Math.min(town.workers, sum(works, j => placesOf(j, town)))) +
    (from === 'shops' ? town.posts * [...reach.out].reduce((n, c) => n + (town.places[c] ?? 0), 0) : 0);
}
/** Whether a town has places for as many as go on a raid, in jobs somebody there can come to (reach, as for employs). */
export const musters = (jobs: readonly Job[], town: Pick<Employer, 'offered'>, home: ReadonlySet<string>, raid: number): boolean =>
  jobs.reduce((n, j) => n + (marches(j.role) && home.has(j.creature) ? placesOf(j, town) : 0), 0) >= raid;
/** Who hears of a job first: the nearest of these to the building's door, no
 * further than `near`. Of two as near, the first by key. */
export function nearest<T extends {key: string, x: number, z: number}>(folk: readonly T[], door: {x: number, z: number}, near: number): T | undefined {
  const off = (f: T) => Math.hypot(f.x - door.x, f.z - door.z);
  return folk.filter(f => off(f) <= near).sort((a, b) => off(a) - off(b) || (a.key < b.key ? -1 : 1))[0];
}
/** Whether a home raises one more: a bed free, a job for them one day (employs), nobody much without one, and
 * the food for it. Who is there already stays, however many more than that they are. A town with two hands or more also keeps by what the next
 * one eats, so that whatever becomes of the rest, somebody can be raised again. */
export function raises(folk: Job, town: {beds: number, jobs: number, living: number, idle: number, workers: number, food: Price}, def: FolkDef): boolean {
  return town.living < Math.min(town.beds, town.jobs) && town.idle < def.idle &&
    covers(town.food, town.workers > 1 ? plus(folk.cost, folk.cost) : folk.cost);
}
