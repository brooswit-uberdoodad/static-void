// Items: one record per item instance, so picking up, dropping and moving an
// item only ever changes where that one record says it is. Nothing here copies
// an item. index.ts stores the records and calls these checks; a game supplies
// its item definitions as data in rules.ts (see README "Items and weapon kits").
//
// Places an item can be:
//   ''              on the ground in its room, at x,z
//   'pack:N'        in its owner's backpack, N from 0 to backpackSize-1
//   an armour slot  one of the game's equipmentSlots ('head', 'feet', 'ammo', ...)
//   'kitK.mainHand' / 'kitK.offHand'  a hand of saved weapon kit K (0 or 1)
//   'quick:N'       a quick slot, N from 0 to 3, for something that is used from it
//                   (usables.ts). Of neither kit: changing weapons leaves them be.

// How an item is held, when it is held at all.
//   one        a one-handed weapon (main hand; off hand too when dual)
//   versatile  a one-handed weapon that may switch to a two-handed grip when the
//              off hand is empty
//   two        two-handed (a great axe, a bow): the off hand must stay empty
//   off        off hand only, like a shield
export type Hand = 'one' | 'versatile' | 'two' | 'off';
export type ItemDef = {
  // Armour and accessory slots the item fits, from the game's equipmentSlots.
  slots?: string[];
  // How it is held in a weapon kit. Leave out for items that are never held.
  hand?: Hand;
  // A one-handed weapon that may also go in the off hand beside another dual
  // weapon: two knives, two swords.
  dual?: boolean;
  // The name the game's primaryAction sees while it is drawn in the main hand,
  // and optionally another for a two-handed grip.
  equipment?: string;
  twoHandedEquipment?: string;
  // Melee and bow stats for the game's combat rules, read here only to check
  // them. Pierce N: a sweep or arrow passes through and damages N targets, then
  // damages and stops at the next (0 hits one). Cleave: how far the swing's
  // angle widens past the narrow front arc (0 is the baseline), never its
  // reach or hit count.
  pierce?: number;
  cleave?: number;
  // Impact (impact.ts): how much more likely a hit from this item is to
  // flinch, stagger or knock down, without dealing more damage. A mace's hits
  // carry +1. A shield's is added to its shield bash.
  impact?: number;
  // The player can raise it to block while it is drawn (a shield); blocking
  // turns the Bash control into a shield bash.
  block?: boolean;
  // A melee weapon's swing timing, in microseconds: one press starts a
  // wind-up this long that every client sees, then the cut sweeps for
  // activeMicros (the blade's whole arc, kept short so it reads as one quick
  // cut) and the weapon recovers for recoveryMicros before the next wind-up
  // can begin. Put a weapon's weight in its wind-up and recovery, not its cut.
  // Without it the game's sweep timing applies (sweep.ts).
  swing?: SwingTiming;
  // How far a melee weapon's swing reaches, in cells from whoever swings it
  // (0.5 to 8). Without it the game's sweep reach applies (sweep.ts).
  reach?: number;
  // How long it takes to bring it to hand and to put it away again, in
  // microseconds. Until that is over its owner neither attacks, blocks nor has
  // a hand free to climb with (handling). Without them it takes no time.
  drawMicros?: bigint;
  stowMicros?: bigint;
  // How good it is to whoever could use it, for an AI choosing gear (a camp's
  // scavengers, camps.ts): it takes an item only for one worth strictly less,
  // so equal gear is never swapped. Without it (or 0) no AI wants the item.
  // Nothing else reads it: a player decides for themselves.
  worth?: number;
  // A resource towns are made of (ledger.ts), carried in units: how many may
  // lie in one backpack place (stacks.ts). It goes in no hand and is worn nowhere.
  resource?: string;
  stack?: number;
  // What a hundred units are worth, in whole gold, to a town that has just what
  // it needs of it (market.ts). Without it no town deals in it with anybody.
  hundred?: number;
  // It is used from a quick slot. usables.ts sets it; a game doesn't write it.
  quick?: boolean;
  // A held weapon that works by magic (a staff, a wand): a silenced one's does nothing.
  magic?: boolean;
  // What it costs in a shop, in whole gold (trade.ts). A fence gives a quarter
  // of it and asks three quarters. Without it nobody deals in the item. Never a
  // stat of it, and never read by whoever looks for better gear (worth).
  price?: number;
};
/** The least an item can be priced at, so that a fence has something to give for it, and the most. */
export const CHEAPEST = 4, DEAREST = 1_000_000;
export const priced = (price: number | undefined): price is number => Number.isInteger(price) && price! >= CHEAPEST && price! <= DEAREST;
export type SwingTiming = {windupMicros: bigint, activeMicros: bigint, recoveryMicros: bigint};
export type Defs = Record<string, ItemDef>;
export type Held = {id: bigint, def: string, slot: string};

