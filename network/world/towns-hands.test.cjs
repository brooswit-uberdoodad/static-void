// A town that is full and loses workers gets them back (townsfolk.ts manage):
// their places are kept for them while soldiers wait to be trained, and where
// there is no place left at all they come first. Nobody but the lost workers
// is taken away here: no soldier has to die for it.
//   NODE_PATH="$STATIC_VOID_SDK_ROOT" node network/world/towns-hands.test.cjs
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'towns-hands-'))
const {towns} = require('./fixtures/towns.cjs')(out, pack => {
  pack.towns.start = {gold: 9000, wood: 9000, built: 7, workers: 6}
  pack.towns.workers = 6; pack.towns.raid = {size: 20, first: 3600, for: 60} // at peace throughout
})
ts.createProgram(['survey', 'walk', 'items', 'arrow', 'impact', 'sweep', 'rules', 'nav', 'masonry', 'towns'].map(f => out + '/src/' + f + '.ts'),
  {strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, outDir: out + '/check'}).emit()
const {SECTION} = require(out + '/check/masonry.js')
const {api, client, timer, db} = require('./test-module.cjs')(out)
const a = client({name: 'A', isEqual(o) { return o === this }, toHexString() { return 'c0ffeeA' }})
let clock = 1_000_000n, ticks = 0
a.timestamp.microsSinceUnixEpoch = clock
api.joinRoom(a, {roomId: 'alpha', intent: 'host'})

const HANDS = 6, KEY = 'alpha/ember', row = () => db.town.key.find(KEY)
const folk = () => [...db.folk.iter()].filter(f => f.town === KEY && db.npc.key.find(f.key)?.health)
const works = () => [...db.townWork.iter()].filter(w => w.town === KEY)
const food = () => works().reduce((n, w) => n + (w.finished && w.missing * 2 < w.total ? towns.buildings[w.name]?.food ?? 0 : 0), 0)
const learning = () => [...db.training.iter()].filter(t => t.town === KEY)
const count = () => {
  const people = folk(), rows = learning(), hand = u => u === 'ember-worker'
  return {hands: people.filter(f => hand(f.unit)).length, soldiers: people.filter(f => !hand(f.unit)).length,
    newHands: rows.filter(r => hand(r.unit)).length, recruits: rows.filter(r => !hand(r.unit)).length}
}
// Every look: who is there, who is learning, and that nobody but a missing hand goes past the food there is.
const taught = new Set(), standing = new Set()
let before
const run = (seconds, each = () => {}) => {
  for (let i = 0; i < seconds * 20; i++) {
    before = {...count(), food: food()}
    clock += 50_000n; a.timestamp.microsSinceUnixEpoch = clock
    const camp = db.campClock.roomId.find('alpha'); if (camp && ++ticks % 2 === 0) api.campTurn(timer(clock), {clock: camp})
    const attack = db.attackClock.roomId.find('alpha'); if (attack) api.attackTurn(timer(clock), {clock: attack})
    const shot = db.shotClock.roomId.find('alpha'); if (shot) api.shotTurn(timer(clock), {clock: shot})
    const now = count(), all = now.hands + now.newHands + now.soldiers + now.recruits
    for (const r of learning()) if (r.unit === 'ember-worker') taught.add(r.key + r.until)
    for (const f of folk()) if (f.unit !== 'ember-worker') standing.add(f.key)
    if (now.recruits > before.recruits) assert.ok(all <= food() && now.soldiers + now.recruits <= food() - HANDS, 'no soldier takes what the hands eat: ' + JSON.stringify(now))
    assert.ok(now.hands + now.newHands <= HANDS, 'no more hands than it had')
    each()
  }
}
const lose = n => { for (const f of folk().filter(f => f.unit === 'ember-worker').slice(0, n)) db.npc.key.update({...db.npc.key.find(f.key), health: 0}) }
const until = (yes, most, what) => { let s = 0; for (; s < most && !yes(); s++) run(1); assert.ok(yes(), what + ' within ' + most + ' s: ' + JSON.stringify({...count(), food: food(), gold: row().gold})); return s }

// ---- A full town ----
until(() => { const c = count(); return c.hands === HANDS && c.soldiers === food() - HANDS }, 240, 'the town fills up')
const full = count(), fed = food()
assert.ok(full.soldiers >= 4 && fed === full.hands + full.soldiers, JSON.stringify(full))

// ---- It loses half its hands, with soldiers wanted and paid for ----
taught.clear()
lose(3); db.town.key.update({...row(), gold: 2000, wood: 2000, warGold: 2000, warWood: 2000})
const back = until(() => count().hands === HANDS, 90, 'the lost hands are back')
assert.equal(taught.size, 3, 'each of them trained at the hall')
assert.deepEqual(count(), full, 'and the town is as it was')

// ---- A farm is broken and hands are lost: more mouths than food ----
{
  const farm = works().filter(w => w.name === 'farm' && w.finished)
  for (const w of farm) {
    let left = 0
    for (const r of [...db.townBlocks.iter()].filter(r => r.work === w.key).sort((p, q) => p.section - q.section)) {
      const state = [...r.state].map((c, i) => (r.section * SECTION + i) % 4 ? '0' : c).join('')
      left += [...state].filter(c => c === '0').length
      db.townBlocks.key.update({...r, state})
    }
    db.townWork.key.update({...w, missing: left, stamp: clock + 1n})
  }
}
assert.ok(food() < full.hands + full.soldiers, 'too little food for those there are')
taught.clear(); lose(4)
// Poor as well: only what the hands left to it fetch.
db.town.key.update({...row(), gold: 0, wood: 0, warGold: 0, warWood: 0})
let over = 0
const again = until(() => { const c = count(); if (c.hands + c.soldiers > food()) over = Math.max(over, c.hands); return c.hands === HANDS }, 900, 'they are back with nothing to eat')
assert.ok(taught.size >= 4 && over > 2, 'trained while the town was over what it feeds: ' + over)
assert.equal(count().soldiers, full.soldiers, 'and no soldier went for it')
const raised = until(() => works().every(w => !w.finished || !w.missing) && food() === fed, 900, 'and they raise the farm again')
assert.deepEqual(standing.size, full.soldiers, 'the same soldiers all along')
console.log('PASS a full town of ' + fed + ' had 3 lost hands back in ' + back + ' s; with its farm broken and nothing in stock 4 more in ' + again + ' s, and the farm ' + raised + ' s later; no soldier came or went')
