'use strict'
const fs = require('node:fs')
const {matchesSchema, schema} = require('./schema.cjs')
const {createHash} = require('node:crypto')
const executable = require('node:path').join(__dirname,'sidecar','spacetimedb-standalone')
const digest = 'd53ce792f9fa4a6ff3bca3831c67e5451f5fa45f8489e1d4f0f500bb7b15fd44'
if (process.platform !== 'linux' || process.arch !== 'x64') throw Error('Private Linux only')
const fd = fs.openSync(executable, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
const pin = fs.fstatSync(fd)
try {
  const hash = createHash('sha256'), buf = Buffer.alloc(1048576)
  let n
  while ((n = fs.readSync(fd, buf, 0, buf.length, null))) hash.update(buf.subarray(0,n))
  if (hash.digest('hex') !== digest) throw Error('Unexpected standalone')
} finally { fs.closeSync(fd) }

function allowed(host, port) {
  if (host !== '127.0.0.1') return false
  const now = fs.statSync(executable)
  if (now.dev !== pin.dev || now.ino !== pin.ino || now.ctimeMs !== pin.ctimeMs) return false
  return port === 3000
}

function owns(c,host,port) {
  if (!Number.isSafeInteger(c.pid) || c.pid <= 0 || c.killed ||
      c.exitCode !== null || c.signalCode !== null || !allowed(host,port)) return false
  const base = '/proc/' + c.pid
  const exe = fs.statSync(base + '/exe')
  if (exe.dev !== pin.dev || exe.ino !== pin.ino || exe.ctimeMs !== pin.ctimeMs) return false
  const addr = Buffer.from(host.split('.').map(Number)).reverse().toString('hex').toUpperCase()
  const listeners = fs.readFileSync(base+'/net/tcp','utf8').trim().split('\n')
    .map(line=>line.trim().split(/\s+/))
    .filter(r=>r[3]==='0A' && r[1].endsWith(':0BB8') &&
      [addr,'00000000'].includes(r[1].split(':')[0]))
  if (listeners.length !== 1 || listeners[0][1] !== addr+':0BB8') return false
  const inode = listeners[0][9]
  return /^[1-9]\d*$/.test(inode) && fs.readdirSync(base+'/fd').some(f=>{
    try { return fs.readlinkSync(base+'/fd/'+f) === 'socket:['+inode+']' }
    catch { return false }
  }) ? inode : false
}

async function probe(child,host='127.0.0.1',port=3000) {
  try {
    const inode = owns(child,host,port)
    return !!inode && await schema(host,port) && owns(child,host,port) === inode
  }
  catch { return false }
}
const cliHash = 'e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a'
module.exports={executable,cliHash,probe,allowed,owns,matchesSchema}