export const kitCount = 2;
export const reachCells = 1.5;
export const maxBackpack = 64;
export const kitSlot = (kit: number, hand: 'mainHand' | 'offHand') => 'kit' + kit + '.' + hand;
export const packSlot = (i: number) => 'pack:' + i;
export const quickCount = 4;
export const quickSlot = (i: number) => 'quick:' + i;
const isQuick = (slot: string) => /^quick:[0-3]$/.test(slot);
// What nobody else is shown: which backpack or quick slot holds what.
export const isPrivate = (slot: string) => slot.startsWith('pack:') || slot.startsWith('quick:');
const packIndex = (slot: string) => /^pack:(0|[1-9][0-9]?)$/.test(slot) ? Number(slot.slice(5)) : -1;
const kitOf = (slot: string) => {
  const m = /^kit([0-9])\.(mainHand|offHand)$/.exec(slot);
  return m && Number(m[1]) < kitCount ? {kit: Number(m[1]), hand: m[2] as 'mainHand' | 'offHand'} : undefined;
};

// Every slot an item may name, for a game's armour slots and backpack size.
export function validSlotName(slot: string, armour: readonly string[], backpack: number): boolean {
  const n = packIndex(slot);
  if (n >= 0) return n < backpack;
  return !!kitOf(slot) || isQuick(slot) || armour.includes(slot);
}

// Does this one item fit this slot, on its own?
function fits(def: ItemDef | undefined, slot: string, armour: readonly string[], backpack: number): boolean {
  if (!def || !validSlotName(slot, armour, backpack)) return false;
  if (packIndex(slot) >= 0) return true;
  if (isQuick(slot)) return !!def.quick;
  const k = kitOf(slot);
  if (!k) return !!def.slots?.includes(slot);
  if (k.hand === 'mainHand') return def.hand === 'one' || def.hand === 'versatile' || def.hand === 'two';
  return def.hand === 'off' || (!!def.dual && (def.hand === 'one' || def.hand === 'versatile'));
}

// Do a kit's two hands go together? A two-handed item keeps the off hand empty,
// an off-hand weapon needs a dual weapon (or nothing) in the main hand.
function pairs(main: ItemDef | undefined, off: ItemDef | undefined): boolean {
  if (!off) return true;
  if (main?.hand === 'two') return false;
  if (off.hand === 'off') return true;
  return !main || !!main.dual;
}

// Is a player's whole set of carried items a legal layout? One item per slot,
// each item in a slot it fits, each kit's hands paired, and one of a kind in the
// quick slots, so that two of one never take turns.
export function validLayout(defs: Defs, carried: readonly Held[], armour: readonly string[], backpack: number): boolean {
  const used = new Set<string>(), quick = new Set<string>();
  for (const it of carried) {
    if (used.has(it.slot) || !fits(defs[it.def], it.slot, armour, backpack)) return false;
    used.add(it.slot);
    if (!isQuick(it.slot)) continue;
    if (quick.has(it.def)) return false;
    quick.add(it.def);
  }
  for (let kit = 0; kit < kitCount; kit++) {
    const at = (hand: 'mainHand' | 'offHand') => carried.find(i => i.slot === kitSlot(kit, hand));
    const main = at('mainHand'), off = at('offHand');
    if (!pairs(main && defs[main.def], off && defs[off.def])) return false;
  }
  return true;
}

// Moving one carried item to a slot. An item already there swaps into the
// moving item's old place. Returns the new slot of every item that moves, or
// undefined if the result would not be a legal layout.
export function planMove(defs: Defs, carried: readonly Held[], id: bigint, to: string,
                         armour: readonly string[], backpack: number): {id: bigint, slot: string}[] | undefined {
  const moving = carried.find(i => i.id === id);
  if (!moving || moving.slot === to || !validSlotName(to, armour, backpack)) return;
  const occupant = carried.find(i => i.slot === to);
  const changes = [{id, slot: to}, ...(occupant ? [{id: occupant.id, slot: moving.slot}] : [])];
  const next = carried.map(i => ({...i, slot: changes.find(c => c.id === i.id)?.slot ?? i.slot}));
  return validLayout(defs, next, armour, backpack) ? changes : undefined;
}

