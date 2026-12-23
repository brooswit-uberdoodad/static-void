// Being thrown: how a hit moves its target (impact.ts has how hard), and what
// comes of it when something is in the way. Every character goes through here, a
// player, an NPC, the room's creature or a ridable, whoever threw it.
//
// A throw is a number of cells left to go, one way along an axis. Ground covered
// uses it up, and nothing ever adds to it. The body is swept there in short steps
// of the ground everybody walks on (walk.ts), so it never passes through or ends up
// in anything: it goes up and down stairs, and over an edge it flies on at its
// height and falls from where the throw ends, as from any floor that goes.
//
// When something stops it short, what is left does harm (impact.ts harmOf) to it
// and to what it met, once each:
//   a town's block   takes it as blows, as its attacker's would be, by the same
//                    rules. If that breaks it, what it withstood comes off the
//                    throw, which goes on with the rest; if not, the throw is over.
//   somebody         takes it as damage, and what is left of the throw as their own:
//                    they go down or stagger by that and are thrown on, into whoever
//                    is behind them. The first body stops where they met.
//   anything else    stands. The throw is over.
// Nothing is rolled again for any of that. Everybody is met once a throw and all of
// them go the same way, so it ends: after LINKS bodies at the latest.
import type {Context, Actor, HitBy, Scene} from './index';
import type {Side} from './character';
import {type Other, CLEAR, open, other} from './bodies';
import {harmOf} from './impact';
import {GLIDE, DUCK, INPUT_SCALE, RADIUS, SPENT, cellOf, clinging, downhill, headroom, heightOf, move, type Walker} from './walk';
import {strokes} from './townsfolk';

/** What is left of a throw, for whoever it is passed on to. */
export type Push = {cells: number, way: {x: number, z: number}, met: Set<string>};

export interface Hooks {
  characterOf(ctx: Context, key: string): Actor | undefined;
  sceneOf(ctx: Context, roomId: string, everywhere: boolean): Scene;
  bodiesNear(ctx: Context, crowd: Scene['crowd'], columns: Scene['columns'], at: {x: number, z: number}, but: string, cells: number): Other[];
  /** The room's creature while it lives: its whole cell is in the way of everybody else on its floor. */
  creatureAt(ctx: Context, roomId: string): {key: string, x: number, z: number} | undefined;
  /** Whether the creature may stand on a cell, whoever is there. */
  walkable(ctx: Context, roomId: string): (x: number, z: number) => boolean;
  /** One that nothing moves: it keeps to its post, or what it is or sits on is braced. */
  fixed(ctx: Context, c: Actor): boolean;
  /** Keep where it is by now. */
  put(ctx: Context, c: Actor, at: Walker): void;
  /** It is in the air with nothing under it, by somebody's doing. */
  drop(ctx: Context, key: string, who: string): void;
  hit(ctx: Context, c: Actor, damage: number, by: HitBy): void;
  /** Blows to one block of a town: undefined if they aren't to do it any harm. */
  smash(ctx: Context, by: Side, at: {work: string, block: number}, blows: number): {took: number, broke: boolean} | undefined;
}

const SWEEP = 1 / 8;          // cells of a step: less than any wall is thick
const GRID = 4096;            // to the cell, as walk.ts keeps places
const FALLING = -1 / GRID;
const LINKS = 32;             // bodies one throw is passed on through

