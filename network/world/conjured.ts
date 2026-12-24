// Conjured blocks (usables.ts raise): a wall, a ring, stairs or a bridge of blocks that stand up out of open
// ground for a while. They hold people up and stop shots just as a town's blocks do, by the same rules
// (masonry.ts Fabric, townsfolk.ts overlayOf), and clients get them the same way (index.ts works_in_my_window), but
// they are nobody's: no town counts, repairs, pays for or answers for them, anybody at all can knock them down,
// and they give nothing.
//
// They only ever go where nothing else is: never on or beside a town's ground, a tower or a stump, on a tree
// or deep water, near where people arrive, over another conjured block, or where any body is, at whatever
// height. A cell that is taken is left out, or the whole thing is refused, as its shape needs it (shapeOf).
// Once their time is over, or a town has come to stand there, the row goes and all of it with it: whoever
// stood on them falls, and what lay on them is on the ground.
//
// What a saved room has standing goes on for its time in a game that raises none any more: to walk on, to shoot
// at and to be seen, all by the same rows (stands).
import type {Context, Actor, Scene} from './index';
import {Fabric, SECTION, packBlocks, unpackBlocks} from './masonry';
import {LEVEL, SIDES, footOf, lowest, treadOf, type Cell, type Height} from './grades';
import {type Cube} from './tower';
import {conjured, shapeOf as kindOf, spanOf} from './survey';
import {type Body, type Side, spot} from './character';
import {type Vec, settle} from './arrow';
import {RADIUS, SPENT, cellOf, clinging, heightOf, quantize, unheld, type Columns} from './walk';
import {type Part, type Shape, microsOf} from './usables';

/** Blows that one block takes. */
const TOUGH = 3;
/** How many of these there are at most, of one user and in a room: the oldest go first. */
const EACH = 3, ROOM = 24;
/** Cells kept free round anything a town or the land has standing, and round where people arrive. */
const APART = 2, CLEAR_OF_ARRIVALS = 4;
/** How uneven the ground under one cell may be, how far down stairs and a bridge are filled up, and how far a bridge comes down at its ends. */
const UNEVEN = 3, DEEP = 8, DOWN = 6;

export const conjuredKey = (roomId:string, id:bigint) => roomId + '/*' + id;
/** Whether that work (townsfolk.ts) is one of these, and no town's. */
export const isConjured = (work:string) => work.includes('/*');
const at = (x:number, z:number) => x + ',' + z;

// ---- Shapes ----
export interface Land {height:Height; /** Nothing and nobody is there. */ free(x:number, z:number):boolean}
/** Its blocks, and how high the ground of each cell counts for somebody who comes onto it (walk.ts Columns base). */
export interface Raised {blocks:Cube[]; bases:Map<string, number>}
/** The turns of a ramp that goes up toward each of SIDES (mason.ts). */
const rising = SIDES.map(([x, z]) => [[0, 1], [-1, 0], [0, -1], [1, 0]].findIndex(r => r[0] === x && r[1] === z));

/** What of that shape can go up from there, turned to whichever of the four sides is nearest the way (fx, fz):
 * undefined when nothing can. Of a wall, a ring or a dome what has room; stairs and a bridge only with their middle whole. */