// What has to leave a carrier's slots for one more item to go straight into a
// slot: whoever is in it, and the other hand's item when the two don't pair (a
// two-handed sword over a sword and shield). undefined when it can't go there.
export function makeRoom(defs: Defs, carried: readonly Held[], def: string, to: string,
                         armour: readonly string[], backpack: number): Held[] | undefined {
  const fitsWithout = (out: readonly Held[]) =>
    validLayout(defs, [...carried.filter(i => !out.includes(i)), {id: 0n, def, slot: to}], armour, backpack);
  const out = carried.filter(i => i.slot === to);
  if (fitsWithout(out)) return out;
  const k = kitOf(to);
  if (!k) return;
  const other = kitSlot(k.kit, k.hand === 'mainHand' ? 'offHand' : 'mainHand');
  const both = carried.filter(i => i.slot === to || i.slot === other);
  return fitsWithout(both) ? both : undefined;
}

// Where an item would leave its carrier best off, and by how much it is worth
// more than all it pushes out; undefined unless that is strictly more. Looks at
// one kit's main hand and the armour slots: an AI has no use yet for an off
// hand (it can't raise a shield) or a backpack.
export function upgrade(defs: Defs, carried: readonly Held[], def: string, kit: number,
                        armour: readonly string[], backpack: number): {to: string, gain: number} | undefined {
  const worth = defs[def]?.worth ?? 0;
  let best: {to: string, gain: number} | undefined;
  if (worth > 0) for (const to of [kitSlot(kit, 'mainHand'), ...(defs[def].slots ?? [])]) {
    const out = makeRoom(defs, carried, def, to, armour, backpack);
    if (!out) continue;
    const gain = worth - out.reduce((n, i) => n + (defs[i.def]?.worth ?? 0), 0);
    if (gain > (best?.gain ?? 0)) best = {to, gain};
  }
  return best;
}

// A town's custodian carries home at most this many things they found (errands.ts LOAD), in the first places of their backpack. What any
// of a town's people have in a place after those is their own, and no custodian brings it to a fence.
export const FINDS = 3;
export const isKept = (slot: string) => packIndex(slot) >= FINDS;
// The first free backpack place, or undefined when the backpack is full.
export function freePack(carried: readonly Held[], backpack: number): string | undefined {
  const used = new Set(carried.map(i => i.slot));
  for (let n = 0; n < backpack; n++) if (!used.has(packSlot(n))) return packSlot(n);
}

// Where an NPC puts gear of its own that it has no use for now: the last free backpack place that is its own, or undefined with none left.
export function keepPack(carried: readonly Held[], backpack: number): string | undefined {
  const used = new Set(carried.map(i => i.slot));
  for (let n = backpack - 1; n >= FINDS; n--) if (!used.has(packSlot(n))) return packSlot(n);
}

// What a player holds in the active kit's hands, and how.
export type Stance = {activeKit: number, drawn: boolean, gripMask: number};
// A weapon a hand would swing, with its own numbers.
export type Strike = {off: boolean, equipment: string, pierce: number, cleave: number, impact: number, swing?: SwingTiming, reach?: number};
const strike = (def: ItemDef, equipment: string, off: boolean): Strike =>
  ({off, equipment, pierce: def.pierce ?? 0, cleave: def.cleave ?? 0, impact: def.impact ?? 0, swing: def.swing, reach: def.reach});