export function knockback(h: Hooks) {
  /** Throw somebody. by: the blow it comes from, which all of the harm is put down to. */
  return function fling(ctx: Context, key: string, {cells, way, met}: Push, by: HitBy) {
    const c = h.characterOf(ctx, key);
    met.add(key);
    if (!c?.health || !(way.x || way.z) || h.fixed(ctx, c)) return;
    let left = cells;
    // What it meets doesn't hurt whoever began it on their own account.
    const blow = (to: string, at: {x: number, z: number}, more: Partial<HitBy>): HitBy =>
      ({who: by.who === to ? '' : by.who, impact: 0, cause: 'collision', weapon: by.weapon, from: {x: at.x, z: at.z}, ...more});
    const hurt = (at: {x: number, z: number}, damage: number) => {
      const now = h.characterOf(ctx, key);
      if (now?.health) h.hit(ctx, now, damage, blow(key, at, {steady: true}));
    };
    const strike = (to: string, at: {x: number, z: number}) => {
      const damage = harmOf(left);
      if (!damage || met.has(to) || met.size >= LINKS) return;
      hurt(at, damage);
      const foe = h.characterOf(ctx, to);
      if (foe?.health) h.hit(ctx, foe, damage, blow(to, at, {push: {cells: left, way, met}}));
    };
    // Into something solid. hurting: whether this is where it first met something. Whether it broke.
    const crash = (at: {x: number, z: number}, block: {work: string, block: number} | undefined, hurting: boolean): boolean => {
      const damage = harmOf(left);
      if (!damage) return false;
      if (hurting) hurt(at, damage);
      const from = by.who ? h.characterOf(ctx, by.who) : undefined;
      const side: Side = from ?? {key: by.who, faction: '', sparing: !by.who.startsWith('player:')};
      const done = block && h.smash(ctx, side, block, damage);
      left = Math.max(0, left - (done?.took ?? 0));
      return !!done?.broke;
    };
    if (!c.body) return hop();
    slide();

    // On its own feet, as anybody who walks.
    function slide() {
      const {roomId} = c!;
      let scene = h.sceneOf(ctx, roomId, true), w: Walker = {...c!.body!, kick: 0, pace: 0, way: 0, speed: 0, course: 0}, others: Other[] | undefined, hurting = true;
      // Hands on a wall or a ledge come off it.
      if (clinging(w.grip ?? 0)) w = {...w, vy: FALLING, grip: SPENT};
      const from = w, tall = Math.max(c!.tall ?? 0, heightOf(w));
      const step = (d: number): Walker => {
        const {columns, slopes} = scene, beast = creature(), solid = beast ? (x: number, z: number) => scene.land(x, z) || (x === beast.x && z === beast.z) : scene.land, over = c!.mount && c!.tall ? headroom(columns, w.x, w.z, w.y, c!.tall) : columns;
        // It doesn't slide down steep ground on the way, it flies over it.
        const at = !w.vy && slopes && downhill(slopes, columns, solid, cellOf(w.x), cellOf(w.z)) ? {...w, vy: FALLING, grip: 0} : w;
        const n = move(at, way.x * INPUT_SCALE, way.z * INPUT_SCALE, GLIDE | DUCK, solid, over, false, d, slopes);
        return n.vy && !w.vy ? {...n, grip: 0} : n;
      };
      // The room's creature, if it stands on the floor this one is on: nobody on another has it in their way.
      const creature = () => {
        const beast = h.creatureAt(ctx, roomId);
        return beast && !open(scene.columns, {...w, x: beast.x, z: beast.z}, [other(scene.columns, beast.key, beast)], tall) ? beast : undefined;
      };
      const save = () => { const now = h.characterOf(ctx, key); if (now?.body && (now.body.x !== w.x || now.body.z !== w.z || now.body.y !== w.y || now.body.vy !== w.vy)) h.put(ctx, now, w); };
      while (left > 0) {
        others ??= h.bodiesNear(ctx, scene.crowd, scene.columns, w, key, 2 + Math.ceil(left));
        const d = Math.min(SWEEP, left), n = step(d), first = nearest(n);
        const next = first ? first.gap > 0 ? step(first.gap) : w : n, went = Math.abs(next.x - w.x) + Math.abs(next.z - w.z);
        w = next;
        left -= went;
        if (went) hurting = true;
        if (first) { save(); strike(first.key, w); break; }
        if (went >= d) continue;
        const thing = inFront();
        save();
        if (thing && 'key' in thing) { strike(thing.key, w); break; }
        const broke = crash(w, thing, hurting), now = h.characterOf(ctx, key);
        hurting = false;
        if (!now?.health || !now.body) return;
        // What stood on the block may have gone with it, this one too.
        w = {...w, y: now.body.y, vy: now.body.vy, grip: now.body.grip};
        if (!broke) break;
        scene = h.sceneOf(ctx, roomId, true);
        others = undefined;
      }
      save();
      const now = h.characterOf(ctx, key);
      if (now?.health && now.body?.vy && (w.x !== from.x || w.z !== from.z)) h.drop(ctx, key, by.who === key ? '' : by.who);

      // Whoever a step would run into, and how far off they are.
      function nearest(n: Walker): {key: string, gap: number} | undefined {
        let best: {key: string, gap: number} | undefined;
        for (const o of others!) {
          const dx = o.x - w.x, dz = o.z - w.z, ahead = dx * way.x + dz * way.z, aside = Math.abs(dx * way.z) + Math.abs(dz * way.x);
          if (ahead <= 0 || open(scene.columns, n, [o], tall)) continue;
          const gap = Math.max(0, Math.floor((ahead - Math.sqrt(Math.max(0, CLEAR * CLEAR - aside * aside))) * GRID) / GRID);
          if (!best || gap < best.gap || (gap === best.gap && o.key < best.key)) best = {key: o.key, gap};
        }
        return best;
      }
      // What solid thing it is up against, its middle first: the creature, or a town's block. undefined: nothing that gives.
      function inFront(): {key: string} | {work: string, block: number} | undefined {
        const beast = creature(), heights = strokes(scene.world.feet({...w, grip: w.grip ?? 0}), tall);
        for (const off of [0, RADIUS - 1 / 64, 1 / 64 - RADIUS]) {
          const x = w.x + way.x * (RADIUS + 1 / 16) + way.z * off, z = w.z + way.z * (RADIUS + 1 / 16) + way.x * off;
          if (beast && cellOf(x) === beast.x && cellOf(z) === beast.z) return {key: beast.key};
          for (const y of heights) { const block = scene.over?.blockAt(x, y, z); if (block) return block; }
        }
        return undefined;
      }
    }

    // The room's creature keeps to cells, so it goes by whole ones.
    function hop() {
      const {roomId} = c!;
      let at = {x: c!.x, z: c!.z}, hurting = true;
      while (left > 0) {
        const to = {x: at.x + way.x, z: at.z + way.z}, scene = h.sceneOf(ctx, roomId, true), {columns} = scene;
        const y = other(columns, key, at).y, others = h.bodiesNear(ctx, scene.crowd, columns, to, key, 3);
        const first = [0.25, 0.5, 0.75, 1].flatMap(d => others.filter(o => !open(columns, {x: at.x + way.x * d, z: at.z + way.z * d, y}, [o]) &&
          (o.x - at.x) * way.x + (o.z - at.z) * way.z > 0).sort((a, b) => a.key < b.key ? -1 : 1))[0];
        if (first) return strike(first.key, at);
        if (!h.walkable(ctx, roomId)(to.x, to.z)) {
          let block: {work: string, block: number} | undefined;
          for (const y of strokes(scene.world.floor(at.x, at.z))) block ??= scene.over?.blockAt(to.x, y, to.z);
          const broke = crash(at, block, hurting);
          hurting = false;
          if (!broke || !h.characterOf(ctx, key)?.health) return;
          continue;
        }
        // Less than a cell doesn't take it to the next.
        if (left < 1) return;
        h.put(ctx, h.characterOf(ctx, key)!, {...to, y: 0, vy: 0, crouch: false, grip: 0});
        at = to;
        left--;
        hurting = true;
      }
    }
  };
}
