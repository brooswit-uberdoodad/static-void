// Work too long for one turn of the server: a search that stops now and then, and goes on from there in a later turn.
/** Work that can stop and go on in a later turn: it says each time how much it has done, in places looked at or about as much.
 * A negative cost explicitly yields the current server slice before an expensive step; its absolute cost still counts toward limits. */
export type Seeking<T> = Generator<number, T, void>;
/** All of it at once. */
export function finish<T>(of: Seeking<T>): T {
  for (;;) { const step = of.next(); if (step.done) return step.value; }
}
/** So much of it. undefined: there is more to do. */
export function some<T>(of: Seeking<T>, much: number): {value: T} | undefined {
  while (much > 0) {
    const step = of.next();
    if (step.done) return {value: step.value};
    much -= Math.abs(step.value);
    if (step.value < 0) return undefined; // a deliberately paced expensive operation
  }
  return undefined;
}
/** Given up once it has done so much. paced: what is done in steps that are deliberately paced counts by itself, up to this much; without it, along with the rest. */
export function* atMost<T>(of: Seeking<T>, much: number, paced?: number): Seeking<T | undefined> {
  while (much > 0 && (paced === undefined || paced > 0)) {
    const step = of.next();
    if (step.done) return step.value;
    if (step.value < 0 && paced !== undefined) paced += step.value; else much -= Math.abs(step.value);
    yield step.value;
  }
  return undefined;
}
