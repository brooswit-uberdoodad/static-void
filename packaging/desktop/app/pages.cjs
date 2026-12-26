'use strict'
// The pages of a game in a desktop window, which are at staticvoid://app/. Where
// that is what the page is, the engine reads from its address which server to join.
const fs = require('node:fs/promises')
const path = require('node:path')

// What a page there may do that others may not. To be registered before Electron is ready.
const SCHEME = {scheme: 'staticvoid', privileges: {standard: true, secure: true, supportFetchAPI: true, stream: true}}
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.data': 'application/octet-stream',
  '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain'}

/** Answers what a page asks. folder: gives the one that a file is in, or
 * nothing. server: "host:port", the only one it may reach. */
async function page(request, folder, server) {
  const nothing = () => new Response(null, {status: 404})
  const url = new URL(request.url)
  if (url.host !== 'app' || request.method !== 'GET') return nothing()
  try {
    const file = decodeURIComponent(url.pathname).replace(/^\/+/, ''), base = path.resolve(folder(file)), full = path.resolve(base, file)
    if (!full.startsWith(base + path.sep)) return nothing()
    return new Response(await fs.readFile(full), {headers: {
      'Content-Type': types[path.extname(full).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:; connect-src 'self' blob: data:${server ? ` ws://${server} http://${server}` : ''}`}})
  } catch { return nothing() }
}

/** Whether a page that plays on this server may ask for this address outside its own. */
function reaches(address, server) {
  try { const u = new URL(address); return (u.protocol === 'ws:' || u.protocol === 'http:') && u.host === server } catch { return false }
}

module.exports = {SCHEME, page, reaches}
