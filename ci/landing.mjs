// Writes the landing page a deploy puts at the site root.
// usage: node ci/landing.mjs OUT_FILE TITLE COMMIT REPOSITORY SLUG RELEASE_TAG
// Downloads link to the GitHub release RELEASE_TAG, or the latest stable
// release when RELEASE_TAG is "latest".
import {writeFileSync} from 'node:fs'
const [out, title, commit, repository, slug, tag] = process.argv.slice(2)
if (!out || !title || !/^[0-9a-f]{40}$/.test(commit ?? '') || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '') || !/^[a-z0-9-]+$/.test(slug ?? '') || !/^[\w.-]+$/.test(tag ?? ''))
  throw Error('usage: node ci/landing.mjs OUT_FILE TITLE COMMIT OWNER/REPO SLUG RELEASE_TAG')
const esc = s => s.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]))
const game = `/versions/${commit}/game/index.html`
const download = file => tag === 'latest'
  ? `https://github.com/${repository}/releases/latest/download/${file}`
  : `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${file}`
writeFileSync(out, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #111; color: #eee; max-width: 40rem; margin: 4rem auto; padding: 0 1rem; }
  a { color: #8cf; } h1 { margin-bottom: .25rem; } .build { color: #888; font-size: .85rem; }
  ul { padding-left: 1.2rem; line-height: 1.9; }
</style>
</head>
<body>
<h1>${esc(title)}</h1>
<p class="build">${tag === 'latest' ? 'Preview' : esc(tag)} · build ${commit.slice(0, 7)}</p>
<h2>Play in your browser</h2>
<ul>
  <li><a href="${game}?online=host">Host an online game</a></li>
  <li><a href="${game}?online=join">Join an online game</a></li>
</ul>
<h2>Download</h2>
<p>Offline solo and LAN play are in the desktop app.</p>
<ul>
  <li><a href="${download(`${slug}-windows-x64.zip`)}">Windows</a></li>
  <li><a href="${download(`${slug}-mac-universal.zip`)}">macOS</a> (unsigned: right-click the app and choose Open the first time)</li>
  <li><a href="${download(`${slug}-linux-x64.tar.gz`)}">Linux</a></li>
</ul>
<h2>Stand-alone server</h2>
<p>Run your own server for LAN or friends. Unpack it and run start.sh, or start.cmd on Windows.</p>
<ul>
  <li><a href="${download(`${slug}-server-windows-x64.zip`)}">Windows</a></li>
  <li><a href="${download(`${slug}-server-mac-arm64.tar.gz`)}">macOS (Apple Silicon)</a> or <a href="${download(`${slug}-server-mac-x64.tar.gz`)}">macOS (Intel)</a></li>
  <li><a href="${download(`${slug}-server-linux-x64.tar.gz`)}">Linux x64</a> or <a href="${download(`${slug}-server-linux-arm64.tar.gz`)}">Linux ARM</a></li>
</ul>
</body>
</html>
`)
