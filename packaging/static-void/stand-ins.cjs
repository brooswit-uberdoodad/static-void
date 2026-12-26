'use strict'
// What stands in for Static Void's two Unity builds where there is no Unity, so that
// everything around them can be tried for real:
//   node packaging/static-void/stand-ins.cjs OUT
//   OUT/editor: a page that does nothing, as tools/build-editor.sh would leave the editor
//   OUT/player: as tools/build-player.sh would leave the player. It draws nothing, but joins
//     the world that its address names over the player's own network code, and
//     says what came: window.played, for windows-check.cjs.
const fs = require('node:fs')
const path = require('node:path')

/** Runs in the player's page, with nothing of what is here. */
async function play() {
  window.played = {}
  // Over the page, which stays: its canvas is measured.
  const over = document.body.appendChild(document.createElement('pre'))
  over.style.cssText = 'position: fixed; left: 20px; top: 20px; margin: 0; color: #fff'
  const say = more => { Object.assign(window.played, more); over.textContent = 'In place of the player:\n' + JSON.stringify(window.played, null, 2) }
  try {
    await window.StaticVoidNetworkReady
    const asked = new URLSearchParams(location.search), me = 'stand-in', bridge = window.StaticVoidSpacetimeBridge
    const {tiles} = await (await fetch('project/game.json')).json(), bytes = await (await fetch('project/' + tiles)).arrayBuffer()
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
    const own = {gameObject: me, uri: 'ws://' + asked.get('server'), database: asked.get('database'), onlineAction: asked.get('online'), pageTemplate: '',
      onConnected: () => bridge.joinRoom(me, 'alpha'),
      onSnapshot: ({players}) => { if (players.length) say({health: players.map(p => p.health)}) },
      // The player refuses ground that was made of other tiles than its own.
      onWindow: frame => say({chunks: JSON.parse(frame).chunks.length, ofItsTiles: JSON.parse(frame).chunks.every(c => c.catalog === hash)}),
      onError: problem => say({problem})}
    // The player listens to everything else too.
    bridge.connect(new Proxy(own, {get: (it, name) => it[name] ?? (/^on[A-Z]/.test(String(name)) ? () => {} : undefined)}))
  } catch (error) { say({problem: String(error)}) }
}

function standIns(out) {
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(out, file)), {recursive: true}); fs.writeFileSync(path.join(out, file), text) }
  put('editor/Build/out.loader.js', 'var createUnityInstance = async () => ({})\n')
  put('player/index.html', `<!DOCTYPE html>
<html lang="en-us"><head><meta charset="utf-8"><title>In place of the player</title>
<style>#unity-container { position: absolute } #unity-container.unity-desktop { left: 50%; top: 50%; transform: translate(-50%, -50%) }</style>
</head><body>
<div id="unity-container" class="unity-desktop">
  <canvas id="unity-canvas" width=960 height=600 tabindex="-1"></canvas>
  <div id="unity-footer">Its buttons</div>
</div>
<script>
  document.querySelector("#unity-canvas").style.width = "960px";
  document.querySelector("#unity-canvas").style.height = "600px";
  var script = document.createElement("script");
  script.src = "Build/out.loader.js";
  document.body.appendChild(script);
</script>
</body></html>
`)
  put('player/Build/out.loader.js', `(${play})()\n`)
  for (const kind of ['editor', 'player']) for (const f of ['framework.js', 'data', 'wasm']) put(`${kind}/Build/out.${f}`, 'Not Unity\'s.\n')
  for (const f of ['MemoryProfiler.png', 'favicon.ico', 'fullscreen-button.png', 'progress-bar-empty-dark.png', 'progress-bar-empty-light.png', 'progress-bar-full-dark.png',
    'progress-bar-full-light.png', 'style.css', 'unity-logo-dark.png', 'unity-logo-light.png', 'unity-logo-title-footer.png', 'webmemd-icon.png']) put('player/TemplateData/' + f, '')
}

module.exports = {standIns}

if (require.main === module) {
  if (process.argv.length !== 3) { console.error('Usage: node packaging/static-void/stand-ins.cjs OUT'); process.exitCode = 2 } else standIns(path.resolve(process.argv[2]))
}
