// Work too long for one turn of the server: a search that stops now and then, and goes on from there in a later turn.
/** Work that can stop and go on in a later turn: it says each time how much it has done, in places looked at or about as much. */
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
    much -= step.value;
  }
  return undefined;
}
/** Given up once it has done so much. */
export function* atMost<T>(of: Seeking<T>, much: number): Seeking<T | undefined> {
  while (much > 0) {
    const step = of.next();
    if (step.done) return step.value;
    much -= step.value;
    yield step.value;
  }
  return undefined;
}
