# CI for games built on Static Void

A game repository ships itself with one small workflow that calls
[`.github/workflows/game.yml`](../.github/workflows/game.yml):

```yaml
name: Ship
on: {push: {branches: [main]}, pull_request: {}, workflow_dispatch: {}}
jobs:
  ship:
    uses: brooswit-uberdoodad/static-void/.github/workflows/game.yml@main
    secrets: inherit
    with:
      title: My Game
      slug: my-game
      unity-build-method: MyGame.EditorBuild.BuildWeb
      server-build: ci/build-server.sh
      web-finish: ci/build-web.sh
      staging-host: my-game-staging.example.com
      production-host: my-game.example.com
```

Every push and pull request builds the server module, the WebGL build, the
desktop apps and the stand-alone servers. A push to main also:

1. publishes the module and the web build to staging, then checks that the
   landing page, the build and the database answer;
2. does the same for production;
3. attaches the desktop apps and stand-alone servers to a GitHub release
   marked latest. The landing page links to `releases/latest/download/…`.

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
  Games that pass `desktop-build` get their own offline solo and LAN app.

The database name is the site's first DNS label
(`my-game-staging.example.com` → `my-game-staging`), so one web build serves
both staging and production.

## Secrets (organization level)

`UNITY_LICENSE`, `UNITY_EMAIL`, `UNITY_PASSWORD` (and `UNITY_SERIAL` for
Pro), `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` (Tailscale OAuth client with
tag `tag:ci`), `LINODE_HOST`, `LINODE_USER`, `LINODE_SSH_KEY`.
