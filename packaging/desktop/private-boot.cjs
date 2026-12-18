'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {spawn} = require('node:child_process')
const make = require('./local-child.cjs')
const rt = require('./private-runtime.cjs')
const cli = path.join(path.dirname(rt.executable), 'spacetimedb-cli')
const loop = {host:'127.0.0.1', port:3000}
const {moduleSha256,database} = require('./solo.json')
const {cliHash} = rt
function check(ok) { if (!ok) throw Error('Private runtime unavailable') }
function secure(p, dir) {
  const s = fs.lstatSync(p)
  check(s.uid === process.getuid() && !(s.mode & 0o077) &&
    (dir ? s.isDirectory() : s.isFile() && s.nlink === 1))
}
function pin(file, hash) {
  check(fs.lstatSync(file).isFile() && fs.realpathSync(file)===file)
  check(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === hash)
}
function init(dir) {
  const pair = crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1',
    privateKeyEncoding:{type:'pkcs8',format:'pem'},
    publicKeyEncoding:{type:'spki',format:'pem'}})
  const opts = {mode:0o600,flag:'wx'}
  fs.writeFileSync(dir+'/private.pem', pair.privateKey, opts)
  fs.writeFileSync(dir+'/public.pem', pair.publicKey, opts)
  fs.mkdirSync(dir+'/data',{mode:0o700})
}
function launch(dir, bind, probe, capture) {
  for (const f of ['private.pem','public.pem']) secure(dir+'/'+f,false)
  secure(dir+'/data',true)
  return make({...rt,dataDir:dir+'/data',probe,
    spawn:(file,args,opts)=>capture(spawn(file,args.concat(
      '--jwt-priv-key-path',dir+'/private.pem',
      '--jwt-pub-key-path',dir+'/public.pem'),{...opts,cwd:dir}))
  }).start(bind)
}
module.exports = function privateBoot(app, observe = () => {}) {
  check(app.isPackaged && /^[a-z0-9-]{1,64}$/.test(database))
  const root = path.join(app.getPath('userData'),'solo-'+moduleSha256)
  const db = root+'/instance'
  const js = path.join(__dirname,'sidecar','module.js')
  return {start(...args) {
    const {host,port}=loop
    check(!args.length && rt.allowed(host,port))
    pin(cli,cliHash)
    pin(js,moduleSha256)
    fs.mkdirSync(root,{mode:0o700,recursive:true})
    check(fs.realpathSync(root)===root)
    secure(root,true)
    const lock=root+'/active.lock'
    fs.mkdirSync(lock,{mode:0o700})
    let stage, server, proc, cancelled=false, stopping, unsafe=false, unlock, abortPublish
    const exited = new Promise(r=>unlock=r)
    function finish() {
      if (!unlock || unsafe) return
      const resolve=unlock
      unlock=null
      try { fs.rmdirSync(lock) }
      catch { unsafe=true; return }
      resolve()
    }
    function capture(c) {
      proc=c
      observe('server-start', c.pid)
      c.once('exit',(code,signal)=>observe('server-exit',c.pid,code,signal))
      return c
    }
    async function halt() {
      if (!server) return
      try { await server.stop(); server=null }
      catch { unsafe=true; throw Error('Child exit unconfirmed') }
    }
    async function boot() {
      if (!fs.lstatSync(db,{throwIfNoEntry:false})) {
        stage=fs.mkdtempSync(root+'/.init-')
        init(stage)
        observe('initialized')
        server=launch(stage,loop,rt.owns,capture)
        await server.ready
        const listener=await rt.owns(proc,loop.host,loop.port)
        check(!cancelled && listener)
        const result = await new Promise((resolve,reject)=>{
          const child=spawn(cli,['--root-dir',stage+'/cli','publish','--no-config',
            '--server','http://127.0.0.1:3000','--anonymous','--yes=skip-login',
            '--delete-data=never','--js-path',js,database],
            {cwd:stage,env:{},shell:false,stdio:'ignore',timeout:15000,killSignal:'SIGKILL'})
          observe('publish',child.pid)
          const timeout=()=>{unsafe=true;abortPublish=null;reject(Error('CLI exit unconfirmed'))}
          let t=setTimeout(timeout,17000)
          abortPublish=()=>{
            clearTimeout(t)
            t=setTimeout(timeout,3000)
            child.kill('SIGKILL')
          }
          child.once('error',()=>{
            if(child.pid) return
            abortPublish=null
            clearTimeout(t)
            reject(Error('CLI failed'))
          })
          child.once('exit',code=>{abortPublish=null;clearTimeout(t);observe('publish-exit',child.pid,code);resolve(code)})
        })
        check(!cancelled && result===0 && await rt.owns(proc,loop.host,loop.port)===listener && !cancelled)
        let ok=false
        for(let n=0;n<5 && !cancelled;n++){
          check(await rt.owns(proc,loop.host,loop.port)===listener && !cancelled)
          if(await rt.probe(proc,loop.host,loop.port)){ok=true;break}
          await new Promise(r=>setTimeout(r,100))
        }
        check(ok && await rt.owns(proc,loop.host,loop.port)===listener && !cancelled)
        check(!cancelled && proc.exitCode==null && proc.signalCode==null)
        await halt()
        check(!cancelled && (proc.exitCode===0 || proc.signalCode==='SIGTERM'))
        check(!fs.lstatSync(db,{throwIfNoEntry:false}))
        fs.rmSync(stage+'/cli',{recursive:true,force:true})
        fs.renameSync(stage,db)
        observe('promoted')
        stage=null
      }
      secure(db,true)
      check(!cancelled)
      server=launch(db,{host,port},rt.probe,capture)
      server.exited.then(finish)
      await server.ready
      check(!cancelled)
      observe('ready')
    }
    const ready=boot().catch(async()=>{
      await halt()
      if (stage && !unsafe) fs.rmSync(stage,{recursive:true,force:true})
      if (!unsafe) finish()
      throw Error('Local boot failed')
    })
    return {ready,exited,stop(){
      if (stopping) return stopping
      cancelled=true
      return stopping = (async()=>{
        if (abortPublish) abortPublish()
        else if (server) await halt()
        await ready.catch(()=>{})
        check(!unsafe)
        await halt()
      })()
    }}
  }}
}
