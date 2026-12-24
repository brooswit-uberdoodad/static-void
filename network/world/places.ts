// Being somewhere else at once (effects.ts blink, scatter, swap, anchor, fetch), and a
// leap: the ways a usable item puts somebody where they didn't walk to. Everybody goes
// through here, a player, an NPC or the room's creature, whoever does it to them.
//
// Nobody is ever put into anything or anybody, or where there is no floor: it is a
// cell's middle, with a floor under it at most RISE cells higher or lower than their
// own, room for all of them over it and nobody there. The exceptions are the places
// somebody was in a moment ago, whom they change with or who was they themselves.
// To go there on their own account they have to see it: nothing solid between them and
// how they would stand there. When there is no such place, nothing happens.
import type {Context, Actor, Scene} from './index';
import {type Target, type Vec, inBurst} from './arrow';
import {BODY, CROUCH, GRAVITY, PACE, SKIDS, SPEED, SPENT, cellOf, clinging, fitsAt, floors, heading, rideOf, riding, unheld, type Walker} from './walk';

export interface Hooks {
  /** That one, unless nothing moves it: up on something, braced, or steadfast against whoever does it (who). */
  movable(ctx: Context, key: string, who: string): Actor | undefined;
  sceneOf(ctx: Context, roomId: string, everywhere: boolean): Scene;
  targetOf(world: Scene['world'], c: Actor): Target;
  /** Cells of open ground that can be stood on. */
  walkable(ctx: Context, roomId: string): (x: number, z: number) => boolean;
  /** Whether nobody but them is at a place, its height as a walker's row has it there. */
  free(ctx: Context, c: Actor, scene: Scene): (at: {x: number, z: number}, y: number) => boolean;
  /** Keep where it is by now. */
  put(ctx: Context, c: Actor, at: Walker): void;
  /** It is in the air with nothing under it, by somebody's doing. */
  drop(ctx: Context, key: string, who: string): void;
}
type Way = {x: number, z: number};
type Spot = {x: number, z: number, y: number};

// How much higher or lower than their own floor somebody is put, and how much beside somebody else.
const RISE = 2, STEP = 1;
// How fast somebody is hauled along, how near to there, and how fast up at most.
const HAUL = 12, SHORT = 1, UP = 14;
// Ways a scatter tries.
const WAYS = 8;
// In the air: exactly 0 would be standing (walk.ts).
const FALLING = -1 / 4096;

