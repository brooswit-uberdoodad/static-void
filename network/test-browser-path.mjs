// Exercise the real Unity shim without a browser or network.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source = readFileSync(new URL('../Packages/com.brooswit.staticvoid/Runtime/Plugins/WebGL/StaticVoidSpacetimeBridge.jslib', import.meta.url), 'utf8')
const template = '/builds/{revision}/play/index.html'
const url = 'https://fixture.invalid' + template.replace('{revision}', 'a'.repeat(40))
async function run(page, expected, pattern = template) {
  const library = {}, requests = [], connections = [], errors = [], actions = []
  runInNewContext(source, {
    URL, location: new URL(page), LibraryManager: {library},
    mergeInto: Object.assign, UTF8ToString: s => s,
    SendMessage: (_, method) => errors.push(method),
    StaticVoidSpacetimeBridge: {connect: options => connections.push(options), actionIntent: (...args) => actions.push(args)},
    fetch: async target => {
      requests.push(target.href)
      return {status: 200, text: async () => '/v1/database/fixture/subscribe'}
    }
  })
  assert.equal(library.StaticVoidSession_Connect.length, 4)
  library.StaticVoidSession_ActionIntent('Player', 1, 2)
  library.StaticVoidSession_ActionIntent('Player', 2, 0)
  assert.deepEqual(actions, [['Player',1,2],['Player',2,0]])
  library.StaticVoidSession_Connect('Player', 'wss://fixture.invalid', 'fixture', pattern)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests, expected ? [new URL('./online.route', page).href] : [])
  assert.deepEqual(errors, expected ? [] : ['StaticVoidSession_OnError'])
  assert.deepEqual(connections.map(c => [c.onlineAction, c.pageTemplate]), expected ? [[expected, pattern]] : [])
}
await run(url + '?online=host', 'host')
await run(url + '?online=join', 'join')
for (const invalid of [url.replace('https:', 'http:'), url.replace('fixture.', 'other.'),
  url.replace('/play/', '/else/'), url.replace('a'.repeat(40), 'A'.repeat(40)), url + '/extra'])
  await run(invalid + '?online=join', null)
await run(url + '?online=host', null, '')
await run(url, null)
console.log('PASS configured page, Host/Join and rejection before fetch on wrong or missing input')
