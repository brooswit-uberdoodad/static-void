// GroundCut as compiled: under a floor nothing of the ground is drawn, and
// everywhere else all of it once, facing up, as high as it was. Where it ends
// higher or lower than what lies there, earth between them and no more.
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
    static int Cell(double v) => (int)Math.Floor(v + .5);
    static void Need(bool yes, string what) { if (!yes) throw new Exception(what); }

    // How low and how high a cell reaches at a place on its edge.
    static (double lo, double hi) Reach(Dictionary<int, GroundCut.Bed> beds, int x, int z, double px, double pz)
    {
        if (!beds.TryGetValue(z * Row + x, out var b)) { double g = At(px, pz); return (g, g); }
        double e = px - x + .5, n = pz - z + .5;
        return (b.Lo, (b.WS * (1 - e) + b.ES * e) * (1 - n) + (b.WN * (1 - e) + b.EN * e) * n);
    }

    // Each side of earth has the open air of the lower cell before it and the higher over it, and all that is open is closed.
    static double Sides(List<GroundCut.Edge> s, Dictionary<int, GroundCut.Bed> beds)
    {
        double drawn = 0, open = 0;
        for (int i = 0; i < s.Count; i += 3)
        {
            var a = s[i]; var b = s[i + 1]; var c = s[i + 2];
            // What it faces: Unity's front, where its corners run clockwise.
            double nx = (b.Y - a.Y) * (c.Z - a.Z) - (b.Z - a.Z) * (c.Y - a.Y), nz = (b.X - a.X) * (c.Y - a.Y) - (b.Y - a.Y) * (c.X - a.X);
            double area = Math.Sqrt(nx * nx + nz * nz) / 2;
            drawn += area;
            double x = (a.X + b.X + c.X) / 3, y = (a.Y + b.Y + c.Y) / 3, z = (a.Z + b.Z + c.Z) / 3;
            nx = Math.Sign(Math.Round(nx, 9)); nz = Math.Sign(Math.Round(nz, 9));
            Need(Math.Abs(nx) + Math.Abs(nz) == 1, "earth stands upright");
            Need(Reach(beds, Cell(x + nx * .1), Cell(z + nz * .1), x, z).hi < y + 1e-9, "faces the lower");
            Need(Reach(beds, Cell(x - nx * .1), Cell(z - nz * .1), x, z).lo > y - 1e-9, "under the higher");
        }
        const int Fine = 40;
        for (int z = 0; z <= Size; z++) for (int x = 0; x <= Size; x++) for (int k = 0; k < 2; k++)
        {
            int ox = x + 1 - k, oz = z + k;
            if (ox > Size || oz > Size || !beds.ContainsKey(z * Row + x) && !beds.ContainsKey(oz * Row + ox)) continue;
            for (int f = 0; f < Fine; f++)
            {
                double t = (f + .5) / Fine - .5, px = k == 0 ? x + .5 : x + t, pz = k == 0 ? z + t : z + .5;
                if (px < 0 || pz < 0 || px > Size || pz > Size) continue;
                var a = Reach(beds, x, z, px, pz); var b = Reach(beds, ox, oz, px, pz);
                open += (Math.Max(0, b.lo - a.hi) + Math.Max(0, a.lo - b.hi)) / Fine;
            }
        }
        // All but what is too thin to see.
        Need(Math.Abs(drawn - open) < .02 + .01 * open, "all that is open, once: " + drawn + " of " + open);
        return drawn;
    }

    static void Main()
    {
        var dice = new Random(7);
        Need(GroundCut.Of(Size, (x, z) => null, (x, z) => 0) == null, "ground without floors is left alone");
        int cells = 0, triangles = 0; double sides = 0;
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
            // Every other time they lie on ground as it comes, in it and over it, level and not.
            bool rough = round % 2 > 0;
            var beds = new Dictionary<int, GroundCut.Bed>();
            foreach (int i in floored)
            {
                if (rough) ground[i] = 2 + (dice.NextDouble() * 2 - 1) * .35;
                var bed = new GroundCut.Bed(1.75, 2);
                if (rough && dice.Next(4) == 0) bed.Lo -= dice.Next(3);
                if (rough && dice.Next(4) == 0) { bed.WS++; bed.WN++; bed.ES += dice.Next(2); bed.EN = bed.ES; }
                beds.Add(i, bed);
            }
            var painted = new HashSet<int>();
            for(int i=0;i<ground.Length;i++) if ((i+round)%11==0) painted.Add(i);
            var cut = GroundCut.Of(Size, (x, z) => beds.TryGetValue(z * Row + x, out var bed) ? bed : (GroundCut.Bed?)null, (x, z) => ground[z * Row + x], (x,z)=>painted.Contains(z*Row+x));
            Need(cut.PaintCorners.Count == cut.Triangles.Count/3,"one paint tag per original terrain triangle");
            var points = cut.Points; var t = cut.Triangles;
            sides += Sides(cut.Sides, beds);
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
                if (area < .3) { int key=Cell(mz)*Row+Cell(mx); Need(cut.PaintCorners[i/3] == (painted.Contains(key)?key:-1), "paint matches exact half-cell, with no smear"); }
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
        Console.WriteLine("PASS ground under " + cells + " floors left out, " + triangles + " triangles drawn once, facing up, on the ground as walked, " + sides.ToString("0") + " cells of earth beside them");
    }
}
