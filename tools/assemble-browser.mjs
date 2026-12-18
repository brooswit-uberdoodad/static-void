import {readFile,writeFile,mkdir,lstat,realpath} from 'node:fs/promises'
import {join,dirname,resolve} from 'node:path'
import {createHash} from 'node:crypto'
const [unity,overlay,out]=process.argv.slice(2)
const files=[]
const sha=b=>createHash('sha256').update(b).digest('hex')
await mkdir(out)
const paths=[
  "Build/out.data",
  "Build/out.framework.js",
  "Build/out.loader.js",
  "Build/out.wasm",
  "TemplateData/MemoryProfiler.png",
  "TemplateData/StaticVoidNetwork/StaticVoidNetworkLoader.mjs",
  "TemplateData/StaticVoidNetwork/StaticVoidNetworkOverlay.json",
  "TemplateData/StaticVoidNetwork/network/client/action_intent_reducer.js",
  "TemplateData/StaticVoidNetwork/network/client/entity_in_my_room_table.js",
  "TemplateData/StaticVoidNetwork/network/client/index.js",
  "TemplateData/StaticVoidNetwork/network/client/join_room_reducer.js",
  "TemplateData/StaticVoidNetwork/network/client/move_intent_reducer.js",
  "TemplateData/StaticVoidNetwork/network/client/players_in_my_room_table.js",
  "TemplateData/StaticVoidNetwork/network/client/room_table.js",
  "TemplateData/StaticVoidNetwork/network/client/types.js",
  "TemplateData/StaticVoidNetwork/network/client/unity-bridge-adapter.js",
  "TemplateData/StaticVoidNetwork/vendor/spacetimedb-2.8.3/base64-js.mjs",
  "TemplateData/StaticVoidNetwork/vendor/spacetimedb-2.8.3/index.browser.mjs",
  "TemplateData/StaticVoidNetwork/vendor/spacetimedb-2.8.3/safe-stable-stringify.mjs",
  "TemplateData/favicon.ico",
  "TemplateData/fullscreen-button.png",
  "TemplateData/progress-bar-empty-dark.png",
  "TemplateData/progress-bar-empty-light.png",
  "TemplateData/progress-bar-full-dark.png",
  "TemplateData/progress-bar-full-light.png",
  "TemplateData/style.css",
  "TemplateData/unity-logo-dark.png",
  "TemplateData/unity-logo-light.png",
  "TemplateData/unity-logo-title-footer.png",
  "TemplateData/webmemd-icon.png",
  "index.html"
]
const prefix='TemplateData/StaticVoidNetwork/'
for(const path of paths){
  const src=path.startsWith(prefix)?join(overlay,path.slice(prefix.length)):join(unity,path)
  if(!((await lstat(src)).isFile()) || await realpath(src)!==resolve(src))throw Error('Invalid asset: '+path)
  let bytes=await readFile(src)
  if(path==='index.html'){
    const index=bytes.toString()
    const marker = 'StaticVoidNetworkReady'
    if (index.includes(marker)) throw new Error('network overlay already installed')
    const anchor = 'var script = document.createElement("script");'
    const anchorAt = index.indexOf(anchor)
    if (anchorAt < 0 || anchorAt !== index.lastIndexOf(anchor)) throw new Error('Unity loader anchor must occur exactly once')
    const openingScriptAt = index.lastIndexOf('<script', anchorAt)
    const openingScriptEnd = index.indexOf('>', openingScriptAt)
    if (openingScriptAt < 0 || openingScriptEnd < 0 || index.lastIndexOf('</script>', anchorAt) > openingScriptAt) throw new Error('Unity loader anchor is not inside a valid classic script')
    if (index.slice(openingScriptAt, openingScriptEnd + 1).includes('type=')) throw new Error('Unity loader boundary must be a classic script')
    const bootstrap = '<script>window.StaticVoidNetworkReady = import("./TemplateData/StaticVoidNetwork/StaticVoidNetworkLoader.mjs");</script>\n    '
    bytes=Buffer.from(index.slice(0,openingScriptAt)+bootstrap+index.slice(openingScriptAt))
  }
  const dst=join(out,'game',path)
  await mkdir(dirname(dst),{recursive:true})
  await writeFile(dst,bytes,{flag:'wx'})
  files.push({path,sha256:sha(bytes)})
}
const digest=sha(files.map(f=>f.sha256+'  '+f.path+'\n').join(''))
await writeFile(join(out,'web.json'),JSON.stringify({digest,files},null,2)+'\n',{flag:'wx'})
console.log('Web assets',files.length,digest)
