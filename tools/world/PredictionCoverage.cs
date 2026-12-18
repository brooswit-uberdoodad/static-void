using System;
using StaticVoid;

static class PredictionCoverage
{
    static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }

    static void Refused(GridPrediction p, int dx, int dz, GridReplay.Cell expected, string label)
    {
        int x = p.X, z = p.Z, count = p.Count;
        uint confirmed = p.ConfirmedSequence;
        Require(p.TryStep(dx, dz, out uint sequence) == expected && sequence == 0,
            label + ": wrong refusal or sequence");
        Require(p.X == x && p.Z == z && p.Count == count && p.ConfirmedSequence == confirmed,
            label + ": refusal changed prediction");
    }

    public static void Run(ChunkData[] chunks, TileDefinition[] definitions)
    {
        var full = new GridReplay(chunks, definitions);
        var missing = new GridReplay(Array.FindAll(chunks, c => c.cx != -1 || c.cz != 1), definitions);

        var edge = new GridPrediction(missing, -8, 31);
        Refused(edge, 0, 1, GridReplay.Cell.Missing, "missing neighbor");
        edge.Refresh(full);
        Require(edge.X == -8 && edge.Z == 31 && edge.Count == 0 && !edge.Held,
            "Loading the neighbor must not replay a refused input");
        Require(edge.TryStep(0, 1, out uint crossing) == GridReplay.Cell.Open && crossing == 1
            && edge.X == -8 && edge.Z == 32 && edge.Count == 1, "Loaded-empty crossing");

        var south = new GridPrediction(full, 21, -18);
        Refused(south, 0, 1, GridReplay.Cell.Blocked, "wreck south");
        Refused(south, 0, 1, GridReplay.Cell.Blocked, "wreck south repeat");
        var west = new GridPrediction(full, 18, -15);
        for (uint i = 1; i <= 2; i++)
            Require(west.TryStep(1, 0, out uint step) == GridReplay.Cell.Open && step == i,
                "Rotated wreck west approach");
        Require(west.X == 20 && west.Z == -15 && west.Count == 2, "Wreck approach position");
        Refused(west, 1, 0, GridReplay.Cell.Blocked, "wreck west");

        var replay = new GridPrediction(full, -8, 30);
        Require(replay.TryStep(0, 1, out uint first) == GridReplay.Cell.Open && first == 1,
            "First north step");
        Require(replay.TryStep(0, 1, out uint second) == GridReplay.Cell.Open && second == 2
            && replay.Z == 32 && replay.Count == 2, "Second north step");
        // The confirmed tile is authoritative even if its own sampling halo is incomplete.
        Require(replay.Confirm(first, -8, 31, missing) && replay.ConfirmedSequence == first
            && replay.Held && replay.Count == 1 && replay.X == -8 && replay.Z == 31,
            "Missing coverage must hold the pending step at the confirmed tile");
        Refused(replay, 0, -1, GridReplay.Cell.Missing, "input while held");
        replay.Refresh(missing);
        Require(replay.Held && replay.Count == 1 && replay.X == -8 && replay.Z == 31,
            "Withheld neighbor must keep the suffix pending");
        replay.Refresh(full);
        Require(!replay.Held && replay.X == -8 && replay.Z == 32 && replay.Count == 1
            && replay.ConfirmedSequence == first, "Refresh must replay without acknowledging");
        Require(replay.Confirm(second, -8, 32, full) && replay.ConfirmedSequence == second
            && replay.Count == 0 && !replay.Held && replay.X == -8 && replay.Z == 32,
            "Restored step must retain its original sequence and apply once");
    }
}