export function hands(defs: Defs, carried: readonly Held[], stance: Stance) {
  const at = (hand: 'mainHand' | 'offHand') => carried.find(i => i.slot === kitSlot(stance.activeKit, hand));
  const main = at('mainHand'), off = at('offHand');
  const mainDef = main ? defs[main.def] : undefined;
  // A versatile weapon takes the two-handed grip only while the off hand is empty.
  const twoHanded = mainDef?.hand === 'two' ||
    (mainDef?.hand === 'versatile' && !off && (stance.gripMask >> stance.activeKit & 1) === 1);
  const empty = !main && !off;
  const offDef = off ? defs[off.def] : undefined;
  const equipment = stance.drawn && mainDef
    ? (twoHanded && mainDef.twoHandedEquipment ? mainDef.twoHandedEquipment : mainDef.equipment)
    : undefined;
  return {
    main, off, twoHanded,
    // Holstered weapons stay equipped but leave both hands free for ledges,
    // mantling, climbing and wallrunning. An empty kit leaves them free too.
    handsFree: !stance.drawn || empty,
    // Whether the off hand has nothing to do: everything put away, or nothing
    // in it and the main weapon not held in both. What a kick on the block
    // control, and anything else done with that hand, asks (index.ts offhandFreeOf).
    offhandFree: !stance.drawn || (!off && !twoHanded),
    // The name primaryAction sees: only a drawn main-hand weapon counts.
    equipment,
    // What each hand would swing, the main hand's first: two of them take turns
    // (index.ts attackHand). A shield, or anything else only the off hand holds, is none.
    strikes: [...mainDef && equipment ? [strike(mainDef, equipment, false)] : [],
      ...stance.drawn && offDef?.equipment && offDef.hand !== 'off' ? [strike(offDef, offDef.equipment, true)] : []],
    // The drawn main-hand weapon's stats, 0 when nothing is drawn.
    pierce: stance.drawn && mainDef ? mainDef.pierce ?? 0 : 0,
    cleave: stance.drawn && mainDef ? mainDef.cleave ?? 0 : 0,
    impact: stance.drawn && mainDef ? mainDef.impact ?? 0 : 0,
    // The drawn main-hand weapon's own swing timing, if it has one.
    swing: stance.drawn && mainDef ? mainDef.swing : undefined,
    // A drawn kit with a blocking item (a shield) in either hand can block.
    // shieldImpact is that item's Impact, for its shield bash.
    canBlock: stance.drawn && !!blocker(defs, main, off),
    shieldImpact: stance.drawn ? defs[blocker(defs, main, off)?.def ?? '']?.impact ?? 0 : 0,
  };
}

// What one change does to what is in a character's drawn hands, before and
// after: what is put away or let go of, what is brought to hand, and how long
// that takes. Both hands work at once, so two items take the longer one's time;
// what goes comes before what follows. Letting go takes no time (letGo).
export function handling(defs: Defs, before: readonly Held[], after: readonly Held[], letGo: (i: Held) => boolean = () => false) {
  const gone = before.filter(i => !after.some(o => o.id === i.id)), come = after.filter(i => !before.some(o => o.id === i.id));
  const longest = (of: readonly Held[], time: 'drawMicros' | 'stowMicros') =>
    of.reduce((most, i) => { const t = defs[i.def]?.[time] ?? 0n; return t > most ? t : most; }, 0n);
  return {gone, come, takes: longest(gone.filter(i => !letGo(i)), 'stowMicros') + longest(come, 'drawMicros')};
}

// What moving an item is to whoever hears it: put on or taken to hand, taken
// off, or only moved (within the backpack, or from one worn place to another).
export function moved(from: string, to: string): 'equip' | 'unequip' | 'move' {
  const worn = (slot: string) => slot !== '' && packIndex(slot) < 0;
  return worn(to) === worn(from) ? 'move' : worn(to) ? 'equip' : 'unequip';
}

// The held item that blocks, the off hand's first.
function blocker(defs: Defs, main: Held | undefined, off: Held | undefined): Held | undefined {
  if (off && defs[off.def]?.block) return off;
  if (main && defs[main.def]?.block) return main;
}

// May the active kit switch its versatile weapon's grip?
export function canGrip(defs: Defs, carried: readonly Held[], stance: Stance, twoHanded: boolean): boolean {
  const {main, off} = hands(defs, carried, stance);
  const def = main ? defs[main.def] : undefined;
  return def?.hand === 'versatile' && (!twoHanded || !off);
}