export function shapeOf(shape:Shape, from:Cell, fx:number, fz:number, land:Land):Raised | undefined {
  const side = Math.abs(fx) > Math.abs(fz) ? fx > 0 ? 1 : 3 : fz >= 0 ? 0 : 2, [ax, az] = SIDES[side];
  // So many cells ahead, and so many to the side.
  const cell = (ahead:number, off:number):Cell => ({x:from.x + ax*ahead + az*off, z:from.z + az*ahead - ax*off});
  const out:Raised = {blocks:[], bases:new Map()}, {block, ramp} = conjured!;
  // The ground of a cell: how low its blocks begin, and how high the ground in the middle of it is, as a step goes.
  const ground = ({x, z}:Cell) => {
    const h = land.height(x, z), low = lowest(land.height, x, z), foot = footOf(low, Math.floor(low) + 1);
    return {h, foot, tread:treadOf(h, foot, Infinity)};
  };
  /** Blocks from the ground up to `top`, and a ramp on them where there is one (up, the turns of it). */
  const pile = (c:Cell, top:number, up?:number):Cube[] | undefined => {
    const {h, foot} = ground(c), high = up === undefined ? top - 1 : top;
    // Not under the ground, and not on more than so much of it.
    if (high < foot || top - foot > DEEP || up !== undefined && h - (top + 0.5) > LEVEL || !land.free(c.x, c.z)) return undefined;
    const all:Cube[] = [];
    for (let y = foot; y < top; y++) all.push({id:block, x:c.x, y, z:c.z, turns:0});
    if (up !== undefined) all.push({id:ramp, x:c.x, y:top, z:c.z, turns:up});
    return all;
  };
  const lay = (cubes:Cube[]) => {
    const [{x, y, z}] = cubes;
    out.blocks.push(...cubes);
    out.bases.set(at(x, z), treadOf(land.height(x, z), y, cubes[cubes.length - 1].y));
  };
  /** One that high on that cell's own ground, if there is room. */
  const post = (c:Cell, high:number) => {
    const {foot, tread} = ground(c), cubes = tread - foot <= UNEVEN ? pile(c, tread + high) : undefined;
    if (cubes) lay(cubes);
    return !!cubes;
  };
  /** Three rows side by side, each whole or left out, and none without the middle one. */
  const rows = (row:(off:number) => (Cube[] | undefined)[] | undefined) => {
    for (const off of [0, -1, 1]) {
      const all = row(off);
      if (all?.every(c => c)) for (const c of all) lay(c!); else if (!off) return;
    }
  };
  if (shape === 'wall') for (const off of [0, -1, 1, -2, 2]) post(cell(0, off), 4);
  else if (shape === 'pillar') { for (const n of [1, 2]) if (post(cell(n, 0), 4)) break; }
  else if (shape === 'ring') for (const [n, off] of [[3, 0], [2, 2], [0, 3], [-2, 2], [-3, 0], [-2, -2], [0, -3], [2, -2]]) post(cell(n, off), 3);
  // Corners touch, and nobody gets between. Open to the sky.
  else if (shape === 'dome') { for (const n of [-1, 0, 1]) for (const far of [-2, 2]) { post(cell(far, n), 3); post(cell(n, far), 3); } }
  // From the ground right ahead up four, with a row to stand on at the top.
  else if (shape === 'steps') for (const first of [1, 2]) {
    if (out.blocks.length) break;
    const {tread} = ground(cell(first, 0));
    rows(off => [0, 1, 2, 3, 4].map(n => n < 4 ? pile(cell(first + n, off), tread + n, rising[side]) : pile(cell(first + n, off), tread + n)));
  }
  // Over the highest ground under it, with ramps down to the ground at both ends.
  else {
    const top = Math.max(...[-3, -2, -1, 0, 1, 2, 3].map(n => ground(cell(n, 0)).tread)) + 1;
    rows(off => {
      const all = [-3, -2, -1, 0, 1, 2, 3].map(n => pile(cell(n, off), top));
      for (const way of [1, -1]) for (let n = 1; ; n++) {
        const c = cell(way * (3 + n), off), {tread} = ground(c), y = top - n;
        if (tread > y) break;
        if (n > DOWN) return undefined;
        all.push(pile(c, y, rising[way > 0 ? (side + 2) % 4 : side]));
        if (tread === y) break;
      }
      return all;
    });
  }
  return out.blocks.length ? out : undefined;
}

