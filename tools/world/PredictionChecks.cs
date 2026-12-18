// Offline harness only: Unity's bundled Mono, no Unity native calls or Play Mode.
using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using StaticVoid;

public static class PredictionChecks
{
    public sealed class Snapshot { public string roomId; public int x, z; public ChunkData[] chunks; }
    public sealed class Attempt { public string roomId; public uint simulatedSequence; public int dx, dz, x, z; }

    static void Require(bool ok, string label)
    {
        if (!ok) throw new InvalidOperationException(label);
    }

    static void Expect(GridPrediction p, uint seq, int cx, int cz, int x, int z, int pending)
    {
        Require(p.ConfirmedSequence == seq && p.ConfirmedX == cx && p.ConfirmedZ == cz &&
            p.X == x && p.Z == z && p.Count == pending && !p.Held, "unexpected prediction state");
        Console.WriteLine($"ack={seq} confirmed=({cx},{cz}) projected=({x},{z}) pending={pending}");
    }

    public static void Main(string[] files)
    {
        var json = new JavaScriptSerializer();
        var frame = json.Deserialize<Snapshot>(File.ReadAllText(files[0]));
        var tiles = json.Deserialize<WorldCatalog>(File.ReadAllText(files[1]));
        var trace = json.Deserialize<Attempt[]>(File.ReadAllText(files[2]));
        Require(tiles.format == 2 && frame.roomId == "alpha" && frame.chunks.Length == 9 &&
            frame.chunks.Single(c => c.cx == -1 && c.cz == 1).tiles.Length == 0, "snapshot");
        var grid = new GridReplay(frame.chunks, tiles.definitions);
        var p = new GridPrediction(grid, frame.x, frame.z);
        Require(trace.Length == 3, "trace length");
        foreach (var a in trace)
            Require(a.roomId == frame.roomId && p.TryStep(a.dx, a.dz, out var id) == GridReplay.Cell.Open &&
                id == a.simulatedSequence, "local step");

        // Delay all receipts, then process only the acknowledged prefix at each delivery.
        Expect(p, 0, 0, 0, -2, 1, 3);
        Func<int, bool> deliver = i => p.Confirm(trace[i].simulatedSequence, trace[i].x, trace[i].z, grid);
        Require(deliver(0), "first");
        Expect(p, 1, -1, 0, -2, 1, 2);
        Require(deliver(1), "rate limited step was resolved without motion");
        Expect(p, 2, -1, 0, -1, 1, 1);
        Require(!deliver(0) && !p.Confirm(2, 8, 8, grid) && !p.Confirm(4, 0, 0, grid) &&
            !p.Confirm(3, int.MaxValue, 0, grid), "stale, duplicate, future or out-of-bounds ack");
        Expect(p, 2, -1, 0, -1, 1, 1);
        Require(deliver(2), "last");
        Expect(p, 3, -1, 1, -1, 1, 0);

        // A rejected sidestep puts the next move into the wreck instead.
        var wreck = new GridPrediction(grid, 21, -18);
        wreck.TryStep(-1, 0, out uint west);
        wreck.TryStep(0, 1, out uint north);
        Require(west == 1 && north == 2 && wreck.Z == -17 &&
            wreck.Confirm(west, 21, -18, grid), "correct before obstruction");
        Expect(wreck, 1, 21, -18, 21, -18, 1);
        Require(wreck.Confirm(north, 21, -18, grid) && wreck.Count == 0, "blocked pending retired");

        var bounded = new GridPrediction(grid, 0, 0);
        for (int i = 0; i < GridPrediction.MaxPending; ++i)
            bounded.TryStep(i % 2 == 0 ? -1 : 1, 0, out _);
        Require(!bounded.CanQueue && bounded.Count == GridPrediction.MaxPending &&
            bounded.Confirm((uint)bounded.Count, 0, 0, grid) && bounded.CanQueue &&
            bounded.Count == 0, "bounded queue and cumulative ack");
        var last = new GridPrediction(grid, 0, 0, uint.MaxValue - 1);
        last.TryStep(-1, 0, out var final);
        Require(final == uint.MaxValue && !last.CanQueue && last.Confirm(final, -1, 0, grid)
            && !last.CanQueue, "no wraparound");
        PredictionCoverage.Run(frame.chunks, tiles.definitions);
        Console.WriteLine("PASS simulated acknowledgements: delay, correction, replay, stale and bounds");
        Console.WriteLine("PASS rotated solid, loaded-empty vs missing, held suffix and refresh");
    }
}
