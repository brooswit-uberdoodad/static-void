// node ci/deploy/staging-guard.test.mjs: the staging guard with the real
// ship.sh and the real receiver, against a throwaway web root. `ssh`, the
// SpacetimeDB CLI, the public site and GitHub's compare are local stand-ins;
// commits and their ancestry come from a real git repository. Nothing leaves
// this machine. Needs bash, git, tar and curl.
import assert from 'node:assert/strict'
import http from 'node:http'
import {execFileSync, spawn} from 'node:child_process'
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir, userInfo} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {confirms, decide, liveBuild} from './staging-guard.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const tmp = mkdtempSync(join(tmpdir(), 'staging-guard-'))
process.on('exit', () => rmSync(tmp, {recursive: true, force: true}))
const at = (...p) => join(tmp, ...p)
const script = (path, text) => { writeFileSync(path, text); chmodSync(path, 0o755) }
for (const d of ['bin', 'web/versions', 'conf', 'repo', 'home', 'jobs']) mkdirSync(at(d), {recursive: true})

// main: X, A, B, C in order; `side` left main at X.
const git = (...a) => execFileSync('git', ['-C', at('repo'), '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], {encoding: 'utf8'}).trim()
git('init', '-q', '-b', 'main')
const commit = name => { git('commit', '-q', '--allow-empty', '-m', name); return git('rev-parse', 'HEAD') }
const X = commit('X'), A = commit('A'), B = commit('B'), C = commit('C')
git('checkout', '-q', '-b', 'side', X)
const side = commit('side'), unknown = 'f'.repeat(40)
const contains = (old, commit) => { try { git('merge-base', '--is-ancestor', old, commit); return true } catch { return false } }

let page = null // what the public site shows when it isn't the web root's page
let github = true
const server = http.createServer((req, res) => {
  const send = (code, body = '') => res.writeHead(code).end(body)
  if (req.url === '/') return page !== null ? send(...page) : existsSync(at('web/index.html')) ? send(200, readFileSync(at('web/index.html'))) : send(404)
  if (req.url.startsWith('/v1/database/')) return send(200, '{}')
  const pair = /^\/repos\/o\/g\/compare\/([0-9a-f]{40})\.\.\.([0-9a-f]{40})$/.exec(req.url)
  if (!github || !pair || pair.includes(unknown) || req.headers.authorization !== 'Bearer gh-token') return send(github ? 404 : 503)
  const [, base, head] = pair
  send(200, JSON.stringify({status: base === head ? 'identical' : contains(base, head) ? 'ahead' : contains(head, base) ? 'behind' : 'diverged'}))
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

// The real receiver, but with its settings file here instead of root's /etc.
const account = userInfo().username
let receiver = readFileSync(join(here, 'receiver/static-void-receive'), 'utf8')
for (const [from, to] of [['/etc/static-void/accounts/', `${at('conf')}/`], ['$(stat -c %u "$conf") == 0', '$(stat -c %u "$conf") == $(id -u)']]) {
  assert.ok(receiver.includes(from)); receiver = receiver.replaceAll(from, () => to)
}
script(at('receive'), receiver)
writeFileSync(at(`conf/${account}.env`), `WEB_ROOT=${at('web')}\nDATABASE=game-staging\nSPACETIME_SERVER=${origin}\nSPACETIME_CLI=${at('cli')}\n`)
script(at('cli'), `#!/bin/bash\nwhile [[ $# -gt 0 ]]; do [[ $1 == -j ]] && cat "$2" >> '${at('published')}'; shift; done\n`)
script(at('bin/ssh'), `#!/bin/bash\n[[ -z \${GITHUB_TOKEN:-} ]] || { echo "token reached ssh" >&2; exit 9; }\n[[ -e '${at('ssh-down')}' ]] && exit 255\nSSH_ORIGINAL_COMMAND="\${@: -1}" exec bash '${at('receive')}'\n`)
writeFileSync(at('published'), '')

const run = (cmd, args, cwd, env) => new Promise(done => {
  const p = spawn(cmd, args, {cwd, env: {PATH: `${at('bin')}:${process.env.PATH}`, HOME: at('home'), LINODE_HOST: 'h', LINODE_USER: 'u', ...env}})
  let out = ''
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d)
  p.on('close', code => done({code, out}))
})

// The staging job's own order: package, compare, then deploy and verify only on
// decision=deploy. The lock lets one of these run at a time, as here.
let jobs = 0
async function stagingJob(sha) {
  const dir = at('jobs', String(++jobs))
  mkdirSync(join(dir, 'pkg/game'), {recursive: true})
  writeFileSync(join(dir, 'pkg/game/index.html'), sha)
  writeFileSync(join(dir, 'pkg/bundle.js'), `${sha}\n`)
  execFileSync('node', [join(here, '../landing.mjs'), join(dir, 'pkg/index.html'), 'Game', sha, 'o/g', 'g', 'latest'])
  execFileSync('tar', ['czf', join(dir, 'build.tgz'), '-C', join(dir, 'pkg'), '.'])
  const env = {GITHUB_SHA: sha}, output = join(dir, 'output')
  const guard = await run('node', [join(here, 'staging-guard.mjs'), 'game-staging.example.test'], dir, {...env, GITHUB_REPOSITORY: 'o/g',
    GITHUB_TOKEN: 'gh-token', GITHUB_OUTPUT: output, STAGING_GUARD_TEST_SITE: `${origin}/`, STAGING_GUARD_TEST_API: origin})
  assert.ok(!guard.out.includes('gh-token'))
  if (guard.code) { assert.ok(!existsSync(output)); return {result: 'error', out: guard.out} }
  const said = readFileSync(output, 'utf8')
  if (!said.includes('decision=deploy\n')) { assert.match(said, /^decision=superseded$/m); return {result: 'superseded', out: guard.out} }
  for (const args of [[], ['verify']]) {
    const ship = await run(join(here, 'ship.sh'), args, dir, env)
    assert.equal(ship.code, 0, ship.out)
  }
  return {result: 'staged', out: guard.out}
}
const live = () => liveBuild(readFileSync(at('web/index.html'), 'utf8'))
const published = () => readFileSync(at('published'), 'utf8').trim().split('\n')
// Put a build live the way it got there before the guard: ship.sh alone.
async function start(sha) {
  const dir = at('jobs', String(++jobs)); mkdirSync(join(dir, 'pkg/game'), {recursive: true})
  writeFileSync(join(dir, 'pkg/game/index.html'), sha); writeFileSync(join(dir, 'pkg/bundle.js'), `${sha}\n`)
  writeFileSync(join(dir, 'pkg/index.html'), `<a href="/versions/${sha}/game/index.html">Host</a>`)
  execFileSync('tar', ['czf', join(dir, 'build.tgz'), '-C', join(dir, 'pkg'), '.'])
  writeFileSync(at('published'), '')
  const ship = await run(join(here, 'ship.sh'), [], dir, {GITHUB_SHA: sha}); assert.equal(ship.code, 0, ship.out)
}
// A job that must change nothing: not the module, not the landing page.
async function changesNothing(sha, result, why) {
  const before = [published(), readFileSync(at('web/index.html'), 'utf8')]
  const job = await stagingJob(sha)
  assert.equal(job.result, result, job.out)
  assert.match(job.out, why)
  assert.deepEqual([published(), readFileSync(at('web/index.html'), 'utf8')], before)
}

// B is deployed, then A finishes late, and is retried.
await start(X)
assert.equal((await stagingJob(B)).result, 'staged')
await changesNothing(A, 'superseded', /already contains/)
await changesNothing(A, 'superseded', /already contains/)
assert.equal(live(), B); assert.deepEqual(published(), [X, B])

// A is ready while B (on main already) only builds: A deploys, then B does.
await start(X)
assert.equal((await stagingJob(A)).result, 'staged'); assert.equal(live(), A)
assert.equal((await stagingJob(B)).result, 'staged'); assert.equal(live(), B)
assert.deepEqual(published(), [X, A, B])

// After a rollback like the one of Dec 22 (A over B), the next main build restores the latest.
await start(A)
assert.equal((await stagingJob(C)).result, 'staged'); assert.equal(live(), C)

// A retry of the live build deploys that same build again.
assert.equal((await stagingJob(C)).result, 'staged'); assert.equal(live(), C)
assert.deepEqual(published(), [A, C, C])

// Can't tell: nothing is deployed, and it is an error, not "superseded".
await changesNothing(side, 'error', /diverged/)
page = [500, '']; await changesNothing(C, 'error', /landing page answered 500/)
page = [200, 'maintenance']; await changesNothing(C, 'error', /names no builds/)
page = [200, `/versions/${A}/game/ /versions/${B}/game/`]; await changesNothing(C, 'error', /names 2 builds/)
// A cached page that still names an older build: the server disagrees.
page = [200, `/versions/${A}/game/`]; await changesNothing(B, 'error', /did not confirm/)
page = null
writeFileSync(at('ssh-down'), ''); await changesNothing(C, 'error', /did not confirm/); rmSync(at('ssh-down'))
github = false; await changesNothing(C, 'error', /GitHub answered 503/); github = true
await start(unknown); await changesNothing(C, 'error', /GitHub answered 404/)

// A live build with missing files is still the live build, so a newer one may repair it.
await start(A); rmSync(at('web/versions', A), {recursive: true})
assert.equal((await stagingJob(B)).result, 'staged'); assert.equal(live(), B)
await start(B); rmSync(at('web/versions', B), {recursive: true})
await changesNothing(A, 'superseded', /already contains/)

assert.throws(() => decide(undefined)); assert.throws(() => decide('diverged'))
assert.ok(!confirms({status: 1, stderr: `static-void-receive: landing page does not point at ${A}\n`}))
assert.ok(!confirms({status: 255, stderr: 'ssh: connect to host h port 22: Connection timed out\n'}))
assert.ok(confirms({status: 1, stderr: 'static-void-receive: database does not answer\n'}))
server.close()
console.log('staging guard: all cases pass')
