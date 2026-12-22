# CI for games built on Static Void

A game repository ships itself with one small workflow that calls
[`.github/workflows/game.yml`](../.github/workflows/game.yml):

```yaml
name: Ship
on: {push: {branches: [main]}, pull_request: {}, release: {types: [released]}, workflow_dispatch: {}}
jobs:
  ship:
    # Pin a reviewed Static Void commit, and use the same one for engine-ref.
    uses: brooswit-uberdoodad/static-void/.github/workflows/game.yml@<commit>
    # id-token lets the staging job sign in to Tailscale without a secret.
    permissions: {contents: write, actions: read, id-token: write}
    # Name each secret; the values come from the unity-build, staging and
    # production environments. Never use `secrets: inherit`.
    secrets:
      UNITY_LICENSE: ${{ secrets.UNITY_LICENSE }}
      UNITY_EMAIL: ${{ secrets.UNITY_EMAIL }}
      UNITY_PASSWORD: ${{ secrets.UNITY_PASSWORD }}
      UNITY_SERIAL: ${{ secrets.UNITY_SERIAL }}
      TS_OAUTH_CLIENT_ID: ${{ secrets.TS_OAUTH_CLIENT_ID }}
      TS_AUDIENCE: ${{ secrets.TS_AUDIENCE }}
      TS_OAUTH_SECRET: ${{ secrets.TS_OAUTH_SECRET }}
      LINODE_HOST: ${{ secrets.LINODE_HOST }}
      LINODE_USER: ${{ secrets.LINODE_USER }}
      LINODE_SSH_KEY: ${{ secrets.LINODE_SSH_KEY }}
      LINODE_HOST_KEY: ${{ secrets.LINODE_HOST_KEY }}
    with:
      title: My Game
      slug: my-game
      unity-build-method: MyGame.EditorBuild.BuildWeb
      # GameCI's default tag may not be published for your editor version; pin one that is.
      unity-image: unityci/editor:ubuntu-<editor>-webgl-<image>@sha256:<digest>
      server-build: ci/build-server.sh
      web-finish: ci/build-web.sh
      staging-host: my-game-staging.example.com
      production-host: my-game.example.com
      staging-tailscale-tag: tag:my-game-ci
      # Optional: the deploy-free browser smoke; its first label names the database.
      smoke-host: my-game-smoke.test
      # From the second staging deploy on: never replace a newer staging build.
      staging-guard: true
      engine-ref: <commit>
```

`server-build OUT` writes `OUT/bundle.js` and, for a game on the engine's
world server, `OUT/client/` (the client that `network/world/build.sh`
generates with the module); it gets `SPACETIMEDB_283`, the SpacetimeDB 2.8.3
CLI and standalone folder, and `bubblewrap` is installed. `web-finish UNITY_OUT
OUT` gets that output as `SERVER_OUT`, so the browser overlay is built from
the same module: `node tools/build-network-overlay.mjs "$SERVER_OUT" <overlay>`.

Pull requests build the server module and the stand-alone servers, with no
secrets. A push to main (or a manual run on main) also builds the WebGL build
and the desktop apps, then publishes the
module and the web build to staging, then checks that the landing page, the
build and the database answer, in the caller's `staging` environment. It
creates no release. Staging's download links point at the latest stable
release.

With `smoke-host` set, the `smoke` job runs between the build and staging,
on the runner only: no secrets, no tailnet, no deploy. It serves the exact web
build and module on `https://<smoke-host>` (127.0.0.1:443) laid out like a
deploy (landing page, `versions/<sha>/game/`, `online.route`, `/v1` to
SpacetimeDB 2.8.3), with a certificate from a CA made for that run and trusted
only in the test browser's own certificate store. Two independent headless
browsers then follow the landing page's Host and Join links, and it passes
only when the server shows both players in one room and confirms a move by the
host, and neither canvas is flat. The `smoke` artifact keeps both canvases
right after each admission and at any failure, the module's log, and the
server's own log. When no move is confirmed, the job log has a line per key
(key events that reached the host page, frames it drew, messages it sent, and
the server's row) and the failure names where the move stopped. Staging waits for it, so a build that fails it never
deploys. This needs a game whose browser route takes the page's own host over
HTTPS, with the database named after its first label.

Production only changes when someone publishes a stable (not pre-release)
GitHub release on a commit that passed staging. The `production` job then
takes that commit's exact staging build, deploys and checks it on the
production site in the caller's `production` environment (add protection
rules or production-only secrets there), attaches the desktop apps and
stand-alone servers to the release and marks it latest. The production
landing page links to that release.

Before it connects, the release gate (`release/gate.sh`) requires a main
build of that commit whose staging job itself succeeded (a skipped staging
job leaves a run green) and whose artifacts are all present and unexpired
(they expire, so release a commit that passed staging recently). If the
repository uses immutable releases, nothing can be attached after
publication: publish the release with every download already attached,
and the gate checks each one matches the staging build byte for byte.
`release/test.sh` covers the gate without deploying and runs in every build.

