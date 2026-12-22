// Before a staging deploy: may this build replace the one that is live?
// Runs in the staging job, inside its concurrency lock, right before ship.sh,
// whose one server command publishes the module and then switches the landing
// page. So this single check comes before both, and no other CI deploy can
// change staging between the check and either of them.
//
// usage: node ci/deploy/staging-guard.mjs SITE_HOST
//   GITHUB_SHA         the candidate: the exact commit this run built
//   GITHUB_REPOSITORY, GITHUB_TOKEN (contents: read)   to compare commits
//   LINODE_HOST, LINODE_USER, ~/.ssh/deploy            for `ship.sh verify`
//
// The live commit is the one build the public landing page names, confirmed by
// the server itself (`ship.sh verify`), so a cached page is never believed.
// GitHub then says how the candidate relates to it:
//   ahead      a descendant of live         -> decision=deploy
//   identical  live itself, a retry          -> decision=deploy (changes no version)
//   behind     an ancestor of live           -> decision=superseded, nothing deployed
//   diverged, or live unreadable or unknown  -> an error, nothing deployed
// What newer commits are still building never matters, only what is live.
import {spawnSync} from 'node:child_process'
import {appendFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const SHA = /^[0-9a-f]{40}$/
const sleep = ms => new Promise(r => setTimeout(r, ms))

export function decide(status) {
  if (status === 'ahead' || status === 'identical') return 'deploy'
  if (status === 'behind') return 'superseded'
  throw Error(`GitHub says this build and the live one are ${status}: neither contains the other`)
}

// The one build the landing page names.
export function liveBuild(html) {
  const named = [...new Set([...html.matchAll(/\/versions\/([0-9a-f]{40})\/game\//g)].map(m => m[1]))]
  if (named.length !== 1) throw Error(`the landing page names ${named.length || 'no'} builds, not one`)
  return named[0]
}

// Whether the server's own landing page points at `live`. `verify` checks the
// page first, so a later complaint (build files, database) still confirms it,
// and a deploy may be just what repairs those.
export function confirms({status, stderr}) {
  return status === 0 ||
    /^static-void-receive: (build [0-9a-f]{40} (is not installed|points at another database)|database does not answer)$/m.test(stderr)
}

function askServer(live) {
  const {GITHUB_TOKEN, ...env} = process.env // ssh has no use for the token
  const {status, stderr, error} = spawnSync(fileURLToPath(new URL('./ship.sh', import.meta.url)), ['verify'],
    {env: {...env, GITHUB_SHA: live}, encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'], timeout: 300000})
  if (error) throw Error(`could not ask the server: ${error.message}`)
  process.stderr.write(stderr)
  return {status, stderr}
}

export async function readLive(site, {ask = askServer, tries = 4, pause = 5000} = {}) {
  for (let left = tries; ; await sleep(pause)) {
    try {
      const res = await fetch(site, {redirect: 'error', cache: 'no-store', headers: {'Cache-Control': 'no-cache'}, signal: AbortSignal.timeout(20000)})
      if (!res.ok) throw Error(`the landing page answered ${res.status}`)
      const live = liveBuild(await res.text())
      if (!confirms(ask(live))) throw Error(`the server did not confirm that its landing page points at ${live}`)
      return live
    } catch (e) {
      if (--left <= 0) throw e
      console.log(`Reading the live build again: ${e.message}`)
    }
  }
}

export async function compare(live, candidate, {repo, token, api = 'https://api.github.com', tries = 4, pause = 5000}) {
  for (let left = tries; ; await sleep(pause)) {
    try {
      const res = await fetch(`${api}/repos/${repo}/compare/${live}...${candidate}`, {signal: AbortSignal.timeout(20000),
        headers: {Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28'}})
      if (!res.ok) throw Error(`GitHub answered ${res.status} when asked to compare ${live} with ${candidate}`)
      return (await res.json()).status
    } catch (e) { if (--left <= 0) throw e }
  }
}

async function main() {
  const env = process.env, host = process.argv[2] ?? '', candidate = env.GITHUB_SHA ?? ''
  if (!/^[a-z0-9.-]+$/.test(host)) throw Error('usage: staging-guard.mjs SITE_HOST')
  if (!SHA.test(candidate)) throw Error('GITHUB_SHA must be a full commit')
  if (!env.GITHUB_REPOSITORY || !env.GITHUB_TOKEN) throw Error('GITHUB_REPOSITORY and GITHUB_TOKEN are needed')
  // The test's stand-ins for the public site and GitHub; never set in CI.
  const site = env.STAGING_GUARD_TEST_SITE || `https://${host}/`, api = env.STAGING_GUARD_TEST_API
  const quick = api ? {tries: 2, pause: 10} : {}
  const live = await readLive(site, quick)
  const status = await compare(live, candidate, {repo: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN, ...(api && {api}), ...quick})
  const decision = decide(status)
  console.log(decision === 'superseded' ? `Staging runs ${live}, which already contains ${candidate}.`
    : status === 'identical' ? `Staging already runs ${candidate}; deploying the same build again.`
    : `Staging runs ${live}; ${candidate} is newer and contains it.`)
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `decision=${decision}\nlive=${live}\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch(e => { console.error(`::error title=Can't compare with live staging::${e.message}. Nothing was deployed.`); process.exit(1) })