// A game's item data, checked once when the module loads.
export function checkDefs(defs: Defs, armour: readonly string[], backpack: number) {
  if (!Number.isInteger(backpack) || backpack < 1 || backpack > maxBackpack) throw Error('backpackSize must be 1 to ' + maxBackpack);
  if (new Set(armour).size !== armour.length) throw Error('equipmentSlots repeats a slot');
  for (const s of armour) if (!/^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(s) || s.startsWith('kit') || s.startsWith('pack') || s.startsWith('quick'))
    throw Error('Invalid equipment slot ' + s);
  for (const [id, def] of Object.entries(defs)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(id)) throw Error('Invalid item id ' + id);
    for (const s of def.slots ?? []) if (!armour.includes(s)) throw Error(id + ' names unknown slot ' + s);
    if (def.hand && !['one', 'versatile', 'two', 'off'].includes(def.hand)) throw Error(id + ' has unknown hand ' + def.hand);
    if (def.dual && def.hand !== 'one' && def.hand !== 'versatile') throw Error(id + ': only one-handed weapons are dual');
    if (def.block !== undefined && (typeof def.block !== 'boolean' || (def.block && !def.hand))) throw Error(id + ': block needs an item that is held');
    checkStats(id, def);
    if (def.worth !== undefined && (!Number.isInteger(def.worth) || def.worth < 0 || def.worth > 1000))
      throw Error(id + ': worth must be a whole number 0 to 1000');
    if (def.price !== undefined && !priced(def.price)) throw Error(id + ': price must be a whole number ' + CHEAPEST + ' to ' + DEAREST);
    if (def.swing !== undefined) checkSwing(id, def);
    if (def.magic !== undefined && (typeof def.magic !== 'boolean' || (def.magic && !def.hand))) throw Error(id + ': magic needs an item that is held');
    for (const time of ['drawMicros', 'stowMicros'] as const) {
      const v = def[time];
      if (v === undefined) continue;
      if (!def.hand) throw Error(id + ': ' + time + ' needs an item that is held');
      if (typeof v !== 'bigint' || v < 0n || v > 3_000_000n) throw Error(id + ': ' + time + ' must be 0 to 3 s');
    }
  }
  // A swing's timing and reach are looked up by the name it swings under, so
  // every weapon swinging under one name has the same.
  const timed = new Map<string, string>();
  const timing = (def: ItemDef) => (def.swing ? [def.swing.windupMicros, def.swing.activeMicros, def.swing.recoveryMicros].join('/') : '') + ' ' + (def.reach ?? '');
  for (const [id, def] of Object.entries(defs)) if (def.hand && def.hand !== 'off')
    for (const name of [def.equipment, def.twoHandedEquipment]) {
      if (!name) continue;
      const before = timed.get(name);
      if (before !== undefined && before !== timing(def)) throw Error(id + ': every weapon swinging as ' + name + ' needs the same swing timing and reach');
      timed.set(name, timing(def));
    }
}

// Whoever has nothing in their hands swings those: a weapon that is no item.
export type Fists = Pick<ItemDef, 'pierce' | 'cleave' | 'impact' | 'reach'> & {equipment: string, swing: SwingTiming};
export function checkFists(fists: Fists, defs: Defs): Fists {
  const def: ItemDef = {...fists, hand: 'one'};
  if (typeof fists.equipment !== 'string' || !fists.equipment) throw Error('fists need equipment, the name they swing under');
  if (Object.values(defs).some(d => d.equipment === fists.equipment || d.twoHandedEquipment === fists.equipment))
    throw Error('fists swing as ' + fists.equipment + ', which is an item');
  checkStats('fists', def);
  checkSwing('fists', def);
  return fists;
}

function checkStats(id: string, def: ItemDef) {
  for (const stat of ['pierce', 'cleave', 'impact'] as const) {
    const v = def[stat];
    if (v !== undefined && (!Number.isInteger(v) || v < 0 || v > 16)) throw Error(id + ': ' + stat + ' must be a whole number 0 to 16');
  }
  if (def.reach === undefined) return;
  if (!def.hand || def.hand === 'off') throw Error(id + ': reach needs a weapon held in the main hand');
  if (typeof def.reach !== 'number' || !(def.reach >= 0.5 && def.reach <= 8)) throw Error(id + ': reach must be 0.5 to 8 cells');
}

// A held weapon's swing timing: a wind-up of 0 to 2 s, a cut of 10 ms to 1 s
// and a recovery of 0 to 10 s.
function checkSwing(id: string, def: ItemDef) {
  const t = def.swing as Partial<SwingTiming> | null;
  const micros = (v: unknown, lo: bigint, hi: bigint) => typeof v === 'bigint' && v >= lo && v <= hi;
  if (!def.hand || def.hand === 'off') throw Error(id + ': swing needs a weapon held in the main hand');
  if (!t || typeof t !== 'object') throw Error(id + ': swing must be {windupMicros, activeMicros, recoveryMicros}');
  if (!micros(t.windupMicros, 0n, 2_000_000n)) throw Error(id + ': swing.windupMicros must be 0 to 2 s');
  if (!micros(t.activeMicros, 10_000n, 1_000_000n)) throw Error(id + ': swing.activeMicros must be 10 ms to 1 s');
  if (!micros(t.recoveryMicros, 0n, 10_000_000n)) throw Error(id + ': swing.recoveryMicros must be 0 to 10 s');
}
