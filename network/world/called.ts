// Those that an item calls (usables.ts call): fighters that stand by its user for a while.
//
// One is a character as any other, with the row, body and mind of a camp's member (index.ts camp_unit, think), so it walks,
// swings, shoots, is hit and falls by the same rules. It stands to everyone as its caller does (character.ts `as`), and
// what it does is its caller's doing. It goes for its caller's foes near either of them, and for whoever has just come to blows with
// one of the two, though it is nobody's foe by itself; with none about, it stays by its caller. It has nothing on
// it to take, and nobody has anything for felling it.
//
// One for each caller. It goes when its time is up, and as its caller falls or leaves.
import type {Context, Actor, Reading} from './index';
import {type Calling} from './camps';
import {type Feud, type Side, mayRave, mayShoot, mayStrike, relation, spot} from './character';
import {type Vec} from './arrow';
import {type Part, microsOf} from './usables';
import {cellOf} from './walk';

/** How near itself or its caller it looks for somebody to fight, how long it minds blows, and how near its caller it stays. */
const SIGHT = 16, MINDS = 8_000_000n, NEAR = 3;
const NAME = '/called:', CAMP = 'called:';
/** Whether that character is one. */
export const isCalled = (key:string) => key.startsWith('npc:') && key.includes(NAME);
/** What it is, by the camp its row names, where that is no camp but this. */
export const callingOf = (kinds:readonly Calling[], camp:string) => camp.startsWith(CAMP) ? kinds.find(k => k.kind === camp.slice(CAMP.length)) : undefined;

type Spot = {x:number, z:number, y:number};
export interface Hooks {
  characterOf(ctx:Context, key:string):Actor | undefined;
  /** The rows of one there, on that side and with a mind of its own, and gone again with all that is kept beside it. */
  enters(ctx:Context, roomId:string, spawn:string, kind:Calling, camp:string, faction:string, at:Spot):void;
  drops(ctx:Context, key:string):void;
  /** Somewhere free beside there. */
  beside(ctx:Context, roomId:string, at:Vec):Spot | undefined;
  /** Whether it shoots with what it holds. */
  shoots(ctx:Context, c:Actor):boolean;
  wake(ctx:Context):void;
}
const nowOf = (ctx:Context) => ctx.timestamp.microsSinceUnixEpoch;
const npcOf = (key:string) => key.slice('npc:'.length);

