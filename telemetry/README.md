# Performance telemetry

How long frames, chunks, joins, server ticks and the editor's work take, for any
game on Static Void. **It is off unless whoever runs the program turns it on**,
and off means no request, no timer and no clock read. It is numbers only: no
paths, file contents, player or room ids, addresses, chat, logs or errors.

Three parts, and none knows a provider but the last:

1. **Hooks** (`Probes` in the engine, `probe.cjs` for tools in Node) time things
   and hand over a number.
2. **A sender** (`Telemetry.cs`, `outbox.cjs`) keeps them as counts in fixed
   buckets, and posts one batch every ten seconds as OTLP/HTTP JSON, the
   [OpenTelemetry](https://opentelemetry.io/docs/specs/otlp/) standard.
3. **A collector** that you run (`collector.cjs`). It keeps an hour and prints a
   report. It passes figures on to your own LaunchDarkly project only when it is
   started for that, and it alone holds the key.

## Look at it on your own computer

```sh
node telemetry/collector.cjs --scrape http://127.0.0.1:3000    # leave it running; Ctrl+C prints the report
STATIC_VOID_TELEMETRY=local ./the-game                         # a desktop app, player, the Unity Editor or an editor tool
```

`--scrape` adds the world server on this computer: reducers, ticks and ping.
`--report FILE` keeps the report in a file too, and
`node telemetry/collector.cjs report FILE` prints one. `--version 1.4.2`, up to
eight times, names the builds to tell apart; figures of any other count under
`unknown`.

In a browser there is no environment, so say it in that page's console and reload:

```js
localStorage.setItem('staticVoid.telemetry', '{"mode":"local"}')   // removeItem turns it off
```

A page that isn't served from this computer has to be allowed by the collector:
`--origin https://play.example.com`. The browser may ask whether the page may
reach your local network, and Safari doesn't let an https page do it at all.

## What says who may get the figures

| Program's environment | Key in the page's storage | |
| --- | --- | --- |
| `STATIC_VOID_TELEMETRY` | `mode` | `local` or `personal`; anything else is off |
| `STATIC_VOID_TELEMETRY_ENDPOINT` | `endpoint` | `local`: only `http://127.0.0.1:PORT/v1/metrics` (4318 if left out). `personal`: that, or `https://HOST/v1/metrics` |
| `STATIC_VOID_TELEMETRY_ENVIRONMENT` | `environment` | `personal` needs `development`, `staging` or `production` |
| `STATIC_VOID_TELEMETRY_APPROVED` | `approved` | `personal` needs `performance-only`, the owner's word that these figures may leave the computer |

If any of it is missing or unclear, telemetry stays off and the log says why.
A game's files and a page's address can't turn it on. A client is refused the
provider's own address, so no key is ever needed in one. The rules are written
twice, in `Telemetry.cs` and the desktop app's `telemetry.cjs` (which `settings.cjs`
hands on), and `cases.json` holds both to them.

## What is measured

| | |
| --- | --- |
| `sv.frame.time`, `sv.frame.busy` | From frame to frame, and the main thread's part of it. The report gives frames a second at the median, the slowest 5% and 1% |
| `sv.render.camera` | One camera's drawing, on the main thread. The graphics card's time isn't measured |
| `sv.world.window`, `.chunk`, `.ground`, `.town_mesh`, `.far_mesh` | Streaming: one window from the server, placing one chunk, and building its ground, a town's part and a distant mesh |
| `sv.net.connect`, `.join`, `.first_window`, `.ack` | From the press to connected, joined and ground to stand on; how long the server takes to confirm an input |
| `sv.prediction.replay`, `.error` | Working out where the player is again after a confirmation, and by how many cm it was off |
| `sv.process.cpu`, `sv.memory.managed`, `.unity`, `sv.gc.collections` | Levels, once a window. A browser doesn't tell a page its processor time |
| `sv.server.reducer`, `.reducer_wait`, `.tick_delay`, `.ping`, `.clients`, `.queue_in`, `.queue_out`, `.heap_used` | The world server's own, from its `/v1/metrics` |
| `sv.editor.mount`, `.load`, `.validate`, `.save`, `.preview` | The editor's, below |
| `sv.telemetry.skipped`, `.dropped` | Samples and batches that were let go |

Four words go with the numbers, and each comes from a closed list, never from
what a program sent:

- the build's version, only if the collector was started with that `--version`.
  Any other is `unknown`, however much it looks like one. It has to be numbers,
  like `1.4.2` or `1.4.2-rc.1`; a program sends nothing else to begin with.
- one of `webgl`, `desktop`, `player`, `editor` or `server`. A batch that says
  anything else is refused.
- the environment, the collector's own. A batch of another is refused.
- a reducer's name, only from `network/world/index.ts`, and only as the world
  server on this computer counts them.

The collector takes the numbers it knows out of a batch and writes a new one, so
nothing else in it gets any further. The numbers themselves are taken as they
are: a program that means to can still send wrong ones.

A reducer in SpacetimeDB can't make requests, only its procedures can, and the
time it is given stands still while it runs. So the module is as it was, and its
time is read from what the server already shows.

## Hooks for the editor and for games

```csharp
using (Probes.Time(Probe.EditorSave)) Save();                   // in Unity
Probes.Start(Probe.EditorPreview); /* later */ Probes.Finish(Probe.EditorPreview);
TelemetryHost.Begin(settings, "editor");                        // for an app with its own switch
```

```js
const probes = require('../telemetry/probe.cjs').fromEnv()      // in Node
const project = await probes.time('sv.editor.mount', () => openProject(folder))
await probes.stop()
```

