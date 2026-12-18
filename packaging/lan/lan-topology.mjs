// Private LAN compiler projections. Plain topology retains the original schema.
// The objective variant is a separate matched pair for fresh rooms only.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const hash = b => createHash('sha256').update(b).digest('hex')
export function fingerprint(layout,grid) {
  // Exact export-layout output covers seed, dimensions and every blocked tile.
  // Include step/spawn policy too. Even formatting changes require re-review.
  assert(Buffer.isBuffer(layout) && layout.length && Buffer.isBuffer(grid) && grid.length)
  return hash('static-void/lan-grid/v1\n'+hash(layout)+'\n'+hash(grid)+'\n')
}
function once(source,old,next) {
  assert.equal(source.split(old).length,2,'Unexpected LAN compiler input')
  return source.replace(old,()=>next)
}
function suffix(pin,objective) {
  return (objective ? ':sv1o1:' : ':sv1:') + pin
}
function objectiveHost(text) {
  // The private row and its sender-scoped view share entityRow(). The field
  // follows the encounter, not a player connection or a local exploration log.
  text=once(text,'health: t.u32(), revision: t.u32()', 'health: t.u32(), revision: t.u32(), objective: t.u8()')
  text=once(text,'{...next,roomId,revision:', '{...next,roomId,objective:0,revision:')
  text=once(text,'{...point,roomId,health:next.health,', '{...point,roomId,objective:0,health:next.health,')
  // Let an objective-profile game choose its next encounter using the
  // defeated row's progress, before the successful replacement resets it.
  const signature = 'nextEntity?: (origin:Tile, requester:Tile, occupied:Tile[]'
  text=once(text,signature+')',signature+', objective:number)')
  const placement = 'rules.nextEntity(spawn,{x:actor.x,y:actor.y},players.map(({x,y}) => ({x,y}))'
  text=once(text,placement+')',placement+',current.objective)')
  const move='existing.equipment : equipmentFor(existing.loadout, next, obstacle ?? undefined) });'
  return once(text,move,move+`
    if (next && obstacle && !obstacle.health) {
      const objective = game.afterClearStep(obstacle.objective, existing, next);
      if (objective !== obstacle.objective)
        ctx.db.entity.roomId.update({...obstacle, objective});
    }`)
}
function objectiveClient(src) {
  // Only compiler copies. Match the trailing byte on Entity and VisibleEntity.
  for (const [name,count] of [['entity_in_my_room_table.ts',1],['types.ts',2]]) {
    const file=join(src,name), input=readFileSync(file,'utf8'), field='  revision: __t.u32(),'
    assert.equal(input.split(field).length,count+1,'Unexpected entity binding')
    writeFileSync(file,input.replaceAll(field,field+'\n  objective: __t.u8(),'))
  }
}
export function bindHost(src,objective=false) {
  const file=join(src,'index.ts')
  const pin=fingerprint(readFileSync(join(src,'layout.ts')),readFileSync(join(src,'grid.ts')))
  const original='(ctx, { roomId, intent }) => {'
  // Reject even an already-connected duplicate before the first DB access.
  // The original allowlist, ownership and session checks still run afterwards.
  const source=readFileSync(file,'utf8')
  writeFileSync(file,once(objective ? objectiveHost(source) : source,original,
    `(ctx, { roomId, intent: wireIntent }) => {
  const suffix = '${suffix(pin,objective)}';
  if (!wireIntent.endsWith(suffix)) throw new SenderError('incompatible LAN layout');
  const intent = wireIntent.slice(0, -suffix.length);`))
  console.log('Host grid fingerprint',pin)
}
export function bindClient(src,pin,objective=false) {
  // Independent build-receipt input. Never obtain this value from the server,
  // controls, local storage, a callback or the network.
  assert(typeof pin==='string' && pin.length===64 && /^[a-f0-9]+$/.test(pin),'Invalid client layout pin')
  const file=join(src,'unity-bridge-adapter.ts')
  if (objective) objectiveClient(src)
  let text=readFileSync(file,'utf8')
  text=once(text,'  resumed: boolean;', '  admitted?: () => boolean;\n  resumed: boolean;')
  text=once(text,'function emit(session: Session) {',
    'function emit(session: Session) {\n  if (!session.admitted?.()) return;')
  text=once(text,'      session.ready = ready;',
    '      session.ready = ready;\n      session.admitted = () => applied && joined && current();')
  text=once(text,'reducers.joinRoom({ roomId, intent })',
    `reducers.joinRoom({ roomId, intent: intent + '${suffix(pin,objective)}' })`)
  text=once(text,'joined = true; session.joined();','joined = true; session.joined(); emit(session);')
  text=once(text,'          session.rejected(error);',`          if (error instanceof Error && error.message === 'incompatible LAN layout') {
            session.callbacks.onError('Different dungeon layout');
            return;
          }
          session.rejected(error);`)
  writeFileSync(file,text)
}