// ---- What stands ----
type Row = NonNullable<ReturnType<Context['db']['conjured']['id']['find']>>;
/** One of them as walking and shooting ask for it. */
export interface Standing {key:string; id:bigint; fabric:Fabric; bases:ReadonlyMap<string, number>}
const known = new Map<string, Standing & {text:string}>();
// Goes up whenever any of them changes, for whoever has looked already in the same call.
let changes = 0;
const textOf = (f:Fabric) => Array.from({length:f.sections}, (_, i) => f.text(i)).join('');
const basesOf = (row:Row) => { const n = JSON.parse(row.bases) as number[], out = new Map<string, number>(); for (let i = 0; i < n.length; i += 3) out.set(at(n[i], n[i + 1]), n[i + 2]); return out; };
/** Kept in memory between calls, and never trusted alone: what was undone with its call is read again. */
function standing(row:Row):Standing {
  const key = conjuredKey(row.roomId, row.id);
  let one = known.get(key);
  if (one?.text !== row.blocks) {
    if (known.size >= 256) known.clear();
    const blocks = unpackBlocks(row.blocks);
    known.set(key, one = {key, id:row.id, text:row.blocks, fabric:new Fabric(blocks, new Uint8Array(blocks.length).fill(TOUGH), spanOf), bases:basesOf(row)});
  }
  if (textOf(one!.fabric) !== row.state) for (let i = 0; i < one!.fabric.sections; i++) one!.fabric.read(i, row.state.slice(i * SECTION, (i + 1) * SECTION));
  return one!;
}
/** Whether the game still has every block it is made of. One that it can't be made of any more is nowhere, for
 * nobody, from then on, and its row goes with the next turn. */
export const stands = ({blocks}:Row) => unpackBlocks(blocks).every(b => kindOf(b.id));
/** What is conjured up over a cell of that room, for as long as whoever asks goes on asking. */
export function conjuredIn(ctx:Context, roomId:string):(x:number, z:number) => Standing | undefined {
  let seen = -1, all:Standing[] = [];
  return (x, z) => {
    if (seen !== changes) { seen = changes; all = Number(ctx.db.conjured.count()) ? [...ctx.db.conjured.iter()].filter(r => r.roomId === roomId && stands(r)).map(standing) : []; }
    return all.length ? all.find(s => s.bases.has(at(x, z))) : undefined;
  };
}
/** As a town's works go to a client, in their two views: the blueprint and what stands of it. */
export const workOf = ({roomId, id, blocks, full}:Row) => ({key:conjuredKey(roomId, id), town:'', name:'conjured', index:1_000_000 + Number(id % 1_000_000_000n), blocks, full});
export const masonryOf = ({roomId, id, state}:Row) => Array.from({length:Math.ceil(state.length / SECTION)}, (_, section) =>
  ({key:conjuredKey(roomId, id) + '/' + section, work:conjuredKey(roomId, id), section, state:state.slice(section * SECTION, (section + 1) * SECTION)}));

// ---- Raising them, and their end ----
export interface Hooks {
  charactersIn(ctx:Context, roomId:string):Iterable<Actor>;
  sceneOf(ctx:Context, roomId:string):Scene;
  columnsOf(ctx:Context, roomId:string):Columns;
  /** Where people arrive in this room. */
  arrivals(ctx:Context, roomId:string):{x:number, z:number}[];
  /** It is there now, and its client goes by that. */
  put(ctx:Context, c:Actor, at:Body):void;
  /** It comes down from where it is, by whose doing. */
  drop(ctx:Context, key:string, who:string):void;
  /** Keep the clock that ends them going (uses.ts tick). */
  wake(ctx:Context):void;
}
const loose = {vy:-1 / 4096, kick:0, pace:0, way:0, speed:0, course:0};

