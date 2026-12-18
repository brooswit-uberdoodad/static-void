// In-memory test inputs only, not an executable server or approved native profile.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

export function fixture(game, overlay) {
  const database = game+'-fixture'
  const moduleBytes = Buffer.from('inert test marker: '+game)
  const moduleSha256 = hash(moduleBytes)
  const boot = Buffer.from("const sharedHash = '"+moduleSha256+"'\n['--delete-data=never','--js-path',js,'"+database+"']")
  const probe = Buffer.from("path:'/v1/database/"+database+"/schema?version=9'")
  const destination = Buffer.from("url.pathname === '/v1/database/"+database+"/subscribe'")
  const bindings = {}
  for (const key of ['action_intent_reducer','entity_in_my_room_table','index','join_room_reducer',
    'move_intent_reducer','players_in_my_room_table','room_table','types']) {
    const path='network/client/'+key+'.js'
    bindings[path]=readFileSync(join(overlay,path))
  }
  const raw=Buffer.from(JSON.stringify({version:1,game,database,moduleSha256,
    bindingsSha256:'5ed7748b51908f09cc1c5e8d2128341f6c08e06d8e8c5679817c6e3d841dab5f',
    bootSha256:hash(boot),probeSha256:hash(probe),destinationSha256:hash(destination)}))
  return {raw,inputs:{bindings,boot,probe,destination,moduleBytes}}
}
