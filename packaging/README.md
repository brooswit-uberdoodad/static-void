# Packaging

How a game built on Static Void ships outside the browser. None of this is part
of the Unity package or the world server.

## Desktop app

[desktop](desktop) wraps the game's web build in an Electron window with a
small menu:

- **Play solo** runs the bundled SpacetimeDB on this computer, listening only on
  127.0.0.1, with the game's world module published into it.
- **Host a LAN game** runs the same server on every interface and shows the
  addresses other players on the network can join.
- **Join** takes `host` or `host:port` (default port 3000) and connects to a LAN
  host or a stand-alone server.

Every mode runs the same world server and the same Unity build as the web. The
page is `staticvoid://app/index.html?online=host|join&server=HOST:PORT&database=game`,
which the engine's WebGL bridge reads instead of the web build's compiled-in
server.

```sh
packaging/desktop/build.sh PLATFORM ARCH WEB_DIR MODULE_JS OUT_FILE
```

- `PLATFORM ARCH`: `linux x64`, `win32 x64` or `darwin universal`. Run it on that
  operating system.
- `WEB_DIR`: the output of [tools/build-web.sh](../tools/build-web.sh); the game
  is in `WEB_DIR/game`.
- `MODULE_JS`: the game's built world module.
- `OUT_FILE`: the archive to write (`.tar.gz`, `.zip`). The window title is the
  file name before `-linux-`, `-windows-` or `-mac-`, or `TITLE` if set.

It downloads SpacetimeDB 2.8.3 and Electron 45.8.2. The Mac build is signed
ad hoc only. Each game version keeps its own local world: a new module starts a
fresh one, and older ones stay on disk under the app's data folder.

The game's page can reach its server and nothing else. Started with
[telemetry](../telemetry/README.md) turned on, it can also reach that one address.

`node packaging/desktop/test.cjs` checks the server runner, the join addresses
and what the page may reach, without Electron or SpacetimeDB.

## Stand-alone server

The downloadable stand-alone server (SpacetimeDB plus the game's module and a
start script) is built by the game's CI, not here.
