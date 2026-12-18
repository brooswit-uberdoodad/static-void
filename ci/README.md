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
    permissions: {contents: write, actions: read}
    secrets:
      UNITY_LICENSE: ${{ secrets.UNITY_LICENSE }}
      UNITY_EMAIL: ${{ secrets.UNITY_EMAIL }}
      UNITY_PASSWORD: ${{ secrets.UNITY_PASSWORD }}
      # Deploy credentials only reach main pushes and releases.
      TS_OAUTH_CLIENT_ID: ${{ github.event_name != 'pull_request' && secrets.TS_OAUTH_CLIENT_ID || '' }}
      TS_OAUTH_SECRET: ${{ github.event_name != 'pull_request' && secrets.TS_OAUTH_SECRET || '' }}
      LINODE_HOST: ${{ github.event_name != 'pull_request' && secrets.LINODE_HOST || '' }}
      LINODE_USER: ${{ github.event_name != 'pull_request' && secrets.LINODE_USER || '' }}
      LINODE_SSH_KEY: ${{ github.event_name != 'pull_request' && secrets.LINODE_SSH_KEY || '' }}
    with:
      title: My Game
      slug: my-game
      unity-build-method: MyGame.EditorBuild.BuildWeb
      server-build: ci/build-server.sh
      web-finish: ci/build-web.sh
      staging-host: my-game-staging.example.com
      production-host: my-game.example.com
      engine-ref: <commit>
```

Every push and pull request builds the server module, the WebGL build, the
desktop apps and the stand-alone servers. A push to main also publishes the
module and the web build to staging, then checks that the landing page, the
build and the database answer. It creates no release. Staging's download links point at the latest stable
release.

Production only changes when someone publishes a stable (not pre-release)
GitHub release on a commit that passed staging. The `production` job then
takes that commit's exact staging build, deploys and checks it on the
production site in the caller's `production` environment (add protection
rules or production-only secrets there), attaches the desktop apps and
stand-alone servers to the release and marks it latest. The production
landing page links to that release.

## Pieces

- `deploy/ship.sh` copies the build to the server over SSH (via Tailscale)
  and runs `deploy/remote-deploy.sh` there. That script finds the site's web
  root and SpacetimeDB address in the nginx or Caddy config, publishes the
  module with a pinned SpacetimeDB 2.8.3 CLI, installs the web build under
  `versions/<commit>/game/`, writes `online.route`, switches `index.html`,
  and keeps the five newest CI builds. `/etc/static-void/<host>.env` on the
  server can pin `WEB_ROOT`, `SPACETIME_SERVER` and `DATABASE`.
- `deploy/check.sh` is the post-deploy check.
- `landing.mjs` writes the landing page.
- `server/package.sh` packages a stand-alone server for one platform.
- `desktop/` is the fallback desktop app: a window on the production site.
  Games that pass `desktop-build: static-void` get the engine's desktop app
  (`packaging/desktop`: offline solo, LAN host and join); a game can also pass
  its own command, which gets `TITLE` and `STATIC_VOID` (the engine checkout).

The database name is the site's first DNS label
(`my-game-staging.example.com` → `my-game-staging`), so one web build serves
both staging and production.

## Secrets

`UNITY_LICENSE`, `UNITY_EMAIL`, `UNITY_PASSWORD` (and `UNITY_SERIAL` for
Pro), `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` (Tailscale OAuth client with
tag `tag:ci`), `LINODE_HOST`, `LINODE_USER`, `LINODE_SSH_KEY`.
Secrets set on the caller's `production` environment override the passed ones
for the production deploy.
