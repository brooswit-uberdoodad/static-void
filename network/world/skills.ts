// Character skills: how good one is at moving and kicking, the same for a player and an
// NPC. All are 0 unless the game says otherwise: a player's are in its rules
// (rules.ts skills), an NPC's in the world pack (skills, camps.ts and towns.ts),
// and neither has any of the other's.
//
// Pure: no tables.
import {maxImpact} from './impact';
import {type SprintSkills} from './walk';

/** sprint: added to the most times its walking speed it sprints at.
 * acceleration: gets it there sooner. juke: turning costs it less (all three
 * walk.ts paced). wallrun: how many seconds it can wallrun for before it has
 * to stand on the ground again (walk.ts Wallrun). feather: for how many it can
 * feather, just so and apart from those (walk.ts featherTicks). kick: Impact
 * added to its kicks, whole points (impact.ts), so how far they throw. */
export type Skills = SprintSkills & {wallrun:number, feather:number, kick:number};
export const UNSKILLED:Skills = {sprint:0, acceleration:0, juke:0, wallrun:0, feather:0, kick:0};
/** The most there may be of each. */
export const mostSkills:Skills = {sprint:10, acceleration:10, juke:10, wallrun:60, feather:60, kick:maxImpact};

/** Somebody's skills as the game's data gives them, checked. wallrun: what the
 * data says apart from them, as it did before there were skills. */
export function skillsOf(who:string, given?:Partial<Skills>, wallrun?:number):Skills {
  if (given !== undefined && (!given || typeof given !== 'object' || Array.isArray(given))) throw new RangeError(who + ' skills must be numbers by name');
  for (const name of Object.keys(given ?? {})) if (!Object.keys(mostSkills).includes(name)) throw new RangeError(who + ' has no skill ' + name);
  if (wallrun !== undefined && given?.wallrun !== undefined) throw new RangeError(who + ' has its wallrun twice: keep the one in skills');
  const all = {...UNSKILLED, ...given, ...wallrun === undefined ? {} : {wallrun}};
  for (const name of Object.keys(mostSkills) as (keyof Skills)[])
    if (!(typeof all[name] === 'number' && all[name] >= 0 && all[name] <= mostSkills[name]))
      throw new RangeError(who + (name === 'wallrun' && wallrun !== undefined ? ' wallrun' : ' skills.' + name) + ' must be 0 to ' + mostSkills[name]);
  if (!Number.isInteger(all.kick)) throw new RangeError(who + ' skills.kick must be a whole number');
  return all;
}
