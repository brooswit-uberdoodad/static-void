# Packaging

Tools for shipping a game built on Static Void as something other than the
web build: a private single-player desktop app, and private LAN play. None of
this is part of the Unity package or the world server, and a game that only
ships to the web can ignore this folder.

- [desktop](desktop/README.md): packages the solo desktop app for macOS,
  Windows and Linux (Electron wrappers, a local SpacetimeDB host and the
  checks that tie a package to reviewed engine and game commits).
- [solo](solo): the solo server pieces the desktop app runs: the save slot,
  supervisor, checkpointed transactions and the gameplay adapter that
  `solo/compose-solo.mjs` joins to a game's rules.
- [lan](lan/lan-topology.md): opt-in private LAN builds that pin client and
  server to the same collision layout, and `bind-lan.mjs`, which binds a LAN
  build to its reviewed descriptor.
- `build-identity.mjs`: private build metadata for packaged outputs.

The web build is one command, [tools/build-web.sh](../tools/build-web.sh),
which runs `build-network-overlay.mjs` and `assemble-browser.mjs`.

Solo and LAN still build on the old dungeon-room server in
[network/hosted](../network/hosted). They move to the world server when the
game rules do.