## Pieces

- `deploy/ship.sh` streams the build over SSH (via Tailscale) to the site's
  restricted deploy account and runs nothing else: the account's forced
  command is `deploy/receiver/static-void-receive`, installed root-owned on
  the server. The receiver accepts only `deploy <commit>` plus a tarball of
  `index.html`, `bundle.js` and `game/**` (plain files and folders), and takes
  the web root, database, SpacetimeDB server and CLI from root's
  `/etc/static-void/accounts/<account>.env`. It publishes the module with
  `--delete-data=never` (a change that would delete data fails the deploy and
  changes nothing), installs the web build under `versions/<commit>/game/`,
  writes `online.route`, switches `index.html` and keeps the newest builds.
  It needs no shell and no sudo. `deploy/receiver/install.sh` sets up one
  site's account as root, with a new web root that it owns. It refuses a web
  root that already exists, so it never changes a live site: deploy to the
  new root and database first, then switch the site's route to it.
- `deploy/check.sh` is the post-deploy check of the public site. The
  environment variable `DEPLOY_CHECK` picks the check: `public` runs it,
  `private` checks on the server instead (`ship.sh verify`: the landing page,
  that build and its database), for a target with no public route yet.
  Staging requires `DEPLOY_CHECK`, and a game can require a value with the
  `staging-check` input; production defaults to `public`. Before it connects,
  the staging job checks that `DEPLOY_CHECK`, the Tailscale identity and the
  SSH settings are all present, and stops without deploying if any is missing.
- `deploy/staging-guard.mjs` runs when the caller sets `staging-guard: true`:
  last thing before the staging deploy, inside the staging job's lock, it reads
  the live commit from the public landing page, has the server confirm it
  (`ship.sh verify`) and asks GitHub how the candidate relates to it. The live
  build or a descendant deploys, whatever newer commits are still building. An
  ancestor is superseded: nothing is published, the landing page stays, and the
  job fails at the step "Superseded by a newer live build, not staged", so the
  run isn't a successful main build and can't be released. If the live commit
  can't be read or confirmed, or neither commit contains the other, the job
  fails without deploying. A site with no landing page yet has nothing to
  compare with, so turn it on after the first staging deploy. A re-run uses
  the workflow of its own commit, so runs from before the guard don't have it.
  `deploy/staging-guard.test.mjs` tests it with the real receiver and no
  deploy, in every build.
- `landing.mjs` writes the landing page.
- `smoke/run.sh` is the deploy-free two-player browser smoke (`serve.mjs`
  is its HTTPS origin, `smoke.mjs` the browsers).
- `server/package.sh` packages a stand-alone server for one platform.
- `desktop/` is the fallback desktop app: a window on the production site.
  Games that pass `desktop-build: static-void` get the engine's desktop app
  (`packaging/desktop`: offline solo, LAN host and join); a game can also pass
  its own command, which gets `TITLE` and `STATIC_VOID` (the engine checkout).

The database name is the site's first DNS label
(`my-game-staging.example.com` → `my-game-staging`), so one web build serves
both staging and production.

## Secrets

Unity secrets go on the caller's `unity-build` environment only (not
repository- or organization-wide): `UNITY_LICENSE`, `UNITY_EMAIL`,
`UNITY_PASSWORD` (and `UNITY_SERIAL` for Pro). Only the WebGL job uses that
environment, and it runs only for pushes to main and manual runs on main, so
pull requests never get Unity credentials. Production deploys the build that
passed staging and needs no Unity credentials.

Deploy secrets go on the caller's `staging` and `production` environments,
each with its own deploy identity, so the staging job can never reach
production's web root or database. Both hold `LINODE_HOST`, `LINODE_USER`,
`LINODE_SSH_KEY`, and `LINODE_HOST_KEY` (the server's `known_hosts` line,
checked out of band; the jobs never trust a key learned at deploy time).

Staging reaches the tailnet with a Tailscale federated identity (workload
identity federation), so it holds no Tailscale secret: `TS_OAUTH_CLIENT_ID`
and `TS_AUDIENCE` of that identity. Scope the identity to the caller's ship
workflow, pushes to main and the `staging` environment, and give its tag only
SSH to the deploy host. The caller passes that tag as `staging-tailscale-tag`
(default `tag:ci`) and grants the calling job `id-token: write`; the staging
job asks for `contents: read` and `id-token: write` and nothing else.
Production still uses a Tailscale OAuth client (`TS_OAUTH_CLIENT_ID`,
`TS_OAUTH_SECRET`, tag `tag:ci`) until it gets its own federated identity.

GitHub only binds an environment secret in a called workflow when the caller
passes that name, so the caller lists every secret by name, as in the example
above. Keep them off the repository and organization: then each name resolves
only inside the environment of the job that uses it, and pull requests and the
server job see nothing. Don't use `secrets: inherit`, which would hand over
every repository and organization secret.
