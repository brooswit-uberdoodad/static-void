// Isolated source target only. Fail closed on ANY upstream module change.
// Usage: node compose-solo.mjs GAME_NETWORK_DIR GENERATED_LAYOUT NEW_MODULE
import {readFileSync,writeFileSync,copyFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const [game,layout,out]=process.argv.slice(2)
assert(process.argv.length===5 && [game,layout,out].every(isAbsolute))
const here=fileURLToPath(new URL('.',import.meta.url))
const hosted=join(here,'../../network/hosted')
const original=readFileSync(join(hosted,'src/index.ts'),'utf8')
assert.equal(createHash('sha256').update(original).digest('hex'),
  'aae585bd4efc0b21ef63bb6bd7fe590356d2b9cf005b0928755aff8aaef9cb2c')
function section(from,to) {
  const a=original.indexOf(from), b=original.indexOf(to)
  assert(a>=0 && b>a)
  return original.slice(a,b)
}
const tables=section('const room = table(', 'const db = schema(')
const actions=section('export const entityTurn =','export const init =')+
  section('function effect(', 'export const clientDisconnected =')
const guarded=actions
  .replace('  const {roomId} = clock;', '  if (!running(ctx)) return;\n  const {roomId} = clock;')
  .replace('  const actor = ctx.db.player.', '  allowGame(ctx);\n  const actor = ctx.db.player.')
  .replace('    if (Math.abs(dx)', '    allowGame(ctx);\n    if (Math.abs(dx)')
assert.equal(guarded.match(/allowGame\(ctx\)/g)?.length,2)
assert.equal(guarded.match(/running\(ctx\)/g)?.length,1)
assert(!/joinRoom|clientDisconnected|intent === 'host'/.test(guarded))
const root=join(out,'src'), src=join(root,'hosted/src'), solo=join(root,'private-solo')
mkdirSync(out,{mode:0o700})
mkdirSync(src,{recursive:true})
mkdirSync(solo)
for(const f of ['package.json','package-lock.json','tsconfig.json'])
  copyFileSync(join(hosted,f),join(out,f))
for(const f of ['slot.ts','supervisor.ts','transaction.ts','gameplay-checkpoint.ts'])
  copyFileSync(join(here,f),join(solo,f))
copyFileSync(join(hosted,'src/grid.ts'),join(src,'grid.ts'))
copyFileSync(join(game,'encounter.ts'),join(src,'rules.ts'))
copyFileSync(layout,join(src,'layout.ts'))
copyFileSync(join(game,'solo-gameplay.ts'),join(src,'solo-gameplay.ts'))
copyFileSync(join(here,'solo-lifecycle.ts'),join(src,'lifecycle.ts'))
writeFileSync(join(src,'game-tables.ts'),"import {table,t} from 'spacetimedb/server';\n"+tables+
  'export {room,playerRow,player,owner,lastTile,entityRow,entity,entityClock,reaction};\n')
writeFileSync(join(src,'actions.ts'),[
  "import {t,SenderError} from 'spacetimedb/server';",
  "import db,{allowGame,running} from './lifecycle';",
  "import {playerRow,entityRow,entityClock} from './game-tables';",
  "import {step} from './grid';",
  "import {validLoadout,selectEquipment,equipmentFor,primaryAction,entityStep,turnMicros,counterDamage} from './rules';",
  guarded].join('\n'))
writeFileSync(join(src,'index.ts'),[
  "export {default,init,connected,disconnected,bindPlayer,transition,receipt} from './lifecycle';",
  "export {entityTurn,playersInMyRoom,entityInMyRoom,actionIntent,moveIntent} from './actions';"
].join('\n'))
writeFileSync(join(root,'index.ts'),"export {default} from './hosted/src/index';\nexport * from './hosted/src/index';\n")
