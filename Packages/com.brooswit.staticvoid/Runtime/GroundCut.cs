using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// One chunk's ground as it is drawn: left out under each floor that lies in
    /// it, so what shows there is the floor and never both. The ground's corners
    /// are the middles of cells, so a square with a floored corner is drawn as
    /// its quarters, without the ones under floors; all the others stay the two
    /// triangles they are. Every new point is halfway between two of the
    /// chunk's corners, on the ground as it was. Plain numbers, without Unity;
    /// StreamedWorld makes the mesh, and still walks on the whole ground.
    public static class GroundCut
    {
        /// Points as pairs of corners (a point that is one corner has it twice)
        /// and triangles between them, for size squares a side. Null if nothing
        /// is floored, so the whole ground shows.
        public static (List<(int a, int b)> points, List<int> triangles)? Of(int size, Func<int, int, bool> floored)
        {
            int row = size + 1;
            var under = new bool[row * row];
            bool any = false;
            for (int z = 0; z <= size; z++) for (int x = 0; x <= size; x++) any |= under[z * row + x] = floored(x, z);
            if (!any) return null;
            var points = new List<(int, int)>();
            var triangles = new List<int>();
            var known = new Dictionary<(int, int), int>();
            Func<int, int, int> Point = (a, b) =>
            {
                int i;
                if (!known.TryGetValue((a, b), out i)) { known.Add((a, b), i = points.Count); points.Add((a, b)); }
                return i;
            };
            Action<int, int, int, int> Square = (a, b, c, d) => triangles.AddRange(new[] { a, b, c, a, c, d });
            for (int z = 0; z < size; z++) for (int x = 0; x < size; x++)
            {
                // Near, far, across and beside: the ground's fold runs from near to across.
                int n = z * row + x, f = n + row, o = f + 1, e = n + 1;
                if (!under[n] && !under[f] && !under[o] && !under[e]) { Square(Point(n, n), Point(f, f), Point(o, o), Point(e, e)); continue; }
                if (!under[n]) Square(Point(n, n), Point(n, f), Point(n, o), Point(n, e));
                if (!under[f]) Square(Point(n, f), Point(f, f), Point(f, o), Point(n, o));
                if (!under[o]) Square(Point(n, o), Point(f, o), Point(o, o), Point(e, o));
                if (!under[e]) Square(Point(n, e), Point(n, o), Point(e, o), Point(e, e));
            }
            return (points, triangles);
        }
    }
}
