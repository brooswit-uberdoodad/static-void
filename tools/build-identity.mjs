// Private build metadata, never an authorization to publish. The operator
// supplies the trusted source observation independently at both build steps.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync, realpathSync} from 'node:fs'
import {resolve} from 'node:path'

const core = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const targets = ['linux-x64', 'win32-x64', 'darwin-arm64', 'darwin-x64']

export function buildIdentity({project, product, base}, source) {
  assert.match(project, /^[a-z0-9]+(-[a-z0-9]+)*$/)
  assert.match(product, /^[A-Za-z0-9][A-Za-z0-9 .-]*$/)
  assert.match(base, core)
  assert.equal(source.project, project)
  const {kind, sourceCommit} = source
  assert.match(sourceCommit, /^[a-f0-9]{40}$/)
  assert.deepEqual(Object.keys(source).sort(),
    ['kind','project','ref','sourceCommit',kind === 'main' ? 'ordinal' : 'resolvedCommit'].sort())
  let version
  if (kind === 'main') {
    const {ordinal} = source
    assert.equal(source.ref, 'refs/heads/main')
    assert(Number.isSafeInteger(ordinal) && ordinal > 0)
    version = base + '-main.' + ordinal + '.g' + sourceCommit
  } else {
    // A candidate for a planned exact stable tag, not a release event.
    assert.equal(kind, 'stable-candidate')
    assert.equal(source.ref, 'refs/tags/v' + base)
    assert.equal(source.resolvedCommit, sourceCommit)
    version = base
  }
  assert(version.length <= 96)
  return JSON.stringify({schema:1, project, product, sourceCommit, kind, version, publishable:false}) + '\n'
}

export function readBuild(game, source, text) {
  assert.equal(text, buildIdentity(game, source), 'wrong or stale game manifest')
  return Object.freeze(JSON.parse(text))
}

// Use the private assembler's output, never patch an old export. This does
// not replace the independent inventory allowlist or artifact admission.
export function buildMetadata(game, source, text, assembled, target) {
  const build = readBuild(game, source, text)
  const {product, version, sourceCommit} = build
  const {files, digest} = JSON.parse(readFileSync(resolve(assembled, 'web.json')))
  const sha = bytes => createHash('sha256').update(bytes).digest('hex')
  const root = resolve(assembled, 'game')
  let index, previous = ''
  for (const row of files) {
    assert.match(row.path, /^[a-zA-Z0-9_./-]+$/)
    assert(row.path > previous && row.path.split('/').every(p => p && p !== '.' && p !== '..'))
    previous = row.path
    const file = resolve(root, row.path)
    assert.equal(realpathSync(file), file)
    const data = readFileSync(file)
    assert.equal(sha(data), row.sha256)
    if (row.path === 'index.html') index = data.toString()
  }
  assert.equal(digest, sha(files.map(f => f.sha256 + '  ' + f.path + '\n').join('')))
  assert(index)
  for (const [key, value] of Object.entries({productName:product, productVersion:version})) {
    const fields = [...index.matchAll(new RegExp('\\b'+key+'\\s*:\\s*"([^"]*)"', 'g'))]
    assert.equal(fields.length, 1, 'missing or ambiguous Unity ' + key)
    assert.equal(fields[0][1], value, 'wrong Unity ' + key)
  }
  const identitySha256 = sha(text)
  if (target === 'browser') {
    // Separate landing, outside the Unity tree. No downloads inferred.
    return '<!doctype html><meta charset="utf-8"><title>' + product +
      '</title><meta name="build" content="' + identitySha256 + '">' +
      '<meta name="web-sha256" content="' + digest + '">' +
      '<main><a href="./game/index.html">Play</a><p>' + product + ' ' + version +
      '</p><small>Private build · ' + sourceCommit + '</small></main>\n'
  }
  assert(targets.includes(target), 'unsupported desktop metadata target')
  return JSON.stringify({name:build.project, productName:product, version, private:true,
    main:'main.cjs', staticVoid:{sourceCommit, identitySha256, webDigest:digest, target, publishable:false}}, null, 2) + '\n'
}