export type Called = ReturnType<typeof called>;
export function called(kinds:readonly Calling[], h:Hooks) {
  const any = (ctx:Reading) => Number(ctx.db.called.count()) > 0;
  const rowOf = (ctx:Reading, key:string) => isCalled(key) && any(ctx) ? ctx.db.called.key.find(npcOf(key)) : undefined;
  const oneOf = (ctx:Reading, who:string) => any(ctx) ? [...ctx.db.called.iter()].find(r => r.of === who) : undefined;
  const end = (ctx:Context, key:string) => { ctx.db.called.key.delete(key); h.drops(ctx, key); };

  return {
    /** How it stands to others: as its caller, and to whom it is after now as one it may strike. */
    stands(ctx:Reading, key:string):Pick<Side, 'as' | 'after'> | undefined {
      const row = rowOf(ctx, key);
      return row ? {as:row.of, after:ctx.db.campUnit.key.find(row.key)?.foe || undefined} : undefined;
    },
    /** Who answers for what that one does: its caller, or itself. */
    answers:(ctx:Reading, key:string) => rowOf(ctx, key)?.of ?? key,
    /** Whether they have one. */
    has:(ctx:Reading, who:string) => !!oneOf(ctx, who),
    /** Whether there would be room for one. */
    fits:(ctx:Context, roomId:string, at:Vec) => !!h.beside(ctx, roomId, at),
    /** One of theirs beside there, in place of any they had. Nothing where there is no room, or once they are gone. */
    up(ctx:Context, by:Side, roomId:string, part:Part, at:Vec) {
      const c = h.characterOf(ctx, by.key), kind = kinds.find(k => k.kind === part.kind), to = kind && h.beside(ctx, roomId, at);
      if (!to || !c || c.roomId !== roomId || !c.health || c.as) return;
      const old = oneOf(ctx, by.key);
      if (old) end(ctx, old.key);
      let n = nowOf(ctx);
      while (ctx.db.npc.key.find(roomId + NAME + n)) n++;
      const key = roomId + NAME + n;
      ctx.db.called.insert({key, roomId, of:by.key, until:nowOf(ctx) + microsOf(part.seconds!), foe:'', foeTill:0n});
      h.enters(ctx, roomId, key.slice(roomId.length + 1), kind!, CAMP + kind!.kind, c.faction, to);
      h.wake(ctx);
    },
    /** Those two have come to blows: whichever of them called one, or is one, it goes for the other. */
    blows(ctx:Context, key:string, who:string) {
      if (!who || key === who || !any(ctx)) return;
      const mine = rowOf(ctx, key) ?? oneOf(ctx, key), theirs = rowOf(ctx, who) ?? oneOf(ctx, who);
      if (mine && theirs && mine.key === theirs.key) return;
      const minds = (row:typeof mine, foe:string) => { if (row) ctx.db.called.key.update({...row, foe, foeTill:nowOf(ctx) + MINDS}); };
      minds(mine, who); minds(theirs, key);
    },
    /** Of all who are there, those it would fight. raves: maddened, it is anybody near itself. */
    foes(ctx:Context, c:Actor, all:readonly Actor[], feud:Feud, raves = false):Actor[] {
      const row = rowOf(ctx, c.key), who = row && h.characterOf(ctx, row.of);
      if (!row || !who) return [];
      const near = [spot(c), spot(who)], may = h.shoots(ctx, c) ? mayShoot : mayStrike, minded = row.foeTill > nowOf(ctx) ? row.foe : '';
      return all.filter(o => {
        if (!o.health || o.kind === 'ridable') return false;
        const at = spot(o);
        if (raves) return mayRave(c, o) && Math.hypot(near[0].x - at.x, near[0].z - at.z) <= SIGHT;
        return near.some(p => Math.hypot(p.x - at.x, p.z - at.z) <= SIGHT) && (o.key === minded || o.stance === 'hostile' || relation(c, o, feud) === 'foe') && may({...c, after:o.key}, o, feud);
      });
    },
    /** Where it goes with nobody to fight: to its caller, unless it is by them. */
    follows(ctx:Context, c:Actor):{x:number, z:number} | undefined {
      const row = rowOf(ctx, c.key), who = row && h.characterOf(ctx, row.of), here = spot(c), at = who && spot(who);
      return at && Math.hypot(at.x - here.x, at.z - here.z) > NEAR ? {x:cellOf(at.x), z:cellOf(at.z)} : undefined;
    },
    /** Those whose time is over go, those whose caller is down or away, and those of a kind the game has no more. Whether there are any left. */
    tick(ctx:Context):boolean {
      if (!any(ctx)) return false;
      for (const row of [...ctx.db.called.iter()].sort((a, b) => a.key < b.key ? -1 : 1)) {
        const who = h.characterOf(ctx, row.of);
        if (row.until <= nowOf(ctx) || !who?.health || who.roomId !== row.roomId || !callingOf(kinds, ctx.db.campUnit.key.find(row.key)?.camp ?? '')) end(ctx, row.key);
      }
      return any(ctx);
    },
    /** Somebody is gone from their room: so is theirs. */
    left(ctx:Context, who:string) { for (let row = oneOf(ctx, who); row; row = oneOf(ctx, who)) end(ctx, row.key); },
    /** Another world, or none. */
    cleared(ctx:Context, roomId:string) { if (any(ctx)) for (const row of [...ctx.db.called.iter()]) if (row.roomId === roomId) end(ctx, row.key); }
  };
}