export type Places = ReturnType<typeof placing>;
export function placing(h: Hooks) {
  /** Where all of it would stand in a cell, on the floor nearest to that height, if it could. */
  function spots(ctx: Context, c: Actor, scene: Scene) {
    const {columns, solid, world} = scene, open = h.walkable(ctx, c.roomId), free = h.free(ctx, c, scene), tall = Math.max(BODY, c.tall ?? 0);
    return (x: number, z: number, height: number, most: number): Spot | undefined => {
      const col = columns(x, z);
      if (solid(x, z) || !col && !open(x, z)) return undefined;
      return (col ? floors(col, x, z) : [0]).map(y => ({x, z, y, off: Math.abs(world.feet({x, z, y, vy: 0, crouch: false}) - height)})).filter(p => p.off <= most)
        .sort((a, b) => a.off - b.off).find(({y}) => fitsAt(columns, x, z, y, tall) && free({x, z}, y));
    };
  }
  /** Whether nothing solid is between there and it, if it stood at that spot. */
  const sees = (from: Vec, c: Actor, {x, z, y}: Spot, {world}: Scene) =>
    inBurst(from, Infinity, {key: c.key, x, z, y: world.feet({x, z, y, vy: 0, crouch: false}), radius: 0.4, height: Math.max(BODY, c.tall ?? 0)}, world.solid);
  const middle = ({x, y, z, height}: Target): Vec => ({x, y: y + height / 2, z});
  const still = {kick: 0, pace: 0, way: 0, speed: 0, course: 0, ride: 0, wallran: 0, feathered: 0};
  /** On its feet there. */
  const lands = (ctx: Context, c: Actor, {x, z, y}: Spot) => h.put(ctx, c, {...still, x, z, y, vy: 0, crouch: false, grip: 0});

  /** The furthest place that way, up to so many cells off, that is any good. */
  function furthest(ctx: Context, c: Actor, way: Way, cells: number, scene: Scene, spot = spots(ctx, c, scene)): (Spot & {far: number}) | undefined {
    const b = c.body!, at = h.targetOf(scene.world, c), long = Math.hypot(way.x, way.z);
    if (!long) return undefined;
    for (let n = cells; n > 0; n--) {
      const x = cellOf(b.x + way.x / long * n), z = cellOf(b.z + way.z / long * n);
      if (x === cellOf(b.x) && z === cellOf(b.z)) return undefined;
      const to = spot(x, z, at.y, RISE);
      if (to && sees(middle(at), c, to, scene)) return {...to, far: n};
    }
    return undefined;
  }

  /** Off its feet: up, and out that way (walk.ts soars), or backwards for less than 0, in cells a second. */
  function leap(ctx: Context, key: string, up: number, out: number, way: Way | undefined, who: string) {
    const c = h.movable(ctx, key, who), b = c?.body;
    if (!b) return;
    // A little over a whole number: exactly nothing left of it at the top would be standing.
    const goes = !!out && !!way && !!(way.x || way.z), on = Math.sign(out);
    h.put(ctx, c, {...b, kick: 0, speed: 0, course: 0, vy: up + 1 / 4096, grip: clinging(b.grip ?? 0) ? SPENT : 0,
      ...(goes ? {pace: Math.round(Math.abs(out) / SPEED * PACE), way: heading(way.x * on, way.z * on), ride: riding(SKIDS, 0, rideOf(b).leaps)} : {pace: 0, way: 0, ride: riding(0, 0, rideOf(b).leaps)})});
    h.drop(ctx, c.key, who === c.key ? '' : who);
  }

  return {
    leap,
    /** Somewhere free for one more body, on there or beside it and in sight of it: ahead rather than behind, of those as near. */
    beside(ctx: Context, roomId: string, at: Vec, way?: Way): Spot | undefined {
      const one = {key: '', roomId} as Actor, scene = h.sceneOf(ctx, roomId, true), spot = spots(ctx, one, scene), long = way && Math.hypot(way.x, way.z) || 1;
      const off = (p: Way) => Math.hypot(p.x - at.x, p.z - at.z) - (way ? ((p.x - at.x) * way.x + (p.z - at.z) * way.z) / long : 0) / 2;
      const round = [-2, -1, 0, 1, 2].flatMap(dx => [-2, -1, 0, 1, 2].map(dz => ({x: cellOf(at.x) + dx, z: cellOf(at.z) + dz}))).sort((p, q) => off(p) - off(q) || p.x - q.x || p.z - q.z);
      for (const {x, z} of round) {
        const there = spot(x, z, at.y, RISE);
        if (there && sees({...at, y: at.y + 0.2}, one, there, scene)) return there;
      }
      return undefined;
    },
    /** Pulled off its feet to beside there, in one leap that comes down about there. */
    haul(ctx: Context, key: string, to: Vec, who: string) {
      const c = h.movable(ctx, key, who);
      if (!c) return;
      const at = middle(h.targetOf(h.sceneOf(ctx, c.roomId, true).world, c)), way = {x: to.x - at.x, z: to.z - at.z};
      const far = Math.max(0, Math.hypot(way.x, way.z) - SHORT), high = to.y - at.y, takes = Math.max(0.3, far / HAUL);
      if (far > 0.5 || high > 1) leap(ctx, key, Math.max(1, Math.min(UP, high / takes + GRAVITY * takes / 2)), far / takes, way, who);
    },
    /** Up to so many cells that way. */
    blink(ctx: Context, key: string, way: Way, cells: number, who: string) {
      const c = h.movable(ctx, key, who), to = c && furthest(ctx, c, way, cells, h.sceneOf(ctx, c.roomId, true));
      if (to) lands(ctx, c, to);
    },
    /** So many cells off, in a direction nobody chooses: the first of a few that goes all the way, or else the furthest of them. */
    scatter(ctx: Context, key: string, cells: number, who: string) {
      const c = h.movable(ctx, key, who);
      if (!c) return;
      const scene = h.sceneOf(ctx, c.roomId, true), spot = spots(ctx, c, scene), first = ctx.random();
      let best: (Spot & {far: number}) | undefined;
      for (let i = 0; i < WAYS && best?.far !== cells; i++) {
        const turn = (first + i * 3 / WAYS) * 2 * Math.PI, to = furthest(ctx, c, {x: Math.sin(turn), z: Math.cos(turn)}, cells, scene, spot);
        if (to && (!best || to.far > best.far)) best = to;
      }
      if (best) lands(ctx, c, best);
    },
    /** Each where the other one was, as they were there: in the air, they fall. */
    swap(ctx: Context, key: string, who: string) {
      const c = h.movable(ctx, key, who), me = h.movable(ctx, who, who);
      if (!c || !me || c.key === me.key || c.roomId !== me.roomId) return;
      const {columns} = h.sceneOf(ctx, c.roomId, true);
      const there = (a: Actor, b: Actor): Walker | undefined => {
        const {x, z, y, vy, grip = 0} = b.body!, up = clinging(grip) || vy !== 0;
        const crouch = !fitsAt(columns, x, z, y, Math.max(BODY, a.tall ?? 0));
        return crouch && (a.tall || !fitsAt(columns, x, z, y, CROUCH)) ? undefined : {...still, x, z, y, vy: up ? FALLING : 0, crouch, grip: clinging(grip) ? SPENT : 0};
      };
      const mine = there(me, c), its = there(c, me);
      if (!mine || !its) return;
      h.put(ctx, me, mine);
      h.put(ctx, c, its);
      if (mine.vy) h.drop(ctx, me.key, '');
      if (its.vy) h.drop(ctx, c.key, who);
    },
    /** Beside that one, on the side it came from if there is room, where they could reach out to it. */
    fetch(ctx: Context, key: string, who: string, to: Actor) {
      const c = h.movable(ctx, key, who);
      if (!c || !to.body || c.key === to.key || c.roomId !== to.roomId) return;
      const scene = h.sceneOf(ctx, c.roomId, true), spot = spots(ctx, c, scene), at = h.targetOf(scene.world, to), b = c.body!;
      const round = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dz => ({x: cellOf(at.x) + dx, z: cellOf(at.z) + dz})))
        .sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z) || p.x - q.x || p.z - q.z);
      for (const {x, z} of round) {
        const there = spot(x, z, at.y, STEP);
        if (there && sees(middle(at), c, there, scene)) { lands(ctx, c, there); return; }
      }
    },
    /** Back where it once was, exactly, if it still has room there: off whatever has gone from under it since, it falls. */
    back(ctx: Context, key: string, {x, z, y}: Spot, who: string) {
      const c = h.movable(ctx, key, who);
      if (!c) return;
      const scene = h.sceneOf(ctx, c.roomId, true), {columns, solid} = scene, col = columns(cellOf(x), cellOf(z)), tall = Math.max(BODY, c.tall ?? 0);
      const crouch = !fitsAt(columns, x, z, y, tall);
      if (solid(cellOf(x), cellOf(z)) || crouch && (c.tall || !fitsAt(columns, x, z, y, CROUCH)) || !h.free(ctx, c, scene)({x, z}, y)) return;
      const vy = (col ? unheld(columns, x, z, y, crouch ? CROUCH : BODY) : y > 0) ? FALLING : 0;
      h.put(ctx, c, {...still, x, z, y, vy, crouch, grip: 0});
      if (vy) h.drop(ctx, c.key, who === c.key ? '' : who);
    },
  };
}
