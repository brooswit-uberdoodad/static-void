// Whose a home is, and who may use what is in it: one rule for every character, a player and
// somebody of a town alike, all by their character keys.
//
// A home belongs to whoever bought it (the table home_owner), and to nobody else. One nobody
// bought is the town's to give out, and private all the same to those who have a bed in it (the
// table home). Neither is ever open to somebody who only works for the town, fetches for it or lives next door.
//
// Pure: no tables. townsfolk.ts asks here. Which buildings are homes is not settled here.

/** A home: who bought it, '' for nobody, and everybody with a bed in it, also one they wait to have mended. */
export interface Residence {owner: string; sleepers: readonly string[]}

/** Whether a character may use what is in it. */
export const mayUse = (home: Residence, who: string): boolean =>
  !!who && (home.owner ? home.owner === who : home.sleepers.includes(who));

/** Whether it is nobody's: not bought, and nobody has a bed there. One with somebody in it is never given over to another. */
export const vacant = (home: Residence): boolean => !home.owner && !home.sleepers.length;
