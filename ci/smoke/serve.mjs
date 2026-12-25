// The smoke test's one HTTPS origin, laid out like a deploy: static files from
// ROOT, and /v1 (HTTP and websockets) passed to the local SpacetimeDB.
// usage: node serve.mjs ROOT CERT KEY PORT UPSTREAM_PORT   (binds 127.0.0.1 only)
import {createServer, request} from 'node:https'
import {request as httpRequest} from 'node:http'
import {connect} from 'node:net'
import {readFileSync, createReadStream, statSync} from 'node:fs'
import {join, normalize, extname} from 'node:path'
const [root, cert, key, port, upstream] = process.argv.slice(2)
const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.wasm': 'application/wasm', '.data': 'application/octet-stream', '.css': 'text/css', '.png': 'image/png',
  '.ico': 'image/x-icon', '.route': 'text/plain'}
const server = createServer({cert: readFileSync(cert), key: readFileSync(key)}, (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'https://x').pathname)
  if (path.startsWith('/v1/')) {
    const up = httpRequest({host: '127.0.0.1', port: upstream, path: req.url, method: req.method,
      headers: {...req.headers, host: `127.0.0.1:${upstream}`}}, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res) })
    up.on('error', () => { res.writeHead(502); res.end() })
    return req.pipe(up)
  }
  let file = normalize(join(root, path))
  if (!file.startsWith(normalize(root + '/'))) { res.writeHead(403); return res.end() }
  try { if (statSync(file).isDirectory()) file = join(file, 'index.html'); statSync(file) }
  catch { res.writeHead(404); return res.end() }
  res.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store'})
  createReadStream(file).pipe(res)
})
// Websocket upgrades for /v1 go straight through to SpacetimeDB.
server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/v1/')) return socket.destroy()
  const up = connect(Number(upstream), '127.0.0.1', () => {
    const headers = Object.entries({...req.headers, host: `127.0.0.1:${upstream}`}).map(([k, v]) => `${k}: ${v}`)
    up.write([`${req.method} ${req.url} HTTP/1.1`, ...headers, '', ''].join('\r\n'))
    if (head?.length) up.write(head)
    up.pipe(socket); socket.pipe(up)
  })
  up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy())
})
server.listen(Number(port), '127.0.0.1', () => console.log(`serving ${root} on 127.0.0.1:${port}`))
