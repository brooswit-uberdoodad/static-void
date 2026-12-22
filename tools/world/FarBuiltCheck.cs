// Distant buildings as the client draws them (Runtime/FarBuilt.cs), on boxes the
// world server made: silhouette.test.cjs --cases writes them. Every box has a
// top and four sides, facing out, in its own size and place, and counts to the
// chunk the server says, so those over loaded chunks can be left out.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using StaticVoid;

static class FarBuiltCheck
{
    static double[] At(int[] boxes, int corner, out int face)
    {
        float x, y, z;
        FarBuilt.Corner(boxes, corner / FarBuilt.Corners, corner % FarBuilt.Corners, out x, out y, out z, out face);
        return new double[] { x, y, z };
    }

    static void Is(bool right, string why) { if (!right) throw new Exception(why); }

    static int Main(string[] args)
    {
        // Which way each face looks: top, west, north, east, south (x, y, z).
        var outward = new[] { new[] { 0, 1, 0 }, new[] { -1, 0, 0 }, new[] { 0, 0, 1 }, new[] { 1, 0, 0 }, new[] { 0, 0, -1 } };
        int sets = 0, boxesSeen = 0, cut = 0;
        foreach (var line in File.ReadLines(args[0]))
        {
            var f = line.Split(' ');
            int left = int.Parse(f[0]), bottom = int.Parse(f[1]);
            int[] colors = f[2].Split(',').Select(int.Parse).ToArray(), boxes = f[3].Split(',').Select(int.Parse).ToArray(), chunk = f[4].Split(',').Select(int.Parse).ToArray();
            Is(FarBuilt.Valid(colors, boxes), "boxes refused");
            int count = FarBuilt.Count(boxes);
            Is(count * 2 == chunk.Length, "a chunk for each box");
            var into = new List<int>();
            FarBuilt.Triangles(boxes, left, bottom, 32, null, into);
            Is(into.Count == count * 30, "ten triangles a box");
            var area = new double[count];
            for (int k = 0; k < into.Count; k += 3)
            {
                int face, other, box = into[k] / FarBuilt.Corners;
                double[] a = At(boxes, into[k], out face), b = At(boxes, into[k + 1], out other), c = At(boxes, into[k + 2], out other);
                Is(face == other && into[k + 2] / FarBuilt.Corners == box, "a triangle keeps to one face");
                double[] u = { b[0] - a[0], b[1] - a[1], b[2] - a[2] }, v = { c[0] - a[0], c[1] - a[1], c[2] - a[2] };
                double[] n = { u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0] };
                double along = n[0] * outward[face][0] + n[1] * outward[face][1] + n[2] * outward[face][2];
                Is(along > 0 && Math.Abs(along * along - (n[0] * n[0] + n[1] * n[1] + n[2] * n[2])) < 1e-6, "a face looks inward");
                // And lies on the outside of its box.
                for (int axis = 0; axis < 3; axis++)
                    if (outward[face][axis] != 0)
                        Is(a[axis] * FarBuilt.Unit == boxes[box * FarBuilt.Numbers + axis + (outward[face][axis] > 0 ? 3 : 0)], "a face is inside its box");
                area[box] += along / 2;
            }
            for (int i = 0; i < count; i++)
            {
                int b = i * FarBuilt.Numbers;
                double w = (boxes[b + 3] - boxes[b]) / 8.0, h = (boxes[b + 4] - boxes[b + 1]) / 8.0, d = (boxes[b + 5] - boxes[b + 2]) / 8.0;
                Is(Math.Abs(area[i] - (w * d + 2 * h * (w + d))) < 1e-6, "a box has all of its top and sides");
                Is(FarBuilt.Chunk(boxes[b], boxes[b + 3], left, 32) == chunk[i * 2] && FarBuilt.Chunk(boxes[b + 2], boxes[b + 5], bottom, 32) == chunk[i * 2 + 1], "a box in another chunk than the server's");
            }
            int cx = chunk[0], cz = chunk[1], there = Enumerable.Range(0, count).Count(i => chunk[i * 2] == cx && chunk[i * 2 + 1] == cz);
            FarBuilt.Triangles(boxes, left, bottom, 32, (x, z) => x == cx && z == cz, into);
            Is(into.Count == (count - there) * 30, "the boxes over a loaded chunk are left out");
            sets++; boxesSeen += count; cut += there;
        }
        Is(sets > 3 && cut > 0, "no cases");
        // What the client refuses.
        Is(!FarBuilt.Valid(null, new int[0]) && !FarBuilt.Valid(new[] { 1 }, new[] { 0, 0, 0, 8, 8, 8 }) && !FarBuilt.Valid(new[] { 1 }, new[] { 0, 0, 0, 8, 8, 8, 1 }) &&
            !FarBuilt.Valid(new[] { 1 }, new[] { 0, 0, 0, 0, 8, 8, 0 }) && FarBuilt.Valid(new[] { 1 }, new[] { 0, 0, 0, 8, 8, 8, 0 }), "bad boxes are refused");
        Console.WriteLine("PASS distant buildings drawn: " + boxesSeen + " boxes in " + sets + " sets, faces outward, " + cut + " left out over loaded chunks");
        return 0;
    }
}
