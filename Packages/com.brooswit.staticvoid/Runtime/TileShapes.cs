using System;
using System.Collections.Generic;

namespace StaticVoid
{
    /// A ledge that sticks out of a block (tower.ts LedgeDef): out of which of
    /// its sides, "n", "e", "s" and "w" in its own frame, from how high over
    /// its bottom and how thick. How far is the same for all (StaticVoidWalk.Lip).
    /// corner: the block with one out of two sides that stands where walls of
    /// these meet, for the server's generator.
    [Serializable] public sealed class TileLedge
    {
        public string[] sides;
        public double @base, height;
        public int corner;
    }
    /// A beam through the middle of a cube (tower.ts BeamDef): the sides it
    /// reaches, how high over the cube's bottom its underside is and how thick
    /// it is. How wide is the same for all (StaticVoidWalk.Beam).
    [Serializable] public sealed class TileBeam
    {
        public string[] ways;
        public double @base, height;
    }

    /// What a cube object of the catalog fills, in cells: the server's own
    /// numbers (mason.ts spanAt), and the boxes a plain ledge or beam is drawn as.
    public static class TileShapes
    {
        // JsonUtility gives an object that has neither an empty one of each.
        public static bool Has(TileLedge ledge) => ledge != null && ledge.sides != null && ledge.sides.Length > 0;
        static bool Has(TileBeam beam) => beam != null && beam.ways != null && beam.ways.Length > 0;

        public static bool IsCube(string shape, int height, TileBeam beam) =>
            shape == "floor" || shape == "ramp" || (shape == "block" && height >= 1 && height <= 8) || (shape == "beam" && Has(beam));

        static readonly int[,] Rise = { { 0, 1 }, { -1, 0 }, { 0, -1 }, { 1, 0 } };
        public static WalkSpan Span(string shape, int height, string[] climb, TileLedge ledge, TileBeam beam, int x, int y, int z, int turns)
        {
            if (shape == "block")
            {
                var s = new WalkSpan { Lo = y, Hi = y + height, Climb = StaticVoidWalk.ClimbFaces(climb, turns) };
                if (!Has(ledge)) return s;
                s.Lip = StaticVoidWalk.ClimbFaces(ledge.sides, turns);
                s.LipLo = y + ledge.@base;
                s.LipHi = y + (ledge.@base + ledge.height);
                return s;
            }
            if (shape == "beam") return new WalkSpan { Lo = y + beam.@base, Hi = y + (beam.@base + beam.height), Beam = true, Ways = StaticVoidWalk.ClimbFaces(beam.ways, turns) };
            if (shape == "floor") return new WalkSpan { Lo = y - StaticVoidWalk.Slab, Hi = y };
            return new WalkSpan { Lo = y, Hi = y + 1, Ramp = true, X = x, Z = z, Dx = Rise[turns & 3, 0], Dz = Rise[turns & 3, 1] };
        }

        /// One box to draw, from the middle of its cell. Hidden: the sides, as
        /// bits like Climb's, that lie against another box of the same object.
        public struct Part { public double X0, X1, Z0, Z1, Lo, Hi; public int Hidden; }

        /// The boxes of a span's ledge or beam, none over another.
        public static void Parts(WalkSpan s, List<Part> into)
        {
            const double lip = StaticVoidWalk.Lip, beam = StaticVoidWalk.Beam;
            Action<double, double, double, double, double, double, int> Add = (x0, x1, z0, z1, lo, hi, hidden) =>
                into.Add(new Part { X0 = x0, X1 = x1, Z0 = z0, Z1 = z1, Lo = lo, Hi = hi, Hidden = hidden });
            if (s.Beam)
            {
                Add(-beam, beam, -beam, beam, s.Lo, s.Hi, s.Ways);
                if ((s.Ways & 1) != 0) Add(beam, .5, -beam, beam, s.Lo, s.Hi, 2);
                if ((s.Ways & 2) != 0) Add(-.5, -beam, -beam, beam, s.Lo, s.Hi, 1);
                if ((s.Ways & 4) != 0) Add(-beam, beam, beam, .5, s.Lo, s.Hi, 8);
                if ((s.Ways & 8) != 0) Add(-beam, beam, -.5, -beam, s.Lo, s.Hi, 4);
                return;
            }
            // Those to the east and west take the corners.
            double n = (s.Lip & 4) != 0 ? lip : 0, b = (s.Lip & 8) != 0 ? lip : 0;
            int ends = s.Lip & 3;
            if ((s.Lip & 1) != 0) Add(.5, .5 + lip, -.5 - b, .5 + n, s.LipLo, s.LipHi, 0);
            if ((s.Lip & 2) != 0) Add(-.5 - lip, -.5, -.5 - b, .5 + n, s.LipLo, s.LipHi, 0);
            if ((s.Lip & 4) != 0) Add(-.5, .5, .5, .5 + lip, s.LipLo, s.LipHi, 8 | ends);
            if ((s.Lip & 8) != 0) Add(-.5, .5, -.5 - lip, -.5, s.LipLo, s.LipHi, 4 | ends);
        }
    }
}
