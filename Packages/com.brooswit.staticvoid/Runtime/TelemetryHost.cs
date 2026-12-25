using System;
using System.Collections;
using UnityEngine;
using UnityEngine.Rendering;
#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif

namespace StaticVoid
{
    /// Turns telemetry on for a running game or editor when whoever runs it asked for
    /// it, and reads what only Unity knows: frames, cameras and memory. Off by default,
    /// and then there is no object, no probe and no request. See telemetry/README.md.
    [DefaultExecutionOrder(-32000)]
    public sealed class TelemetryHost : MonoBehaviour
    {
        // A longer gap is a page in the background or a debugger, not a slow frame.
        const float Paused = 5;
        static TelemetryHost running;
        Telemetry telemetry;
        readonly System.Diagnostics.Stopwatch wall = new System.Diagnostics.Stopwatch();
        TimeSpan cpu;
        bool cpuKnown;
        int collections;
        long busy, camera;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Auto()
        {
            End();
            var settings = Asked();
            if (settings == null || string.IsNullOrEmpty(settings.mode) || settings.mode == "off") return;
            var refused = Begin(settings);
            if (refused != null) Debug.LogWarning("Telemetry stays off: " + refused + ".");
        }

        /// For an app that has its own switch for it. surface: "editor" for the Static
        /// Void Editor, else found out. Returns null once it is on, else why it isn't.
        public static string Begin(TelemetrySettings settings, string surface = null)
        {
            if (settings == null) return "off";
            var refused = settings.Refused(out var to, out var environment);
            if (refused != null) return refused;
            End();
            var on = new GameObject("Static Void telemetry") { hideFlags = HideFlags.HideAndDontSave };
            if (Application.isPlaying) DontDestroyOnLoad(on);
            running = on.AddComponent<TelemetryHost>();
            var version = Application.version + "+" + (string.IsNullOrEmpty(Application.buildGUID) ? "editor" : Application.buildGUID);
#if UNITY_WEBGL && !UNITY_EDITOR
            ITelemetrySender sender = new PageSender();
            var here = StaticVoidTelemetry_Desktop() == 1 ? "desktop" : "webgl";
#else
            ITelemetrySender sender = new HttpTelemetrySender();
            var here = Application.isEditor ? "editor" : "player";
#endif
            running.telemetry = new Telemetry(to, environment, surface ?? here, version, sender);
            running.telemetry.Ending += running.Levels;
            running.collections = GC.CollectionCount(0);
            running.wall.Start();
            running.Cpu(out running.cpu);
            Probes.Sink = running.telemetry;
            return null;
        }

        /// Off again: figures that wait to be sent are thrown away.
        public static void End()
        {
            var was = running;
            running = null;
            if (!was) return;
            was.Off();
            if (Application.isPlaying) Destroy(was.gameObject); else DestroyImmediate(was.gameObject);
        }
        void Off()
        {
            if (telemetry == null) return;
            if (Probes.Sink == telemetry) Probes.Sink = null;
            telemetry.Stop();
            telemetry = null;
        }

        void OnEnable()
        {
            Camera.onPreCull += Before;
            Camera.onPostRender += After;
            RenderPipelineManager.beginCameraRendering += Before;
            RenderPipelineManager.endCameraRendering += After;
            StartCoroutine(Frames());
        }
        void OnDisable()
        {
            Camera.onPreCull -= Before;
            Camera.onPostRender -= After;
            RenderPipelineManager.beginCameraRendering -= Before;
            RenderPipelineManager.endCameraRendering -= After;
        }
        void OnDestroy() { Off(); if (running == this) running = null; }

        void Before(Camera c) { camera = Probes.Begin(); }
        void After(Camera c) { Probes.End(Probe.RenderCamera, camera); camera = 0; }
        void Before(ScriptableRenderContext context, Camera c) { Before(c); }
        void After(ScriptableRenderContext context, Camera c) { After(c); }

        void Update()
        {
            busy = Probes.Begin();
            float gap = Time.unscaledDeltaTime;
            if (gap > 0 && gap < Paused) Probes.Record(Probe.FrameTime, gap * 1000);
            telemetry?.Tick();
        }
        // What this thread did in the frame, from the first script to the last camera.
        IEnumerator Frames()
        {
            var end = new WaitForEndOfFrame();
            while (true) { yield return end; Probes.End(Probe.FrameBusy, busy); busy = 0; }
        }

        void Levels()
        {
            Probes.Record(Probe.MemoryManaged, GC.GetTotalMemory(false));
            long unity = UnityEngine.Profiling.Profiler.GetTotalAllocatedMemoryLong();
            if (unity > 0) Probes.Record(Probe.MemoryUnity, unity);
            int collected = GC.CollectionCount(0);
            Probes.Record(Probe.GcCollections, collected - collections);
            collections = collected;
            bool known = cpuKnown;
            var before = cpu;
            Cpu(out cpu);
            // Of one core: a game on two of them reads up to 200.
            if (known && cpuKnown && wall.Elapsed.TotalSeconds > 0) Probes.Record(Probe.ProcessCpu, 100 * (cpu - before).TotalSeconds / wall.Elapsed.TotalSeconds);
            wall.Restart();
        }
        void Cpu(out TimeSpan used)
        {
            used = TimeSpan.Zero;
            cpuKnown = false;
#if !UNITY_WEBGL || UNITY_EDITOR
            try
            {
                using (var process = System.Diagnostics.Process.GetCurrentProcess()) used = process.TotalProcessorTime;
                cpuKnown = used > TimeSpan.Zero;
            }
            catch (Exception) { /* not every platform tells */ }
#endif
        }

        // Where whoever runs the game says it: the environment of the program, or for a
        // page the desktop app, or the browser's own storage. Never the page's address,
        // which a link could fill in, and never the game's files.
        static TelemetrySettings Asked()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            var text = StaticVoidTelemetry_Settings();
            if (string.IsNullOrEmpty(text)) return null;
            try { return JsonUtility.FromJson<TelemetrySettings>(text); } catch (ArgumentException) { return null; }
#else
            var mode = Environment.GetEnvironmentVariable("STATIC_VOID_TELEMETRY");
            return string.IsNullOrEmpty(mode) ? null : new TelemetrySettings
            {
                mode = mode,
                endpoint = Environment.GetEnvironmentVariable("STATIC_VOID_TELEMETRY_ENDPOINT"),
                environment = Environment.GetEnvironmentVariable("STATIC_VOID_TELEMETRY_ENVIRONMENT"),
                approved = Environment.GetEnvironmentVariable("STATIC_VOID_TELEMETRY_APPROVED")
            };
#endif
        }

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern string StaticVoidTelemetry_Settings();
        [DllImport("__Internal")] static extern int StaticVoidTelemetry_Desktop();
        [DllImport("__Internal")] static extern void StaticVoidTelemetry_Send(string url, string body);
        [DllImport("__Internal")] static extern int StaticVoidTelemetry_State();
        sealed class PageSender : ITelemetrySender
        {
            public TelemetrySent State => (TelemetrySent)StaticVoidTelemetry_State();
            public void Send(string url, string body) { StaticVoidTelemetry_Send(url, body); }
        }
#endif
    }
}
