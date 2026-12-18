# Private LAN compatibility (opt-in only)

The Unity seed check cannot detect different collision rows with the same seed.
Build a **separate** pair, never upgrade a running database. Keep the old outputs
and release profiles intact. This is version agreement, not remote attestation,
identity or a replacement for transport, role or module checks.

* Call network/hosted/build.sh with the normal six arguments, then
  `--private-lan-topology`. The compiler derives the v1 SHA-256 from its own
  exported layout.ts (including seed and rows) and grid.ts (movement and spawn).
* Independently review the exact client build, its generator, scene and settings,
  the matching exported rows and movement policy. Pin `fingerprint(layout,grid)`
  from those reviewed bytes alongside the Unity digest. Build the network overlay
  with `--private-lan-topology CLIENT_PIN` after the output directory. Never
  copy a peer's reported value to satisfy the check. A change to grid semantics
  outside those files (e.g. coordinate scale) requires a new profile/review.
* The existing string intent becomes `host:sv1:<digest>`, likewise join/resume.
  A different or absent suffix fails before any room access. The original reducer
  still checks the verb, room, connection and identity. The client waits for
  subscription application **and** reducer success before dispatching snapshots
  and input. No legacy retry. No new tables, routes, bindings or save changes.
* Run `node --experimental-default-type=module packaging/lan/test-lan-topology.mjs
  OLD_MODULE_DIR OLD_OVERLAY NEW_MODULE_DIR NEW_OVERLAY FOREIGN_OVERLAY`
  with local compiler outputs. The test evaluates just the compiled intent guard
  and the SDK adapter with fake transport. A separately approved disposable
  two-client run remains required. Never ship the negative test overlay.

## Private post-clear objective variant (fresh disposable storage only)

Select `--private-lan-objective` instead of `--private-lan-topology` on **both**
compilers with the same independently reviewed client fingerprint procedure.
Compile Unity LAN with `STATIC_VOID_LAN_OBJECTIVE`. The distinct `:sv1o1:`
suffix prevents mixing with topology-only peers. This variant appends one
u8 to the private encounter row and its existing room-filtered view, mirrored
in the disposable client bindings. No public reducer accepts progress.
The game supplies `afterClearStep(stage, from, to)` for accepted steps only.
Host and successful replay create a fresh zero stage. Movement does not change
combat revision, cooldowns or replay eligibility. Never upgrade existing rooms.