`mount` is opening a game's directory, `load` reading its records, `validate`
the engine's check, `save` writing an edit, `preview` until it can be seen in
the game. `node telemetry/editor.cjs --trust-rules DIRECTORY…` times the first
three. Another `IProbeSink` in `Probes.Sink` takes the figures anywhere else.

For the process that gives the editor its games, `editing.cjs` does it all:

```js
const its = editing({version})                 // off: each of these gives back what it is given
const trusts = its.asks(askTheUser)            // what the user takes to answer isn't loading
const load = its.load(playsAGame), all = its.games(games())
await host(all, {load, pick, started, at})
await its.stop()                               // as its window closes, a second at most
```

There `mount` is Open with the game's files read, `load` reading an open game
again, `save` a save with the engine's check in it, and `preview` until Load has
the game up. `needs` lists the files that an app has to have in it for this.

The Static Void app does that in each window's process, and hands the player's page
the same settings while a game plays. Start it with the environment above; without
it, nothing is sent and neither page may reach any other address.

## Limits

- One batch every 10 s, about 11 KB with every metric in it. 100,000 samples of
  a metric a window; six batches wait while nobody answers, tried again after
  10, 20, 40 and then every 60 s; the oldest goes first. A batch whose answer
  was lost isn't sent again, so nothing counts twice.
- The collector listens on 127.0.0.1 only, and takes 64 KB a batch, 120 batches
  a minute, eight programs a window and one hour.
- Percentiles are estimates within a bucket. The highest is exact.
- A tab that is closed loses its last ten seconds, and any batch still waiting.

## Passing figures on to your own LaunchDarkly project

LaunchDarkly has [no observability SDK for Unity](https://launchdarkly.com/docs/sdk/observability),
but [takes OpenTelemetry](https://launchdarkly.com/docs/sdk/features/opentelemetry-server-side)
from others with a server-side SDK key. That key says which project and
environment the figures go to, and must never be in a client or a game's files.

```sh
export STATIC_VOID_TELEMETRY_APPROVED=performance-only
export STATIC_VOID_TELEMETRY_KEY=…                 # from a secret store, never a file in a repository
node telemetry/collector.cjs --forward us --environment staging --version 1.4.2 --scrape http://127.0.0.1:3000
```

Then `STATIC_VOID_TELEMETRY=personal` in the clients, with the same environment.
One collector serves one environment and refuses the others' figures, so each
has its own collector and its own key. `--forward eu` is for EU accounts.

**This hasn't been tried against LaunchDarkly itself.** It needs, from the
account's owner:

1. A personal account and a project for this, and somebody to look at both in
   LaunchDarkly and say that they are the owner's own. The program can't tell
   whose a key is.
2. Observability on in that project, and a look at what it costs at this rate.
3. An SDK key for each environment, in the secret store of whatever runs its
   collector.
4. Somewhere to run the collector. On the computer that plays, nothing more is
   needed. For figures from other people's browsers it needs HTTPS in front, a
   limit on who may post, and their consent. None of that is here. A stock
   OpenTelemetry Collector passes on whatever it is sent, so it can't take this
   one's place unless it is set up to drop all that isn't listed above.
5. One run with each of the three environments, and a look that
   `sv.frame.time` arrives in the right one and in no other. That also settles
   what the documentation leaves open: that they take OTLP as JSON, and
   histograms that hold one window each.

## Checks

```sh
node telemetry/check.cjs                                  # the rules, cleaning, limits, off and outages, and the engine's side of each
node telemetry/editor.cjs --trust-rules DIRECTORY…        # the editor's timings on real games (runs their rules)
node telemetry/editing.test.cjs                           # a copy opened, edited, saved and loaded, off and on (needs typescript)
node telemetry/workload.cjs --rules F --world F --catalog F   # a walk through a game's first town, off and on in turn
```

They need `UNITY_DATA`, as `tools/world/check.sh` does, or Mono and, for the
walk, `--compiler` with the path of a Roslyn `csc.dll`.

Measured on 25 December 2026 on a shared 4-core Xeon at 2.1 GHz, with Mono 6.8 and
no Unity: these are the hooks and the engine's own C#, **not a player's frame rate**.

| | |
| --- | --- |
| One probe | 4 to 7 ns off, 120 to 200 ns on |
| Making a full batch, every 10 s | 0.17 to 0.27 ms |
| Prototype Night, 63 windows through its first town | the same 657 meshes and 3,765,357 corners in 12 walks, six off and six on |
| A walk's processor time | 2.30 to 2.71 s off, 2.22 to 3.16 s on. The machine's own noise is larger than the cost; about 3,200 probes come to 0.4 to 0.6 ms |
| Off, watched with `strace` | no internet connection |
| Local, the same way | one, to 127.0.0.1 |
| Prototype Night in the editor's loader, 3,187 records | median mount 16 ms, load 32 ms, validate 3.8 s |
| Pocket Yard, 8 records | median mount 0.6 ms, load 0.8 ms, validate 3.7 s |

On the same day the reviewer built it for WebGL with Unity 6000.3.30f1, and read
a real SpacetimeDB 2.8.3 with `--scrape`: one join and eight heartbeats, counted
exactly. The WebGL build in Electron on Linux sent nothing when off, and three
batches when local, in an older scene that joins no world. Then Pocket Yard's own
desktop app, with the real player and server and no network but its own: off, no
batch; local, three, none refused, with frames, memory, nine chunks and a join of
136 ms. Last the Static Void app, with a copy of Prototype Night and real builds of
both the editor and the player: a tile edited and saved by mouse, played, and back
in the editor. Off, no batch; local, seven, none refused, with the editor's mount,
load, save and preview beside the player's figures. Neither reached anything outside.
Not run yet: anything on LaunchDarkly's side.
