'use strict'
// The page that the editor's Unity build runs in. The key to the game's program
// is in the address after the #, which a browser sends to nobody.
const said = document.getElementById('said'), canvas = document.getElementById('editor')
const sorry = why => { said.textContent = 'The editor can’t start here. ' + why; said.hidden = false }

// These are the editor's own, and not for the browser to save the page or search in it.
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && ['s', 'f', 'y', 'z'].includes(e.key.toLowerCase())) e.preventDefault() }, true)
addEventListener('beforeunload', e => { if (window.staticVoidEditorUnsaved) { e.preventDefault(); e.returnValue = '' } })
// The key goes with the address, so a new one is a new start.
addEventListener('hashchange', () => location.reload())

if (typeof createUnityInstance !== 'function') sorry('Its build isn’t complete.')
else createUnityInstance(canvas, {
  dataUrl: 'Build/out.data', frameworkUrl: 'Build/out.framework.js', codeUrl: 'Build/out.wasm',
  companyName: 'Static Void', productName: 'Static Void Editor', productVersion: '1',
  showBanner: (text, type) => { if (type === 'error') sorry(text) },
}, at => { said.textContent = 'Loading the editor… ' + Math.round(at * 100) + '%' })
  .then(() => { said.hidden = true; canvas.focus() }, error => sorry(String(error?.message ?? error)))
