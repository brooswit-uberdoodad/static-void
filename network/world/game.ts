// The game's own rules.ts, for index.ts. In a build for any game, stage.cjs puts
// another file in its place that takes them, as the tiles and the world, from
// what goes in front of the finished bundle (any-game.cjs).
import * as rules from './rules';
export const gameRules: typeof rules = rules;
