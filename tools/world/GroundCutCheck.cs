// GroundCut as compiled: under a floor nothing of the ground is drawn, and
// everywhere else all of it once, facing up, as high as it was.
using System;
using System.Collections.Generic;
using StaticVoid;

static class GroundCutCheck
{
    const int Size = 32, Row = Size + 1;
    static double[] ground;
    static double X((int a, int b) p) => (p.a % Row + p.b % Row) / 2.0;
    static double Z((int a, int b) p) => (p.a / Row + p.b / Row) / 2.0;
    static double Y((int a, int b) p) => (ground[p.a] + ground[p.b]) / 2;
    /// The ground as walked (StreamedWorld.TryGround).
    static double At(double x, double z)
    {
        int x0 = Math.Min(Size - 1, (int)Math.Floor(x)), z0 = Math.Min(Size - 1, (int)Math.Floor(z));
        double fx = x - x0, fz = z - z0, h = ground[z0 * Row + x0], over = ground[(z0 + 1) * Row + x0 + 1];
        if (fz >= fx) { double far = ground[(z0 + 1) * Row + x0]; return h + fz * (far - h) + fx * (over - far); }
        double beside = ground[z0 * Row + x0 + 1];
        return h + fx * (beside - h) + fz * (over - beside);
    }
    static void Need(bool yes, string what) { if (!yes) throw new Exception(what); }

    static void Main()
    {
        var dice = new Random(7);
        Need(GroundCut.Of(Size, (x, z) => false) == null, "ground without floors is left alone");
        int cells = 0, triangles = 0;
        for (int round = 0; round < 60; round++)
        {
            // Hills, level under a few houses, some over the chunk's edge.
            ground = new double[Row * Row];
            for (int i = 0; i < ground.Length; i++) ground[i] = dice.NextDouble() * 3;
            var floored = new HashSet<int>();
            for (int n = 0; n < 1 + round % 4; n++)
            {
                int x0 = dice.Next(-6, Size), z0 = dice.Next(-6, Size), w = dice.Next(1, 14), d = dice.Next(1, 14);
                for (int z = Math.Max(0, z0 - 1); z <= Math.Min(Size, z0 + d); z++) for (int x = Math.Max(0, x0 - 1); x <= Math.Min(Size, x0 + w); x++)
                {
                    ground[z * Row + x] = 2;
                    // One tile in eight of it isn't laid yet.
                    if (x >= x0 && x < x0 + w && z >= z0 && z < z0 + d && dice.Next(8) > 0) floored.Add(z * Row + x);
                }
            }
            if (floored.Count == 0) continue;
            var cut = GroundCut.Of(Size, (x, z) => floored.Contains(z * Row + x)).Value;
            var points = cut.Item1; var t = cut.Item2;
            // Drawn, by quarters of a square: half a cell a side, each under one corner's cell.
            var drawn = new double[4 * Size * Size];
            for (int i = 0; i < t.Count; i += 3)
            {
                var a = points[t[i]]; var b = points[t[i + 1]]; var c = points[t[i + 2]];
                // Unity shows the side its corners run clockwise on, from above.
                double area = ((Z(b) - Z(a)) * (X(c) - X(a)) - (X(b) - X(a)) * (Z(c) - Z(a))) / 2;
                Need(area > 0, "every piece faces up");
                double mx = (X(a) + X(b) + X(c)) / 3, mz = (Z(a) + Z(b) + Z(c)) / 3;
                Need(Math.Abs((Y(a) + Y(b) + Y(c)) / 3 - At(mx, mz)) < 1e-9, "as high as the ground walked on");
                foreach (var p in new[] { a, b, c }) Need(Math.Abs(Y(p) - At(X(p), Z(p))) < 1e-9, "every point on the ground");
                if (area > .3) // a whole triangle: a square with no floor at any corner
                {
                    int x = (int)mx, z = (int)mz;
                    foreach (int q in new[] { z * Row + x, z * Row + x + 1, (z + 1) * Row + x, (z + 1) * Row + x + 1 }) Need(!floored.Contains(q), "no floor under the ground");
                    for (int k = 0; k < 4; k++) drawn[(2 * z + k / 2) * 2 * Size + 2 * x + k % 2] += area / 4;
                }
                else drawn[(int)(mz * 2) * 2 * Size + (int)(mx * 2)] += area;
            }
            for (int z = 0; z < 2 * Size; z++) for (int x = 0; x < 2 * Size; x++)
                Need(Math.Abs(drawn[z * 2 * Size + x] - (floored.Contains((z + 1) / 2 * Row + (x + 1) / 2) ? 0 : .25)) < 1e-9, "drawn once, or not under a floor");
            cells += floored.Count; triangles += t.Count / 3;
        }
        Console.WriteLine("PASS ground under " + cells + " floors left out, " + triangles + " triangles drawn once, facing up, on the ground as walked");
    }
}
