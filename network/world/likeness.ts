// A likeness (usables.ts decoy) and a noise: what draws AI away from somebody.
//
// A likeness is a character as any other, with a row, a body and a side, so it takes up room, falls and is
// aimed at by the same rules (character.ts `as`: it stands to everyone as the one it is of does). It has nothing on
// it to take, hurts nobody, whatever it seems to do, and any hit at all ends it: nobody has hurt or killed anyone by
// that, so there is no grudge, credit, loot or raid of it. An AI that could mind either minds it and not whom it is of,
// unless they are right beside that AI (misses).
//
// A noise leaves each foe who hears it a place to go and look at, once it has nobody to fight (lured): how it goes there,
// and whether its post lets it, is its own affair (index.ts think, townsfolk.ts listens).
import type {Context, Actor, Reading, Scene} from './index';
import {type Feud, type Side, relation, spot} from './character';
import {type Vec} from './arrow';
import {INPUT_SCALE, cellOf} from './walk';
import {type Part, microsOf} from './usables';

/** How near a likeness has to be to an AI to be taken for them, and how near they themselves are noticed all the same. */
const TAKEN = 16, BESIDE = 2;
/** How far off a likeness that fights sees a foe, how near it goes, and how long between two of its blows. */
const SIGHT = 16, REACH = 1.6, REST = 900_000n;
/** How long somebody has a noise in mind, and how much higher or lower they hear it. */
const HEEDS = 12_000_000n, HIGH = 8;
/** The turns it tries when it can't go on, in eighths. */
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4];

const NAME = '/likeness:';
/** Whether that character is one. */
export const isLikeness = (key:string) => key.startsWith('npc:') && key.includes(NAME);

type Way = {x:number, z:number};
type Going = Way & {vy:number, grip?:number};
export interface Hooks {
  characterOf(ctx:Context, key:string):Actor | undefined;
  charactersIn(ctx:Context, roomId:string):Iterable<Actor>;
  /** The rows of an NPC there, on nobody's side yet, and gone again with all that is kept beside it. */
  enters(ctx:Context, roomId:string, spawn:string, look:{creature:string, stance:string, equipment:string, faction:string}, at:{x:number, z:number, y:number}):void;
  drops(ctx:Context, key:string):void;
  /** Somewhere free beside there. */
  beside(ctx:Context, roomId:string, at:Vec, way:Way | undefined):{x:number, z:number, y:number} | undefined;
  sceneOf(ctx:Context, roomId:string):Scene;
  /** What it has in its hands, as others see it. */
  holds(ctx:Context, c:Actor):string;
  feudIn(ctx:Context, roomId:string):Feud;
  sightIn(ctx:Context, roomId:string, feud:Feud):{hidden(c:Actor, o:Actor):boolean};
  /** Whether nothing solid is between that AI and them. */
  sees(ctx:Context, c:Actor, o:Actor):boolean;
  /** So many ticks of its own on the effects' clock (index.ts stride), and out of anybody it is in (index.ts part). */
  stride(ctx:Context, c:Actor, input:(b:Going, tick:(mx:number, mz:number) => Going) => {mx:number, mz:number} | undefined, scene:Scene):void;
  part(ctx:Context, c:Actor, scene:Scene):boolean;
  /** Somebody else has it in the air, or on its back. */
  helpless(ctx:Context, c:Actor):boolean;
  /** It swings what it holds, and nothing comes of it. */
  show(ctx:Context, c:Actor, facing:Way):void;
  /** Whether that one is an AI that goes to look. */
  minds(ctx:Context, key:string):boolean;
  wake(ctx:Context):void;
}
const nowOf = (ctx:Context) => ctx.timestamp.microsSinceUnixEpoch;
const npcOf = (key:string) => key.slice('npc:'.length);

