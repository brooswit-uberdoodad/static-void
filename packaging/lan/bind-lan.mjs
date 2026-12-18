// Build-time only. The caller's reviewed recipe supplies the game and descriptor
// digest independently of the input bytes. No configuration from the player.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const plugin = new URL('../../Packages/com.brooswit.staticvoid/Runtime/Plugins/WebGL/StaticVoidLan.jslib', import.meta.url)
const marker = 'null; /* STATIC_VOID_LAN_DATABASE */'
const bindingNames = ['action_intent_reducer','entity_in_my_room_table','index','join_room_reducer',
  'move_intent_reducer','players_in_my_room_table','room_table','types']

export function bindLan(game, reviewedHash, raw, {moduleBytes, boot, probe, destination, bindings}) {
  assert(Buffer.isBuffer(raw) && hash(raw) === reviewedHash, 'Unreviewed LAN descriptor')
  const d = JSON.parse(raw)
  assert.deepEqual(Object.keys(d).sort(), ['bindingsSha256','bootSha256','database','destinationSha256',
    'game','moduleSha256','probeSha256','version'])
  assert(d.version === 1 && typeof game === 'string' && d.game === game &&
    /^[a-z][a-z0-9-]{0,63}$/.test(game), 'Wrong game')
  assert(typeof d.database === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(d.database), 'Invalid database')
  for (const [bytes, pin] of [[moduleBytes,d.moduleSha256], [boot,d.bootSha256],
    [probe,d.probeSha256], [destination,d.destinationSha256]]) {
    assert(Buffer.isBuffer(bytes) && bytes.length && hash(bytes) === pin, 'LAN input mismatch')
  }
  // Pin the exact generated client contract, not a claim about a live peer.
  const rows = bindingNames.map(name => {
    const file = 'network/client/' + name + '.js'
    const bytes = bindings[file]
    assert(Buffer.isBuffer(bytes) && bytes.length, 'Missing binding')
    return hash(bytes) + '  ' + file + '\n'
  })
  assert.equal(hash(rows.join('')), d.bindingsSha256, 'Wrong bindings')
  // Cross-check the reviewed literal routes, never generate new permissions.
  assert(boot.includes("const sharedHash = '" + d.moduleSha256 + "'") &&
    boot.includes("'--delete-data=never','--js-path',js,'" + d.database + "']") &&
    probe.includes("path:'/v1/database/" + d.database + "/schema?version=9'") &&
    destination.includes("url.pathname === '/v1/database/" + d.database + "/subscribe'"),
    'Inconsistent LAN identity')
  const source = readFileSync(plugin, 'utf8')
  assert.equal(source.split(marker).length, 2)
  return source.replace(marker, JSON.stringify(d.database) + ';')
}
