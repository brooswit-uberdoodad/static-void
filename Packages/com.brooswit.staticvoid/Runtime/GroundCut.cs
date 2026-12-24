using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// One chunk's ground as it is drawn: left out under each floor that lies in
    /// it, so what shows there is the floor and never both. The ground's corners
    /// are the middles of cells, so a square with a floored corner is drawn as
    /// its quarters, without the ones under floors; all the others stay the two
    /// triangles they are. Every new point is halfway between two of the
    /// chunk's corners, on the ground as it was. Where the ground ends higher or
    /// lower than what lies there, a side of earth stands between the two. Plain
    /// numbers, without Unity; StreamedWorld makes the mesh, and still walks on
    /// the whole ground.
    public static class GroundCut
    {
        /// What lies in the ground of one cell: from how low, and how high its top
        /// is at the cell's corners, West and East of its middle and South and
        /// North, all the same but for stairs.
        public struct Bed
        {
            public double Lo, WS, ES, WN, EN;
            public bool Earth; // excavated ground with no placed floor over it
            public Bed(double lo, double hi) { Lo = lo; WS = ES = WN = EN = hi; Earth = false; }
        }

        /// A corner of a side of earth: where it is, in cells from the chunk's own
        /// first corner, and which corner of the ground it has its look from.
        public struct Edge { public double X, Y, Z; public int Corner; }

        /// The ground of one chunk as drawn. Points are pairs of corners (a point
        /// that is one corner has it twice), Triangles between them. Sides: three
        /// corners each, to be seen from where the ground or what lies in it is lower.
        public sealed class Cut
        {
            public readonly List<(int a, int b)> Points = new List<(int a, int b)>();
            public readonly List<int> Triangles = new List<int>();
            // Original cell for each terrain triangle (negative if not painted).
            public readonly List<int> PaintCorners = new List<int>();
            public readonly List<Edge> Sides = new List<Edge>();
        }

        // Nearer than this and nobody sees between them.
        const double Shut = .01;

        /// For size squares a side, from what lies at each corner and how high the
        /// ground is there. Null if nothing lies in it, so the whole ground shows.
        public static Cut Of(int size, Func<int, int, Bed?> lies, Func<int, int, double> ground, Func<int,int,bool> painted = null)
        {
            int row = size + 1;
            var under = new bool[row * row];
            var beds = new Bed[row * row];
            var paint = new bool[row * row];
            bool any = false;
            for (int z = 0; z <= size; z++) for (int x = 0; x <= size; x++)
            {
                if (painted?.Invoke(x,z) == true) any = paint[z*row+x] = true;
                var bed = lies(x, z);
                if (bed == null) continue;
                any = under[z * row + x] = true;
                beds[z * row + x] = bed.Value;
            }
            if (!any) return null;
            var cut = new Cut();
            var points = cut.Points;
            var triangles = cut.Triangles;
            var known = new Dictionary<(int, int), int>();
            Func<int, int, int> Point = (a, b) =>
            {
                int i;
                if (!known.TryGetValue((a, b), out i)) { known.Add((a, b), i = points.Count); points.Add((a, b)); }
                return i;
            };
            int paintedCorner = -1;
            Action<int, int, int, int> Square = (a, b, c, d) =>
            {
                triangles.AddRange(new[] { a, b, c, a, c, d });
                cut.PaintCorners.Add(paintedCorner); cut.PaintCorners.Add(paintedCorner);
            };
            for (int z = 0; z < size; z++) for (int x = 0; x < size; x++)
            {
                // Near, far, across and beside: the ground's fold runs from near to across.
                int n = z * row + x, f = n + row, o = f + 1, e = n + 1;
                paintedCorner = -1;
                if (!under[n] && !under[f] && !under[o] && !under[e] && !paint[n] && !paint[f] && !paint[o] && !paint[e]) { Square(Point(n, n), Point(f, f), Point(o, o), Point(e, e)); continue; }
                paintedCorner = paint[n] ? n : -1;
                if (!under[n]) Square(Point(n, n), Point(n, f), Point(n, o), Point(n, e));
                else if (beds[n].Earth) Earth(cut.Sides, x, z, x + .5, z + .5, beds[n].Lo, n);
                paintedCorner = paint[f] ? f : -1;
                if (!under[f]) Square(Point(n, f), Point(f, f), Point(f, o), Point(n, o));
                else if (beds[f].Earth) Earth(cut.Sides, x, z + .5, x + .5, z + 1, beds[f].Lo, f);
                paintedCorner = paint[o] ? o : -1;
                if (!under[o]) Square(Point(n, o), Point(f, o), Point(o, o), Point(e, o));
                else if (beds[o].Earth) Earth(cut.Sides, x + .5, z + .5, x + 1, z + 1, beds[o].Lo, o);
                paintedCorner = paint[e] ? e : -1;
                if (!under[e]) Square(Point(n, e), Point(n, o), Point(e, o), Point(e, e));
                else if (beds[e].Earth) Earth(cut.Sides, x + .5, z, x + 1, z + .5, beds[e].Lo, e);
                // Between each two of its cells: from halfway between their middles to the middle of the square.
                double gn = ground(x, z), gf = ground(x, z + 1), go = ground(x + 1, z + 1), ge = ground(x + 1, z), mid = (gn + go) / 2;
                Between(cut.Sides, Side(under[n], beds[n], (gn + ge) / 2, mid, (beds[n].ES + beds[n].EN) / 2, beds[n].EN),
                    Side(under[e], beds[e], (gn + ge) / 2, mid, (beds[e].WS + beds[e].WN) / 2, beds[e].WN), x + .5, z, x + .5, z + .5, n);
                Between(cut.Sides, Side(under[f], beds[f], (gf + go) / 2, mid, (beds[f].ES + beds[f].EN) / 2, beds[f].ES),
                    Side(under[o], beds[o], (gf + go) / 2, mid, (beds[o].WS + beds[o].WN) / 2, beds[o].WS), x + .5, z + 1, x + .5, z + .5, f);
                Between(cut.Sides, Side(under[n], beds[n], (gn + gf) / 2, mid, (beds[n].WN + beds[n].EN) / 2, beds[n].EN),
                    Side(under[f], beds[f], (gn + gf) / 2, mid, (beds[f].WS + beds[f].ES) / 2, beds[f].ES), x, z + .5, x + .5, z + .5, n);
                Between(cut.Sides, Side(under[e], beds[e], (ge + go) / 2, mid, (beds[e].WN + beds[e].EN) / 2, beds[e].WN),
                    Side(under[o], beds[o], (ge + go) / 2, mid, (beds[o].WS + beds[o].ES) / 2, beds[o].WS), x + 1, z + .5, x + .5, z + .5, e);
            }
            return cut;
        }

        static void Earth(List<Edge> faces, double x0, double z0, double x1, double z1, double y, int corner)
        {
            var a = new Edge { X = x0, Z = z0, Y = y, Corner = corner };
            var b = new Edge { X = x0, Z = z1, Y = y, Corner = corner };
            var c = new Edge { X = x1, Z = z1, Y = y, Corner = corner };
            var d = new Edge { X = x1, Z = z0, Y = y, Corner = corner };
            faces.Add(a); faces.Add(b); faces.Add(c);
            faces.Add(a); faces.Add(c); faces.Add(d);
        }

        // How low and how high one cell reaches at both ends of an edge: what lies there, or the ground, which is thin.
        struct Reach { public bool Bed; public double Lo0, Lo1, Hi0, Hi1; }
        static Reach Side(bool bed, Bed b, double g0, double g1, double hi0, double hi1) => bed
            ? new Reach { Bed = true, Lo0 = b.Lo, Lo1 = b.Lo, Hi0 = hi0, Hi1 = hi1 }
            : new Reach { Lo0 = g0, Lo1 = g1, Hi0 = g0, Hi1 = g1 };

        // The earth that shows between two cells at an edge, whichever is the higher.
        static void Between(List<Edge> sides, Reach a, Reach b, double x0, double z0, double x1, double z1, int corner)
        {
            if (!a.Bed && !b.Bed) return;
            // The first cell is to the west or the south of the other, and each side faces the lower of the two.
            bool north = z1 > z0, along = z1 == z0;
            Open(sides, a.Hi0, a.Hi1, b.Lo0, b.Lo1, x0, z0, x1, z1, corner, along ? x1 < x0 : north);
            Open(sides, b.Hi0, b.Hi1, a.Lo0, a.Lo1, x0, z0, x1, z1, corner, along ? x1 > x0 : !north);
        }

        // From the top of the lower to the bottom of the higher, for as much of the edge as that is higher.
        static void Open(List<Edge> sides, double from0, double from1, double to0, double to1, double x0, double z0, double x1, double z1, int corner, bool turned)
        {
            double open0 = to0 - from0, open1 = to1 - from1;
            if (open0 < Shut && open1 < Shut) return;
            Func<double, double, double, Edge> At = (t, y0, y1) => new Edge { X = x0 + t * (x1 - x0), Y = y0 + t * (y1 - y0), Z = z0 + t * (z1 - z0), Corner = corner };
            Action<Edge, Edge, Edge> Face = (p, q, r) => { sides.Add(p); sides.Add(turned ? r : q); sides.Add(turned ? q : r); };
            if (open0 <= 0) { Face(At(open0 / (open0 - open1), from0, from1), At(1, to0, to1), At(1, from0, from1)); return; }
            if (open1 <= 0) { Face(At(0, from0, from1), At(0, to0, to1), At(open0 / (open0 - open1), from0, from1)); return; }
            Face(At(0, from0, from1), At(0, to0, to1), At(1, to0, to1));
            Face(At(0, from0, from1), At(1, to0, to1), At(1, from0, from1));
        }
    }
}