export type Likenesses = ReturnType<typeof likenesses>;
export function likenesses(h:Hooks) {
  const any = (ctx:Reading) => Number(ctx.db.likeness.count()) > 0;
  const ofWhom = (ctx:Reading, key:string) => any(ctx) && isLikeness(key) ? ctx.db.likeness.key.find(npcOf(key))?.of : undefined;
  const oneOf = (ctx:Reading, who:string) => any(ctx) ? [...ctx.db.likeness.iter()].find(r => r.of === who) : undefined;
  const end = (ctx:Context, key:string) => { ctx.db.likeness.key.delete(key); h.drops(ctx, key); };

  /** On that way, or whichever way off it is open: never over an edge. Where it went. */
  function goes(ctx:Context, c:Actor, way:Way, scene:Scene):Way {
    const long = Math.hypot(way.x, way.z) || 1;
    let went = way;
    h.stride(ctx, c, (b, tick) => {
      if (b.vy || b.grip) return {mx:0, mz:0};
      for (const turn of TURNS) {
        const a = turn * Math.PI / 4, x = (went.x * Math.cos(a) - went.z * Math.sin(a)) / long, z = (went.x * Math.sin(a) + went.z * Math.cos(a)) / long;
        const mx = Math.round(x * INPUT_SCALE), mz = Math.round(z * INPUT_SCALE), n = tick(mx, mz);
        if (n.vy || Math.hypot(n.x - b.x, n.z - b.z) < 0.05) continue;
        if (turn) went = {x:x * long, z:z * long};
        return {mx, mz};
      }
      return undefined;
    }, scene);
    return went;
  }
  function acts(ctx:Context, row:NonNullable<ReturnType<typeof oneOf>>, c:Actor, scene:Scene) {
    if (h.helpless(ctx, c)) return;
    if (c.body?.vy) { goes(ctx, c, {x:0, z:0}, scene); return; }
    if (h.part(ctx, c, scene) || row.act === 'stand') return;
    if (row.act === 'run') {
      const went = goes(ctx, c, {x:row.ax, z:row.az}, scene);
      if (went.x !== row.ax || went.z !== row.az) ctx.db.likeness.key.update({...row, ax:went.x, az:went.z});
      return;
    }
    const feud = h.feudIn(ctx, c.roomId), sight = h.sightIn(ctx, c.roomId, feud), here = spot(c), off = (o:Actor) => Math.hypot(spot(o).x - here.x, spot(o).z - here.z);
    const foe = [...h.charactersIn(ctx, c.roomId)].filter(o => o.health > 0 && o.kind !== 'ridable' && relation(c, o, feud) === 'foe' && off(o) <= SIGHT && !sight.hidden(c, {...o, ...spot(o)}))
      .sort((a, b) => off(a) - off(b) || (a.key < b.key ? -1 : 1))[0];
    if (!foe) return;
    const at = spot(foe), way = {x:at.x - here.x, z:at.z - here.z}, far = off(foe) || 1;
    if (far > REACH) { goes(ctx, c, way, scene); return; }
    if (row.restsTill > nowOf(ctx)) return;
    h.show(ctx, c, {x:way.x / far, z:way.z / far});
    ctx.db.likeness.key.update({...row, restsTill:nowOf(ctx) + REST});
  }

  return {
    ofWhom, oneOf,
    /** Whether there would be room for one. */
    fits:(ctx:Context, roomId:string, at:Vec, way?:Way) => !!h.beside(ctx, roomId, at, way),
    /** One of theirs beside there, in place of any they had. Nothing where there is no room, or once they are gone. */
    up(ctx:Context, by:Side, roomId:string, part:Part, at:Vec, aim?:{ax:number, az:number}) {
      const c = h.characterOf(ctx, by.key), way = aim && {x:aim.ax, z:aim.az};
      if (!c || c.roomId !== roomId || !c.health || c.kind === 'creature' || c.as) return;
      const old = oneOf(ctx, by.key), to = h.beside(ctx, roomId, at, way);
      if (!to) return;
      if (old) end(ctx, old.key);
      let n = nowOf(ctx);
      while (ctx.db.npc.key.find(roomId + NAME + n)) n++;
      const key = roomId + NAME + n;
      // A person's is drawn as its person (likenesses_in_my_room).
      ctx.db.likeness.insert({key, roomId, of:by.key, act:part.act!, ax:way?.x ?? 0, az:way?.z ?? 0, until:nowOf(ctx) + microsOf(part.seconds!), restsTill:0n});
      h.enters(ctx, roomId, key.slice(roomId.length + 1), {creature:c.kind === 'player' ? 'player' : c.name, stance:c.kind === 'player' ? 'neutral' : c.stance, equipment:h.holds(ctx, c), faction:c.faction}, to);
      h.wake(ctx);
    },
    /** Every foe within the part's radius of there who isn't one of these has it in mind for a while. */
    noise(ctx:Context, by:Side, roomId:string, part:Part, at:Vec) {
      const feud = h.feudIn(ctx, roomId), until = nowOf(ctx) + HEEDS;
      for (const row of [...ctx.db.lured.iter()]) if (row.until <= nowOf(ctx)) ctx.db.lured.key.delete(row.key);
      for (const c of [...h.charactersIn(ctx, roomId)]) {
        if (!c.health || !c.body || !h.minds(ctx, c.key) || relation(c, by, feud) !== 'foe') continue;
        const {x, z} = spot(c);
        if (Math.hypot(x - at.x, z - at.z) > part.radius! || Math.abs(h.sceneOf(ctx, roomId).world.feet(c.body) - at.y) > HIGH) continue;
        const key = npcOf(c.key), row = {key, roomId, x:cellOf(at.x), z:cellOf(at.z), until};
        if (ctx.db.lured.key.find(key)) ctx.db.lured.key.update(row); else ctx.db.lured.insert(row);
      }
    },
    /** Where it heard something, while it has that in mind. */
    heard(ctx:Context, key:string):{x:number, z:number} | undefined {
      const row = Number(ctx.db.lured.count()) ? ctx.db.lured.key.find(npcOf(key)) : undefined;
      if (!row) return undefined;
      if (row.until > nowOf(ctx)) return {x:row.x, z:row.z};
      ctx.db.lured.key.delete(row.key);
      return undefined;
    },
    /** It has been to look, or has something better to do. */
    heeded(ctx:Context, key:string) { if (Number(ctx.db.lured.count())) ctx.db.lured.key.delete(npcOf(key)); },
    /** Whether that AI minds a likeness of them instead of them: one near enough that it sees, unless they are right beside it. */
    misses(ctx:Context, c:Actor, o:{key:string, x:number, z:number}):boolean {
      const row = oneOf(ctx, o.key), n = row && ctx.db.npcBody.key.find(row.key), here = spot(c);
      if (!n || n.roomId !== c.roomId || Math.hypot(n.x - here.x, n.z - here.z) > TAKEN || Math.hypot(o.x - here.x, o.z - here.z) <= BESIDE) return false;
      const it = h.characterOf(ctx, 'npc:' + row!.key);
      return !!it && h.sees(ctx, c, it);
    },
    /** A hit on one of these: nothing comes of it but that it is over, on the next turn, so that whatever else the hit does has somebody to do it to. */
    struck(ctx:Context, c:Actor):boolean {
      const row = c.as !== undefined && ctx.db.likeness.key.find(npcOf(c.key));
      if (row) ctx.db.likeness.key.update({...row, until:0n});
      return !!row;
    },
    /** A turn of all of them. Those whose time is over go, and those whose user is down or away. Whether there are any left. */
    tick(ctx:Context):boolean {
      if (!any(ctx)) return false;
      const scenes = new Map<string, Scene>();
      for (const {key} of [...ctx.db.likeness.iter()].sort((a, b) => a.key < b.key ? -1 : 1)) {
        const row = ctx.db.likeness.key.find(key), c = row && h.characterOf(ctx, 'npc:' + key), who = row && h.characterOf(ctx, row.of);
        if (!row) continue;
        if (!c?.health || row.until <= nowOf(ctx) || !who?.health || who.roomId !== row.roomId) { end(ctx, key); continue; }
        if (!scenes.has(row.roomId)) scenes.set(row.roomId, h.sceneOf(ctx, row.roomId));
        acts(ctx, row, c, scenes.get(row.roomId)!);
      }
      return any(ctx);
    },
    /** Somebody is gone from their room: so is theirs. */
    left(ctx:Context, who:string) { for (let row = oneOf(ctx, who); row; row = oneOf(ctx, who)) end(ctx, row.key); },
    /** Another world, or none. */
    cleared(ctx:Context, roomId:string) {
      if (any(ctx)) for (const row of [...ctx.db.likeness.iter()]) if (row.roomId === roomId) end(ctx, row.key);
      if (Number(ctx.db.lured.count())) for (const row of [...ctx.db.lured.iter()]) if (row.roomId === roomId) ctx.db.lured.key.delete(row.key);
    }
  };
}
