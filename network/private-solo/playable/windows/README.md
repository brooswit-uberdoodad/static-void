# Windows x64 lease — private source, not registered

Only an explicitly enabled Electron 45.7.0 packaged main can call `claimProtectedWindows`.
Never resolve the helpers from PATH. `profile-win.exe`, `lease-win.exe` and
`spacetimedb-standalone.exe` (2.8.3) belong in resources/private-solo.
No CLI, publisher grants, database selection or network authority in the helper.
It inherits only a private working directory and control pipes. The database
does not inherit those handles. Electron retains both SDK roles.

The shared session owns suspend/receipt, sealed commit and connection drain.
On normal close the lease then sends STOP. The helper holds the CreateProcess
handle, enforces kill-on-job-close, checks listener PID + creation stamp and
the accepted reverse tuple before the transport can send headers. It requests
Ctrl+C only on the child's isolated console with exactly two members, waits
for exit code zero and requires IPv4 and IPv6 listener vacancy. STOPPED alone
is insufficient: main must also see clean helper exit. An interrupted lease
is not a successful save. No fallback to the legacy anonymous supervisor.

## Private composition (keep disabled pending native verification)

From a trusted immutable package only, before app ready, call
`profile.prepareProfile({enabled:true,app,mode,runId})` and use its result for
userData and sessionData. The path is fixed under app temp. Create requires
absence; reopen cannot create or repair a profile. Do not route this through
the Linux window's POSIX checks. After ready use `claimProtectedWindows` with
the same mode, profile and runId, reviewed pins, exact moduleBytes, electron
and WS. The injectable claimWindows is for tests, not renderer or launcher input.
No actual Windows entry or package is enabled here.

Guard access is by inherited anonymous pipes only. It pins local directory
components and the child helper, checks owner SID and exact protected DACL
on the open profile, slot, key, record and lock handles, rejects reparse
points and hard-linked files and holds an exclusive active.lock. A fixed
role digest binds run ID, profile, database and module to the current-user
[DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)
envelopes. The P-256 signer is generated inside the guard. Only Electron-sealed
owner bytes enter its pipe. Under lock each stage/commit checks the previous
sealed bytes, flushes next.sealed, replaces owner.sealed on the same volume
and reads it back. A partial stage, conflict, unconfirmed acknowledgement,
lost vault or leftover scratch file is not a reason to overwrite or republish.

The standalone requires PEM paths. Both owner-only in-use files are opened
CREATE_NEW with FILE_ATTRIBUTE_TEMPORARY and FILE_FLAG_DELETE_ON_CLOSE.
The guard holds non-inheritable handles until READY, closes and checks absence
before enrollment, and exits on lost pipe or a 16-second startup deadline.
No persistent PEM fallback. Validate FILE_SHARE_DELETE compatibility natively.
These flags do not prove RAM-only storage or secure erasure after power loss;
an unexpected residue blocks reopen. Never use this for real saves.

[Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)
on Windows uses DPAPI, not isolation from other programs running as the
same user. This targets the pinned synchronous API, not Electron 46+.
[GetExtendedTcpTable](https://learn.microsoft.com/en-us/windows/win32/api/iphlpapi/nf-iphlpapi-getextendedtcptable)
and [owner-module rows](https://learn.microsoft.com/en-us/windows/win32/api/tcpmib/ns-tcpmib-mib_tcprow_owner_module)
must supply usable Win64 ownership evidence as a normal user. Missing,
zero or changing listener timestamps and failed queries are not accepted.

## Reproduce without running Windows or a database

From this directory with Go 1.22.2, set OUT to a fresh absolute scratch path;
use the existing strict TypeScript compile into OUT and copy playable/ there
so developer-main.js is adjacent to playable/. No module downloads.

```sh
export GOENV=off GOTOOLCHAIN=local GOWORK=off GOPROXY=off GOSUMDB=off CGO_ENABLED=0
go test -count=1 ./...
GOOS=windows GOARCH=amd64 go vet ./...
GOOS=windows GOARCH=amd64 go build -trimpath -buildvcs=false -ldflags=-H=windowsgui -o "$OUT/lease-win.exe" .
GOOS=windows GOARCH=amd64 go build -trimpath -buildvcs=false -ldflags=-H=windowsgui -o "$OUT/profile-win.exe" ./guard
sha256sum "$OUT/lease-win.exe" "$OUT/profile-win.exe"
node "$OUT/playable/windows/provider.test.cjs" "$OUT/lease-win.exe" "$OUT/profile-win.exe"
```

The test reads PE bytes; all native responses, storage and process events are
fixtures. Do not repin an unexpected digest to make a test pass.

## Independent native evidence required

On a separately authorized Windows x64 host only, with the reviewed store,
standard policies and a disposable non-admin account: independently hash the
images, confirm x64 VC imports and the safeStorage round-trip across two
main processes. Check owner, protected ACL and single user allow ACE independently
with Get-Acl. Verify second-process lock refusal, fresh-only create, no PEMs
after readiness and cleanup after losing the main pipe during startup.
Use Get-NetTCPConnection and Get-Process to independently correlate only
127.0.0.1:3000, the reversed ephemeral peer, PID, start time and executable.
Check busy-port refusal, denied query and second instance without granting
privileges. Confirm suspended generation, drain, clean console stop, no
listener/child, then reopen once without republish and check the same
position and equipment. Record only counts, hashes and status; never vault
data, command environment or grants. Stop if device policy denies execution.
