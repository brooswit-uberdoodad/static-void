// The streamed world's own code over a real game's ground and towns, frame by frame,
// with telemetry off and on by turns. See telemetry/workload.cjs, which makes the input.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using StaticVoid;
using UnityEngine;

static class Workload
{
    static readonly MethodInfo late = typeof(StreamedWorld).GetMethod("LateUpdate", BindingFlags.Instance | BindingFlags.NonPublic);
    static readonly MethodInfo update = typeof(TelemetryHost).GetMethod("Update", BindingFlags.Instance | BindingFlags.NonPublic);
    static readonly FieldInfo hosted = typeof(TelemetryHost).GetField("running", BindingFlags.Static | BindingFlags.NonPublic);
    const int Between = 12; // frames from one window to the next

    // args: WALK CATALOG off|local|compare PORT ROUNDS
    static int Main(string[] a)
    {
        var walk = File.ReadAllLines(a[0]);
        var catalog = new TextAsset { bytes = File.ReadAllBytes(a[1]) };
        var mode = a[2];
        var settings = new TelemetrySettings { mode = "local", endpoint = "http://127.0.0.1:" + a[3] + "/v1/metrics" };
        int rounds = int.Parse(a[4]);
        Walk(walk, catalog, null); // the first one compiles
        if (mode != "compare") { for (int i = 0; i < rounds; i++) Say(mode, Walk(walk, catalog, mode == "off" ? null : settings, i == rounds - 1)); return 0; }
        for (int i = 0; i < rounds; i++)
            foreach (bool on in (rounds - i) % 2 == 1 ? new[] { false, true } : new[] { true, false }) // on last
                Say(on ? "local" : "off", Walk(walk, catalog, on ? settings : null, i == rounds - 1));
        return 0;
    }
    struct Run { public double Cpu, Wall; public long Frames, Meshes, Corners; public double Sum; }
    static void Say(string mode, Run r)
    {
        Console.WriteLine("ROUND " + string.Format(System.Globalization.CultureInfo.InvariantCulture,
            "{{\"mode\":\"{0}\",\"cpu\":{1:0.000},\"wall\":{2:0.000},\"frames\":{3},\"meshes\":{4},\"corners\":{5},\"sum\":\"{6}\"}}", mode, r.Cpu, r.Wall, r.Frames, r.Meshes, r.Corners, r.Sum.ToString("R", System.Globalization.CultureInfo.InvariantCulture)));
    }
    static Run Walk(string[] walk, TextAsset catalog, TelemetrySettings settings, bool send = false)
    {
        GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect();
        if (settings != null) { var refused = TelemetryHost.Begin(settings); if (refused != null) throw new Exception(refused); }
        object host = hosted.GetValue(null);
        if ((host != null) != (settings != null)) throw new Exception("telemetry should be " + (settings != null ? "on" : "off"));
        Mesh.Made = Mesh.Corners = 0; Mesh.Sum = 0;
        var made = new GameObject("World");
        var world = made.AddComponent<StreamedWorld>();
        world.Configure(catalog);
        var frame = new Run();
        var process = Process.GetCurrentProcess();
        var before = process.TotalProcessorTime;
        var clock = Stopwatch.StartNew(); double last = 0;
        int at = 0;
        while (at < walk.Length || frame.Frames % Between != 0)
        {
            double now = clock.Elapsed.TotalSeconds; Time.unscaledDeltaTime = (float)(now - last); last = now;
            if (host != null) update.Invoke(host, null);
            if (frame.Frames++ % Between == 0 && at < walk.Length)
            {
                world.ApplyWindow(walk[at++].Substring(1));
                if (world.Seed < 0) throw new Exception("a window was refused, before line " + at);
                if (at < walk.Length && walk[at][0] == 'T') world.ApplyTowns(JsonUtility.FromJson<StaticVoidTownsFrame>(walk[at++].Substring(1)));
            }
            late.Invoke(world, null);
            Scene.Draw();
            Scene.EndOfFrame();
        }
        frame.Wall = clock.Elapsed.TotalSeconds;
        process.Refresh();
        frame.Cpu = (process.TotalProcessorTime - before).TotalSeconds;
        frame.Meshes = Mesh.Made; frame.Corners = Mesh.Corners; frame.Sum = Mesh.Sum;
        // Figures go out every ten seconds: see the last walk's off, outside what is timed.
        if (host != null)
        {
            double until = Math.Ceiling(clock.Elapsed.TotalSeconds / 10) * 10 + 1;
            while (send && clock.Elapsed.TotalSeconds < until) { Time.unscaledDeltaTime = 0; update.Invoke(host, null); Thread.Sleep(20); }
            TelemetryHost.End();
        }
        UnityEngine.Object.DestroyImmediate(made);
        return frame;
    }
}
