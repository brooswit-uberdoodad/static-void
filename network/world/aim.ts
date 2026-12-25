// Which of the things round somebody a stroke of theirs is for: the one rule for
// what the server gathers from (townsfolk.ts near) and for what a client says its
// player would (StaticVoidAim.cs, the same line by line; aim.test.cjs writes the
// cases that hold it to this). What each of them can still give has no say in it:
// a client can't know that, and somebody at an empty one has to turn.
//
//   in reach   as a town's worker stands to one: so far from its middle along
//              either side of the cells, a corner as good as a side
//   in front   no more than 60 degrees off the way they face
//   to be got at   on ground no further up or down than they are tall, and nothing
//              as high as their arms between them and it
//
// Of several it is the one most the way they face, about a degree either way, then
// the nearest, then the one with the lower x, then the lower z.
import {BODY, cellOf, type Column} from './walk';

/** ground: how high what it stands on is, and at.feet their feet, both as blocks count heights. reach: to its middle. */
export type Thing = {x:number, z:number, reach:number, ground:number};
export type At = {x:number, z:number, feet:number};
/** Whether something solid is at this height in the middle of a cell. */
export type Shut = (k:number, j:number, h:number) => boolean;

// Heights are floats to a client. How far up a thing is goes in 64ths, and an arm's height is of so many, so that no
// ground (thousandths) is ever just at either edge, where a float and a double might part.
const UP = 64;
/** How high over their feet somebody reaches out: over a stump or a low rock, not over a wall. */
export const ARMS = 87 / UP;
/** An arm's length: what is nearer a thing's middle than its reach less this is the thing itself, a mine being three across. */
const ARM = 1.5;
const STEPS = 16;     // looks along the way to it
const FINE = 4096;    // ways are told apart as finely as this
const FRONT = FINE / 2;

/** Whether a cell with this in it is shut at a height. col: undefined for open ground, which is so high. wall: how high a solid tile
 * stands there, 0 for none. Stairs and beams hide nothing: whoever is on them reaches past them. */
export function shut(col:Column, ground:number, wall:number, h:number):boolean {
  return (col ? col.base : ground) + wall > h || !!col && col.spans.some(s => !s.ramp && s.beam === undefined && s.lo <= h && h < s.hi);
}

/** Whether somebody there can get at a thing, whichever way they face. */
export function gets(at:At, thing:Thing, closed:Shut):boolean {
  const dx = thing.x - at.x, dz = thing.z - at.z, up = Math.floor((thing.ground - at.feet) * UP + 0.5) / UP;
  if (Math.max(Math.abs(dx), Math.abs(dz)) > thing.reach || Math.abs(up) > BODY) return false;
  for (let i = 1; i < STEPS; i++) {
    const k = cellOf(at.x + dx * i / STEPS), j = cellOf(at.z + dz * i / STEPS);
    if (Math.max(Math.abs(k - thing.x), Math.abs(j - thing.z)) <= thing.reach - ARM) return true;
    if ((k !== cellOf(at.x) || j !== cellOf(at.z)) && closed(k, j, at.feet + up * i / STEPS + ARMS)) return false;
  }
  return true;
}

/** The place in the list of the one a stroke that way is for, -1 for none. */
export function aimed(things:readonly Thing[], at:At, ax:number, az:number, closed:Shut):number {
  const long = Math.sqrt(ax * ax + az * az);
  let best = -1, most = 0, near = 0;
  if (!(long > 0)) return best;
  for (let i = 0; i < things.length; i++) {
    const t = things[i], dx = t.x - at.x, dz = t.z - at.z, off = dx * dx + dz * dz;
    // Right where they stand is the way they face.
    const ahead = off < 1e-9 ? FINE : Math.floor((dx * ax + dz * az) / (Math.sqrt(off) * long) * FINE + 0.5);
    if (ahead < FRONT || !gets(at, t, closed)) continue;
    const b = best < 0 ? undefined : things[best];
    if (b && (ahead !== most ? ahead < most : off !== near ? off > near : t.x !== b.x ? t.x > b.x : t.z >= b.z)) continue;
    best = i; most = ahead; near = off;
  }
  return best;
}
