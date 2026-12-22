// Distant land as the client draws it (Runtime/FarMesh.cs), on tiles and chunks
// the world server made: coast.test.cjs --cases writes them. For players all
// over their view, checks that tiles meet without a crack, that nothing jumps
// when the server moves the view, and that the detailed chunks' hole and its
// riser fit.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using StaticVoid;

static class FarMeshCheck
{
    // One line of a 1080-line screen, 60 degrees tall.
    const double Pixel = Math.PI / 3 / 1080;

    sealed class View
    {
        public int Seed, X, Z;
        public Dictionary<(int, int, int), FarMesh.Tile> Tiles = new Dictionary<(int, int, int), FarMesh.Tile>();
        public Dictionary<(int, int, int), int> Finer = new Dictionary<(int, int, int), int>();
        public FarMesh.Tile At(double x, double z)
        {
            for (int l = 0; l < 3; l++)
            {
                double s = FarMesh.Quads * (4 << l);
                if (Tiles.TryGetValue((l, (int)Math.Floor(x / s), (int)Math.Floor(z / s)), out var t)) return t;
            }
            return null;
        }
    }

    // The drawn height at a point of a tile, for a player at (px, pz): the
    // triangle's corners as the shader bends them.
    static double Drawn(View v, FarMesh.Tile t, double x, double z, double px, double pz)
    {
        double u = (x - t.Left) / t.Step, w = (z - t.Bottom) / t.Step;
        int i = Math.Min(FarMesh.Quads - 1, Math.Max(0, (int)Math.Floor(u))), j = Math.Min(FarMesh.Quads - 1, Math.Max(0, (int)Math.Floor(w)));
        double fx = u - i, fz = w - j;
        int finer = v.Finer[(t.Level, t.X, t.Z)];
        Func<int, int, double> H = (a, b) =>
        {
            var c = FarMesh.At(t, a, b, finer);
            float k = FarMesh.Bend(t.Level, (float)Math.Max(Math.Abs(t.Left + a * t.Step - px), Math.Abs(t.Bottom + b * t.Step - pz)));
            return c.Y + (c.CoarseY - c.Y) * k;
        };
        double h00 = H(i, j), h11 = H(i + 1, j + 1);
        return fz >= fx ? h00 + fz * (H(i, j + 1) - h00) + fx * (h11 - H(i, j + 1)) : h00 + fx * (H(i + 1, j) - h00) + fz * (h11 - H(i + 1, j));
    }