export type Conjuring = ReturnType<typeof conjuring>;
export function conjuring(h:Hooks) {
  /** Where there is room for them now. */
  function landOf(ctx:Context, roomId:string):Land {
    const scene = h.sceneOf(ctx, roomId), {over, columns, solid, world} = scene, arrivals = h.arrivals(ctx, roomId), taken = new Map<string, boolean>();
    const bodies = [...h.charactersIn(ctx, roomId)].flatMap(c => c.body ? [{...spot(c), wide:0.5 + (c.kind === 'ridable' ? 1 : RADIUS)}] : []);
    const stands = (x:number, z:number) => {
      const k = at(x, z);
      if (!taken.has(k)) taken.set(k, !!over?.town(x, z) || !!columns(x, z) && !over?.conjured(x, z));
      return taken.get(k)!;
    };
    return {height:world.height, free(x, z) {
      if (!over || solid(x, z) || over.conjured(x, z)) return false;
      for (let i = -APART; i <= APART; i++) for (let j = -APART; j <= APART; j++) if (stands(x + i, z + j)) return false;
      return !arrivals.some(a => Math.hypot(a.x - x, a.z - z) <= CLEAR_OF_ARRIVALS) && !bodies.some(b => Math.max(Math.abs(b.x - x), Math.abs(b.z - z)) < b.wide);
    }};
  }
  const planned = (ctx:Context, roomId:string, part:Part, from:{x:number, z:number}, way:{ax:number, az:number}) =>
    conjured && shapeOf(part.shape as Shape, {x:cellOf(from.x), z:cellOf(from.z)}, way.ax, way.az, landOf(ctx, roomId));

  /** Up with it, as far as there is room. The oldest go where there are too many. */
  function up(ctx:Context, by:Side, roomId:string, def:string, part:Part, from:{x:number, z:number}, way:{ax:number, az:number}):boolean {
    const plan = planned(ctx, roomId, part, from, way);
    if (!plan) return false;
    const {blocks, bases} = plan, xs = blocks.map(b => b.x), zs = blocks.map(b => b.z);
    const older = [...ctx.db.conjured.iter()].filter(r => r.roomId === roomId).sort((a, b) => a.id < b.id ? -1 : 1), mine = older.filter(r => r.key === by.key);
    for (const id of new Set([...mine.slice(0, Math.max(0, mine.length + 1 - EACH)), ...older.slice(0, Math.max(0, older.length + 1 - ROOM))].map(r => r.id))) end(ctx, ctx.db.conjured.id.find(id)!);
    const full = TOUGH.toString(36).repeat(blocks.length);
    ctx.db.conjured.insert({id:0n, roomId, key:by.key, def, blocks:packBlocks(blocks), full, state:full,
      bases:JSON.stringify([...bases].flatMap(([k, base]) => [...k.split(',').map(Number), base])), until:ctx.timestamp.microsSinceUnixEpoch + microsOf(part.seconds!),
      minX:Math.min(...xs), minZ:Math.min(...zs), maxX:Math.max(...xs), maxZ:Math.max(...zs)});
    changes++;
    h.wake(ctx);
    return true;
  }
  /** Down with whoever stood on what isn't there any more, over or beside those cells. */
  function loosen(ctx:Context, roomId:string, cells:readonly Cell[], who:string) {
    let columns:Columns | undefined;
    for (const c of [...h.charactersIn(ctx, roomId)]) {
      const b = c.body;
      if (!c.health || !b || b.vy || !(b.y > 0) || clinging(b.grip) || !cells.some(g => Math.max(Math.abs(g.x - b.x), Math.abs(g.z - b.z)) < 0.5 + RADIUS)
        || !unheld(columns ??= h.columnsOf(ctx, roomId), b.x, b.z, b.y, heightOf(b))) continue;
      h.put(ctx, c, {...b, ...loose});
      h.drop(ctx, c.key, who);
    }
  }
  /** All of it goes at once, and nothing stays behind: whoever was over it is over open ground now, and falls from exactly
   * as high in the world as they were. Their height counts from that ground itself, where they are over it, sloped as
   * it may be, not from the whole height it counted as with blocks there (walk.ts reframe). */
  function end(ctx:Context, row:Row, who = '') {
    const {roomId} = row, bases = basesOf(row), baseAt = (p:{x:number, z:number}) => bases.get(at(cellOf(p.x), cellOf(p.z)));
    const over = [...h.charactersIn(ctx, roomId)].filter(c => c.body && baseAt(c.body) !== undefined);
    const before = over.length ? h.sceneOf(ctx, roomId).world : undefined, still = stands(row);
    // Of blocks the game has no more, whoever is over them still has the height they had there.
    const high = over.map(c => !c.health ? 0 : still ? before!.feet(c.body!) : c.body!.y);
    ctx.db.conjured.id.delete(row.id);
    known.delete(conjuredKey(roomId, row.id));
    changes++;
    const after = over.length ? h.sceneOf(ctx, roomId) : undefined;
    for (const [i, c] of over.entries()) {
      // Where something else stands by now, heights are the world's already.
      const b = c.body!, ground = after!.columns(cellOf(b.x), cellOf(b.z)) ? 0 : after!.world.feet({x:b.x, z:b.z, y:0, vy:0, crouch:false});
      const y = c.health ? quantize(Math.max(0, high[i] - ground)) : 0, hangs = clinging(b.grip), falls = !!c.health && !b.vy && (y > 0 || hangs);
      h.put(ctx, c, {...b, y, ...(c.health ? {} : {vy:0}), ...(hangs ? {grip:SPENT} : {}), ...(falls ? loose : {})});
      if (falls) h.drop(ctx, c.key, who);
    }
    // What lay on it lies on the ground.
    const lay = <R extends Vec & {id:bigint, roomId:string}>(rows:Iterable<R>, put:(r:R) => void) => {
      for (const r of [...rows]) if (r.roomId === roomId && baseAt(r) !== undefined) put({...r, y:settle({x:r.x, y:r.y + 0.5, z:r.z}, h.sceneOf(ctx, roomId).world.solid).y});
    };
    if (Number(ctx.db.trap.count())) lay(ctx.db.trap.iter(), r => { ctx.db.trap.id.update(r); });
    if (Number(ctx.db.field.count())) lay(ctx.db.field.iter(), r => { ctx.db.field.id.update(r); });
    loosen(ctx, roomId, [...bases.keys()].map(k => { const [x, z] = k.split(',').map(Number); return {x, z}; }), who);
  }
  /** Blows to some of its blocks, whoever deals them. What stands on one that breaks goes with it. */
  function chip(ctx:Context, work:string, blocks:Iterable<number>, blows:number, who:string):{took:number, broke:boolean} | undefined {
    const row = ctx.db.conjured.id.find(BigInt(work.slice(work.lastIndexOf('/*') + 2)));
    if (!row) return undefined;
    const {fabric:f, bases} = standing(row), gone:Cell[] = [];
    let took = 0;
    for (const i of blocks) {
      const was = f.state[i], {x, y, z} = f.blocks[i];
      took += Math.min(was, blows);
      if (was > blows) f.set(i, was - blows);
      else if (was) { for (const j of f.over(x, z)) if (f.blocks[j].y >= y) f.set(j, 0); gone.push({x, z}); }
    }
    changes++;
    // Over once nothing is left that anybody sees.
    if (!f.blocks.some((b, i) => f.state[i] && b.y >= bases.get(at(b.x, b.z))!)) end(ctx, row, who);
    else ctx.db.conjured.id.update({...row, state:textOf(f)});
    if (gone.length) loosen(ctx, row.roomId, gone, who);
    return took ? {took, broke:gone.length > 0} : undefined;
  }
  return {
    up, chip,
    /** Whether any of it would go up now. */
    fits:(ctx:Context, roomId:string, part:Part, from:{x:number, z:number}, way:{ax:number, az:number}) => !!planned(ctx, roomId, part, from, way),
    /** Those whose time is over go, and those a town has come to: that ground is the town's. Whether there are any left. */
    tick(ctx:Context):boolean {
      if (!Number(ctx.db.conjured.count())) return false;
      const now = ctx.timestamp.microsSinceUnixEpoch, scenes = new Map<string, Scene>();
      for (const {id} of [...ctx.db.conjured.iter()].sort((a, b) => a.id < b.id ? -1 : 1)) {
        const row = ctx.db.conjured.id.find(id)!;
        if (row.until > now && stands(row)) {
          if (!scenes.has(row.roomId)) scenes.set(row.roomId, h.sceneOf(ctx, row.roomId));
          const {over} = scenes.get(row.roomId)!;
          if (over && ![...basesOf(row).keys()].some(k => { const [x, z] = k.split(',').map(Number); return over.town(x, z); })) continue;
        }
        end(ctx, row);
      }
      return Number(ctx.db.conjured.count()) > 0;
    },
    /** Another world, or none: they go with it, and so does whoever stood there. */
    cleared(ctx:Context, roomId:string) {
      if (Number(ctx.db.conjured.count())) for (const row of [...ctx.db.conjured.iter()]) if (row.roomId === roomId) ctx.db.conjured.id.delete(row.id);
      changes++;
    }
  };
}
