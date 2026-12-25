// The engine's side of telemetry, as engine-check.cjs compiles and runs it:
//   TelemetryCheck.exe CASES.json COLLECTOR-PORT > metrics
// COLLECTOR-PORT is a collector that check.cjs runs on this computer and looks into afterwards.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Web.Script.Serialization;
using StaticVoid;

static class TelemetryCheck
{
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    static DateTime clock = new DateTime(2030, 1, 1, 0, 0, 0, DateTimeKind.Utc);
    sealed class Post : ITelemetrySender
    {
        internal readonly List<string> bodies = new List<string>();
        internal readonly List<double> at = new List<double>();
        internal TelemetrySent answer = TelemetrySent.Done;
        public TelemetrySent State => answer;
        public void Send(string url, string body) { bodies.Add(body); at.Add((clock - new DateTime(2030, 1, 1)).TotalSeconds); }
    }
    static void Must(bool ok, string what) { if (!ok) throw new Exception("FAIL " + what); }
    static dynamic Metric(string body, string name)
    {
        foreach (var m in Metrics(body)) if (m["name"] == name) return m;
        return null;
    }
    static dynamic Metrics(string body) => ((dynamic)json.DeserializeObject(body))["resourceMetrics"][0]["scopeMetrics"][0]["metrics"];

    static void Main(string[] args)
    {
        Settings(File.ReadAllText(args[0]));
        Off();
        Counts();
        Nobody();
        Http(int.Parse(args[1]));
        Cost();
        // Every metric once, for check.cjs to hold against wire.cjs.
        var post = new Post();
        var t = new Telemetry("x", "local", "editor", "1", post, () => clock);
        foreach (Probe p in Enum.GetValues(typeof(Probe))) t.Record(p, 1);
        t.Flush();
        Console.WriteLine("METRICS " + post.bodies[0]);
    }

    static void Settings(string cases)
    {
        int n = 0;
        foreach (dynamic c in (object[])json.DeserializeObject(cases))
        {
            var said = (Dictionary<string, object>)c["settings"];
            Func<string, string> of = k => said.TryGetValue(k, out var v) ? v as string : null;
            var s = new TelemetrySettings { mode = of("mode"), endpoint = of("endpoint"), environment = of("environment"), approved = of("approved") };
            var refused = s.Refused(out var to, out var environment);
            var want = (Dictionary<string, object>)c;
            Must(to == (want.TryGetValue("to", out var x) ? (string)x : null), (string)want["why"] + ": " + to);
            Must(environment == (want.TryGetValue("environment", out var y) ? (string)y : null), (string)want["why"] + ": " + environment);
            Must(refused == null == (to != null), (string)want["why"]);
            n++;
        }
        Console.WriteLine("PASS engine: " + n + " settings as the tools read them");
    }

    static void Off()
    {
        Must(!Probes.On, "off to start with");
        Must(Probes.Begin() == 0, "no clock while off");
        Probes.Start(Probe.NetConnect);
        Probes.Record(Probe.FrameTime, 1);
        var post = new Post();
        var t = new Telemetry("x", "local", "player", "1", post, () => clock);
        Probes.Sink = t;
        Probes.Finish(Probe.NetConnect); // begun while off
        Probes.End(Probe.FrameTime, 0);
        t.Flush();
        Must(post.bodies.Count == 0, "nothing from before it was on");
        Probes.Record(Probe.FrameTime, 1);
        t.Stop();
        t.Tick(); t.Flush();
        clock = clock.AddSeconds(60); t.Tick();
        Must(post.bodies.Count == 0, "nothing after it was stopped");
        Probes.Sink = null;
        Console.WriteLine("PASS engine: off reads no clock, keeps nothing and sends nothing, before and after");
    }

