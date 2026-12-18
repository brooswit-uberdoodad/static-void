'use strict'
// The game page the menu opens. The engine's BrowserSessionAddress and the
// WebGL bridge accept exactly this form: online, server, database, in order.
const DEFAULT_PORT = 3000

// "192.168.1.20" or "my-pc.local:3001" -> {host, port}, or null.
function parseServer(text) {
  const m = /^([a-z0-9.-]+)(?::([1-9][0-9]{0,4}))?$/.exec(String(text).trim().toLowerCase())
  if (!m || m[1].startsWith('.') || m[1].endsWith('.') || m[1].includes('..') || m[1].length > 253) return null
  const port = m[2] ? Number(m[2]) : DEFAULT_PORT
  return port <= 65535 ? {host: m[1], port} : null
}

function gamePage(action, host, port, database) {
  if (action !== 'host' && action !== 'join') throw Error('Invalid action')
  return `staticvoid://app/index.html?online=${action}&server=${host}:${port}&database=${database}`
}

module.exports = {DEFAULT_PORT, parseServer, gamePage}
