'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {execFile} = require('node:child_process')
const {createHash} = require('node:crypto')
const {matchesSchema, schema} = require('./schema.cjs')
if (process.platform !== 'darwin' || !['arm64','x64'].includes(process.arch))
  throw Error('Expected native macOS package')
const pins = require('./darwin-2.8.3.json')[process.arch]
const executable = path.resolve(__dirname, '../../Helpers/spacetimedb-standalone')
const fd = fs.openSync(executable, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
const pin = fs.fstatSync(fd)
try {
  if (!pin.isFile() || fs.realpathSync(executable)!==executable ||
      createHash('sha256').update(fs.readFileSync(fd)).digest('hex')!==pins.standalone)
    throw Error('Unexpected standalone')
} finally { fs.closeSync(fd) }

function allowed(host,port) {
  if (host!=='127.0.0.1' || port!==3000) return false
  const now = fs.lstatSync(executable)
  return now.isFile() && now.dev===pin.dev && now.ino===pin.ino && now.ctimeMs===pin.ctimeMs
}

// Ask Darwin for just the listeners on this port, never parse process names.
function owns(child,host,port) {
  const pid = child.pid
  const alive = () => child.pid===pid && !child.killed &&
    child.exitCode===null && child.signalCode===null
  if (!Number.isSafeInteger(pid) || pid<=0 || !alive() || !allowed(host,port)) return false
  return new Promise(resolve=>{
    execFile('/usr/sbin/lsof',['-nP','-iTCP:3000','-sTCP:LISTEN','-T','-Fpftn'],
      {env:{LC_ALL:'C'},shell:false,timeout:1000,killSignal:'SIGKILL',maxBuffer:16384},
      (err,out,stderr)=>{
        if (err || stderr || !alive()) return resolve(false)
        const fields=out.trimEnd().split('\n')
        if (fields.length!==4 || fields[0]!=='p'+pid || !/^f[0-9]+$/.test(fields[1]) ||
            !fields.includes('tIPv4') || !fields.includes('n127.0.0.1:3000')) return resolve(false)
        resolve(pid+':'+fields[1])
      })
  })
}

async function probe(child,host,port) {
  try {
    const before = await owns(child,host,port)
    return !!before && await schema(host,port) && await owns(child,host,port)===before
  } catch { return false }
}
module.exports={executable,cliHash:pins.cli,probe,allowed,owns,matchesSchema}