    static void Counts()
    {
        var post = new Post();
        var t = new Telemetry("x", "staging", "/home/someone", "C:\\games\\secret", post, () => clock);
        Must(!post.bodies.Any(), "quiet");
        foreach (var v in new[] { 16.6, 16.6, 40, double.NaN, double.PositiveInfinity, -1, 20000 }) t.Record(Probe.FrameTime, v);
        t.Record(Probe.MemoryManaged, 5); t.Record(Probe.MemoryManaged, 3);
        t.Record(Probe.GcCollections, 0); t.Record((Probe)999, 1);
        clock = clock.AddSeconds(9.9); t.Tick();
        Must(post.bodies.Count == 0, "a window is ten seconds");
        clock = clock.AddSeconds(.1); t.Tick();
        Must(post.bodies.Count == 1, "one window, one batch");
        Must(!post.bodies[0].Contains("home") && !post.bodies[0].Contains("secret"), "no path as a label");
        // Words of the right letters and length don't get out either, in any of the three.
        var builds = new[,] { { "1.4.2", "1.4.2" }, { "0.9.0-rc.1", "0.9.0-rc.1" }, { "1.4.2+private-label", "unknown" }, { "private-label", "unknown" }, { "1", "unknown" }, { "192.168.1.20", "unknown" }, { "1.4.2\n", "unknown" }, { "", "unknown" }, { null, "unknown" } };
        for (int i = 0; i < builds.GetLength(0); i++)
        {
            var labels = new Post();
            var one = new Telemetry("x", "private-label", "private-label", builds[i, 0], labels, () => clock);
            one.Record(Probe.FrameTime, 1); one.Flush();
            Must(!labels.bodies[0].Contains("private") && labels.bodies[0].Contains("\"service.version\",\"value\":{\"stringValue\":\"" + builds[i, 1] + "\"}"), "version " + builds[i, 0]);
        }
        var p = Metric(post.bodies[0], "sv.frame.time")["histogram"]["dataPoints"][0];
        Must((string)p["count"] == "4" && (double)p["min"] == 16.6 && (double)p["max"] == 20000, "count, lowest, highest");
        Must((string)p["bucketCounts"][11] == "2" && (string)p["bucketCounts"][15] == "1" && (string)p["bucketCounts"][24] == "1", "buckets");
        Must((double)Metric(post.bodies[0], "sv.memory.managed")["gauge"]["dataPoints"][0]["asDouble"] == 3, "the last level");
        Must(Metric(post.bodies[0], "sv.gc.collections") == null, "no empty metric");
        clock = clock.AddSeconds(10); t.Tick();
        Must(post.bodies.Count == 1, "nothing measured, nothing sent");
        for (int i = 0; i < Telemetry.MaxSamples + 50; i++) t.Record(Probe.FrameTime, 1);
        clock = clock.AddSeconds(10); t.Tick();
        Must((string)Metric(post.bodies[1], "sv.frame.time")["histogram"]["dataPoints"][0]["count"] == "100000", "at most 100,000");
        Must((double)Metric(post.bodies[1], "sv.telemetry.skipped")["sum"]["dataPoints"][0]["asDouble"] == 50, "and the rest counted");
        clock = clock.AddDays(-1); t.Record(Probe.FrameTime, 1); t.Tick();
        clock = clock.AddSeconds(10); t.Tick();
        Must(post.bodies.Count == 3, "goes on when the clock was set back");
        // From several threads at once.
        t.Flush();
        var threads = Enumerable.Range(0, 4).Select(_ => new Thread(() => { for (int i = 0; i < 20000; i++) t.Record(Probe.WorldChunk, 1); })).ToList();
        threads.ForEach(x => x.Start()); threads.ForEach(x => x.Join());
        t.Flush();
        Must((string)Metric(post.bodies.Last(), "sv.world.chunk")["histogram"]["dataPoints"][0]["count"] == "80000", "four threads");
        Console.WriteLine("PASS engine: ten second windows, buckets, limits, bad values, a clock set back, four threads");
    }

