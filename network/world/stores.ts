// Where the goods of a town lie. What it has is what all its buildings hold
// together, counted anew each time and written down nowhere, so that no second
// number can ever say something else. A building is one lot of it: what may be
// spent there, and what is put by there for those in arms.
//
// Pure: no tables. townsfolk.ts keeps the rows.
import {RESOURCES, draw, least, less, plus, sum, total, type Resource, type Stock} from './ledger';

/** What may be spent, and what is put by for those in arms. */
export type Purses = Record<'town' | 'war', Stock>;
/** What one building holds. at: its number in the town's plan, 0 for the hall. */
export interface Lot extends Purses {at: number}

/** All they hold together. */
export const sumOf = (lots: readonly Purses[]): Purses => ({town: sum(lots.map(lot => lot.town)), war: sum(lots.map(lot => lot.war))});

/** What each holds once they hold all of `goal` together, with as little carried about as can be. The first is the hall.
 * What only goes from one purse to the other stays where it lies. What comes in goes to the building it is brought to (`to`,
 * by its number), and what is spent comes out of that one first, then out of the others in their order and out of the hall last:
 * the hall is where what has no other place goes. No other goods move, and none come or go but what `goal` says. */
export function shareOut(lots: readonly Lot[], goal: Purses, to = 0): Lot[] {
  const now = lots.map(lot => ({...lot})), hall = now[0], here = now.find(lot => lot.at === to) ?? hall, had = sumOf(lots);
  const order = [here, ...now.filter(lot => lot !== here && lot !== hall), ...here === hall ? [] : [hall]];
  const out = {town: less(had.town, goal.town), war: less(had.war, goal.war)}, into = {town: less(goal.town, had.town), war: less(goal.war, had.war)};
  /** Take so much of a purse, and say what each gave. */
  const take = (purse: keyof Purses, n: Stock) => {
    const left = draw(order.map(lot => lot[purse]), n)!; // they have it: no more goes than there is
    return order.map((lot, i) => { const gave = less(lot[purse], left[i]); lot[purse] = left[i]; return gave; });
  };
  for (const [from, other] of [['town', 'war'], ['war', 'town']] as const) {
    const put = least(out[from], into[other]);
    take(from, put).forEach((gave, i) => { order[i][other] = plus(order[i][other], gave); });
    take(from, less(out[from], put));
    here[other] = plus(here[other], less(into[other], put));
  }
  return now;
}
/** How many goods more there is room for in one that holds so many: none in one that has as many or more, which keeps them all. */
export const roomIn = (holds: number, lot?: Purses): number => Math.max(0, holds - (lot ? total(lot.town) + total(lot.war) : 0));
/** The resources one holds any of. */
export const kinds = (lot: Purses): Resource[] => RESOURCES.filter(what => lot.town[what] || lot.war[what]);
