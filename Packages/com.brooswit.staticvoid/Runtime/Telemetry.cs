using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace StaticVoid
{
    /// Who may get the figures. Only the player's own machine or the app the game
    /// runs in says so (TelemetryHost.cs), never the game's data. telemetry/settings.cjs
    /// has the same rules for the desktop app and the editor's tools; telemetry/cases.json
    /// holds both to them.
    [Serializable]
    public sealed class TelemetrySettings
    {
        /// "local": to a collector on this computer. "personal": to a collector that
        /// passes them on to its owner's own account. Anything else is off.
        public string mode, endpoint, environment, approved;

        public const string Approval = "performance-only";
        public const string LocalEndpoint = "http://127.0.0.1:4318/v1/metrics";
        const string Loopback = @"^http://(?:127\.0\.0\.1|\[::1\]):([0-9]{1,5})/v1/metrics\z";
        const string Remote = @"^https://([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(?::([0-9]{1,5}))?/v1/metrics\z";

        /// Null when these may be used, else why telemetry stays off. to and label
        /// are where the figures go and which environment they are marked with.
        public string Refused(out string to, out string label)
        {
            to = label = null;
            if (string.IsNullOrEmpty(mode) || mode == "off") return "off";
            if (mode != "local" && mode != "personal") return "unknown mode";
            var url = string.IsNullOrEmpty(endpoint) ? mode == "local" ? LocalEndpoint : "" : endpoint;
            var here = Regex.Match(url, Loopback, RegexOptions.CultureInvariant);
            if (mode == "local")
            {
                if (!here.Success || !Port(here.Groups[1].Value)) return "local telemetry goes to a collector on this computer only";
                if (!string.IsNullOrEmpty(environment) && environment != "local") return "local telemetry has no other environment";
                to = url; label = "local";
                return null;
            }
            if (approved != Approval) return "personal telemetry needs its owner's approval";
            if (environment != "development" && environment != "staging" && environment != "production") return "personal telemetry needs an environment";
            var there = Regex.Match(url, Remote, RegexOptions.CultureInvariant);
            if (here.Success ? !Port(here.Groups[1].Value) : !there.Success || there.Groups[2].Success && !Port(there.Groups[2].Value))
                return "not a collector's address";
            // The provider's key stays with the collector, so a client has no business there.
            if (there.Success && ("." + there.Groups[1].Value).EndsWith(".launchdarkly.com", StringComparison.Ordinal)) return "a client never talks to the provider itself";
            to = url; label = environment;
            return null;
        }
        static bool Port(string text) => int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var port) && port > 0 && port < 65536;
    }

    /// Takes one batch at a time and never waits for it.
    public interface ITelemetrySender
    {
        void Send(string url, string body);
        TelemetrySent State { get; }
    }
    public enum TelemetrySent { Idle, Busy, Done, Failed }

    /// Keeps the engine's figures as counts in fixed buckets, never as single events,
    /// and hands a ten second window of them at a time to a sender as OTLP/HTTP JSON,
    /// an open standard that any OpenTelemetry collector reads. Everything it holds is
    /// bounded, and whatever goes wrong with the sending costs figures, not frames.
    public sealed class Telemetry : IProbeSink
    {
        public const int WindowSeconds = 10, MaxSamples = 100000, MaxWaiting = 6;
        /// Upper edges of the buckets, in the metric's own unit; one more bucket lies above.
        public static readonly double[] Bounds = { .1, .25, .5, 1, 2, 4, 6, 8, 10, 12, 14, 17, 20, 25, 34, 50, 75, 100, 150, 250, 500, 1000, 2500, 10000 };

        enum Kind { Spread, Level, Count }
        sealed class Series
        {
            internal string name, unit;
            internal Kind kind;
            internal long count;
            internal double sum, min, max;
            internal long[] buckets;
        }
        static Series Of(Probe probe)
        {
            switch (probe)
            {
                case Probe.FrameTime: return Spread("sv.frame.time");
                case Probe.FrameBusy: return Spread("sv.frame.busy");
                case Probe.RenderCamera: return Spread("sv.render.camera");
                case Probe.WorldWindow: return Spread("sv.world.window");
                case Probe.WorldChunk: return Spread("sv.world.chunk");
                case Probe.WorldGround: return Spread("sv.world.ground");
                case Probe.WorldTownMesh: return Spread("sv.world.town_mesh");
                case Probe.WorldFarMesh: return Spread("sv.world.far_mesh");
                case Probe.NetConnect: return Spread("sv.net.connect");
                case Probe.NetJoin: return Spread("sv.net.join");
                case Probe.NetFirstWindow: return Spread("sv.net.first_window");
                case Probe.NetAck: return Spread("sv.net.ack");
                case Probe.PredictionReplay: return Spread("sv.prediction.replay");
                case Probe.PredictionError: return Spread("sv.prediction.error", "cm");
                case Probe.EditorMount: return Spread("sv.editor.mount");
                case Probe.EditorLoad: return Spread("sv.editor.load");
                case Probe.EditorValidate: return Spread("sv.editor.validate");
                case Probe.EditorSave: return Spread("sv.editor.save");
                case Probe.EditorPreview: return Spread("sv.editor.preview");
                case Probe.ProcessCpu: return new Series { name = "sv.process.cpu", unit = "%", kind = Kind.Level };
                case Probe.MemoryManaged: return new Series { name = "sv.memory.managed", unit = "By", kind = Kind.Level };
                case Probe.MemoryUnity: return new Series { name = "sv.memory.unity", unit = "By", kind = Kind.Level };
                case Probe.GcCollections: return new Series { name = "sv.gc.collections", unit = "1", kind = Kind.Count };
                case Probe.Skipped: return new Series { name = "sv.telemetry.skipped", unit = "1", kind = Kind.Count };
                default: return new Series { name = "sv.telemetry.dropped", unit = "1", kind = Kind.Count };
            }
        }
        static Series Spread(string name, string unit = "ms") => new Series { name = name, unit = unit, buckets = new long[Bounds.Length + 1] };

        readonly object gate = new object();
        readonly Series[] all;
        readonly Queue<string> waiting = new Queue<string>();
        readonly ITelemetrySender sender;
        readonly Func<DateTime> now;
        readonly string url, resource;
        DateTime since, retry;
        bool sending, stopped;
        int failures;

        /// Just before a window ends, for levels that are read once a window.
        public event Action Ending;
        public int Sent { get; private set; }
        public int Dropped { get; private set; }
        public int Waiting => waiting.Count;

        /// surface is one of webgl, desktop, player and editor. clock is for checks.
        public Telemetry(string to, string environment, string surface, string version, ITelemetrySender sender, Func<DateTime> clock = null)
        {
            var probes = Enum.GetValues(typeof(Probe));
            all = new Series[probes.Length];
            foreach (Probe probe in probes) all[(int)probe] = Of(probe);
            url = to;
            this.sender = sender;
            now = clock ?? (() => DateTime.UtcNow);
            since = now();
            resource = "{\"attributes\":[" + Attribute("service.name", "static-void") + "," + Attribute("service.version", Version(version)) + "," +
                Attribute("deployment.environment.name", One(environment, "local", "development", "staging", "production")) + "," +
                Attribute("static_void.surface", One(surface, "webgl", "desktop", "player", "editor")) + "]}";
        }
        static string Attribute(string key, string value) => "{\"key\":\"" + key + "\",\"value\":{\"stringValue\":\"" + value + "\"}}";
        /// The same as in wire.cjs: a version is numbers only, like 1.4.2 or 1.4.2-rc.1,
        /// and any other word is one of ours, so no text of a game's has a way out.
        static string Version(string text) => text != null && Regex.IsMatch(text, @"^[0-9]{1,4}(?:\.[0-9]{1,4}){1,2}(?:-(?:alpha|beta|preview|rc)\.[0-9]{1,3})?\z") ? text : "unknown";
        static string One(string text, params string[] known) => Array.IndexOf(known, text) >= 0 ? text : "unknown";

        public void Record(Probe what, double value)
        {
            if (double.IsNaN(value) || double.IsInfinity(value) || value < 0 || (uint)what >= (uint)all.Length) return;
            lock (gate)
            {
                if (stopped) return;
                Put(all[(int)what], value);
            }
        }
        void Put(Series s, double value)
        {
            if (s.kind == Kind.Level) { s.count = 1; s.sum = value; return; }
            if (s.kind == Kind.Count) { if (value > 0) { s.count = 1; s.sum += value; } return; }
            if (s.count >= MaxSamples) { var skipped = all[(int)Probe.Skipped]; skipped.count = 1; skipped.sum++; return; }
            if (s.count++ == 0) { s.min = s.max = value; }
            else if (value < s.min) s.min = value;
            else if (value > s.max) s.max = value;
            s.sum += value;
            int low = 0, high = Bounds.Length;
            while (low < high) { int middle = (low + high) / 2; if (value <= Bounds[middle]) high = middle; else low = middle + 1; }
            s.buckets[low]++;
        }

        /// Once a frame, or as often as the host likes, from one thread.
        public void Tick()
        {
            if (stopped) return;
            var time = now();
            // A clock that was set back starts the window again.
            if (time < since) since = time;
            if ((time - since).TotalSeconds >= WindowSeconds) End(time);
            Pump(time);
        }
        /// Ends the window early, as before leaving.
        public void Flush() { if (!stopped) { End(now()); Pump(now()); } }
        /// Off again: what waits is thrown away, and nothing more is kept or sent.
        public void Stop() { lock (gate) { stopped = true; } waiting.Clear(); }

        void End(DateTime time)
        {
            Ending?.Invoke();
            var body = Cut(time);
            if (body == null) return;
            if (waiting.Count >= MaxWaiting) { waiting.Dequeue(); Lost(); }
            waiting.Enqueue(body);
        }
        void Pump(DateTime time)
        {
            if (sending)
            {
                if (sender.State == TelemetrySent.Busy) return;
                sending = false;
                if (sender.State == TelemetrySent.Done) { failures = 0; Sent++; }
                else
                {
                    // It may have arrived all the same, so it is never sent twice.
                    Lost();
                    retry = time.AddSeconds(Math.Min(60, 10 << Math.Min(failures++, 3)));
                }
            }
            if (waiting.Count == 0 || time < retry && (retry - time).TotalSeconds <= 60) return;
            sending = true;
            sender.Send(url, waiting.Dequeue());
        }
        void Lost() { Dropped++; Record(Probe.Dropped, 1); }

        string Cut(DateTime time)
        {
            var text = new StringBuilder(4096);
            lock (gate)
            {
                string span = "\"startTimeUnixNano\":\"" + Nanoseconds(since) + "\",\"timeUnixNano\":\"" + Nanoseconds(time) + "\"";
                since = time;
                foreach (var s in all)
                {
                    if (s.count == 0) continue;
                    text.Append(text.Length == 0 ? "" : ",").Append("{\"name\":\"").Append(s.name).Append("\",\"unit\":\"").Append(s.unit).Append("\",");
                    if (s.kind == Kind.Spread)
                    {
                        text.Append("\"histogram\":{\"aggregationTemporality\":1,\"dataPoints\":[{").Append(span).Append(",\"count\":\"").Append(s.count)
                            .Append("\",\"sum\":").Append(Number(s.sum)).Append(",\"min\":").Append(Number(s.min)).Append(",\"max\":").Append(Number(s.max)).Append(",\"bucketCounts\":[");
                        for (int i = 0; i < s.buckets.Length; i++) { text.Append(i == 0 ? "\"" : ",\"").Append(s.buckets[i]).Append('"'); s.buckets[i] = 0; }
                        text.Append("],\"explicitBounds\":[").Append(edges).Append("]}]}}");
                    }
                    else text.Append(s.kind == Kind.Level ? "\"gauge\":{\"dataPoints\":[{" : "\"sum\":{\"aggregationTemporality\":1,\"isMonotonic\":true,\"dataPoints\":[{")
                        .Append(span).Append(",\"asDouble\":").Append(Number(s.sum)).Append("}]}}");
                    s.count = 0;
                    s.sum = s.min = s.max = 0;
                }
            }
            return text.Length == 0 ? null : "{\"resourceMetrics\":[{\"resource\":" + resource + ",\"scopeMetrics\":[{\"scope\":{\"name\":\"static-void\"},\"metrics\":[" + text + "]}]}]}";
        }
        static readonly string edges = string.Join(",", Array.ConvertAll(Bounds, Number));
        static string Number(double value) => value.ToString("R", CultureInfo.InvariantCulture);
        static string Nanoseconds(DateTime time) => ((time.Ticks - 621355968000000000L) * 100).ToString(CultureInfo.InvariantCulture);
    }

#if !UNITY_WEBGL || UNITY_EDITOR
    /// Everywhere but in a web page: a plain POST on a thread of the pool, straight to the
    /// address, with no proxy, no redirect and no cookie.
    public sealed class HttpTelemetrySender : ITelemetrySender
    {
        volatile int state;
        public TelemetrySent State => (TelemetrySent)state;
        public void Send(string url, string body)
        {
            state = (int)TelemetrySent.Busy;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                var end = TelemetrySent.Failed;
                try
                {
                    var bytes = Encoding.UTF8.GetBytes(body);
                    var request = (HttpWebRequest)WebRequest.Create(url);
                    request.Method = "POST";
                    request.ContentType = "application/json";
                    request.Proxy = null;
                    request.AllowAutoRedirect = false;
                    request.Timeout = request.ReadWriteTimeout = 4000;
                    request.ServicePoint.Expect100Continue = false;
                    request.ContentLength = bytes.Length;
                    using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
                    using (var response = (HttpWebResponse)request.GetResponse())
                        if ((int)response.StatusCode / 100 == 2) end = TelemetrySent.Done;
                }
                catch (Exception) { /* no collector there: the next window will do */ }
                state = (int)end;
            });
        }
    }
#endif
}