    static void Nobody()
    {
        clock = new DateTime(2030, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var post = new Post { answer = TelemetrySent.Failed };
        var t = new Telemetry("x", "local", "player", "1", post, () => clock);
        for (int s = 0; s < 3600; s++) { t.Record(Probe.FrameTime, 1); t.Tick(); Must(t.Waiting <= Telemetry.MaxWaiting, "the queue"); clock = clock.AddSeconds(1); }
        var gaps = post.at.Zip(post.at.Skip(1), (a, b) => b - a).ToArray();
        Must(gaps[0] >= 10 && gaps[1] >= 20 && gaps[2] >= 40 && gaps.Skip(3).All(g => g >= 60 && g <= 62), "waits: " + string.Join(" ", gaps.Take(6)));
        Must(post.bodies.Count <= 63, "about one try a minute: " + post.bodies.Count);
        post.answer = TelemetrySent.Done;
        for (int s = 0; s < 120; s++) { t.Tick(); clock = clock.AddSeconds(1); }
        Must(t.Waiting == 0 && t.Sent > 0, "goes on when it is back");
        Must(post.bodies.Distinct().Count() == post.bodies.Count, "nothing twice");
        Must((double)Metric(post.bodies.Last(), "sv.telemetry.dropped")["sum"]["dataPoints"][0]["asDouble"] > 0, "says what was lost");
        // One that never answers holds one batch, not the game.
        post = new Post { answer = TelemetrySent.Busy };
        t = new Telemetry("x", "local", "player", "1", post, () => clock);
        for (int s = 0; s < 600; s++) { t.Record(Probe.FrameTime, 1); t.Tick(); clock = clock.AddSeconds(1); }
        Must(post.bodies.Count == 1 && t.Waiting == Telemetry.MaxWaiting, "one on its way, six waiting");
        Console.WriteLine("PASS engine: an hour with no collector is " + gaps.Length + " tries, six batches held, none sent twice");
    }

    static TelemetrySent Try(string url, string body)
    {
        var http = new HttpTelemetrySender();
        var watch = Stopwatch.StartNew();
        http.Send(url, body);
        Must(watch.ElapsedMilliseconds < 50, "sending doesn't wait");
        while (http.State == TelemetrySent.Busy && watch.ElapsedMilliseconds < 15000) Thread.Sleep(5);
        return http.State;
    }
    static void Http(int port)
    {
        var url = "http://127.0.0.1:" + port + "/v1/metrics";
        var http = new HttpTelemetrySender();
        var t = new Telemetry(url, "local", "player", "1.4.2", http);
        for (int i = 0; i < 600; i++) t.Record(Probe.FrameTime, i % 20 == 0 ? 33 : 16);
        t.Record(Probe.MemoryManaged, GC.GetTotalMemory(false));
        t.Flush();
        while (http.State == TelemetrySent.Busy) Thread.Sleep(5);
        t.Tick();
        Must(t.Sent == 1 && t.Dropped == 0, "the collector took it");
        Must(Try(url, "{}") == TelemetrySent.Failed, "a refusal is a failure");
        // A collector that sends us somewhere else isn't followed, and one that says nothing is left after 4 s.
        int visits = 0;
        var other = new TcpListener(IPAddress.Loopback, 0); other.Start();
        var there = new Thread(() => { try { while (true) { other.AcceptTcpClient(); visits++; } } catch (SocketException) { } }) { IsBackground = true }; there.Start();
        var elsewhere = "http://127.0.0.1:" + ((IPEndPoint)other.LocalEndpoint).Port + "/v1/metrics";
        var redirect = new TcpListener(IPAddress.Loopback, 0); redirect.Start();
        var answer = new Thread(() =>
        {
            using (var c = redirect.AcceptTcpClient())
            {
                var s = c.GetStream(); var buffer = new byte[65536]; s.Read(buffer, 0, buffer.Length); Thread.Sleep(100);
                var text = System.Text.Encoding.ASCII.GetBytes("HTTP/1.1 307 Go\r\nLocation: " + elsewhere + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                s.Write(text, 0, text.Length); s.Flush(); Thread.Sleep(200);
            }
        }) { IsBackground = true }; answer.Start();
        Must(Try("http://127.0.0.1:" + ((IPEndPoint)redirect.LocalEndpoint).Port + "/v1/metrics", "{}") == TelemetrySent.Failed && visits == 0, "no redirect");
        var watch = Stopwatch.StartNew();
        Must(Try(elsewhere, "{}") == TelemetrySent.Failed && watch.ElapsedMilliseconds < 9000, "patience");
        redirect.Stop(); other.Stop();
        Console.WriteLine("PASS engine: a real POST arrives; a refusal, a redirect and silence each cost one batch");
    }

    static double Each(int n, Action work)
    {
        double best = double.MaxValue;
        for (int round = 0; round < 5; round++)
        {
            var watch = Stopwatch.StartNew();
            for (int i = 0; i < n; i++) work();
            best = Math.Min(best, watch.Elapsed.TotalMilliseconds * 1e6 / n);
        }
        return best;
    }
    static void Cost()
    {
        const int n = 200000;
        double nothing = Each(n, () => { });
        Action probe = () => { long began = Probes.Begin(); Probes.End(Probe.WorldChunk, began); };
        double off = Each(n, probe) - nothing;
        int collected = GC.CollectionCount(0);
        var t = new Telemetry("x", "local", "player", "1", new Post { answer = TelemetrySent.Busy }, () => clock);
        Probes.Sink = t;
        double on = 0;
        for (int i = 0; i < 5; i++) { on = Math.Max(on, Each(n / 20, probe) - nothing); t.Flush(); }
        Must(GC.CollectionCount(0) - collected < 3, "probes leave no garbage");
        Probes.Sink = null;
        foreach (Probe p in Enum.GetValues(typeof(Probe))) t.Record(p, 1);
        var watch = Stopwatch.StartNew(); const int cuts = 200;
        for (int i = 0; i < cuts; i++) { foreach (Probe p in Enum.GetValues(typeof(Probe))) t.Record(p, 1); t.Flush(); }
        double cut = watch.Elapsed.TotalMilliseconds / cuts;
        Must(off < 1000 && on < 20000 && cut < 20, "cost: " + off + " " + on + " " + cut);
        Console.WriteLine("PASS engine: a probe costs about {0:0} ns off and {1:0} ns on; a full window's batch {2:0.00} ms every ten seconds (this machine's mono, not a player)", Math.Max(0, off), on, cut);
    }
}

namespace UnityEngine { struct Nothing { } } // StaticVoidSessionContracts.cs names it
