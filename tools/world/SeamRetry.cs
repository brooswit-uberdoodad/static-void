using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using StaticVoid;

static class SeamRetry
{
    public sealed class Probe { public ChunkData[] chunks; public uint processed; public int dx, dz, x, z; }
    public sealed class Trace { public WorldCatalog catalog; public Probe[] steps; public Probe solid; }

    static void Require(bool ok, string label)
    {
        if (!ok) throw new InvalidOperationException(label);
    }

    public static void Main(string[] files)
    {
        var trace = new JavaScriptSerializer().Deserialize<Trace>(File.ReadAllText(files[0]));
        GridReplay Grid(ChunkData[] rows) => new GridReplay(rows, trace.catalog.definitions);
        var p = new GridPrediction(Grid(trace.steps[0].chunks), 0, 0);
        foreach (var step in trace.steps)
        {
            int from = p.X;
            uint before = p.ConfirmedSequence;
            var neighbor = step.chunks.Single(c => c.cx == step.x && c.cz == 0);
            Require(neighbor.tiles.Length == (step.x == 0 ? 0 : 1), "unexpected neighbor");
            p.Refresh(Grid(step.chunks.Where(c => c != neighbor).ToArray()));
            Require(p.TryStep(step.dx, step.dz, out uint id) == GridReplay.Cell.Missing &&
                id == 0 && p.X == from && p.Z == 0 && p.Count == 0, "unknown neighbor moved or queued");
            var full = Grid(step.chunks);
            p.Refresh(full);
            Require(p.X == from && p.Z == 0 && p.Count == 0 && p.ConfirmedSequence == before,
                "arrival replayed refused input");
            Require(p.TryStep(step.dx, step.dz, out id) == GridReplay.Cell.Open &&
                id == step.processed && p.X == step.x && p.Z == step.z && p.Count == 1,
                "retry diverged before confirmation");
            Require(p.Confirm(id, step.x, step.z, full) && p.Count == 0 && p.ConfirmedSequence == id,
                "retry was not retired");
            Console.WriteLine($"PASS x={from}->{p.X}: missing, arrival idle, explicit retry ack={id}");
        }
        var s = trace.solid;
        p.Refresh(Grid(s.chunks));
        Require(p.TryStep(s.dx, s.dz, out uint blocked) == GridReplay.Cell.Blocked && blocked == 0 &&
            p.Count == 0 && p.X == s.x && p.Z == s.z && p.ConfirmedSequence + 1 == s.processed,
            "cross-owner solid disagreed");
        Console.WriteLine("PASS rotated solid: local unsent, separate reducer probe ack=3 stationary");
    }
}
