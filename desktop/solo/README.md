# Private Solo packaging

For a new paired profile use `active_solo.py`, not the frozen entry below.
Supply the independently approved private profile SHA-256 via `--pin` and
the two local Git repositories. `--sources-only` checks committed sources,
embedded package, wrapper bytes and the trusted module; it is not a package pass.
The target preflight also requires both channel-specific Web outputs and the
module-bound Windows helper, even on non-Windows targets. No artifact may set
its own expected hashes. Only use immutable reviewed inputs and trusted tools.
Run `python3 -IB test-active.py` and `python3 -IB test-matrix.py` offline.

## Historical frozen inputs

Use Python 3.11+ on the offline builder, with trusted local files only:

    python3 -IB package_solo.py TARGET GAME/desktop/solo-targets.json WEB MODULE ELECTRON RUNTIME SDK_NOTICES [--helper EXE --go-notice COPYRIGHT]

Without --out this is a read-only input check. WEB contains web.json and game/;
MODULE is the pinned JS bundle. ELECTRON is the target-specific 45.7.0 ZIP.
SDK_NOTICES is the pinned dependency directory. RUNTIME for 2.8.3 is:

- linux-x64: directory containing the two native Linux executables.
- win32-x64: upstream ZIP; also pass the pinned solo-host.exe and Go notice.
- darwin-arm64 or darwin-x64: matching upstream tar.gz.

Windows x64 prerequisite: the pinned standalone server imports MSVCP140.dll.
The target must already have a compatible Microsoft Visual C++ v14
Redistributable **x64** before offline use. It is not included or installed.
Do not copy individual DLLs into the app. The Windows helper checks the system
runtime and the server's four required exports before creating a save or
starting a child. Exit 42 triggers a local Electron prerequisite dialog;
unrelated failures stay generic. Rebuild and repin the helper with the matching
game profile when changing this contract. Offline unpack-and-play is unproven:
check both the missing-runtime message and a successful clean offline first
start, shutdown and restart on Windows. Opening Electron alone is insufficient.

Only when a new private build is authorized, append --out NEW_DIRECTORY.
An existing output is refused. A failed run can leave partials: only candidate.json
marks a completed packaging call, never native verification or publication.
Do not reuse historical hashes for new packages. Verify prior artifacts separately
with the game's check-frozen.py. No timer, release or desktop link consumes this entry.

The selector in launcher.py is build-time only. All four apps keep the same
sandboxed main, preload, origin-scoped authority and zero-argument start().
The selected private-boot.cjs returns ready, exited and idempotent stop().
POSIX shares guarded initialization, private module-scoped userData and schema;
Linux checks process/socket inodes, Darwin uses the fixed OS lsof tool. Windows
retains the pinned helper, Job Object, process ownership checks, ACL-protected
local profile, private pipe and bounded stop. No fallback or system DB discovery.
Readiness proves the service, not graphics or persistence of an encounter.

Offline checks: python3 -IB test-matrix.py, node test.cjs, node mac/test.cjs,
node test-linux.cjs LINUX_RUNTIME_DIR, node windows/test-boot.cjs, and
GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off go test . in windows/.
Missing OS libraries, platform security policy and real child cleanup still need
normal, separately approved per-platform tests.
