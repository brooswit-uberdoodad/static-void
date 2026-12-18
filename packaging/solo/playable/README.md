# Private Solo bridge — Linux x64 off-host test only

The ordinary desktop entry does not import this code. No default mode.
The separate game main (network/solo-developer-entry.cjs) accepts exactly one
operator argument: --private-solo=create:<id> OR --private-solo=reopen:<id>.
The id is a nonsecret 32-character lowercase hex test identifier. No path,
URL, grant, module or mode is supplied by Unity.

## Private assembly contract (not a package or redistribution approval)

Use a separately named unpacked developer Electron app, not the legacy entry,
and preserve its sandbox, isolated context, notices and packaged launcher.
Under resources/app use the following layout, binding all files including
transitives in an independently checked offline packaging manifest:

- package.json main = solo-developer-entry.cjs; this file and solo-playtest.json
  come from the matching game revision. Use a distinct test-only app identity.
- web/{web.json,game/...}: exact attested private Solo tree. Only the designated
  loader is replaced in memory; the previous renderer SDK is not served.
- developer-main.js, enrollment.js and slot.js: TypeScript CommonJS outputs.
- playable/: these production bridge files (omit tests/docs), plus the exact
  packaging/desktop/local-child.cjs and client.sha256 + client/ from the private
  2.8.3 stop/reopen proof. No public SDK bindings, anonymous CLI or join_room.
- playable/node_modules/: approved spacetimedb 2.8.3 and ws 8.11.0 with their
  pinned dependencies and notices; no host fallback. playable/sidecar/:
  module.js and spacetimedb-standalone only. Regular files 0644, binary 0755;
  never use ASAR, a symlink or a writable-by-group sidecar.

## Private supervisor port (source after vault.1)

Include portable-lease.cjs in future builds. It checks the target, Electron
safeStorage availability, publication and shutdown order. Only Linux has a
driver. Never route other platforms to it. The older Windows and macOS
launchers use anonymous publication and listener-only readiness, not this
protocol. The frozen vault.1 archive still uses its original implementation.

The trusted driver must verify the bundled executable against its target hash,
reserve an exclusive owner-only slot, and start exactly one bounded loopback
child. Keep an OS process handle through exit. start and listener report the
same {pid,listener} (unique listener instance); alive checks the original
child. accepted(peerPort) must independently verify a unique established
127.0.0.1:3000 → 127.0.0.1:peerPort socket, returning the same stamp plus
{acceptedPid,peerPort}. Never infer ownership from the listener. Probes may
be asynchronous, must be bounded, and receive no headers or grants.
stopAndConfirm returns true only after reap and a free port. A missing or
uncertain result never authorizes unlock. Native slot operations current,
stage, commit and unlock are synchronous; no plaintext or system-tool fallback.

Windows still needs an owner-restricted profile, pinned child/job lifetime and
accepted TCP ownership; Mac needs private profile/signing-key handling and
process-bound accepted socket inspection on each architecture. Exercise real
OS vault reopen on each before claiming support.

## Later acceptance on an authorized disposable worker

Require an unprivileged isolated user, private PID and loopback-only network,
visible own /proc descriptors and TCP tables, private tmpfs temp directory,
real disposable OS keyring (libsecret or supported KWallet), no debug logging.
Do not expose a real user's bus/keyring. Precreate only an empty owner-only
0700 sv-playtest-<id> under Electron temp. Retain this same isolated environment
and keyring across both launches. Set umask 077. No insecure keyring fallback.
The standalone requires PEM paths: the signer is OS-encrypted at rest and
materialized for startup only as 0600 inputs inside the private tmpfs lock.
Remove the whole isolated environment after tests, including on crash.

1. Create once, choose Knight, move one tile and switch to Hammer. Close normally.
   Require confirmed generation 2, encrypted owner record, child reaped, lock
   released and listener absent. No tokens or raw SDK diagnostics in evidence.
2. Reopen the same id. Require no publish or identity issuance, same actor,
   tile, equipment and sequence at generation 3 with one live timer. Switch
   back to Sword; close at 4 and verify zero listeners. Recreate must refuse.
3. A separate disposable profile with unavailable keyring must fail before
   creation or child start. Never reset after a failed or ambiguous transition:
   an uncertain active slot or shutdown holds the lease for operator review.

This proves a normal close/reopen only after native acceptance, not crash
recovery, machine reboot persistence, upgrades, or release readiness.
