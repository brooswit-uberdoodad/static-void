# Private Darwin lease: unregistered, currently blocked

Only the Electron main interface and evidence checks exist. There is no
native `native` port, launch registration, signing exception, release path or
macOS package in this slice. Both cached 2.8.3 images fail before the vault:
arm64 has CS_ADHOC; x64 has no LC_CODE_SIGNATURE. A distribution signature
changes bytes: review independent final signed digests and requirements in a
new private profile, never silently repin or mutate archived runtimes.

## Native contract to review on an authorized Mac

1. An isolated non-admin test account must run the correct native architecture
   (not translated) and a consistently signed app. Set userData and sessionData
   before ready to the same dedicated app-temp sv-playtest-<32 lower hex> root.
   No shared login, credentials or personal saves. The main-only development
   composition must provide exact pins, packaged WS, authenticated SDK and the
   trusted native port, never claims from IPC. Keep the normal sandbox.
2. Verify the final .app and nested Contents/Helpers/spacetimedb-standalone
   against independently approved non-null signing requirements, not merely
   OSStatus success for any signer. Use Security.framework
   [static code validation](https://developer.apple.com/documentation/security/secstaticcodecheckvalidity(_:_:_:))
   with strict nested and architecture checks and independent Gatekeeper
   assessment of the final package. Match the open regular file, device,
   inode, change time, native CPU and exact digest again before executing.
   A Mach-O CMS slot is only a prerequisite. No untrusted path or shell.
3. The main-only reserve port owns the exclusive 0700 profile with no links
   or extra ACL access, 0600 records, fresh-only creation or explicit reopen,
   staged and atomic sealed CAS, and no reset. Use the existing
   [Keychain-backed safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)
   after app ready. Refuse unavailable storage and wrong or corrupt context.
   Signer material must have bounded protected lifetime and confirmed cleanup
   before admission. Never pass grants to the helper, arguments or environment.
4. startOwned must retain the exact direct child, safely close unrelated
   descriptors, check initial vacancy and bind only 127.0.0.1:3000. Each
   observation needs [dynamic code validation](https://developer.apple.com/documentation/security/seccodecheckvalidity(_:_:_:))
   of that same running child and requirement, a request-correlated complete
   listener set for both families, and exactly the requested reversed accepted
   TCP tuple. Return normalized fields as in proof.test.cjs. The 32-hex tokens
   denote non-recycled process and socket instances, never just PID/FD numbers.
   A missing accepted tuple can only wait, never admit a header.
   **Unresolved native gate:** demonstrate a supported, unprivileged source of
   these facts. A port check, lsof listener, PID string, or a second process
   with the same signed image cannot establish this. Apple's
   [libproc header](https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/libproc/libproc.h)
   marks its interfaces private. Do not use undocumented layouts or require
   elevated access. If complete evidence is unavailable, keep disabled.
5. Respect AbortSignal and own cancellation cleanup even when completion
   arrives late. After confirmed suspend, sealed commit and transport drain,
   request orderly termination only of the original child. Use
   [waitpid](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/waitpid.2.html)
   for that child, verify normal zero exit, then independently prove vacancy
   for both families before releasing. No forced exit or missing receipt is
   success. An uncertain operation needs review, not automatic retry.

## Verification boundary

Compile developer-main.ts and transaction.ts under strict TS 5.6.3 to private
scratch; copy only portable-lease.cjs, owned-transport.cjs and darwin/ into
playable/ alongside the compiled files. Run Node 20 --test on proof.test.cjs
and provider.test.cjs. Positive native inputs are test doubles only. Separately
pipe the pinned standalone bytes into provider.test.cjs arm64 or x64; that
branch uses the real parser and asserts refusal before any vault call.

Later, on each approved physical architecture, verify exact signed digests,
Finder launch under ordinary security policy, keychain continuity across two
processes, second-instance exclusion, the independent accepted-socket proof
before headers, stale proof and busy-port refusal, signer disappearance,
one suspend/reopen without republish, preserved tile/equipment, and zero
children/listeners on exit. No LAN or public request is part of this test.
