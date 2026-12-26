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

`electron.sh` puts Electron around an app's folder, here and for Static Void itself below.

The game's page can reach its server and nothing else. Started with
[telemetry](../telemetry/README.md) turned on, it can also reach that one address.

`node packaging/desktop/test.cjs` checks the server runner, the join addresses
and what the page may reach, without Electron or SpacetimeDB. `layout.test.cjs`
starts the app from its own folder alone, as `build.sh` and
[project/play.cjs](../project/play.cjs) put it together.

## Static Void itself

[static-void](static-void) makes the one desktop app that opens any game's
directory. It starts by asking which, and whether to load it or to
[edit](../project/EDITOR.md) it. Loading isn't in it yet, and the start screen
says so.

```sh
packaging/static-void/build.sh PLATFORM ARCH EDITOR_BUILD OUT_FILE
```

- `PLATFORM ARCH`: `win32 x64`, `linux x64`, `darwin arm64` or `darwin x64`. The
  Mac ones have to be made on a Mac. The others need not be made on their own
  system, as nothing in them is compiled for it but Electron.
- `EDITOR_BUILD`: `unity/out` in what [tools/build-editor.sh](../tools/build-editor.sh) made.

`lay-out.cjs` puts together all that it runs: the editor's Unity build, the
programs in `project/` that read, check and save a game, the world server's
sources that a save is checked with, and the TypeScript that turns those and the
game's rules into something to run. That is the package that the server's lock
file names, by its hash. Electron runs them as Node, so the app must keep
Electron's `RunAsNode` fuse on, as it is by default.

Each window has a process of its own for a game's files and can reach nothing
but that. What the editor remembers is in `.static-void` in the user's home, or
where `STATIC_VOID_HOME` says, so a clean start is a new folder there.

To hand out a game with it, put the game's directory beside the program, and
`static-void.start.json` too ([how it starts](../project/EDITOR.md#starting-it)).
The program isn't built again for that.

`node packaging/static-void/test.cjs`, with typescript as the server's tests need it,
lays the app out in a folder with spaces and changes copies of the engine's small
game through it, without Electron. The windows, the menu, the folder window and
the packager are the part that only the real app shows.

## Stand-alone server

The downloadable stand-alone server (SpacetimeDB plus the game's module and a
start script) is built by the game's CI, not here.