    static int Main(string[] args)
    {
        var views = new List<View>();
        var chunks = new Dictionary<(int, int, int), (float sea, float[] heights, string land, HashSet<int> deep)>();
        var line = File.ReadLines(args[0]).GetEnumerator();
        Func<string, int[]> Ints = s => s.Length == 0 ? new int[0] : s.Split(',').Select(int.Parse).ToArray();
        while (line.MoveNext())
        {
            var f = line.Current.Split(' ');
            if (f[0] == "view") views.Add(new View { Seed = int.Parse(f[1]), X = int.Parse(f[2]), Z = int.Parse(f[3]) });
            else if (f[0] == "tile")
            {
                var t = new FarMesh.Tile { Level = int.Parse(f[1]), X = int.Parse(f[2]), Z = int.Parse(f[3]), Heights = Ints(f[4]), Land = f[5] };
                if (!FarMesh.Valid(t)) throw new Exception("invalid tile " + f[1] + " " + f[2] + " " + f[3]);
                views[views.Count - 1].Tiles.Add((t.Level, t.X, t.Z), t);
            }
            else if (f[0] == "chunk")
                chunks.Add((int.Parse(f[1]), int.Parse(f[2]), int.Parse(f[3])), (float.Parse(f[4], CultureInfo.InvariantCulture),
                    f[5].Split(',').Select(h => float.Parse(h, CultureInfo.InvariantCulture)).ToArray(), f[6], new HashSet<int>(Ints(f.Length > 7 ? f[7] : ""))));
        }
        foreach (var v in views)
            foreach (var t in v.Tiles.Values) v.Finer[(t.Level, t.X, t.Z)] = FarMesh.Finer(t, (l, x, z) => v.Tiles.ContainsKey((l, x, z)));

        // Every shared edge, walked cell by cell from both sides.
        int edges = 0; double crack = 0, unbent = 0;
        foreach (var v in views)
            foreach (var o in new[] { new[] { 0, 0 }, new[] { 33, 33 }, new[] { -33, 20 }, new[] { 10, -33 } })
            {
                double px = v.X + o[0], pz = v.Z + o[1];
                foreach (var t in v.Tiles.Values)
                    for (int side = 0; side < 2; side++)
                        for (int k = 1; k < t.Size; k += 3)
                        {
                            double x = side == 0 ? t.Left + t.Size : t.Left + k, z = side == 0 ? t.Bottom + k : t.Bottom + t.Size;
                            var other = v.At(x + (side == 0 ? .01 : 0), z + (side == 0 ? 0 : .01));
                            if (other == null) continue;
                            edges++;
                            crack = Math.Max(crack, Math.Abs(Drawn(v, t, x, z, px, pz) - Drawn(v, other, x, z, px, pz)));
                            // Without bending, the same edges would gape.
                            unbent = Math.Max(unbent, Math.Abs(Drawn(v, t, x, z, t.Left + t.Size, t.Bottom + k) - Drawn(v, other, x, z, px, pz)));
                        }
            }
        if (crack > 1e-3) throw new Exception("tiles crack by " + crack);

        // The view moving on: the same player, the same point, before and after.
        int points = 0, moved = 0, big = 0; double jump = 0, seen = 0;
        for (int n = 0; n + 1 < views.Count; n++)
        {
            View a = views[n], b = views[n + 1];
            if (a.Seed != b.Seed) continue;
            double px = a.X + Math.Sign(b.X - a.X) * 33, pz = a.Z + Math.Sign(b.Z - a.Z) * 33;
            for (double z = pz - 500; z < pz + 500; z += 7.3)
                for (double x = px - 500; x < px + 500; x += 7.3)
                {
                    var p = a.At(x, z); var q = b.At(x, z);
                    double away = Math.Max(Math.Abs(x - px), Math.Abs(z - pz));
                    if (p == null || q == null || away < 32) continue;
                    points++;
                    if (p.Level != q.Level) moved++;
                    double d = Math.Abs(Drawn(a, p, x, z, px, pz) - Drawn(b, q, x, z, px, pz));
                    jump = Math.Max(jump, d); seen = Math.Max(seen, d / away);
                    if (d / away > Pixel) big++;
                }
        }
        if (moved == 0) throw new Exception("no tile changed level");
        // A square's far corner can be past where the next level has bent on
        // again, so a few peaks there may step a little. Never by two pixels.
        if (seen > 2 * Pixel || big > points / 1000) throw new Exception("land jumps by " + jump + ", " + seen / Pixel + " pixels, " + big + " of " + points);

        // The hole under the nine chunks and the riser round it.
        const int size = 32;
        int most = 0, risers = 0; double gap = 0;
        foreach (var v in views)
        {
            int cx = FarMesh.Floor(v.X, size), cz = FarMesh.Floor(v.Z, size), total = 0, whole = 0;
            Func<int, int, bool> covered = (x, z) => Math.Abs(x - cx) <= 1 && Math.Abs(z - cz) <= 1;
            var into = new List<int>();
            foreach (var t in v.Tiles.Values)
            {
                FarMesh.Triangles(t, size, null, into); whole += into.Count / 3;
                FarMesh.Triangles(t, size, covered, into); total += into.Count / 3;
                for (int k = 0; k < into.Count; k += 3)
                {
                    const int row = FarMesh.Corners;
                    int a = into[k], b = into[k + 1], c = into[k + 2];
                    if ((b / row - a / row) * (c % row - a % row) - (b % row - a % row) * (c / row - a / row) <= 0) throw new Exception("a triangle faces down");
                }
            }
            most = Math.Max(most, whole);
            if (whole - total != 9 * 2 * 64) throw new Exception("the hole is " + (whole - total) + " triangles");
            var posts = new List<FarMesh.Post>();
            for (int x = cx - 1; x <= cx + 1; x++) for (int z = cz - 1; z <= cz + 1; z++)
            {
                if (!chunks.TryGetValue((v.Seed, x, z), out var c)) throw new Exception("missing chunk");
                for (int k = 0; k < size * size; k++)
                {
                    int at = k / size * (size + 1) + k % size;
                    if (FarMesh.TooDeep(c.heights[at], c.sea) != c.deep.Contains(at)) throw new Exception("water differs from the server's");
                }
                foreach (var edge in new[] { new[] { FarMesh.West, -1, 0 }, new[] { FarMesh.East, 1, 0 }, new[] { FarMesh.South, 0, -1 }, new[] { FarMesh.North, 0, 1 } })
                {
                    int side = edge[0], dx = edge[1], dz = edge[2];
                    if (covered(x + dx, z + dz)) continue;
                    if (!FarMesh.Riser(x, z, size, c.heights, c.land, side, (a, b) => v.At(a, b), posts) || posts.Count != size + 1) throw new Exception("no riser");
                    risers++;
                    for (int k = 0; k <= size; k++)
                    {
                        var p = posts[k];
                        // Its foot stands on the land as drawn, for a player anywhere in the middle chunk.
                        foreach (var o in new[] { new[] { 0, 0.0 }, new[] { 31.9, 31.9 }, new[] { 0, 31.9 } })
                        {
                            double far = Drawn(v, v.At(p.X + dx * .01, p.Z + dz * .01), p.X, p.Z, cx * size + o[0], cz * size + o[1]);
                            if (Math.Abs(far - p.Far) > 1e-3) throw new Exception("a riser misses the land by " + Math.Abs(far - p.Far));
                        }
                        // And at every coarse corner it is closed, where no structure levelled the ground.
                        if (k % 16 == 0 && Math.Abs(p.Near - p.Far) < .01) gap++;
                    }
                }
            }
        }
        if (gap < risers) throw new Exception("chunk edges don't meet the land's corners");
        Console.WriteLine("PASS distant land: " + views.Count + " views, " + edges + " points along shared edges within " + crack.ToString("0.0000", CultureInfo.InvariantCulture) +
            " (unbent " + unbent.ToString("0.0", CultureInfo.InvariantCulture) + "), " + points + " points still when the view moves (" + moved + " change level, largest move " +
            jump.ToString("0.000", CultureInfo.InvariantCulture) + ", " + (seen / Pixel).ToString("0.0", CultureInfo.InvariantCulture) + " pixels, " + big + " over one), " + risers + " risers, " + most + " triangles at most");
        return 0;
    }
}
